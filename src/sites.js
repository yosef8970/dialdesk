'use strict';
// Login helper (Tier 2): a hidden browser that signs in to the owner's
// accounts on websites (a utility, a phone company, a store, or a bank, as
// the owner chose) and reads a few facts: the amount due, the due date, the
// balance. It runs as a GitHub Action in the owner's PRIVATE repository
// (runner/login-runner.js), never in Twilio.
//
// Passwords: typed once on the website, then locked in the owner's own
// browser with the helper's public key, before the form is sent. Dialjet
// (Twilio) keeps only the locked copy and cannot open it. Only the helper
// can, with its private key, which the owner saved as a GitHub secret
// (DIALDESK_LOGIN_KEY) and which Dialjet never had. The locked copy also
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
// After one of these, the daily check leaves the site alone until the owner
// saves it again on the website: banks lock an account after a few wrong
// passwords, and a site that asks for a code would text one every morning.
const PAUSE = /^(code|robot|approve|card|wrong|blocked|keybad)$/;
// A stop the owner has to handle on the website itself: a code, a robot
// check, an approval on the phone or a card number. Counted in a row.
const ASKED = /^(code|robot|approve|card)$/;
const STREAK_MAX = 3;
const streakStopped = (r) => Boolean(r && Number(r.n || 0) >= STREAK_MAX);
const paused = (r) => Boolean(r && PAUSE.test(String(r.st || '')));
// A wrong password is never tried again, not even when asked for.
const wrongPw = (r) => Boolean(r && r.st === 'wrong');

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
const cleanName = (s) => niceName(String(s || '').replace(/[^\p{L}\p{N} .,'&()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40));
// "pseg" becomes "Pseg", "con edison" "Con Edison"; a name typed with
// capitals ("PSE&G", "eBay") stays as typed.
function niceName(s) {
  const t = String(s || '');
  return t === t.toLowerCase() ? t.replace(/(^|[\s(&-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : t;
}
// Big stores (owner, A7): they almost always block automatic sign-ins from
// servers and have no bill; their orders come from email (Email, packages).
// Only the store's own shop (www. or bare): a store card's bill site, like
// rcam.target.com, is a real bill and gets no warning.
const BIG_STORES = [['Amazon', 'amazon.com'], ['Walmart', 'walmart.com'], ['Target', 'target.com'], ['Best Buy', 'bestbuy.com'], ['eBay', 'ebay.com'], ['Costco', 'costco.com'], ['Home Depot', 'homedepot.com'], ["Lowe's", 'lowes.com'], ["Kohl's", 'kohls.com'], ["Macy's", 'macys.com'], ['Wayfair', 'wayfair.com'], ['Etsy', 'etsy.com'], ['Temu', 'temu.com'], ['Shein', 'shein.com'], ['Chewy', 'chewy.com'], ["Sam's Club", 'samsclub.com'], ['Newegg', 'newegg.com'], ['Staples', 'staples.com']];
function bigStore(url, name) {
  let h = '';
  try { h = new URL(String(url || '')).hostname.toLowerCase(); } catch { h = ''; }
  const n = String(name || '').toLowerCase().replace(/[^a-z]/g, '');
  for (const [label, d] of BIG_STORES) {
    if (h && (h === d || h === 'www.' + d || h === 'smile.' + d)) return label;
    if (n && n === label.toLowerCase().replace(/[^a-z]/g, '')) return label;
  }
  return '';
}
const bigStoreSay = (label) => `${label} almost always blocks automatic sign-ins from servers like the helper's, and it has no bill to read. Your ${label} orders come from your email instead: on your website, Email, then packages. To add it anyway, check "Add it anyway" and click Lock and save again.`;

async function addSite(store, { name, url, read, ct, id: again, anyway = false }) {
  const v = await load(store);
  if (!v.pub) return { ok: false, why: 'no-key' };
  // A big store: warned first, added only when the owner says so.
  const big = !again && !anyway ? bigStore(url, name) : '';
  if (big) return { ok: false, why: 'big', store: big };
  const old = again ? v.list.findIndex((x) => x.id === String(again)) : -1;
  if (again && old < 0) return { ok: false, why: 'gone' };
  if (old < 0 && v.list.length >= MAX_SITES) return { ok: false, why: 'full' };
  const u = cleanUrl(url); const r = read ? cleanUrl(read) : '';
  const locked = cleanLocked(ct); const n = cleanName(name);
  if (!n) return { ok: false, why: 'name' };
  if (!u) return { ok: false, why: 'url' };
  if (read && !r) return { ok: false, why: 'read' };
  if (!locked) return { ok: false, why: 'locked' };
  if (old >= 0) {
    // Saved again (a new password, or the same one after a code or robot
    // check): the pause ends, and the last facts are kept for reference.
    const id = v.list[old].id;
    v.list[old] = { id, name: n, url: u, read: r, ct: locked, t: Date.now() };
    await save(store, v);
    const f = await facts(store);
    if (f[id]) { f[id] = { t: 0, st: 'saved', facts: f[id].facts || [], ft: f[id].ft || 0 }; await store.set(FACTS_KEY, f); }
    return { ok: true, id };
  }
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
const ST = /^(ok|code|robot|approve|card|wrong|nologin|failed|blocked|keybad)$/;
// Facts as they come back: short labels and values, no long numbers.
function cleanFacts(raw) {
  let a = [];
  try { a = JSON.parse(raw || '[]'); } catch { a = []; }
  return (Array.isArray(a) ? a : []).slice(0, 10).map((x) => ({
    l: String((x && x.l) || '').replace(/[^A-Za-z ]/g, '').trim().slice(0, 30),
    v: String((x && x.v) || '').replace(/\d[\d\s-]{6,}\d/g, (m) => (/^\d{4}-\d{2}-\d{2}$/.test(m) ? m : '')).replace(/[^\w $.,/:-]/g, '').trim().slice(0, 40),
  })).filter((x) => x.l && x.v && /\d/.test(x.v));
}
// Safe buttons as they come back (offers and call-backs only), and the
// one the helper clicked, if any.
const SAFE_ACT = /^\s*(activate(?: offer| now)?|add (?:offer|to card)|save (?:offer|to card)|enroll(?: now)?|request (?:a )?call(?: ?back)?|call me(?: back)?|schedule (?:a )?call(?: ?back)?|get a call ?back)\s*$/i;
const NEVER_ACT = /\b(pay|transfer|send|withdraw|zelle|wire|buy|order|purchase|checkout|delete|close account|cancel)\b/i;
const safeAct = (l) => SAFE_ACT.test(String(l || '')) && !NEVER_ACT.test(String(l || ''));
// Card offers (owner, Dec 24, A3): only for banks whose terms allow a tool
// to add them. None of the 15 checked does (Chase, Amex, Citi, Truist and
// TD forbid it; the rest restrict it or could not be confirmed), so offer
// buttons on a bank or card site are never clicked. Call-back buttons stay.
const OFFER_ACT = /^\s*(activate(?: offer| now)?|add (?:offer|to card)|save (?:offer|to card)|enroll(?: now)?)\s*$/i;
const BANK_HOST = /(^|\.)(chase|americanexpress|amex|bankofamerica|bofa|citi|citibank|citicards|capitalone|wellsfargo|usbank|discover|discovercard|barclays|barclaycardus|barclaycard|pnc|truist|td|tdbank|synchrony|mysynchrony|navyfederal|usaa|ally|schwab|fidelity|santander|citizensbank|keybank|mtb|huntington|regions|fifththird|53|bmo|bmoharris|key|sofi|marcus|goldmansachs|applecard|robinhood|penfed|firsttechfed|valley|tdameritrade|hsbc|us\.hsbc)\.(com|net|org)$/i;
const BANK_WORD = /\b(bank|banking|card|cards|credit union|federal credit|amex|american express|chase|citi|capital one|wells fargo|discover|barclays|synchrony|navy federal|usaa|truist|pnc)\b/i;
function bankSite(site) {
  if (!site) return false;
  let host = '';
  try { host = new URL(String(site.url || '')).hostname.replace(/^www\./, ''); } catch { host = ''; }
  return BANK_HOST.test(host) || BANK_WORD.test(String(site.name || ''));
}
const offerAct = (l) => OFFER_ACT.test(String(l || ''));
const BANK_OFFERS_SAY = "Your bank doesn't allow Dialjet to add offers. You can add them in the bank's app.";
function cleanActs(raw) {
  let a = null;
  try { a = JSON.parse(raw || 'null'); } catch { a = null; }
  if (!a || typeof a !== 'object') return null;
  const list = (Array.isArray(a.a) ? a.a : []).slice(0, 8).map((x) => ({
    l: String((x && x.l) || '').replace(/[^A-Za-z ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40),
    c: String((x && x.c) || '').replace(/\d[\d\s-]{6,}\d/g, '').replace(/[^\w $%.,&'/:-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80),
  })).filter((x) => safeAct(x.l));
  const done = safeAct(a.done) ? String(a.done).slice(0, 40) : '';
  return { list, done };
}
const CLICK_KEY = (id) => 'siteclick:' + id;
// The owner chose a button by phone: the next check of that site clicks it.
async function chooseClick(store, id, act) {
  if (!act || !safeAct(act.l)) return false;
  if (offerAct(act.l)) { const v = await load(store); if (bankSite(v.list.find((x) => x.id === id))) return false; }
  await store.set(CLICK_KEY(id), { l: act.l, c: act.c || '' }, 6 * 3600);
  return true;
}
async function runnerRequest(params, { store, log = () => {}, now = Date.now }) {
  const v = await load(store);
  const p = String(params.p || ''); const jid = String(params.jid || '');
  if (!/^(all|test|[0-9a-f]{12})$/.test(jid)) return { status: 404, body: '{}' };
  // Helpers from before safe clicks sign without the acts part.
  const hasActs = params.acts !== undefined && params.acts !== null;
  const body = p === 'siteres' ? `${params.id || ''}|${params.st || ''}|${params.facts || ''}${hasActs ? `|${params.acts}` : ''}` : '';
  if (!verify(v.pub, p, jid, params.t, body, params.sig)) { log('sites', { step: 'bad-signature' }); return { status: 404, body: '{}' }; }
  if (p === 'sitejob') {
    if (!v.keyOk) { v.keyOk = now(); await save(store, v); log('sites', { step: 'key-ok' }); }
    if (jid === 'test' || !v.on) return { status: 200, body: JSON.stringify({ sites: [] }) };
    let ids;
    const f = await facts(store);
    if (jid === 'all') {
      ids = v.list.filter((x) => !paused(f[x.id]) && (!f[x.id] || now() - f[x.id].t > FRESH_MS)).map((x) => x.id);
    } else {
      const job = await store.get('sitejob:' + jid).catch(() => null);
      ids = (job && Array.isArray(job.ids) ? job.ids : []).filter((id) => !wrongPw(f[id]));
    }
    const sites = [];
    for (const x of v.list.filter((y) => ids.includes(y.id))) {
      const click = await store.get(CLICK_KEY(x.id)).catch(() => null);
      sites.push({ id: x.id, url: x.url, read: x.read, ct: x.ct, ...(click && safeAct(click.l) ? { click } : {}) });
    }
    log('sites', { step: 'job', n: sites.length });
    return { status: 200, body: JSON.stringify({ sites }) };
  }
  if (p === 'siteres') {
    const id = String(params.id || '');
    if (!v.list.some((x) => x.id === id) || !ST.test(String(params.st || ''))) return { status: 404, body: '{}' };
    const f = await facts(store);
    const st = String(params.st);
    const old = f[id] || {};
    const acts = st === 'ok' && hasActs ? cleanActs(params.acts) : null;
    // n: robot checks or code requests in a row; after 3 the page says once
    // that daily checks stopped (owner, A7).
    const n = ASKED.test(st) ? Math.min(99, Number(old.n || 0) + 1) : 0;
    f[id] = { t: now(), st, facts: st === 'ok' ? cleanFacts(params.facts) : old.facts || [], ft: st === 'ok' ? now() : old.ft || 0, acts: acts ? acts.list : old.acts || [], ...(n ? { n } : {}) };
    // The chosen click: done, or still waiting (said on the phone).
    const want = await store.get(CLICK_KEY(id)).catch(() => null);
    if (want) {
      f[id].clicked = acts && acts.done && acts.done.toLowerCase() === String(want.l).toLowerCase() ? { l: want.l, c: want.c, ok: 1 } : { l: want.l, c: want.c, ok: 0 };
      await store.del(CLICK_KEY(id)).catch(() => {});
    } else delete f[id].clicked;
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
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dialjet', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { jid, site: base } }),
  });
  return { ok: Boolean(res && (res.status === 204 || res.ok)), status: res ? res.status : 0, jid };
}

// ---------- spoken ----------
// What stopped it, in the owner's words (A7). The helper stops at each of
// these: it never types a code or card number and never approves anything.
const WHY = {
  code: 'the website asked for a code sent to your phone. Dialjet never types codes; check that one yourself',
  robot: 'the website showed a robot check. Dialjet never gets past one; check that one yourself',
  approve: 'the website asked to approve on your phone. Dialjet never approves a sign-in; check that one yourself',
  card: 'the website asked for a card number. Dialjet never types card numbers; check that one yourself',
  wrong: 'the website did not accept the user name or password. Change them on your website, under Money, Bills on websites',
  nologin: 'it could not find where to sign in',
  failed: 'the website did not load',
  blocked: 'that page asked for something Dialjet never does, so it stopped',
  keybad: 'the helper\'s key does not match. Set up the login helper again under Money, Bills on websites',
};
const PAUSED_SAY = 'Daily checks of this one are paused until you update it on your website';
function ago(t, nowMs) {
  const m = Math.round((nowMs - t) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} days ago`;
}
// A dollar value as read on a page: "$1,234.56", "-$25.00", "142.37 USD".
// Signed cents (a credit is below 0), or null when it is not money.
function centsOf(v) {
  const s = String(v || '');
  const m = /(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?/.exec(s);
  if (!m) return null;
  if (!/\$|usd|dollar/i.test(s) && !m[2]) return null;
  const c = Number(m[1].replace(/,/g, '')) * 100 + Number(m[2] || 0);
  return /^\s*-|\bcr\b|credit/i.test(s) ? -c : c;
}
// One fact, said the way bank balances are: "a credit of 25 dollars",
// "nothing due", "Tuesday, January 5".
function factSay(x, nowMs) {
  const money = require('./connectors/plaid/money');
  const label = String(x.l || '').charAt(0) + String(x.l || '').slice(1).toLowerCase();
  const c = centsOf(x.v);
  if (c != null) {
    if (c === 0) return /due/i.test(label) ? 'Nothing is due' : `${label}: nothing due`;
    return `${label}: ${c < 0 ? `a credit of ${money.dollars(c)}` : money.dollars(c)}`;
  }
  const iso = dueOf(x.v, nowMs);
  if (iso) return `${label}: ${money.daySay(iso, money.todayIso(nowMs))}`;
  return `${label}: ${x.v}`;
}
// Past due first: it matters most.
const pastFirst = (facts) => (facts || []).slice().sort((a, b) => (/past due/i.test(b.l) ? 1 : 0) - (/past due/i.test(a.l) ? 1 : 0));
function siteSay(site0, f, nowMs) {
  const site = { ...site0, name: niceName(site0.name) };
  if (!f) return `${site.name}: not checked yet.`;
  if (f.st === 'saved') return `${site.name}: saved again, not checked yet.`;
  const fx = pastFirst(f.facts).map((x) => factSay(x, nowMs)).join('. ');
  const ck = f.clicked ? (f.clicked.ok ? ` Done: ${f.clicked.l}${f.clicked.c ? `, ${f.clicked.c}` : ''}.` : ` ${f.clicked.l} was not on the page this time, so nothing was clicked.`) : '';
  const na = Array.isArray(f.acts) ? f.acts.length : 0;
  const acts = na ? ` ${na === 1 ? 'One offer or call-back button' : `${na} offers or call-back buttons`} on the page.` : '';
  if (f.st === 'ok') return `${site.name}, checked ${ago(f.t, nowMs)}.${ck} ${fx ? `${fx}.` : 'No amount or date was found on the page.'}${acts}`;
  const old = fx ? ` Last time, ${ago(f.ft, nowMs)}: ${fx}.` : '';
  const why = streakStopped(f) ? `${f.n} checks in a row hit a robot check or a code request, so Dialjet stopped checking it every day. The last one: ${WHY[f.st] || 'it stopped'}` : WHY[f.st] || 'it stopped';
  return `${site.name}: the last check, ${ago(f.t, nowMs)}, did not finish: ${why}.${paused(f) ? ` ${PAUSED_SAY}.` : ''}${old}`;
}
// For "bills due": a due date and an amount from a website account.
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function dueOf(v, nowMs) {
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(v);
  let mo; let d; let y;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else if ((m = /\b([A-Za-z]{3})[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?\b/.exec(v)) && MON[m[1].toLowerCase()]) { mo = MON[m[1].toLowerCase()]; d = +m[2]; y = m[3] ? +m[3] : 0; } else {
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
    // The due date is a fact whose value is a date ("Minimum Payment Due
    // $35.00" is an amount, not a date).
    const due = r.facts.find((x) => /due date|payment due|due by|due on|pay by/i.test(x.l) && centsOf(x.v) == null && dueOf(x.v, nowMs));
    // The amount: the bill's own labels first; a plain balance only when
    // there is nothing better (never the available balance or credit).
    const isAmt = (re) => r.facts.find((x) => re.test(x.l) && !/available/i.test(x.l) && centsOf(x.v) != null);
    const amt = [/total amount due/i, /amount due/i, /minimum payment/i, /payment due/i, /balance due/i, /statement balance/i, /new balance/i, /total due/i, /past due/i, /^(current |account )?balance$/i].reduce((got, re) => got || isAmt(re), null);
    const iso = due ? dueOf(due.v, nowMs) : '';
    if (!iso && !amt) continue;
    const c = amt ? centsOf(amt.v) : 0;
    // Paid ($0.00) or a credit on the account: no bill to warn about.
    if (amt && c <= 0) continue;
    out.push({ co: s.name, a: c, due: iso, d: r.ft || r.t });
  }
  return out;
}

module.exports = { bankSite, offerAct, BANK_OFFERS_SAY, niceName, bigStore, bigStoreSay, BIG_STORES, ASKED, STREAK_MAX, streakStopped, safeAct, cleanActs, chooseClick, CLICK_KEY, PAUSE, paused, wrongPw, centsOf, factSay, SITES_KEY, FACTS_KEY, MAX_SITES, load, facts, setKeys, addSite, removeSite, setOn, checkPub, cleanUrl, cleanLocked, cleanFacts, verify, runnerRequest, startCheck, siteSay, billsFromSites, dueOf, WHY };
