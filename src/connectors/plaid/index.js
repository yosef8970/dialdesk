'use strict';
// Tier 1B: read-only bank balances and recent charges through Plaid.
//
// Stages (docs/ACCOUNTS-ARCHITECTURE.md, Phase 3):
//   off        no Plaid keys in Twilio (the default)
//   sandbox    PLAID_ENV unset or "sandbox": Plaid's fake banks, $0
//   production PLAID_ENV=production AND DIALDESK_PLAID_LIVE_OK=yes, set by
//              the owner after approving Plaid's prices. Without both, off.
//
// Read-only: only Balance and Transactions are used. Nothing here can move
// money (no Auth, Transfer or Payment endpoints). Access tokens are kept
// only in the vault-sealed 'banks' store key, and only when
// DIALDESK_MASTER_KEY is set. Tokens, keys and bank passwords are never
// logged or spoken; accounts are named by their last 4 digits.

const { redact } = require('../redact');
const money = require('./money');
const accounts = require('./accounts');

const HOSTS = { sandbox: 'https://sandbox.plaid.com', production: 'https://production.plaid.com' };
const BANKS_KEY = 'banks';
const FRESH_MS = 15 * 60 * 1000;
const MAX_ITEMS = 10;
// Read-only endpoints only. The client refuses anything else.
const ALLOWED = new Set(['/link/token/create', '/link/token/get', '/item/get', '/institutions/get_by_id', '/item/public_token/exchange', '/accounts/get', '/transactions/sync', '/investments/holdings/get', '/liabilities/get', '/item/remove', '/sandbox/public_token/create']);

function plaidMode(env = {}) {
  if (!env.PLAID_CLIENT_ID || !env.PLAID_SECRET) return { mode: 'off', why: 'no-keys' };
  const want = String(env.PLAID_ENV || 'sandbox').toLowerCase();
  if (want === 'sandbox') return { mode: 'sandbox' };
  if (want === 'production') {
    if (String(env.DIALDESK_PLAID_LIVE_OK || '').toLowerCase() === 'yes') return { mode: 'production' };
    return { mode: 'off', why: 'live-not-approved' };
  }
  return { mode: 'off', why: 'bad-env' };
}

function makePlaid({ clientId, secret, mode, fetchImpl = fetch, timeoutMs = 8000 }) {
  if (!HOSTS[mode]) throw new Error('plaid is off');
  async function call(path, body = {}) {
    if (!ALLOWED.has(path)) throw Object.assign(new Error('not allowed'), { kind: 'plaid', code: 'NOT_ALLOWED' });
    if (path.startsWith('/sandbox/') && mode !== 'sandbox') throw Object.assign(new Error('sandbox only'), { kind: 'plaid', code: 'SANDBOX_ONLY' });
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let r;
    try {
      r = await fetchImpl(HOSTS[mode] + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, secret, ...body }), signal: ctl.signal });
    } catch (e) {
      throw Object.assign(new Error('plaid unreachable'), { kind: 'plaid', code: e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK' });
    } finally { clearTimeout(timer); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error_code) throw Object.assign(new Error('plaid error'), { kind: 'plaid', code: String(j.error_code || r.status).replace(/[^A-Z0-9_]/gi, '').slice(0, 40), plaidMsg: plainMsg(j.display_message || j.error_message), type: String(j.error_type || '').replace(/[^A-Z0-9_]/gi, '').slice(0, 40) });
    return j;
  }
  return {
    mode,
    // With a bank's link: Plaid's "update mode", where the owner signs in to
    // that bank again. It fixes the same link, so it uses no new link.
    // New links also ask once for consent to read investments (Plaid bills
    // a product only when it is used: only when the owner asks for
    // investments). invest: an existing link (update mode) that should now
    // allow investments, like Robinhood linked before.
    // extras (update mode only): the products this bank offers that the
    // owner now allows, like ['liabilities'] for a card issuer. Signing in
    // again (bankfix) sends none: only the bank's link (owner, A6).
    async linkToken(userId, accessToken, { invest = false, extras } = {}) {
      const body = { client_name: 'Dialjet', language: 'en', country_codes: ['US'], user: { client_user_id: userId }, hosted_link: {} };
      // Card statements (liabilities) the same way: asked once, used only
      // when the owner turns them on.
      const add = Array.isArray(extras) ? extras.filter((x) => EXTRAS.includes(x)) : invest ? EXTRAS.slice() : [];
      if (accessToken) { body.access_token = accessToken; if (add.length) body.additional_consented_products = add; } else { body.products = ['transactions']; body.additional_consented_products = ['investments', 'liabilities']; }
      const j = await call('/link/token/create', body);
      return { linkToken: j.link_token, url: j.hosted_link_url || '' };
    },
    // The banks added in this link page, and why any try did not finish
    // (Plaid's error code and the bank's name only; never a password).
    async linkResult(linkToken, withTries = false) {
      const j = await call('/link/token/get', { link_token: linkToken });
      const out = [];
      const tries = [];
      for (const ses of Array.isArray(j.link_sessions) ? j.link_sessions : []) {
        const items = (ses && ses.results && ses.results.item_add_results) || [];
        for (const it of items) if (it && it.public_token) out.push({ publicToken: it.public_token, name: (it.institution && it.institution.name) || '' });
        if (!items.length && ses && ses.on_success && ses.on_success.public_token) out.push({ publicToken: ses.on_success.public_token, name: (ses.on_success.metadata && ses.on_success.metadata.institution && ses.on_success.metadata.institution.name) || '' });
        tries.push(...sessionTries(ses));
      }
      return withTries ? { got: out, tries } : out;
    },
    async sandboxToken() {
      const j = await call('/sandbox/public_token/create', { institution_id: 'ins_109508', initial_products: ['transactions'] });
      return { publicToken: j.public_token, name: 'First Platypus Bank (test)' };
    },
    async exchange(publicToken) {
      const j = await call('/item/public_token/exchange', { public_token: publicToken });
      return { accessToken: j.access_token, itemId: j.item_id };
    },
    // The balances the bank last sent Plaid (/accounts/get: free and fast).
    // Not /accounts/balance/get, which asks the bank live: it can take 10
    // seconds or more per bank, and Plaid bills it as its own product.
    async balances(accessToken) {
      const j = await call('/accounts/get', { access_token: accessToken });
      return Array.isArray(j.accounts) ? j.accounts : [];
    },
    async sync(accessToken, cursor) {
      let added = []; let modified = []; let removed = [];
      let next = cursor || undefined;
      const arr = (v) => (Array.isArray(v) ? v : []);
      for (let page = 0; page < 4; page++) {
        const j = await call('/transactions/sync', { access_token: accessToken, cursor: next, count: 250 });
        added = added.concat(arr(j.added)); modified = modified.concat(arr(j.modified)); removed = removed.concat(arr(j.removed));
        next = j.next_cursor || next;
        if (!j.has_more) break;
      }
      return { added, modified, removed, cursor: next };
    },
    async remove(accessToken) { await call('/item/remove', { access_token: accessToken }); },
    // What an investment account holds (read-only).
    async holdings(accessToken) { return call('/investments/holdings/get', { access_token: accessToken }); },
    async liabilities(accessToken) { return call('/liabilities/get', { access_token: accessToken }); },
    // Which bank a link is for, and what that bank offers through Plaid.
    async itemInstitution(accessToken) { const j = await call('/item/get', { access_token: accessToken }); return String((j.item && j.item.institution_id) || ''); },
    async institutionProducts(institutionId) {
      const j = await call('/institutions/get_by_id', { institution_id: institutionId, country_codes: ['US'] });
      const ins = j.institution || {};
      return { name: String(ins.name || '').slice(0, 60), products: Array.isArray(ins.products) ? ins.products.map(String) : [] };
    },
  };
}

