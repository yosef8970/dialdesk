'use strict';
// Money answers for the phone, from the bank's own numbers (Plaid,
// read-only): spending this month, by kind and by store, credit cards,
// savings, a monthly budget, warnings, and bills that are due.
//
// Nothing here can move money. Charges are kept as numbers only: the date,
// the amount, a short kind, the store's name and the last 4 digits of the
// account. No account numbers, no tokens. They are saved in the sealed
// "banktx" store key (encrypted with DIALDESK_MASTER_KEY), packed small.

const crypto = require('crypto');
const zlib = require('zlib');

const TX_KEY = 'banktx';
const SET_KEY = 'moneyset';
const KEEP_DAYS = 100;
const MAX_TX = 600;
// Warnings, until the owner changes them by phone: a checking account
// under 100 dollars, any charge of 500 dollars or more. 0 turns one off.
const DEFAULTS = { budget: 0, low: 10000, big: 50000 };

// ---------- kinds of spending (categories) ----------
// Short codes, saved with each charge. The one-letter codes are from before
// December 21 and stay readable; newer charges get the finer codes, taken
// from Plaid's detailed personal finance category.
const CATS = [
  // [code, name said on the phone, group, words people say]
  ['g', 'groceries', 'need', 'grocery groceries supermarket food shopping'],
  ['r', 'restaurants and takeout', 'want', 'restaurant restaurants takeout take out eating out dining fast food pizza'],
  ['cf', 'coffee and snacks', 'want', 'coffee cafe snacks bakery'],
  ['hw', 'hardware and home repair', 'need', 'hardware home depot lowes tools home improvement repair repairs'],
  ['fu', 'furniture and home things', 'want', 'furniture home goods housewares'],
  ['c', 'clothing and shoes', 'need', 'clothing clothes shoes'],
  ['s', 'stores and online shopping', 'want', 'shopping amazon online stores department store target walmart'],
  ['el', 'electronics', 'want', 'electronics computer phone store'],
  ['ph', 'pharmacy', 'need', 'pharmacy drugstore cvs walgreens medicine'],
  ['m', 'doctors and medical', 'need', 'doctor doctors medical dentist health hospital'],
  ['hs', 'rent and mortgage', 'need', 'rent mortgage housing'],
  ['ut', 'gas, electric and water', 'need', 'utilities electric electricity water gas and electric pseg'],
  ['tl', 'phone, internet and cable', 'need', 'phone internet cable wifi cell'],
  ['f', 'gas for the car', 'need', 'gas gasoline fuel gas station'],
  ['t', 'taxis, buses, tolls and parking', 'need', 'transportation taxi taxis uber bus train tolls parking transit'],
  ['au', 'car repair and car costs', 'need', 'car repair mechanic auto car service'],
  ['in', 'insurance', 'need', 'insurance'],
  ['ed', 'tuition and education', 'need', 'tuition school yeshiva education'],
  ['cc', 'childcare', 'need', 'childcare babysitter daycare'],
  ['d', 'charity', 'give', 'charity tzedakah donations donation shul'],
  ['tx', 'taxes and government', 'need', 'taxes tax government dmv'],
  ['p', 'personal care', 'want', 'personal care haircut barber gym laundry dry cleaning'],
  ['e', 'entertainment', 'want', 'entertainment fun movies music games'],
  ['a', 'travel', 'want', 'travel trips flights hotel hotels'],
  ['gf', 'gifts', 'want', 'gifts gift presents'],
  ['pt', 'pets', 'want', 'pets pet vet'],
  ['sv', 'other services', 'need', 'services lawyer accountant shipping postage storage'],
  ['cp', 'car payments', 'debt', 'car payment car loan'],
  ['l', 'loan payments', 'debt', 'loan loans student loan'],
  ['b', 'bank fees', 'want', 'bank fees fees'],
  ['o', 'other', 'want', 'other'],
];
const KIND_NAME = Object.fromEntries(CATS.map(([k, n]) => [k, n]));
// Older codes, still on charges saved before December 21.
Object.assign(KIND_NAME, { u: 'rent and utilities', v: 'services and insurance', h: 'home' });
const CAT_GROUP = Object.fromEntries(CATS.map(([k, , gr]) => [k, gr]));
Object.assign(CAT_GROUP, { u: 'need', v: 'need', h: 'need' });

