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

const HOSTS = { sandbox: 'https://sandbox.plaid.com', production: 'https://production.plaid.com' };
const BANKS_KEY = 'banks';
const FRESH_MS = 15 * 60 * 1000;
const MAX_ITEMS = 10;
// Read-only endpoints only. The client refuses anything else.
const ALLOWED = new Set(['/link/token/create', '/link/token/get', '/item/public_token/exchange', '/accounts/balance/get', '/transactions/sync', '/item/remove', '/sandbox/public_token/create']);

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
    if (!r.ok || j.error_code) throw Object.assign(new Error('plaid error'), { kind: 'plaid', code: String(j.error_code || r.status).replace(/[^A-Z0-9_]/gi, '').slice(0, 40) });
    return j;
  }
  return {
    mode,
    async linkToken(userId) {
      const j = await call('/link/token/create', { client_name: 'Dialdesk', language: 'en', country_codes: ['US'], user: { client_user_id: userId }, products: ['transactions'], hosted_link: {} });
      return { linkToken: j.link_token, url: j.hosted_link_url || '' };
    },
    async linkResult(linkToken) {
      const j = await call('/link/token/get', { link_token: linkToken });
      const out = [];
      for (const ses of Array.isArray(j.link_sessions) ? j.link_sessions : []) {
        const items = (ses && ses.results && ses.results.item_add_results) || [];
        for (const it of items) if (it && it.public_token) out.push({ publicToken: it.public_token, name: (it.institution && it.institution.name) || '' });
        if (!items.length && ses && ses.on_success && ses.on_success.public_token) out.push({ publicToken: ses.on_success.public_token, name: (ses.on_success.metadata && ses.on_success.metadata.institution && ses.on_success.metadata.institution.name) || '' });
      }
      return out;
    },
    async sandboxToken() {
      const j = await call('/sandbox/public_token/create', { institution_id: 'ins_109508', initial_products: ['transactions'] });
      return { publicToken: j.public_token, name: 'First Platypus Bank (test)' };
    },
    async exchange(publicToken) {
      const j = await call('/item/public_token/exchange', { public_token: publicToken });
      return { accessToken: j.access_token, itemId: j.item_id };
    },
    async balances(accessToken) {
      const j = await call('/accounts/balance/get', { access_token: accessToken });
      return Array.isArray(j.accounts) ? j.accounts : [];
    },
    async sync(accessToken, cursor) {
      let added = [];
      let next = cursor || undefined;
      for (let page = 0; page < 3; page++) {
        const j = await call('/transactions/sync', { access_token: accessToken, cursor: next, count: 100 });
        added = added.concat(Array.isArray(j.added) ? j.added : []);
        next = j.next_cursor || next;
        if (!j.has_more) break;
      }
      return { added, cursor: next };
    },
    async remove(accessToken) { await call('/item/remove', { access_token: accessToken }); },
  };
}

function fromEnv(env = {}, fetchImpl) {
  const m = plaidMode(env);
  if (m.mode === 'off') return null;
  return makePlaid({ clientId: env.PLAID_CLIENT_ID, secret: env.PLAID_SECRET, mode: m.mode, fetchImpl });
}

// ---------- saved banks (vault-sealed store key) ----------
async function savedBanks(store) {
  const b = (store && (await store.get(BANKS_KEY).catch(() => null))) || {};
  return { items: Array.isArray(b.items) ? b.items : [], cache: b.cache || null, pending: b.pending || null };
}
async function putBanks(store, b) { await store.set(BANKS_KEY, { items: b.items.slice(0, MAX_ITEMS), cache: b.cache || null, pending: b.pending || null }); }

async function addBank({ plaid, store, publicToken, name, now = () => Date.now() }) {
  const b = await savedBanks(store);
  if (b.items.length >= MAX_ITEMS) throw Object.assign(new Error('too many'), { kind: 'plaid', code: 'MAX_ITEMS' });
  const { accessToken, itemId } = await plaid.exchange(publicToken);
  b.items = b.items.filter((x) => x.id !== itemId).concat([{ id: itemId, at: accessToken, name: String(name || 'Your bank').slice(0, 60), mode: plaid.mode, t: now() }]);
  b.cache = null;
  b.pending = null;
  await putBanks(store, b);
  return b.items.length;
}

async function removeBank({ plaid, store, id }) {
  const b = await savedBanks(store);
  const it = b.items.find((x) => x.id === id);
  if (!it) return false;
  if (plaid && it.mode === plaid.mode) await plaid.remove(it.at).catch(() => {});
  b.items = b.items.filter((x) => x.id !== id);
  b.cache = null;
  await putBanks(store, b);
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
const cleanName = (s) => String(s || '').replace(/[^\p{L}\p{N} .,'&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);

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
function chargeSay(t) {
  const who = cleanName(t.merchant_name || t.name || 'A charge');
  const amt = Number(t.amount) || 0;
  const what = amt >= 0 ? `${who}, ${dollars(amt)}` : `${who}, ${dollars(amt)} back to you`;
  return redact(`${what}${t.pending ? ', pending' : ''}. ${dayOf(t.date)}.`.replace(/\.\s*\.$/, '.'));
}

// Balances and the last charges, from the 15-minute cache or from Plaid.
async function bankSummary({ plaid, store, now = () => Date.now(), log = () => {}, force = false }) {
  const b = await savedBanks(store);
  const items = b.items.filter((x) => plaid && x.mode === plaid.mode);
  if (!items.length) return { linked: false, accounts: [], charges: [] };
  if (!force && b.cache && now() - b.cache.t < FRESH_MS) return { linked: true, ...b.cache, cached: true };
  const accounts = [];
  let charges = [];
  let failed = 0;
  for (const it of items) {
    try {
      const acc = await plaid.balances(it.at);
      for (const a of acc) accounts.push(accountSay(a));
      const s = await plaid.sync(it.at, it.cursor).catch(() => null);
      if (s) {
        it.cursor = s.cursor;
        const keep = (Array.isArray(it.tx) ? it.tx : []).concat(s.added.map((t) => ({ d: t.date, s: chargeSay(t) })));
        it.tx = keep.sort((x, y) => String(y.d).localeCompare(String(x.d))).slice(0, 20);
      }
      charges = charges.concat(Array.isArray(it.tx) ? it.tx : []);
    } catch (e) {
      failed++;
      log('bank-error', { code: e.code || 'error' });
    }
  }
  charges = charges.sort((x, y) => String(y.d).localeCompare(String(x.d))).slice(0, 5).map((x) => x.s);
  const cache = { t: now(), accounts, charges, failed };
  b.items = b.items.map((x) => items.find((y) => y.id === x.id) || x);
  b.cache = failed && !accounts.length ? b.cache : cache;
  await putBanks(store, b);
  log('bank-check', { banks: items.length, failed });
  return { linked: true, ...cache };
}

module.exports = { plaidMode, makePlaid, fromEnv, savedBanks, addBank, removeBank, bankSummary, accountSay, chargeSay, dollars, BANKS_KEY, FRESH_MS, MAX_ITEMS, HOSTS };