// Extra products a bank link can be asked to allow later (update mode).
const EXTRAS = ['investments', 'liabilities'];
const EXTRA_SAY = { investments: 'investments', liabilities: 'card statements' };
// Plaid's own words for an error, made safe to show: no tokens, no tags.
function plainMsg(m) {
  return String(m || '').replace(/\b(?:access|public|link|processor)-[a-z]+-[0-9a-z-]+/gi, '[token]').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
}
// What the website says when a Plaid step fails (owner, A6): "Plaid did
// not answer" only when Plaid really did not answer.
function errorSay(e) {
  const code = String((e && e.code) || '');
  if (code === 'TIMEOUT' || code === 'NETWORK') return 'Plaid did not answer. Please try again in a minute.';
  if (code === 'MAX_ITEMS') return `You already have ${MAX_ITEMS} banks linked, the most allowed.`;
  const msg = (e && e.plaidMsg) || 'Plaid could not do that.';
  return `Plaid said: ${msg.replace(/[.\s]+$/, '')}. (Plaid code ${code || 'unknown'})`;
}
// The safe facts to log for a Plaid error: its code and Plaid's message.
const errorLog = (e) => ({ code: String((e && e.code) || 'error'), msg: (e && e.plaidMsg) || '' });

// What each linked bank offers through Plaid (/item/get, then
// /institutions/get_by_id), kept 30 days so the page asks Plaid rarely.
const INST_KEY = 'bankinst';
const INST_MS = 30 * 24 * 3600 * 1000;
async function bankProducts({ plaid, store, items, now = () => Date.now(), log = () => {} }) {
  let c = {};
  try { c = (await store.get(INST_KEY)) || {}; } catch { c = {}; }
  if (!c || typeof c !== 'object' || Array.isArray(c)) c = {};
  const out = {};
  let changed = false;
  for (const it of items || []) {
    const hit = c[it.id];
    if (hit && Array.isArray(hit.p) && now() - Number(hit.t || 0) < INST_MS) { out[it.id] = hit.p; continue; }
    try {
      const inst = await plaid.itemInstitution(it.at);
      const info = inst ? await plaid.institutionProducts(inst) : { products: [] };
      c[it.id] = { i: inst.slice(0, 40), p: info.products.filter((x) => EXTRAS.includes(x) || x === 'transactions'), t: now() };
      out[it.id] = c[it.id].p;
      changed = true;
    } catch (e) { log('bank-error', { ...errorLog(e), at: 'institution' }); }
  }
  for (const id of Object.keys(c)) if (!(items || []).some((x) => x.id === id)) { delete c[id]; changed = true; }
  if (changed) await store.set(INST_KEY, c).catch(() => {});
  return out;
}
// The extras a bank offers (null when not known yet).
const extrasFor = (products) => (Array.isArray(products) ? EXTRAS.filter((x) => products.includes(x)) : null);
const extrasSay = (list) => list.map((x) => EXTRA_SAY[x] || x).join(' and ');

