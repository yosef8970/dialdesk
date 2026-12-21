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

const bankTag = (id) => require('crypto').createHash('sha256').update(String(id)).digest('hex').slice(0, 6);
async function removeBank({ plaid, store, id }) {
  const b = await savedBanks(store);
  const it = b.items.find((x) => x.id === id);
  if (!it) return false;
  if (plaid && it.mode === plaid.mode) await plaid.remove(it.at).catch(() => {});
  b.items = b.items.filter((x) => x.id !== id);
  b.cache = null;
  await putBanks(store, b);
  await money.dropBank(store, bankTag(id)).catch(() => {});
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
  const r = { cash: { avail: 0, cur: 0, n: 0, both: false }, credit: { owed: 0, n: 0 }, net: 0, skipped: 0, other: 0, kinds: {} };
  let ca = 0; let cc = 0; let cr = 0;
  for (const a of Array.isArray(nums) ? nums : []) {
    if (!a || !a.usd) { r.skipped += 1; continue; }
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
  if (r.cash.n && r.credit.n) parts.push(`Net, cash minus credit cards: ${signed(r.net)}.`);
  if (r.skipped) parts.push(`${r.skipped === 1 ? '1 account' : `${r.skipped} accounts`} had no balance from the bank, so ${r.skipped === 1 ? 'it is' : 'they are'} not in these totals.`);
  if (r.other) parts.push(`Loans and investment accounts are not counted.`);
  return parts.join(' ');
}
// One line per account: its type and last 4 digits only.
function breakdownSay(nums) {
  const label = (a) => (a.type === 'credit' ? 'Credit card' : a.type === 'depository' ? (/savings/.test(a.sub) ? 'Savings' : /checking/.test(a.sub) ? 'Checking' : 'Bank account') : a.type === 'loan' ? 'Loan' : 'Account');
  return (Array.isArray(nums) ? nums : []).map((a) => {
    const end = a.m4 ? ` ending in ${a.m4.split('').join(' ')}` : '';
    if (a.type === 'credit' || a.type === 'loan') return a.cur == null ? `${label(a)}${end}: no balance right now.` : `${label(a)}${end}: you owe ${dollars(a.cur)}.`;
    const v = a.av != null ? a.av : a.cur;
    if (v == null) return `${label(a)}${end}: no balance right now.`;
    return `${label(a)}${end}: ${signed(v)}${a.av != null ? ' available' : ''}.`;
  }).join(' ');
}

// Balances and the last charges, from the 15-minute cache or from Plaid.
async function bankSummary({ plaid, store, now = () => Date.now(), log = () => {}, force = false }) {
  const b = await savedBanks(store);
  const items = b.items.filter((x) => plaid && x.mode === plaid.mode);
  if (!items.length) return { linked: false, accounts: [], charges: [] };
  if (!force && b.cache && Array.isArray(b.cache.nums) && now() - b.cache.t < FRESH_MS) return { linked: true, ...b.cache, cached: true };
  const accounts = [];
  const nums = [];
  let charges = [];
  let failed = 0;
  let relogin = 0;
  let txs = null;
  const today = money.todayIso(now());
  for (const it of items) {
    try {
      const acc = await plaid.balances(it.at);
      const acct = {};
      for (const a of acc) { accounts.push(accountSay(a)); const n = accountNums(a); nums.push(n); if (a.account_id) acct[a.account_id] = n; }
      const s = await plaid.sync(it.at, it.cursor).catch(() => null);
      if (s) {
        // The numbers for spending, budget and bills (sealed "banktx").
        if (txs === null) txs = await money.loadTx(store);
        txs = money.mergeTx(txs, s, acct, bankTag(it.id), today);
        it.cursor = s.cursor;
        const keep = (Array.isArray(it.tx) ? it.tx : []).concat(s.added.map((t) => ({ d: t.date, s: chargeSay(t) })));
        it.tx = keep.sort((x, y) => String(y.d).localeCompare(String(x.d))).slice(0, 20);
      }
      charges = charges.concat(Array.isArray(it.tx) ? it.tx : []);
    } catch (e) {
      failed++;
      // The bank wants the owner to sign in again (password changed, etc.).
      if (/^(ITEM_LOGIN_REQUIRED|PENDING_EXPIRATION|PENDING_DISCONNECT)$/.test(String(e.code || ''))) relogin++;
      log('bank-error', { code: e.code || 'error' });
    }
  }
  charges = charges.sort((x, y) => String(y.d).localeCompare(String(x.d))).slice(0, 5).map((x) => x.s);
  const cache = { t: now(), accounts, nums: nums.slice(0, 40), charges, failed, relogin };
  b.items = b.items.map((x) => items.find((y) => y.id === x.id) || x);
  b.cache = failed && !accounts.length ? b.cache : cache;
  // Charges first: if this save fails, the cursor is not moved on, and
  // the same charges come again next time.
  if (txs !== null) {
    try { await money.saveTx(store, txs); } catch { b.items = (await savedBanks(store)).items; }
  }
  await putBanks(store, b);
  log('bank-check', { banks: items.length, failed });
  // No balance came back: an older saved balance is not shown as today's.
  return { linked: true, ...cache };
}

module.exports = { bankTag, plaidMode, makePlaid, fromEnv, savedBanks, addBank, removeBank, bankSummary, accountSay, chargeSay, dollars, accountNums, rollup, rollupSay, breakdownSay, BANKS_KEY, FRESH_MS, MAX_ITEMS, HOSTS };