// Stores whose kind is plain from the name (Plaid sometimes says "shopping").
const BY_NAME = [
  [/home ?depot|lowe'?s|ace hardware|true value|harbor freight|menards|sherwin|benjamin moore/i, 'hw'],
  [/\b(cvs|walgreens|rite ?aid|duane reade)\b/i, 'ph'],
];
// x: money moved between your own accounts and credit card payments.
// i: income (pay, benefits, interest). Neither is spending (a card
// payment would count the same charge twice).
function kindOf(t) {
  const pfc = t.personal_finance_category || {};
  const p = String(pfc.primary || '').toUpperCase();
  const d = String(pfc.detailed || '').toUpperCase();
  const nm = String(t.merchant_name || t.name || '');
  if (p) {
    if (p === 'INCOME') return 'i';
    if (p === 'TRANSFER_IN' || p === 'TRANSFER_OUT') return 'x';
    if (p === 'LOAN_PAYMENTS' || p === 'LOAN_DISBURSEMENTS') {
      if (/CREDIT_CARD/.test(d) || p === 'LOAN_DISBURSEMENTS') return 'x';
      if (/MORTGAGE/.test(d)) return 'hs';
      if (/CAR_PAYMENT/.test(d)) return 'cp';
      return 'l';
    }
    for (const [re, k] of BY_NAME) if (k && re.test(nm)) return k;
    if (p === 'FOOD_AND_DRINK') return /GROCER/.test(d) ? 'g' : /COFFEE|VENDING/.test(d) ? 'cf' : 'r';
    if (p === 'TRANSPORTATION') return /_GAS$/.test(d) ? 'f' : 't';
    if (p === 'HOME_IMPROVEMENT') return /FURNITURE/.test(d) ? 'fu' : 'hw';
    if (p === 'GENERAL_MERCHANDISE') {
      if (/CLOTHING/.test(d)) return 'c';
      if (/ELECTRONICS/.test(d)) return 'el';
      if (/PET_SUPPLIES/.test(d)) return 'pt';
      if (/GIFTS/.test(d)) return 'gf';
      if (/PHARMAC/.test(d)) return 'ph';
      return 's';
    }
    if (p === 'MEDICAL') return /PHARMAC/.test(d) ? 'ph' : /VETERINARY/.test(d) ? 'pt' : 'm';
    if (p === 'RENT_AND_UTILITIES') return /_RENT$/.test(d) ? 'hs' : /TELEPHONE|INTERNET|CABLE/.test(d) ? 'tl' : 'ut';
    if (p === 'GENERAL_SERVICES') return /AUTOMOTIVE/.test(d) ? 'au' : /INSURANCE/.test(d) ? 'in' : /EDUCATION/.test(d) ? 'ed' : /CHILDCARE/.test(d) ? 'cc' : 'sv';
    if (p === 'GOVERNMENT_AND_NON_PROFIT') return /DONATION/.test(d) ? 'd' : 'tx';
    const map = { PERSONAL_CARE: 'p', ENTERTAINMENT: 'e', TRAVEL: 'a', BANK_FEES: 'b' };
    return map[p] || 'o';
  }
  // Older category lists ("Food and Drink", "Supermarkets and Groceries").
  const c = (Array.isArray(t.category) ? t.category : []).join(' ').toLowerCase();
  if (/\bpayroll\b|\binterest earned\b/.test(c)) return 'i';
  if (/\btransfer\b|\bdeposit\b|credit card|\bpayment\b/.test(c)) return 'x';
  for (const [re, k] of BY_NAME) if (k && re.test(nm)) return k;
  if (/supermarkets|groceries/.test(c)) return 'g';
  if (/coffee/.test(c)) return 'cf';
  if (/food and drink|restaurants/.test(c)) return 'r';
  if (/gas stations/.test(c)) return 'f';
  if (/hardware|home improvement/.test(c)) return 'hw';
  if (/furniture/.test(c)) return 'fu';
  if (/clothing/.test(c)) return 'c';
  if (/pharmac/.test(c)) return 'ph';
  if (/travel|airlines|lodging/.test(c)) return 'a';
  if (/\bshops\b/.test(c)) return 's';
  if (/telecommunication|cable|internet/.test(c)) return 'tl';
  if (/utilities/.test(c)) return 'ut';
  if (/\brent\b/.test(c)) return 'hs';
  if (/healthcare/.test(c)) return 'm';
  if (/insurance/.test(c)) return 'in';
  if (/charit|religious/.test(c)) return 'd';
  if (/\bservice\b/.test(c)) return 'sv';
  if (/recreation|entertainment/.test(c)) return 'e';
  if (/bank fees/.test(c)) return 'b';
  return 'o';
}

// ---------- names ----------
const KEEP_CAPS = /^(CVS|ATM|TD|PNC|UPS|USPS|BP|HP|TJ|BJ|BJS|AT&T|PSE&G|JCP&L|NJ|NY|USA|KFC|IKEA|H&M|GNC|DMV|EZ|LLC)$/;
function storeName(s) {
  let t = String(s || '').replace(/[^\p{L}\p{N} .'&-]/gu, ' ').replace(/\s+/g, ' ').trim();
  // Card-processor noise: "SQ *", "TST*", store numbers, "#1234".
  t = t.replace(/^(sq|tst|sp|pp|paypal|py)\s*\*?\s+/i, '').replace(/\s#?\d{3,}\b.*$/, '').replace(/\b(inc|llc|corp|co)\.?$/i, '').trim();
  if (t === t.toUpperCase() && /[A-Z]{3,}/.test(t)) t = t.split(' ').map((w) => (KEEP_CAPS.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
  return t.slice(0, 28);
}
// For matching what was said: "shop rite" = "ShopRite" = "SHOPRITE #123".
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^the/, '');

// ---------- saved charges ----------
const hash = (s, n = 8) => crypto.createHash('sha256').update(String(s)).digest('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, n);
// One charge: [date, cents (+ out, - in), kind, store, last 4, flags, id, bank].
// flags: "c" on a credit card, "p" pending.
function compact(t, acct = {}, bank = '') {
  const a = acct[t.account_id] || {};
  const cents = Math.round((Number(t.amount) || 0) * 100);
  const flags = (a.type === 'credit' ? 'c' : '') + (t.pending ? 'p' : '');
  return [String(t.date || '').slice(0, 10), cents, kindOf(t), storeName(t.merchant_name || t.name || ''), String(a.m4 || ''), flags, hash(t.transaction_id || `${t.date}${t.amount}${t.name}`), bank];
}
const D = 0; const AMT = 1; const KIND = 2; const NAME = 3; const M4 = 4; const FL = 5; const ID = 6; const BANK = 7;

function pack(list) { return { z: zlib.deflateRawSync(Buffer.from(JSON.stringify(list))).toString('base64') }; }
function unpack(v) {
  if (!v || typeof v.z !== 'string') return [];
  try { const l = JSON.parse(zlib.inflateRawSync(Buffer.from(v.z, 'base64')).toString('utf8')); return Array.isArray(l) ? l.filter((x) => Array.isArray(x) && x.length >= 7) : []; } catch { return []; }
}
async function loadTx(store) { return unpack(store ? await store.get(TX_KEY).catch(() => null) : null); }

// Adds new charges, updates changed ones, drops removed ones (a pending
// charge is removed when the bank posts it), keeps about 100 days.
function mergeTx(list, { added = [], modified = [], removed = [] }, acct, bank, todayIso) {
  const byId = new Map(list.map((x) => [x[ID], x]));
  for (const r of removed) byId.delete(hash(r && r.transaction_id ? r.transaction_id : r));
  for (const t of added.concat(modified)) { const c = compact(t, acct, bank); if (c[D]) byId.set(c[ID], c); }
  const oldest = addDays(todayIso, -KEEP_DAYS);
  return [...byId.values()].filter((x) => x[D] >= oldest).sort((a, b) => (a[D] < b[D] ? 1 : a[D] > b[D] ? -1 : 0)).slice(0, MAX_TX);
}
// One store key holds about 16 KB and sealing adds about a third, so the
// packed charges stay under TX_BYTES: the oldest are dropped first (the
// list is newest first).
const TX_BYTES = 9000;
function fitTx(list, max = TX_BYTES) {
  let l = Array.isArray(list) ? list : [];
  let p = pack(l);
  while (p.z.length > max && l.length) { l = l.slice(0, Math.floor(l.length * 0.85)); p = pack(l); }
  return p;
}
async function saveTx(store, list) { if (store) await store.set(TX_KEY, fitTx(list)); }
async function dropBank(store, bank) {
  const l = await loadTx(store);
  if (l.length) await saveTx(store, l.filter((x) => x[BANK] !== bank));
}

// ---------- dates (the owner's time zone) ----------
function todayIso(nowMs, tz = 'America/New_York') {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs));
  return p.slice(0, 10);
}
function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function daySay(iso, today) {
  if (today) {
    const n = daysBetween(today, iso);
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n === -1) return 'yesterday';
  }
  const d = new Date(`${iso}T12:00:00Z`);
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
const monthOf = (iso) => iso.slice(0, 7);
function prevMonth(iso) { const d = new Date(`${iso.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); }
const monthName = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];

// ---------- money words ----------
function dollars(cents) {
  const v = Math.abs(Math.round(Number(cents) || 0));
  const d = Math.floor(v / 100).toLocaleString('en-US');
  const c = v % 100;
  return `${d} dollar${d === '1' ? '' : 's'}${c ? ` and ${c} cent${c === 1 ? '' : 's'}` : ''}`;
}
// Round dollars for totals: "about 1,240 dollars" reads faster.
const roundDollars = (cents) => { const d = Math.round(Math.abs(cents) / 100).toLocaleString('en-US'); return `${d} dollar${d === '1' ? '' : 's'}`; };
const spell4 = (m) => String(m || '').split('').join(' ');
const list = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

// ---------- spending ----------
const isSpend = (x) => x[KIND] !== 'x' && x[KIND] !== 'i';
function monthTx(txs, ym) { return txs.filter((x) => monthOf(x[D]) === ym && isSpend(x)); }
function totals(txs) {
  let all = 0; const by = {};
  for (const x of txs) { all += x[AMT]; by[x[KIND]] = (by[x[KIND]] || 0) + x[AMT]; }
  return { all, by };
}
function kindsSay(by, max = 4) {
  const top = Object.entries(by).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const shown = top.slice(0, max).map(([k, v]) => `${KIND_NAME[k] || 'other'}, ${roundDollars(v)}`);
  return { text: shown.join('. '), more: top.length > max };
}
function spendSay(txs, nowMs, { all = false, month = '' } = {}) {
  const today = todayIso(nowMs);
  const ym = month || monthOf(today);
  const mine = monthTx(txs, ym);
  const thisMonth = ym === monthOf(today);
  if (!txs.length) return 'Your bank has not sent any charges yet. Banks can take a few hours after linking. Please check again later.';
  const when = thisMonth ? `So far this month, ${MONTHS[Number(ym.slice(5, 7)) - 1]} 1 to ${Number(today.slice(8, 10))}` : `In ${monthName(ym)}`;
  if (!mine.length) return `${when}, there is no spending on your linked accounts.`;
  const t = totals(mine);
  const k = kindsSay(t.by, all ? 20 : 4);
  let out = `${when}, you spent ${roundDollars(t.all)} in all${t.all < 0 ? ', after refunds' : ''}. ${all ? 'By kind' : 'Most of it on'}: ${k.text}.`;
  if (thisMonth) {
    const last = monthTx(txs, prevMonth(today));
    const oldest = txs.length ? txs[txs.length - 1][D] : today;
    // Last month is compared only when the saved charges cover all of it.
    if (last.length && oldest <= `${prevMonth(today)}-03`) {
      const day = Number(today.slice(8, 10));
      const sameDays = totals(last.filter((x) => Number(x[D].slice(8, 10)) <= day)).all;
      out += ` By this day last month, you had spent ${roundDollars(sameDays)}; all of ${monthName(prevMonth(today))} was ${roundDollars(totals(last).all)}.`;
    }
  }
  return out;
}
// "How much did I spend at ShopRite": this month and last month.
function storeSay(txs, said, nowMs) {
  const want = squash(said);
  if (want.length < 3) return { found: false, text: 'I did not catch the store name.' };
  const today = todayIso(nowMs);
  const hits = txs.filter((x) => isSpend(x) && (squash(x[NAME]).includes(want) || (squash(x[NAME]).length >= 4 && want.includes(squash(x[NAME])))));
  if (!hits.length) return { found: false, text: `I found no charges at ${said} in the last 3 months.` };
  // The name as the store writes it ("ShopRite"), when one charge has it.
  const name = (hits.find((x) => /[a-z][A-Z]/.test(x[NAME])) || hits[0])[NAME] || said;
  const ym = monthOf(today); const pm = prevMonth(today);
  const now = hits.filter((x) => monthOf(x[D]) === ym); const prev = hits.filter((x) => monthOf(x[D]) === pm);
  const parts = [];
  parts.push(now.length ? `This month at ${name}, you spent ${dollars(totals(now).all)}${now.length === 1 ? `, ${daySay(now[0][D], today)}` : `, in ${now.length} charges. The last one was ${dollars(now[0][AMT])}, ${daySay(now[0][D], today)}`}.` : `Nothing at ${name} so far this month.`);
  if (prev.length) parts.push(`In ${monthName(pm)}: ${dollars(totals(prev).all)}.`);
  const older = hits.filter((x) => monthOf(x[D]) < pm);
  if (!now.length && !prev.length && older.length) parts.push(`The last charge there was ${dollars(older[0][AMT])}, on ${daySay(older[0][D])}.`);
  return { found: true, text: parts.join(' ') };
}

// ---------- accounts ----------
// Certificates of deposit are their own kind (accounts.js), not savings.
const isSavings = (a) => a.type === 'depository' && !/^cd$|certificate/.test(a.sub) && /savings|money market|cash management/.test(a.sub);
const isChecking = (a) => a.type === 'depository' && !/^cd$|certificate/.test(a.sub) && !isSavings(a);
const bal = (a) => (a.av != null ? a.av : a.cur);
const cents = (v) => Math.round(Number(v) * 100);
const CARD_TAIL = ' The minimum payment and due date are on each card\'s statement; bills found in your email are under bills due.';
function cardsSay(nums) {
  const cards = (nums || []).filter((a) => a.type === 'credit' && a.usd);
  if (!cards.length) return 'No credit card is linked. To add one, link the bank that gives the card on your website, under Money, Banks and budget.';
  const owed = cards.reduce((s, a) => s + (a.cur != null ? cents(a.cur) : 0), 0);
  const each = cards.map((a) => {
    const end = a.m4 ? ` ending in ${spell4(a.m4)}` : '';
    if (a.cur == null) return `Card${end}: no balance from the bank right now.`;
    const left = a.av != null ? `, ${dollars(cents(a.av))} of credit left` : '';
    return cents(a.cur) < 0 ? `Card${end}: a credit of ${dollars(cents(a.cur))}${left}.` : `Card${end}: you owe ${dollars(cents(a.cur))}${left}.`;
  });
  if (cards.length === 1) return each[0].replace(/^Card( ending in [\d ]+)?: you owe/, (m, e) => `You owe`).replace(/^You owe (.*?)(,|\.)/, (m, amt, p) => `You owe ${amt} on your credit card${cards[0].m4 ? ` ending in ${spell4(cards[0].m4)}` : ''}${p}`) + CARD_TAIL;
  return `You owe ${dollars(owed)} on your ${cards.length} credit cards together. ${each.join(' ')}${CARD_TAIL}`;
}
function savingsSay(nums) {
  const sav = (nums || []).filter((a) => isSavings(a) && a.usd && bal(a) != null);
  const chk = (nums || []).filter((a) => isChecking(a) && a.usd && bal(a) != null);
  const sum = (l) => l.reduce((s, a) => s + cents(bal(a)), 0);
  const each = (l, w) => l.map((a) => `${w}${a.m4 ? ` ending in ${spell4(a.m4)}` : ''}: ${cents(bal(a)) < 0 ? 'minus ' : ''}${dollars(cents(bal(a)))}.`).join(' ');
  const parts = [];
  if (sav.length) parts.push(sav.length === 1 ? `Your savings account has ${dollars(sum(sav))}.` : `Your ${sav.length} savings accounts together have ${dollars(sum(sav))}. ${each(sav, 'Savings')}`);
  else parts.push('No savings account is linked.');
  if (chk.length) parts.push(chk.length === 1 ? `Your checking account has ${dollars(sum(chk))}.` : `Your ${chk.length} checking accounts together have ${dollars(sum(chk))}.`);
  if (sav.length && chk.length) parts.push(`Savings and checking together: ${sum(sav) + sum(chk) < 0 ? 'minus ' : ''}${dollars(sum(sav) + sum(chk))}.`);
  return parts.join(' ');
}

// ---------- settings ----------
async function settings(store) {
  const v = (store && await store.get(SET_KEY).catch(() => null)) || {};
  const n = (x, d) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? Math.round(Number(x)) : d);
  return { budget: n(v.budget, DEFAULTS.budget), low: n(v.low, DEFAULTS.low), big: n(v.big, DEFAULTS.big), liab: v.liab === true };
}
// On or off: liab, Plaid's card statements with real banks.
async function setFlag(store, which, on) {
  if (!['liab'].includes(which)) throw new Error('unknown setting');
  const s = await settings(store);
  s[which] = !!on;
  await store.set(SET_KEY, s);
  return s;
}
const SET_MAX = 100000000; // a million dollars, in cents
async function setOne(store, which, dollarsWhole) {
  if (!['budget', 'low', 'big'].includes(which)) throw new Error('unknown setting');
  const c = Math.round(Number(dollarsWhole) * 100);
  if (!Number.isFinite(c) || c < 0 || c > SET_MAX) throw Object.assign(new Error('bad amount'), { kind: 'bad-amount' });
  const s = await settings(store);
  s[which] = c;
  await store.set(SET_KEY, s);
  return s;
}

function budgetSay(set, txs, nowMs) {
  const today = todayIso(nowMs);
  const spent = totals(monthTx(txs, monthOf(today))).all;
  const left = (() => { const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.getUTCDate() - Number(today.slice(8, 10)) + 1; })();
  const warn = `Warnings: ${set.low ? `a checking account under ${roundDollars(set.low)}` : 'low balance is off'}; ${set.big ? `any charge of ${roundDollars(set.big)} or more` : 'big charges are off'}.`;
  if (!set.budget) return `You have not set a monthly budget. So far this month you spent ${roundDollars(spent)}. ${warn}`;
  const rest = set.budget - spent;
  const pct = Math.round((spent / set.budget) * 100);
  const head = rest >= 0
    ? `Your monthly budget is ${roundDollars(set.budget)}. You spent ${roundDollars(spent)}, that is ${pct} percent, so ${roundDollars(rest)} is left for the next ${left} day${left === 1 ? '' : 's'}, about ${roundDollars(rest / left)} a day.`
    : `Your monthly budget is ${roundDollars(set.budget)}. You spent ${roundDollars(spent)}, which is ${roundDollars(-rest)} over the budget, with ${left} day${left === 1 ? '' : 's'} left in the month.`;
  return `${head} ${warn}`;
}

// ---------- bills ----------
// Bills found in email (Tier 1C alerts, kind "bills", from a known and
// checked sender), and charges that come back every month in the bank.
function emailBills(alertItems, nowMs) {
  const today = todayIso(nowMs);
  const items = (alertItems || []).filter((x) => x && x.k === 'bills' && x.b && !x.w && !x.u && nowMs - Number(x.d || 0) < 45 * 86400000);
  const byCo = new Map();
  for (const x of items.sort((a, b) => a.d - b.d)) {
    const co = String(x.b.co || '').slice(0, 30);
    if (!co) continue;
    const cur = byCo.get(co) || {};
    if (x.b.paid) byCo.set(co, { ...cur, paid: x.d });
    else byCo.set(co, { co, a: x.b.a || 0, due: x.b.due || '', auto: !!x.b.auto, d: x.d, paid: cur.paid && cur.paid > x.d ? cur.paid : 0 });
  }
  return [...byCo.values()].filter((b) => b.co && b.d && (!b.due || daysBetween(today, b.due) >= -10));
}
// Same store, about a month apart, a similar amount, at least twice.
function repeating(txs, nowMs) {
  const today = todayIso(nowMs);
  const by = new Map();
  for (const x of txs) {
    if (!isSpend(x) || x[AMT] <= 0 || x[FL].includes('p') || !x[NAME]) continue;
    const k = squash(x[NAME]);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(x);
  }
  const out = [];
  for (const l of by.values()) {
    const s = l.slice().sort((a, b) => (a[D] < b[D] ? -1 : 1));
    if (s.length < 2 || s.length > 5) continue;
    const a = s[s.length - 2]; const b = s[s.length - 1];
    const gap = daysBetween(a[D], b[D]);
    if (gap < 26 || gap > 35) continue;
    if (Math.abs(a[AMT] - b[AMT]) > Math.max(500, 0.25 * Math.max(a[AMT], b[AMT]))) continue;
    const next = addDays(b[D], gap);
    const n = daysBetween(today, next);
    if (n < -2 || n > 30) continue;
    out.push({ name: b[NAME], a: b[AMT], next, kind: b[KIND] });
  }
  return out.sort((x, y) => (x.next < y.next ? -1 : 1)).slice(0, 6);
}
function billsSay(alertItems, txs, nowMs, { emailOn = true, sites = [] } = {}) {
  const today = todayIso(nowMs);
  const mail = emailOn ? emailBills(alertItems, nowMs) : [];
  const parts = [];
  // From the login helper (src/sites.js): read on the company's own website.
  const web = (sites || []).filter((b) => b && b.co && (!b.due || daysBetween(today, b.due) >= -10));
  if (web.length) {
    parts.push(`From your accounts on websites: ${web.map((b) => `${b.co}${b.a ? `, ${dollars(b.a)}` : ''}${b.due ? `, ${daysBetween(today, b.due) < 0 ? 'was due' : 'due'} ${daySay(b.due, today)}` : ''}`).join('. ')}.`);
  }
  const open = mail.filter((b) => !b.paid).sort((x, y) => (x.due || '9') < (y.due || '9') ? -1 : 1);
  const paid = mail.filter((b) => b.paid);
  if (open.length) {
    parts.push(`From your email, ${open.length === 1 ? '1 bill' : `${open.length} bills`}: ` + open.map((b) => {
      const amt = b.a ? `, ${dollars(b.a)}` : '';
      if (!b.due) return `${b.co}${amt}, the email came ${daySay(todayIso(b.d), today)}`;
      const n = daysBetween(today, b.due);
      return `${b.co}${amt}, ${b.auto ? 'autopay ' : ''}${n < 0 ? 'was due' : 'due'} ${daySay(b.due, today)}`;
    }).join('. ') + '.');
  }
  if (paid.length) parts.push(`Paid, as the company emailed: ${list(paid.map((b) => b.co))}.`);
  const seen = new Set(mail.concat(web).map((b) => squash(b.co)));
  const rep = repeating(txs, nowMs).filter((r) => ![...seen].some((s) => s && (squash(r.name).includes(s) || s.includes(squash(r.name)))));
  if (rep.length) parts.push(`From your bank, charges that come every month and are coming up: ${rep.map((r) => `${r.name}, about ${roundDollars(r.a)}, around ${daySay(r.next, today)}`).join('. ')}. These are guesses from past charges.`);
  if (!parts.length) {
    return emailOn
      ? 'I found no bills due. Bills are found in bill emails from known companies, and in charges that come back every month.'
      : 'I found no repeating bills in your bank charges. To also find bills in your email, turn on Bills and autopay on your website, under Email and packages, Account alerts.';
  }
  return parts.join(' ');
}

// "How much is my electric bill?" (owner, Dec 24, B2): one kind of bill,
// from the login helper's amounts and due dates, then bill emails.
const BILL_KINDS = {
  electric: /electric|pse ?& ?g|pseg|jcp ?& ?l|jcpl|con ?ed|power|energy|edison|pg ?& ?e|duke|national grid|eversource|rockland|light/i,
  gas: /\bgas\b|natural gas|nj natural|new jersey natural|spire|elizabethtown|national grid|south jersey/i,
  phone: /verizon|at ?& ?t|t-?mobile|mobile|wireless|phone|cricket|boost|mint/i,
  internet: /optimum|xfinity|comcast|spectrum|fios|cable|internet|altice|cox/i,
  water: /water|suez|veolia|aqua/i,
  insurance: /insurance|geico|state farm|allstate|progressive|liberty mutual|nationwide/i,
  card: /card|amex|american express|chase|citi|discover|capital one|barclays|synchrony/i,
};
function billKind(said) {
  const t = String(said || '').toLowerCase();
  if (/electric|electricity|light bill|power bill/.test(t)) return 'electric';
  if (/\bgas bill|\bgas\b/.test(t)) return 'gas';
  if (/phone|cell|wireless|mobile/.test(t)) return 'phone';
  if (/internet|cable|wifi|wi fi/.test(t)) return 'internet';
  if (/water/.test(t)) return 'water';
  if (/insurance/.test(t)) return 'insurance';
  if (/credit card|card bill/.test(t)) return 'card';
  return '';
}
function billAnswer(said, alertItems, nowMs, { emailOn = true, sites = [] } = {}) {
  const today = todayIso(nowMs);
  const kind = billKind(said);
  const name = String(said || '').toLowerCase().replace(/^.*\bmy\s+/, '').replace(/\s*bills?\b.*$/, '').trim();
  // A company said by name: "PSE&G", "p s e and g", "pse and g".
  const nm = (x) => String(x || '').toLowerCase().replace(/\band\b/g, '').replace(/[^a-z0-9]/g, '');
  const want = nm(name);
  const re = kind ? BILL_KINDS[kind] : (want.length > 2 ? { test: (co) => nm(co).includes(want) || (want.length > 4 && want.includes(nm(co))) } : null);
  const web = (sites || []).filter((b) => b && b.co && (!re || re.test(b.co)) && (!b.due || daysBetween(today, b.due) >= -10));
  const mail = (emailOn ? emailBills(alertItems, nowMs) : []).filter((b) => !re || re.test(b.co));
  const all = [...web, ...mail.filter((m) => !web.some((w) => squash(w.co) === squash(m.co)))];
  if (!re) return { found: all.length, text: '' };
  if (!all.length) return { found: 0, text: `I did not find ${kind ? `an ${kind === 'electric' || kind === 'insurance' || kind === 'internet' ? kind : kind} bill`.replace(/^an (?=[^aeiou])/, 'a ') : `a ${name.replace(/\b[a-z]/g, (c) => c.toUpperCase())} bill`} in your bill emails${sites && sites.length ? ' or on your saved websites' : ''}. ` };
  const say = (b) => `Your ${b.co} bill is ${b.a ? dollars(b.a) : 'there, but I did not see the amount'}${b.paid ? ', and the company emailed that it is paid' : b.due ? `, ${daysBetween(today, b.due) < 0 ? 'and was due' : 'due'} ${daySay(b.due, today)}${b.auto ? ', on autopay' : ''}` : ''}.`;
  return { found: all.length, text: all.slice(0, 3).map(say).join(' ') + ' ' };
}

// ---------- more money pages (7, 1 on the phone) ----------
// One charge, said in full: "ShopRite, 45 dollars and 12 cents, yesterday,
// card ending in 1 2 3 4, pending."
function txSay(x, today) {
  const card = x[M4] ? `, ${x[FL].includes('c') ? 'card' : 'account'} ending in ${spell4(x[M4])}` : '';
  const pend = x[FL].includes('p') ? ', pending' : '';
  if (x[AMT] < 0) return `${x[KIND] === 'i' ? 'Money in' : 'A deposit or refund'}${x[NAME] ? ` from ${x[NAME]}` : ''}, ${dollars(x[AMT])}, ${daySay(x[D], today)}${card}${pend}.`;
  return `${x[NAME] || 'A charge'}, ${dollars(x[AMT])}, ${daySay(x[D], today)}${card}${pend}.`;
}
const NO_TX = 'Your bank has not sent any charges yet. Banks can take a few hours after linking. Please check again later.';
// Recent activity, 5 at a time, newest first (page 0, 1, 2...).
function recentSay(txs, nowMs, page = 0, per = 5) {
  if (!txs.length) return { text: NO_TX, more: false };
  const today = todayIso(nowMs);
  const l = txs.filter((x) => x[KIND] !== 'x' || x[AMT] < 0);
  const part = l.slice(page * per, page * per + per);
  if (!part.length) return { text: 'That is all the activity I have, from the last 3 months.', more: false };
  return { text: `${page ? 'More activity' : 'Recent activity'}: ${part.map((x) => txSay(x, today)).join(' ')}`, more: l.length > (page + 1) * per };
}
// Money that came in this month: pay and other income first, then
// deposits, refunds and transfers in.
function moneyInSay(txs, nowMs) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const ym = monthOf(today);
  const ins = txs.filter((x) => monthOf(x[D]) === ym && x[AMT] < 0);
  if (!ins.length) return `No money came in so far in ${monthName(ym)}.`;
  const sum = (l) => l.reduce((t, x) => t - x[AMT], 0);
  const pay = ins.filter((x) => x[KIND] === 'i');
  const other = ins.filter((x) => x[KIND] !== 'i');
  const parts = [`So far in ${monthName(ym)}, ${dollars(sum(ins))} came in, in ${ins.length} ${ins.length === 1 ? 'deposit' : 'deposits'}.`];
  if (pay.length) parts.push(`Pay and other income: ${dollars(sum(pay))}.`);
  if (other.length) parts.push(`Refunds, deposits and transfers from your own accounts: ${dollars(sum(other))}.`);
  parts.push(`The last ones: ${ins.slice(0, 4).map((x) => txSay(x, today)).join(' ')}`);
  return parts.join(' ');
}
function pendingSay(txs, nowMs) {
  const today = todayIso(nowMs);
  const l = txs.filter((x) => x[FL].includes('p'));
  if (!l.length) return 'No charges are pending right now.';
  const out = l.filter((x) => x[AMT] > 0).reduce((t, x) => t + x[AMT], 0);
  return `${l.length === 1 ? '1 charge is' : `${l.length} charges are`} pending${out ? `, ${dollars(out)} in all` : ''}. ${l.slice(0, 8).map((x) => txSay(x, today)).join(' ')}`;
}
function biggestSay(txs, nowMs, n = 5) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const ym = monthOf(today);
  const l = txs.filter((x) => monthOf(x[D]) === ym && isSpend(x) && x[AMT] > 0).sort((a, b) => b[AMT] - a[AMT]).slice(0, n);
  if (!l.length) return `No charges so far in ${monthName(ym)}.`;
  return `The biggest charges in ${monthName(ym)}: ${l.map((x) => txSay(x, today)).join(' ')}`;
}
// "Find a charge of 45 dollars": within a dollar, the last 3 months.
function amountSay(txs, nowMs, cents) {
  const today = todayIso(nowMs);
  const c = Math.round(Number(cents) || 0);
  if (c <= 0) return 'I did not get an amount.';
  const l = txs.filter((x) => Math.abs(Math.abs(x[AMT]) - c) <= 100).sort((a, b) => Math.abs(Math.abs(a[AMT]) - c) - Math.abs(Math.abs(b[AMT]) - c) || (a[D] < b[D] ? 1 : -1)).slice(0, 5);
  if (!l.length) return `I found no charge of about ${roundDollars(c)} in the last 3 months.`;
  return `Charges of about ${roundDollars(c)}: ${l.map((x) => txSay(x, today)).join(' ')}`;
}
// Money in and money out this month, and the difference.
function flowSay(txs, nowMs) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const ym = monthOf(today);
  const m = txs.filter((x) => monthOf(x[D]) === ym);
  const inc = m.filter((x) => x[KIND] === 'i' && x[AMT] < 0).reduce((t, x) => t - x[AMT], 0);
  const spent = totals(m.filter(isSpend)).all;
  const net = inc - spent;
  return `So far in ${monthName(ym)}: pay and other income, ${roundDollars(inc)}. Spending, ${roundDollars(spent)}. ${net >= 0 ? `You kept ${roundDollars(net)} more than you spent.` : `You spent ${roundDollars(-net)} more than came in.`} Transfers between your own accounts and credit card payments are not counted.`;
}
// On track: spending per day so far, and where the month ends at this pace.
function paceSay(txs, nowMs, set = {}) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const ym = monthOf(today);
  const day = Number(today.slice(8, 10));
  const len = (() => { const d = new Date(`${ym}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.getUTCDate(); })();
  const spent = totals(monthTx(txs, ym)).all;
  const per = spent / day;
  const end = Math.round(per * len);
  const parts = [`You are spending about ${roundDollars(per)} a day this month. At this pace, ${monthName(ym)} will end near ${roundDollars(end)}.`];
  const last = monthTx(txs, prevMonth(today));
  const oldest = txs.length ? txs[txs.length - 1][D] : today;
  if (last.length && oldest <= `${prevMonth(today)}-03`) parts.push(`All of ${monthName(prevMonth(today))} was ${roundDollars(totals(last).all)}.`);
  if (set.budget) parts.push(end > set.budget ? `That is ${roundDollars(end - set.budget)} over your budget of ${roundDollars(set.budget)}.` : `That is within your budget of ${roundDollars(set.budget)}.`);
  return parts.join(' ');
}
// The last 3 whole months that the saved charges cover.
function monthsSay(txs, nowMs) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const oldest = txs[txs.length - 1][D];
  const out = [];
  let ym = prevMonth(today);
  for (let i = 0; i < 3; i++) { if (oldest <= `${ym}-03`) out.push(`${monthName(ym)}, ${roundDollars(totals(monthTx(txs, ym)).all)}`); ym = prevMonth(`${ym}-01`); }
  const now = `So far in ${monthName(monthOf(today))}, ${roundDollars(totals(monthTx(txs, monthOf(today))).all)}.`;
  return out.length ? `Spending by month: ${out.join('. ')}. ${now}` : `I have only this month's charges so far. ${now}`;
}
// The last 7 days and the 7 before.
function weeksSay(txs, nowMs) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const a = addDays(today, -6); const b = addDays(today, -13);
  const w1 = totals(txs.filter((x) => isSpend(x) && x[D] >= a)).all;
  const w0 = totals(txs.filter((x) => isSpend(x) && x[D] >= b && x[D] < a)).all;
  const diff = w1 - w0;
  return `In the last 7 days you spent ${roundDollars(w1)}. The 7 days before: ${roundDollars(w0)}. ${Math.abs(diff) < 100 ? 'About the same.' : diff > 0 ? `That is ${roundDollars(diff)} more this week.` : `That is ${roundDollars(-diff)} less this week.`}`;
}
// Spending this month on each card or account, by its last 4 digits.
function byAccountSay(txs, nowMs) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const m = monthTx(txs, monthOf(today));
  if (!m.length) return 'No spending so far this month.';
  const by = new Map();
  for (const x of m) { const k = `${x[FL].includes('c') ? 'c' : 'a'}${x[M4]}`; by.set(k, (by.get(k) || 0) + x[AMT]); }
  return `This month, by card and account: ${[...by.entries()].sort((p, q) => q[1] - p[1]).map(([k, v]) => `${k[0] === 'c' ? 'Card' : 'Account'}${k.slice(1) ? ` ending in ${spell4(k.slice(1))}` : ''}, ${roundDollars(v)}`).join('. ')}.`;
}
// Every charge that comes back each month (subscriptions, phone, gym),
// and what they come to in a month.
function subsSay(txs, nowMs) {
  if (!txs.length) return NO_TX;
  const today = todayIso(nowMs);
  const by = new Map();
  for (const x of txs) {
    if (!isSpend(x) || x[AMT] <= 0 || x[FL].includes('p') || !x[NAME]) continue;
    const k = squash(x[NAME]);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(x);
  }
  const out = [];
  for (const l of by.values()) {
    const s = l.slice().sort((a, b) => (a[D] < b[D] ? -1 : 1));
    if (s.length < 2 || s.length > 5) continue;
    const a = s[s.length - 2]; const b = s[s.length - 1];
    const gap = daysBetween(a[D], b[D]);
    if (gap < 26 || gap > 35) continue;
    // Groceries, gas, restaurants and stores come back often but are not
    // monthly charges; a monthly charge is about the same each time.
    if ('grfsta'.includes(b[KIND])) continue;
    if (Math.abs(a[AMT] - b[AMT]) > Math.max(300, 0.1 * Math.max(a[AMT], b[AMT]))) continue;
    if (daysBetween(b[D], today) > 40) continue;
    out.push({ name: b[NAME], a: b[AMT], last: b[D] });
  }
  if (!out.length) return 'I found no charges that come back every month yet. I need at least 2 months of charges to find them.';
  out.sort((x, y) => y.a - x.a);
  const sum = out.reduce((t, x) => t + x.a, 0);
  return `${out.length === 1 ? '1 charge comes' : `${out.length} charges come`} back every month, about ${roundDollars(sum)} a month in all: ${out.slice(0, 12).map((x) => `${x.name}, ${dollars(x.a)}, last on ${daySay(x.last)}`).join('. ')}. These are found from past charges. To stop one, call that company or use its website.`;
}

