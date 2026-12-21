'use strict';
// Login helper (Tier 2): a hidden browser that signs in to the owner's
// accounts on websites (a utility, a phone company, a store, or a bank, as
// the owner chose) and reads a few facts: the amount due, the due date, the
// balance. It runs as a GitHub Action in the owner's PRIVATE repository
// (runner/login-runner.js), never in Twilio.
//
// Passwords: typed once on the website, then locked in the owner's own
// browser with the helper's public key, before the form is sent. Dialdesk
// (Twilio) keeps only the locked copy and cannot open it. Only the helper
// can, with its private key, which the owner saved as a GitHub secret
// (DIALDESK_LOGIN_KEY) and which Dialdesk never had. The locked copy also
// names the website it is for, and the helper types it only there.
//
// Hard limits (runner/login-runner.js): reads only, never clicks pay,
// transfer or send; stops at any code request (2FA) and at any robot check
// (CAPTCHA), never solves one; no AI sees the page; only short facts come
// back (amounts, dates), with long numbers removed. No password, page text
// or company name is logged.

const crypto = require('crypto');
const { timed } = require('./net');

const SITES_KEY = 'sites';       // sealed: public keys, the sites, locked passwords
const FACTS_KEY = 'sitefacts';   // sealed: the last facts read for each site
const JOB_TTL = 3600;
const MAX_SITES = 8; // keys 1 to 8 on the phone
const FRESH_MS = 20 * 3600 * 1000;

// ---------- saved sites ----------
async function load(store) {
  const v = (store && await store.get(SITES_KEY).catch(() => null)) || {};
  return { pub: v.pub && v.pub.enc && v.pub.sig ? v.pub : null, on: v.on !== false, keyOk: Number(v.keyOk) || 0, list: Array.isArray(v.list) ? v.list.slice(0, MAX_SITES) : [] };
}
async function save(store, v) { await store.set(SITES_KEY, { pub: v.pub, on: v.on, keyOk: v.keyOk || 0, list: v.list.slice(0, MAX_SITES) }); }
async function facts(store) { return (store && await store.get(FACTS_KEY).catch(() => null)) || {}; }

const B64 = /^[A-Za-z0-9+/=]+$/;
// The helper's public keys, made in the owner's browser (RSA-OAEP 2048+ to
// lock passwords, ECDSA P-256 to check that a request really is the helper).
function checkPub(enc, sig) {
  try {
    if (!B64.test(enc) || !B64.test(sig) || enc.length > 1200 || sig.length > 400) return null;
    const e = crypto.createPublicKey({ key: Buffer.from(enc, 'base64'), format: 'der', type: 'spki' });
    const s = crypto.createPublicKey({ key: Buffer.from(sig, 'base64'), format: 'der', type: 'spki' });
    if (e.asymmetricKeyType !== 'rsa' || e.asymmetricKeyDetails.modulusLength < 2048) return null;
    if (s.asymmetricKeyType !== 'ec' || s.asymmetricKeyDetails.namedCurve !== 'prime256v1') return null;
    return { enc, sig, fp: crypto.createHash('sha256').update(enc + '.' + sig).digest('hex').slice(0, 16) };
  } catch { return null; }
}
async function setKeys(store, enc, sig) {
  const pub = checkPub(enc, sig);
  if (!pub) return false;
  const v = await load(store);
  // A new lock: passwords locked with the old one can't be opened any more.
  v.pub = pub; v.keyOk = 0; v.list = []; v.on = true;
  await save(store, v);
  await store.set(FACTS_KEY, {});
  return true;
}