// Update mode with extras; when Plaid refuses the extras (INVALID_FIELD or
// INVALID_PRODUCT), once more with none, and say which extra this bank does
// not offer.
async function updateLink({ plaid, userId, item, extras = [], log = () => {} }) {
  try {
    return { ...(await plaid.linkToken(userId, item.at, { extras })), dropped: [] };
  } catch (e) {
    if (!extras.length || !['INVALID_FIELD', 'INVALID_PRODUCT', 'PRODUCTS_NOT_SUPPORTED', 'INVALID_PRODUCTS'].includes(e.code)) throw e;
    log('bank-error', { ...errorLog(e), at: 'update-extras', retry: 1 });
    return { ...(await plaid.linkToken(userId, item.at, { extras: [] })), dropped: extras.slice() };
  }
}

// One link page can hold several tries (one per bank). For each try that
// did not add a bank: the bank's name and Plaid's error code, or "exit"
// when the window was closed before the end.
const CODE = (c) => String(c || '').replace(/[^A-Z0-9_]/gi, '').toUpperCase().slice(0, 40);
const INST = (x) => String(x || '').replace(/[^\p{L}\p{N} .,'&()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
function sessionTries(ses) {
  if (!ses || typeof ses !== 'object') return [];
  const added = ((ses.results && ses.results.item_add_results) || []).filter((x) => x && x.public_token);
  const ex = ses.exit || ses.on_exit || null;
  const out = [];
  const evs = Array.isArray(ses.events) ? ses.events : [];
  const errs = evs.filter((e) => e && /ERROR/i.test(String(e.event_name || '')));
  for (const e of errs) {
    const m = e.event_metadata || e.metadata || {};
    out.push({ name: INST(m.institution_name), code: CODE(m.error_code) || 'ERROR', t: String(e.timestamp || ses.started_at || '') });
  }
  if (ex && !added.length) {
    const er = ex.error || null;
    const md = ex.metadata || {};
    const name = INST((md.institution && md.institution.name) || '');
    const code = er ? CODE(er.error_code) || 'ERROR' : 'EXIT';
    if (!out.some((o) => o.code === code && (!name || o.name === name))) out.push({ name, code, t: String(ses.finished_at || ses.started_at || '') });
  }
  for (const it of added) out.push({ name: INST(it.institution && it.institution.name), code: 'OK', t: String(ses.finished_at || '') });
  return out;
}
// What each code means, in plain words, for the Accounts page.
const TRY_SAY = {
  OK: 'Linked.',
  EXIT: 'The Plaid window was closed before the bank was linked.',
  INVALID_CREDENTIALS: 'The bank said the user name or password was wrong. Try again with the sign-in you use on the bank\'s own website.',
  INVALID_MFA: 'The bank\'s security code was not accepted. Try again and use a new code.',
  ITEM_LOCKED: 'The bank locked the online account after too many tries. Unlock it on the bank\'s website, then try again.',
  USER_SETUP_REQUIRED: 'The bank wants you to finish something on its own website first (like new terms). Sign in there once, then try again.',
  INSTITUTION_DOWN: 'The bank was not answering Plaid. Please try again later.',
  INSTITUTION_NOT_RESPONDING: 'The bank was not answering Plaid. Please try again later.',
  INSTITUTION_NOT_AVAILABLE: 'The bank was not answering Plaid. Please try again later.',
  INSTITUTION_NOT_SUPPORTED: 'Plaid does not support this bank for balances and charges.',
  INSTITUTION_NO_LONGER_SUPPORTED: 'Plaid does not support this bank any more.',
  PRODUCTS_NOT_SUPPORTED: 'This bank does not give Plaid charges and balances for this account.',
  NO_ACCOUNTS: 'Plaid found no account it can read at this bank.',
  INSTITUTION_REGISTRATION_REQUIRED: 'This bank needs extra approval in your Plaid account before it can be linked. Ask Claude to look at it with you.',
  ADDITION_LIMIT: 'Your Plaid plan has no more bank links left.',
  MAX_ITEMS: 'Dialjet already has 10 banks, the most it keeps. Unlink one first.',
  RATE_LIMIT_EXCEEDED: 'Too many tries in a short time. Wait an hour, then try again.',
};
const trySay = (code) => TRY_SAY[code] || `Plaid stopped with the message "${code.toLowerCase().replace(/_/g, ' ')}". Ask Claude what it means.`;

function fromEnv(env = {}, fetchImpl) {
  const m = plaidMode(env);
  if (m.mode === 'off') return null;
  return makePlaid({ clientId: env.PLAID_CLIENT_ID, secret: env.PLAID_SECRET, mode: m.mode, fetchImpl });
}

// ---------- saved banks (vault-sealed store key) ----------
async function savedBanks(store, nowMs = Date.now()) {
  const b = (store && (await store.get(BANKS_KEY).catch(() => null))) || {};
  // pend: every link page opened in the last 6 hours (a newer one never
  // drops an older one that still has a bank in it). tries: the last link
  // tries and what happened, for the Accounts page.
  const pend = (Array.isArray(b.pend) ? b.pend : []).concat(b.pending && b.pending.lt ? [b.pending] : []).filter((x) => x && x.lt && nowMs - Number(x.t || 0) < PEND_MS);
  return { items: Array.isArray(b.items) ? b.items : [], cache: b.cache || null, pending: pend.length ? pend[pend.length - 1] : null, pend: dedupe(pend), tries: Array.isArray(b.tries) ? b.tries.slice(0, 12) : [] };
}
const PEND_MS = 6 * 3600 * 1000;
const dedupe = (l) => { const seen = new Set(); return l.filter((x) => (seen.has(x.lt) ? false : seen.add(x.lt))).slice(-6); };
// One store key holds about 16 KB, and sealing makes it about a third
// bigger. With several banks the saved numbers and charges did not fit
// (December 21: 5 banks, "Check balances now" failed), so the record is
// trimmed until it does. Only spoken copies are trimmed: tokens never.
const BANKS_BYTES = 10000;
function fitBanks(rec, max = BANKS_BYTES) {
  const size = () => JSON.stringify(rec).length;
  const cut = (it, k, n) => { if (it.last && Array.isArray(it.last[k])) it.last[k] = it.last[k].slice(0, n); };
  rec.items = rec.items.map((it) => ({ ...it, tx: Array.isArray(it.tx) ? it.tx.slice(0, 5) : it.tx, last: it.last ? { ...it.last } : it.last }));
  const steps = [
    () => { rec.tries = rec.tries.slice(0, 6); rec.pend = rec.pend.slice(-3); },
    () => rec.items.forEach((it) => { cut(it, 'nums', 10); cut(it, 'acc', 10); }),
    () => { if (rec.cache && Array.isArray(rec.cache.nums)) rec.cache = { ...rec.cache, nums: rec.cache.nums.slice(0, 30) }; },
    () => rec.items.forEach((it) => { it.tx = Array.isArray(it.tx) ? it.tx.slice(0, 2) : it.tx; }),
    () => rec.items.forEach((it) => { cut(it, 'nums', 6); cut(it, 'acc', 6); }),
    () => { if (rec.cache) rec.cache = { ...rec.cache, accounts: (rec.cache.accounts || []).slice(0, 15), nums: (rec.cache.nums || []).slice(0, 20) }; },
    () => rec.items.forEach((it) => { if (it.last) delete it.last.acc; it.tx = []; }),
    () => { rec.tries = rec.tries.slice(0, 2); if (rec.cache) rec.cache = { ...rec.cache, accounts: (rec.cache.accounts || []).slice(0, 8), charges: [] }; },
    () => rec.items.forEach((it) => { if (it.last) it.last = { t: it.last.t, nums: (it.last.nums || []).slice(0, 3) }; }),
    () => { rec.tries = []; rec.items.forEach((it) => { delete it.last; delete it.tx; }); if (rec.cache) rec.cache = { ...rec.cache, accounts: (rec.cache.accounts || []).slice(0, 4), nums: (rec.cache.nums || []).slice(0, 12), stale: [] }; },
  ];
  for (const step of steps) { if (size() <= max) break; step(); }
  return rec;
}
async function putBanks(store, b) { await store.set(BANKS_KEY, fitBanks({ items: b.items.slice(0, MAX_ITEMS), cache: b.cache || null, pend: dedupe(Array.isArray(b.pend) ? b.pend : []), tries: (b.tries || []).slice(0, 12) })); }

async function addBank({ plaid, store, publicToken, name, now = () => Date.now() }) {
  const b = await savedBanks(store, now());
  if (b.items.length >= MAX_ITEMS) throw Object.assign(new Error('too many'), { kind: 'plaid', code: 'MAX_ITEMS' });
  const { accessToken, itemId } = await plaid.exchange(publicToken);
  b.items = b.items.filter((x) => x.id !== itemId).concat([{ id: itemId, at: accessToken, name: String(name || 'Your bank').slice(0, 60), mode: plaid.mode, t: now() }]);
  b.cache = null;
  await putBanks(store, b);
  return b.items.length;
}

// Every open link page: adds each bank Plaid finished (one at a time, so
// one bad bank never stops the others), and keeps what happened to each
// try. Public tokens from Plaid last only 30 minutes, so this runs when
// the owner clicks "I finished linking" and each time the Accounts page
// opens. A link page is dropped once it is 6 hours old.
async function finishLinks({ plaid, store, now = () => Date.now(), log = () => {} }) {
  const b = await savedBanks(store, now());
  const added = []; const failed = [];
  let tries = [];
  let open = 0;
  for (const p of b.pend) {
    if (p.mode && p.mode !== plaid.mode) continue;
    let r;
    try { r = await plaid.linkResult(p.lt, true); } catch (e) { log('bank-error', { code: e.code || 'error', at: 'link-get' }); open += 1; continue; }
    tries = tries.concat(r.tries);
    const done = new Set(Array.isArray(p.done) ? p.done : []);
    if (p.fix) {
      // Signed in again: the same link works again; nothing to exchange.
      if (r.got.length && !done.has('fixed')) {
        const nb = await savedBanks(store, now());
        const it = nb.items.find((x) => x.id === p.fix);
        if (it) { delete it.need; nb.cache = null; await putBanks(store, nb); added.push(`${it.name || 'Your bank'} (signed in again)`); }
        done.add('fixed');
      }
      p.done = [...done];
      open += 1;
      continue;
    }
    for (const g of r.got) {
      const tag = bankTag(g.publicToken);
      if (done.has(tag)) continue;
      try {
        await addBank({ plaid, store, publicToken: g.publicToken, name: g.name, now });
        added.push(g.name || 'Your bank');
      } catch (e) {
        failed.push({ name: g.name || 'A bank', code: e.code === 'MAX_ITEMS' ? 'MAX_ITEMS' : CODE(e.code) || 'ERROR' });
        log('bank-error', { code: e.code || 'error', at: 'exchange' });
      }
      done.add(tag);
    }
    p.done = [...done].slice(-20);
    open += 1;
  }
  const fresh = await savedBanks(store, now());
  fresh.pend = b.pend;
  // The newest tries first; a try is kept once (same bank, same code, same time).
  const key = (x) => `${x.name}|${x.code}|${x.t}`;
  const all = tries.concat(failed.map((f) => ({ ...f, t: new Date(now()).toISOString() }))).concat(fresh.tries);
  const seen = new Set();
  fresh.tries = all.filter((x) => (seen.has(key(x)) ? false : seen.add(key(x)))).sort((x, y) => String(y.t).localeCompare(String(x.t))).slice(0, 12);
  await putBanks(store, fresh);
  return { added, failed, open, tries: fresh.tries };
}

const bankTag = (id) => require('crypto').createHash('sha256').update(String(id)).digest('hex').slice(0, 6);
async function removeBank({ plaid, store, id, now = () => Date.now() }) {
  const b = await savedBanks(store, now());
  const it = b.items.find((x) => x.id === id);
  if (!it) return false;
  if (plaid && it.mode === plaid.mode) await plaid.remove(it.at).catch(() => {});
  b.items = b.items.filter((x) => x.id !== id);
  b.cache = null;
  await putBanks(store, b);
  await money.dropBank(store, bankTag(id)).catch(() => {});
  // Its investments go too (kept 15 minutes at most anyway).
  if (store.del) await store.del('bankinv').catch(() => {}); else await store.set('bankinv', { t: 0, accts: [], need: [] }).catch(() => {});
  if (store.del) await store.del('bankliab').catch(() => {}); else await store.set('bankliab', { t: 0, cards: [], need: [] }).catch(() => {});
  return true;
}

// ---------- spoken sentences ----------
const spell4 = (m) => String(m || '').replace(/\D/g, '').slice(-4).split('').join(' ');
function dollars(n) {
  const v = Math.round(Math.abs(Number(n) || 0) * 100);
  const d = Math.floor(v / 100).toLocaleString('en-US');
  const c = v % 100;
  return `${d} dollar${d === '1' ? '' : 's'}${c ? ` and ${c} cent${c === 1 ? '' : 's'}` : ''}`;
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dayOf(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
// Names in normal capitals: "PAYROLL ACME" -> "Payroll Acme"; short
// initials stay (CVS, ATM, TD).
const KEEP_CAPS = /^(CVS|ATM|TD|PNC|UPS|USPS|ACH|IRS|NJ|NY|USA|BP|HP|TJ|BJ|AT&T|PSE&G|JCP&L|LLC|CO)$/;
const capsWord = (w) => (KEEP_CAPS.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase());
const cleanName = (s) => {
  const t = String(s || '').replace(/[^\p{L}\p{N} .,'&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
  return t === t.toUpperCase() && /[A-Z]{4,}/.test(t) ? t.split(' ').map(capsWord).join(' ') : t;
};

function accountSay(a) {
  const name = cleanName(a.name || a.official_name || 'Account');
  const end = a.mask ? ` ending in ${spell4(a.mask)}` : '';
  const bal = a.balances || {};
  if (a.type === 'credit' || a.type === 'loan') {
    const owed = bal.current;
    return redact(`${name}${end}: you owe ${dollars(owed)}.`);
  }
  const v = bal.available != null ? bal.available : bal.current;
  if (v == null) return redact(`${name}${end}: the balance is not available right now.`);
  return redact(`${name}${end}: ${Number(v) < 0 ? 'minus ' : ''}${dollars(v)}${bal.available != null ? ' available' : ''}.`);
}
// Plaid: a positive amount left the account (a charge); a negative one
// came in (a deposit, like a paycheck, or a refund).
function chargeSay(t) {
  const who = cleanName(t.merchant_name || t.name || '');
  const amt = Number(t.amount) || 0;
  const refund = /\brefund|return/i.test(String(t.name || ''));
  const what = amt >= 0 ? `${who || 'A charge'}, ${dollars(amt)}` : `a ${refund ? 'refund' : 'deposit'} of ${dollars(amt)}${who ? ' from ' + who : ''}`;
  const out = `${what}${t.pending ? ', pending' : ''}. ${dayOf(t.date)}.`.replace(/\.\s*\.$/, '.');
  return redact(out.charAt(0).toUpperCase() + out.slice(1));
}

// Numbers only, for the totals: no names, no account numbers, just the
// type and the last 4 digits. Kept in the encrypted "banks" record.
function accountNums(a) {
  const bal = a.balances || {};
  const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  return {
    type: String(a.type || '').toLowerCase().slice(0, 20),
    sub: String(a.subtype || '').toLowerCase().slice(0, 30),
    m4: String(a.mask || '').replace(/\D/g, '').slice(-4),
    av: num(bal.available),
    cur: num(bal.current),
    usd: !bal.iso_currency_code || bal.iso_currency_code === 'USD' ? 1 : 0,
  };
}

const cents = (v) => Math.round(v * 100);
// Totals over every linked account (any number of banks).
//  cash: checking, savings and other bank (depository) accounts. "avail"
//        uses each account's available balance (current when there is
//        none); "cur" uses current (available when there is none).
//  credit: what is owed on all credit cards together (current balance).
//  net: cash (available) minus credit cards. Loans and investments are
//       left out, and said so; so is any account with no balance.
function rollup(nums) {
  const r = { cash: { avail: 0, cur: 0, n: 0, both: false }, credit: { owed: 0, n: 0 }, cd: { c: 0, n: 0, banks: [] }, inv: { c: 0, n: 0, banks: [] }, net: 0, skipped: 0, other: 0, loans: 0, kinds: {} };
  let ca = 0; let cc = 0; let cr = 0;
  for (const a of Array.isArray(nums) ? nums : []) {
    if (!a || !a.usd) { r.skipped += 1; continue; }
    // Certificates of deposit and investments have their own totals: they
    // are not cash you can spend today.
    const k = accounts.kindOf(a);
    if (k === 'cd' || k === 'inv') {
      const v = accounts.amountOf(a);
      if (v == null) { r.skipped += 1; continue; }
      r[k].c += cents(v); r[k].n += 1;
      const bk = String(a.bk || '').trim();
      if (bk && !r[k].banks.includes(bk)) r[k].banks.push(bk);
      continue;
    }
    if (a.type === 'loan') { r.loans += 1; continue; }
    if (a.type === 'depository') {
      if (a.av == null && a.cur == null) { r.skipped += 1; continue; }
      ca += cents(a.av != null ? a.av : a.cur);
      cc += cents(a.cur != null ? a.cur : a.av);
      if (a.av != null && a.cur != null && cents(a.av) !== cents(a.cur)) r.cash.both = true;
      r.cash.n += 1;
      const k = /savings/.test(a.sub) ? 'savings' : /checking/.test(a.sub) ? 'checking' : 'other bank';
      r.kinds[k] = (r.kinds[k] || 0) + 1;
    } else if (a.type === 'credit') {
      if (a.cur == null) { r.skipped += 1; continue; }
      cr += cents(a.cur);
      r.credit.n += 1;
    } else r.other += 1;
  }
  r.cash.avail = ca / 100; r.cash.cur = cc / 100; r.credit.owed = cr / 100; r.net = (ca - cr) / 100;
  r.worth = (ca + r.cd.c + r.inv.c - cr) / 100;
  return r;
}
const signed = (v) => `${Number(v) < 0 ? 'minus ' : ''}${dollars(v)}`;
function rollupSay(r) {
  const parts = [];
  if (r.cash.n) {
    // Name checking and savings only when there is more than one account.
    const k = r.cash.n > 1 ? ['checking', 'savings'].filter((w) => r.kinds[w]).map((w) => `, ${r.kinds[w]} ${w}`).join('') : '';
    parts.push(`Total cash in ${r.cash.n} bank account${r.cash.n === 1 ? '' : 's'}${k}: ${signed(r.cash.avail)}${r.cash.both ? ` available, ${signed(r.cash.cur)} current` : ''}.`);
  } else parts.push('No checking or savings account is linked.');
  if (r.credit.n) {
    const o = r.credit.owed;
    parts.push(o < 0 ? `On your ${r.credit.n === 1 ? 'credit card' : `${r.credit.n} credit cards combined`}, you have a credit of ${dollars(o)}.` : `You owe ${dollars(o)} on your ${r.credit.n === 1 ? 'credit card' : `${r.credit.n} credit cards combined`}.`);
  } else parts.push('No credit card is linked.');
  const at = (o) => (o.banks.length === 1 ? `, ${o.n === 1 ? '' : o.n === 2 ? 'both ' : 'all '}at ${o.banks[0]}` : o.banks.length ? `, at ${o.banks.slice(0, -1).join(', ')} and ${o.banks[o.banks.length - 1]}` : '');
  if (r.cd.n) parts.push(`Certificates of deposit: ${signed(r.cd.c / 100)} in ${r.cd.n === 1 ? '1 certificate of deposit' : `${r.cd.n} certificates of deposit`}${at(r.cd)}.`);
  if (r.inv.n) parts.push(`Investments: worth ${signed(r.inv.c / 100)} in ${r.inv.n === 1 ? '1 investment account' : `${r.inv.n} investment accounts`}${at(r.inv)}. For what they hold and how much they went up or down today, press 1, then 7.`);
  if (r.cash.n && r.credit.n) parts.push(`Net, cash minus credit cards: ${signed(r.net)}.`);
  if (r.cd.n || r.inv.n) parts.push(`Everything together${r.credit.n ? ', minus credit cards' : ''}: ${signed(r.worth)}.`);
  if (r.skipped) parts.push(`${r.skipped === 1 ? '1 account' : `${r.skipped} accounts`} had no balance from the bank, so ${r.skipped === 1 ? 'it is' : 'they are'} not in these totals.`);
  if (r.loans || r.other) parts.push(`Loans are not counted.`);
  return parts.join(' ');
}
// Every account, grouped by kind (checking, savings, certificates of
// deposit, investments, credit cards), each named with its bank.
function breakdownSay(nums) { return accounts.eachSay(nums); }

// Balances and the last charges, from the 15-minute cache or from Plaid.
// Every bank is asked at the same time, with one time limit for all
// (the phone has only a few seconds). A bank that does not answer in
// time keeps its last numbers, said with the time they are from, and is
// named, so one slow bank never hides the others.
const BANK_WAIT_MS = 5500;
const late = (ms) => new Promise((res) => setTimeout(() => res({ late: true }), ms));
// Bank problems only the owner can fix, by signing in to that bank again in
// Plaid (update mode). Dialjet never signs in for them: it never has the
// bank password or codes.
const NEEDS_OWNER = /^(ITEM_LOGIN_REQUIRED|PENDING_EXPIRATION|PENDING_DISCONNECT|ITEM_LOCKED|INVALID_CREDENTIALS|INVALID_MFA|INSUFFICIENT_CREDENTIALS|USER_SETUP_REQUIRED|ACCESS_NOT_GRANTED|NO_ACCOUNTS|USER_PERMISSION_REVOKED|INVALID_UPDATED_USERNAME|MFA_NOT_SUPPORTED)$/;
// The same account seen twice (a bank linked twice) is counted once.
// Only accounts with their last 4 digits: two accounts without them are
// never taken for one.
const accKey = (n) => (n.m4 ? `${String(n.bk || '').toLowerCase()}|${n.type || ''}|${n.sub || ''}|${n.m4}` : `u${Math.random()}`);
async function bankSummary({ plaid, store, now = () => Date.now(), log = () => {}, force = false, waitMs = BANK_WAIT_MS }) {
  const b = await savedBanks(store, now());
  const items = b.items.filter((x) => plaid && x.mode === plaid.mode);
  if (!items.length) return { linked: false, accounts: [], charges: [] };
  if (!force && b.cache && Array.isArray(b.cache.nums) && now() - b.cache.t < FRESH_MS) return { linked: true, ...b.cache, cached: true };
  const start = now();
  const left = () => Math.max(300, waitMs - (now() - start));
  const work = items.map(async (it) => {
    const bal = await Promise.race([plaid.balances(it.at).then((acc) => ({ acc }), (e) => ({ err: e })), late(left())]);
    if (bal.late || bal.err) return { it, bal };
    // Charges too, in the time that is left; balances alone are fine.
    // Once (December 21): charges are fetched again from the start, so the
    // older ones get the finer categories (groceries, hardware...) too.
    const fresh2 = it.kv !== 2;
    const s = await Promise.race([plaid.sync(it.at, fresh2 ? undefined : it.cursor).catch(() => null), late(left())]);
    if (s && !s.late) it.kv = 2;
    return { it, bal, sync: s && !s.late ? s : null };
  });
  const got = await Promise.all(work);
  const accounts = []; const nums = []; const slow = []; const stale = [];
  let charges = []; let failed = 0; let relogin = 0; let txs = null; const relog = [];
  const today = money.todayIso(now());
  const seenAcc = new Set(); const twice = [];
  const addAccs = (n1, a1, name) => {
    let dup = false;
    n1.forEach((n, i) => { const k = accKey(n); if (seenAcc.has(k) && !String(k).startsWith('u0.')) { dup = true; return; } seenAcc.add(k); nums.push(n); if (a1[i]) accounts.push(a1[i]); });
    if (dup && !twice.includes(name)) twice.push(name);
  };
  for (const { it, bal, sync } of got) {
    const name = String(it.name || 'Your bank').slice(0, 60);
    if (bal.acc) {
      const acct = {};
      const n1 = []; const a1 = [];
      for (const a of bal.acc) { a1.push(accountSay(a)); const n = { ...accountNums(a), bk: name.slice(0, 30) }; n1.push(n); if (a.account_id) acct[a.account_id] = n; }
      it.last = { t: now(), nums: n1.slice(0, 20), acc: a1.slice(0, 20) };
      delete it.need;
      addAccs(n1, a1, name);
      if (sync) {
        if (txs === null) txs = await money.loadTx(store);
        txs = money.mergeTx(txs, sync, acct, bankTag(it.id), today);
        it.cursor = sync.cursor;
        const keep = (Array.isArray(it.tx) ? it.tx : []).concat(sync.added.map((t) => ({ d: t.date, s: chargeSay(t) })));
        it.tx = keep.sort((x, y) => String(y.d).localeCompare(String(x.d))).slice(0, 20);
      }
    } else {
      failed++;
      const code = bal.late ? 'SLOW' : String((bal.err && bal.err.code) || 'error');
      // The bank wants the owner to sign in again (password changed, etc.).
      if (NEEDS_OWNER.test(code)) { relogin++; it.need = 'login'; relog.push(name); } else slow.push(name);
      log('bank-error', { code });
      // Its last good numbers, marked with their time.
      if (it.last && Array.isArray(it.last.nums)) { addAccs(it.last.nums.map((n) => ({ ...n, old: it.last.t })), it.last.acc || [], name); stale.push({ name, t: it.last.t }); }
    }
    charges = charges.concat(Array.isArray(it.tx) ? it.tx : []);
  }
  charges = charges.sort((x, y) => String(y.d).localeCompare(String(x.d))).slice(0, 5).map((x) => x.s);
  const cache = { t: now(), at: now(), accounts, nums: nums.slice(0, 60), charges, failed, relogin, relog, twice, slow, stale, banks: items.length };
  // Saved again just before writing: a link added meanwhile is kept.
  const fresh = await savedBanks(store, now());
  fresh.items = fresh.items.map((x) => items.find((y) => y.id === x.id) || x);
  // A full answer is kept 15 minutes; one with a slow bank only 2, so
  // the next question tries that bank again.
  fresh.cache = failed && !accounts.length ? fresh.cache : { ...cache, t: failed ? now() - FRESH_MS + 2 * 60 * 1000 : now() };
  // Charges first: if this save fails, the cursor is not moved on, and
  // the same charges come again next time.
  if (txs !== null) {
    try { await money.saveTx(store, txs); } catch { fresh.items = (await savedBanks(store, now())).items; }
  }
  await putBanks(store, fresh);
  log('bank-check', { banks: items.length, failed });
  return { linked: true, ...cache };
}
// "Chase did not answer, so its numbers are from 2:15 PM."
function slowSay(r, timeSay = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })) {
  const slow = Array.isArray(r && r.slow) ? r.slow : [];
  const relog = Array.isArray(r && r.relog) ? r.relog : [];
  const need = relog.map((n) => `${n} needs you to sign in again: on your website's Money section, on Banks and budget, click Sign in again next to ${n}.`).join(' ');
  if (!slow.length) return need;
  const stale = Array.isArray(r.stale) ? r.stale : [];
  return slow.map((n) => {
    const s = stale.find((x) => x.name === n);
    return s ? `${n} did not answer right now, so its numbers are from ${timeSay(s.t)}.` : `${n} did not answer right now, so it is not in these numbers.`;
  }).join(' ') + (need ? ` ${need}` : '');
}
// For the website's Home page: what needs the owner, in one line each.
function needsSay(b) {
  const out = [];
  for (const it of (b && Array.isArray(b.items) ? b.items : [])) if (it.need === 'login') out.push(`${it.name || 'A bank'} needs you to sign in again.`);
  const twice = b && b.cache && Array.isArray(b.cache.twice) ? b.cache.twice : [];
  for (const n of twice) out.push(`${n} is linked twice. Dialjet counts it once; you can Unlink the extra one.`);
  return out;
}
// One bank at a time: each bank's accounts and its total.
function byBankSay(nums) {
  const banks = [...new Set((Array.isArray(nums) ? nums : []).filter(Boolean).map((a) => String(a.bk || '').trim() || 'Your bank'))];
  if (!banks.length) return 'No account is linked.';
  return banks.map((b) => accounts.bankSay(nums, b)).join(' ');
}

module.exports = { EXTRAS, EXTRA_SAY, plainMsg, errorSay, errorLog, bankProducts, extrasFor, extrasSay, updateLink, INST_KEY, NEEDS_OWNER, needsSay, fitBanks, BANKS_BYTES, bankTag, plaidMode, makePlaid, fromEnv, savedBanks, addBank, removeBank, bankSummary, finishLinks, sessionTries, trySay, TRY_SAY, slowSay, byBankSay, BANK_WAIT_MS, accountSay, chargeSay, dollars, accountNums, rollup, rollupSay, breakdownSay, BANKS_KEY, FRESH_MS, MAX_ITEMS, HOSTS };