// ---------- warnings ----------
function warnings(set, nums, txs, nowMs, alertItems = [], sites = []) {
  const today = todayIso(nowMs);
  const out = [];
  for (const a of nums || []) {
    if (!a.usd) continue;
    const end = a.m4 ? ` ending in ${spell4(a.m4)}` : '';
    if (a.type === 'depository' && bal(a) != null && cents(bal(a)) < 0) out.push(`Your account${end} is overdrawn by ${dollars(cents(bal(a)))}.`);
    else if (set.low && isChecking(a) && bal(a) != null && cents(bal(a)) < set.low) out.push(`Your checking${end} is low: ${dollars(cents(bal(a)))}.`);
    if (a.type === 'credit' && a.av != null && a.cur != null && a.cur > 0 && a.av >= 0 && a.av < 0.1 * (a.av + a.cur)) out.push(`Your credit card${end} is close to its limit: ${dollars(cents(a.av))} of credit left.`);
  }
  if (set.big) {
    const since = addDays(today, -7);
    const big = txs.filter((x) => isSpend(x) && x[AMT] >= set.big && x[D] >= since).slice(0, 3);
    for (const x of big) out.push(`A big charge: ${x[NAME] || 'a charge'}, ${dollars(x[AMT])}, ${daySay(x[D], today)}${x[FL].includes('p') ? ', pending' : ''}.`);
  }
  if (set.budget) {
    const spent = totals(monthTx(txs, monthOf(today))).all;
    if (spent > set.budget) out.push(`You are ${roundDollars(spent - set.budget)} over your monthly budget.`);
    else if (spent >= 0.8 * set.budget) out.push(`You have used ${Math.round((spent / set.budget) * 100)} percent of your monthly budget.`);
  }
  for (const b of emailBills(alertItems, nowMs).concat(sites || [])) {
    if (b.paid || !b.due || b.auto) continue;
    const n = daysBetween(today, b.due);
    if (n >= 0 && n <= 3) out.push(`The ${b.co} bill${b.a ? ` of ${dollars(b.a)}` : ''} is due ${daySay(b.due, today)}.`);
  }
  return out;
}

module.exports = { fitTx, TX_BYTES,
  prevMonthOf: prevMonth, monthNameOf: monthName, TX_KEY, SET_KEY, DEFAULTS, KIND_NAME, CATS, CAT_GROUP, kindOf, squash, storeName, compact, pack, unpack, loadTx, saveTx, mergeTx, dropBank,
  todayIso, addDays, daySay, dollars, spendSay, storeSay, txSay, recentSay, moneyInSay, pendingSay, biggestSay, amountSay, flowSay, paceSay, monthsSay, weeksSay, byAccountSay, subsSay, cardsSay, savingsSay, settings, setOne, setFlag, budgetSay, emailBills, repeating, billsSay, billAnswer, billKind, warnings,
};
module.exports.lastMonth = (nowMs) => prevMonth(todayIso(nowMs));