// A login page address: https only, a real host name, no user:pass@.
function cleanUrl(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol !== 'https:' || x.username || x.password || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.hostname)) return '';
    if (/^(localhost|.*\.local|.*\.internal)$/i.test(x.hostname)) return '';
    return x.toString().slice(0, 300);
  } catch { return ''; }
}
// The locked password: { v, k, iv, d } in base64, made by the page script.
function cleanLocked(ct) {
  try {
    const j = JSON.parse(Buffer.from(String(ct || ''), 'base64').toString('utf8'));
    if (j.v !== 1 || ![j.k, j.iv, j.d].every((x) => typeof x === 'string' && B64.test(x))) return '';
    if (j.d.length > 2000 || j.k.length > 800) return '';
    return String(ct);
  } catch { return ''; }
}
const cleanName = (s) => String(s || '').replace(/[^\p{L}\p{N} .,'&()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

async function addSite(store, { name, url, read, ct }) {
  const v = await load(store);
  if (!v.pub) return { ok: false, why: 'no-key' };
  if (v.list.length >= MAX_SITES) return { ok: false, why: 'full' };
  const u = cleanUrl(url); const r = read ? cleanUrl(read) : '';
  const locked = cleanLocked(ct); const n = cleanName(name);
  if (!n) return { ok: false, why: 'name' };
  if (!u) return { ok: false, why: 'url' };
  if (read && !r) return { ok: false, why: 'read' };
  if (!locked) return { ok: false, why: 'locked' };
  const id = crypto.randomBytes(4).toString('hex');
  v.list.push({ id, name: n, url: u, read: r, ct: locked, t: Date.now() });
  await save(store, v);
  return { ok: true, id };
}
async function removeSite(store, id) {
  const v = await load(store);
  const before = v.list.length;
  v.list = v.list.filter((x) => x.id !== id);
  await save(store, v);
  const f = await facts(store);
  if (f[id]) { delete f[id]; await store.set(FACTS_KEY, f); }
  return v.list.length < before;
}
async function setOn(store, on) { const v = await load(store); v.on = !!on; await save(store, v); }

// ---------- the helper's side (/shop?p=sitejob, p=siteres) ----------
// Each request is signed by the helper's private key: "p|jid|t|body".
function verify(pub, p, jid, t, body, sigB64) {
  if (!pub || !/^\d{10,14}$/.test(String(t)) || Math.abs(Date.now() - Number(t)) > 5 * 60000) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(pub.sig, 'base64'), format: 'der', type: 'spki' });
    return crypto.verify('sha256', Buffer.from(`${p}|${jid}|${t}|${body || ''}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(String(sigB64 || ''), 'base64'));
  } catch { return false; }
}
const ST = /^(ok|code|robot|wrong|nologin|failed|blocked|keybad)$/;
// Facts as they come back: short labels and values, no long numbers.
function cleanFacts(raw) {
  let a = [];
  try { a = JSON.parse(raw || '[]'); } catch { a = []; }
  return (Array.isArray(a) ? a : []).slice(0, 6).map((x) => ({
    l: String((x && x.l) || '').replace(/[^A-Za-z ]/g, '').trim().slice(0, 30),
    v: String((x && x.v) || '').replace(/\d[\d\s-]{6,}\d/g, '').replace(/[^\w $.,/:-]/g, '').trim().slice(0, 40),
  })).filter((x) => x.l && x.v && /\d/.test(x.v));
}
async function runnerRequest(params, { store, log = () => {}, now = Date.now }) {
  const v = await load(store);
  const p = String(params.p || ''); const jid = String(params.jid || '');
  if (!/^(all|test|[0-9a-f]{12})$/.test(jid)) return { status: 404, body: '{}' };
  const body = p === 'siteres' ? `${params.id || ''}|${params.st || ''}|${params.facts || ''}` : '';
  if (!verify(v.pub, p, jid, params.t, body, params.sig)) { log('sites', { step: 'bad-signature' }); return { status: 404, body: '{}' }; }
  if (p === 'sitejob') {
    if (!v.keyOk) { v.keyOk = now(); await save(store, v); log('sites', { step: 'key-ok' }); }
    if (jid === 'test' || !v.on) return { status: 200, body: JSON.stringify({ sites: [] }) };
    let ids;
    if (jid === 'all') {
      const f = await facts(store);
      ids = v.list.filter((x) => !f[x.id] || now() - f[x.id].t > FRESH_MS).map((x) => x.id);
    } else {
      const job = await store.get('sitejob:' + jid).catch(() => null);
      ids = job && Array.isArray(job.ids) ? job.ids : [];
    }
    const sites = v.list.filter((x) => ids.includes(x.id)).map((x) => ({ id: x.id, url: x.url, read: x.read, ct: x.ct }));
    log('sites', { step: 'job', n: sites.length });
    return { status: 200, body: JSON.stringify({ sites }) };
  }
  if (p === 'siteres') {
    const id = String(params.id || '');
    if (!v.list.some((x) => x.id === id) || !ST.test(String(params.st || ''))) return { status: 404, body: '{}' };
    const f = await facts(store);
    const st = String(params.st);
    f[id] = { t: now(), st, facts: st === 'ok' ? cleanFacts(params.facts) : (f[id] && f[id].facts) || [], ft: st === 'ok' ? now() : (f[id] && f[id].ft) || 0 };
    await store.set(FACTS_KEY, f);
    log('sites', { step: 'result', st });
    return { status: 200, body: '{}' };
  }
  return { status: 404, body: '{}' };
}

// ---------- start the helper (GitHub Actions, the owner's private repo) ----------
async function startCheck({ store, token, repo, base, ids, fetchImpl, jid = '' }) {
  jid = jid === 'test' ? 'test' : crypto.randomBytes(6).toString('hex');
  if (jid !== 'test') await store.set('sitejob:' + jid, { ids: ids.slice(0, MAX_SITES), at: Date.now() }, JOB_TTL);
  const f = timed(fetchImpl);
  const res = await f(`https://api.github.com/repos/${repo}/actions/workflows/login.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dialdesk', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { jid, site: base } }),
  });
  return { ok: Boolean(res && (res.status === 204 || res.ok)), status: res ? res.status : 0, jid };
}

// ---------- spoken ----------
const WHY = {
  code: 'it asked for a code, so it stopped. Codes are never typed by Dialdesk; check that one yourself',
  robot: 'the website showed a robot check, so it stopped',
  wrong: 'the website did not accept the user name or password. Change them on your website, under Money, Bills on websites',
  nologin: 'it could not find where to sign in',
  failed: 'the website did not load',
  blocked: 'that page asked for something Dialdesk never does, so it stopped',
  keybad: 'the helper\'s key does not match. Set up the login helper again under Money, Bills on websites',
};
function ago(t, nowMs) {
  const m = Math.round((nowMs - t) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} days ago`;
}
function siteSay(site, f, nowMs) {
  if (!f) return `${site.name}: not checked yet.`;
  const fx = (f.facts || []).map((x) => `${x.l}: ${x.v}`).join('. ');
  if (f.st === 'ok') return `${site.name}, checked ${ago(f.t, nowMs)}. ${fx || 'No amount or date was found on the page.'}`;
  const old = fx ? ` Last time, ${ago(f.ft, nowMs)}: ${fx}.` : '';
  return `${site.name}: the last check, ${ago(f.t, nowMs)}, did not finish: ${WHY[f.st] || 'it stopped'}.${old}`;
}
// For "bills due": a due date and an amount from a website account.
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function dueOf(v, nowMs) {
  let m = /\b([A-Za-z]{3})[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?\b/.exec(v);
  let mo; let d; let y;
  if (m && MON[m[1].toLowerCase()]) { mo = MON[m[1].toLowerCase()]; d = +m[2]; y = m[3] ? +m[3] : 0; } else {
    m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(v);
    if (!m) return '';
    mo = +m[1]; d = +m[2]; y = m[3] ? +(m[3].length === 2 ? '20' + m[3] : m[3]) : 0;
  }
  if (!mo || mo > 12 || !d || d > 31) return '';
  if (!y) { const n = new Date(nowMs); const y0 = n.getUTCFullYear(); y = [y0 - 1, y0, y0 + 1].sort((a, b) => Math.abs(Date.UTC(a, mo - 1, d) - nowMs) - Math.abs(Date.UTC(b, mo - 1, d) - nowMs))[0]; }
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function billsFromSites(v, f, nowMs) {
  const out = [];
  for (const s of v.list) {
    const r = f[s.id];
    if (!r || !Array.isArray(r.facts)) continue;
    const due = r.facts.find((x) => /due date|payment due|due by|due on/i.test(x.l));
    const amt = r.facts.find((x) => /amount due|minimum|payment due|balance due|total due|statement balance|new balance/i.test(x.l) && /\$/.test(x.v));
    const iso = due ? dueOf(due.v, nowMs) : '';
    if (!iso && !amt) continue;
    const c = amt ? Math.round(Number(String(amt.v).replace(/[^0-9.]/g, '')) * 100) || 0 : 0;
    out.push({ co: s.name, a: c, due: iso, d: r.ft || r.t });
  }
  return out;
}

module.exports = { SITES_KEY, FACTS_KEY, MAX_SITES, load, facts, setKeys, addSite, removeSite, setOn, checkPub, cleanUrl, cleanLocked, cleanFacts, verify, runnerRequest, startCheck, siteSay, billsFromSites, dueOf, WHY };
