'use strict';
// Every linked account, sorted into kinds the owner can ask for by phone:
// checking, savings, certificates of deposit, investments, credit cards and
// loans. Uses only the numbers Dialdesk keeps (type, subtype, last 4
// digits, balances and the bank's name); never account numbers.

const KINDS = ['chk', 'sav', 'cd', 'inv', 'card', 'loan', 'other'];
const ONE = { chk: 'checking account', sav: 'savings account', cd: 'certificate of deposit', inv: 'investment account', card: 'credit card', loan: 'loan', other: 'account' };
const MANY = { chk: 'checking accounts', sav: 'savings accounts', cd: 'certificates of deposit', inv: 'investment accounts', card: 'credit cards', loan: 'loans', other: 'other accounts' };
const HEAD = { chk: 'Checking', sav: 'Savings', cd: 'Certificates of deposit', inv: 'Investments', card: 'Credit cards', loan: 'Loans', other: 'Other accounts' };
// Investment subtypes, said the way people say them.
const INV_SUB = { brokerage: 'a brokerage account', ira: 'an I R A', roth: 'a Roth I R A', '401k': 'a 4 0 1 k', '403b': 'a 4 0 3 b', '529': 'a 5 2 9 college savings plan', 'crypto exchange': 'a crypto account', 'cash management': 'a cash account', hsa: 'a health savings account', 'mutual fund': 'a mutual fund account' };

function kindOf(a) {
  const t = String((a && a.type) || '').toLowerCase();
  const s = String((a && a.sub) || '').toLowerCase();
  if (t === 'credit') return 'card';
  if (t === 'loan') return 'loan';
  if (t === 'investment' || t === 'brokerage') return 'inv';
  if (t === 'depository') {
    if (/^cd$|certificate/.test(s)) return 'cd';
    if (/savings|money market|cash management|hsa/.test(s)) return 'sav';
    return 'chk';
  }
  return 'other';
}
const owes = (k) => k === 'card' || k === 'loan';
// The amount that counts: what is owed for cards and loans (current), what
// is available for checking (current when there is none), and the value
// (current) for savings, CDs and investments.
function amountOf(a) {
  const k = kindOf(a);
  const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  if (owes(k) || k === 'inv' || k === 'cd' || k === 'sav') return num(a.cur) != null ? num(a.cur) : num(a.av);
  return num(a.av) != null ? num(a.av) : num(a.cur);
}
const cents = (v) => Math.round(Number(v) * 100);
function dollars(c) {
  const v = Math.abs(Math.round(c));
  const d = Math.floor(v / 100).toLocaleString('en-US');
  const r = v % 100;
  return `${d} dollar${d === '1' ? '' : 's'}${r ? ` and ${r} cent${r === 1 ? '' : 's'}` : ''}`;
}
const signed = (c) => `${c < 0 ? 'minus ' : ''}${dollars(c)}`;
const spell4 = (m) => String(m || '').replace(/\D/g, '').slice(-4).split('').join(' ');
const bankOf = (a) => String((a && a.bk) || '').trim() || 'Your bank';
const list = (w) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`);
const usable = (nums) => (Array.isArray(nums) ? nums : []).filter((a) => a && a.usd !== 0);
const order = (a, b) => KINDS.indexOf(kindOf(a)) - KINDS.indexOf(kindOf(b)) || bankOf(a).localeCompare(bankOf(b)) || Math.abs(amountOf(b) || 0) - Math.abs(amountOf(a) || 0);

// "Santander Bank certificate of deposit ending in 1 2 3 4: 10,000 dollars."
function lineSay(a, { bank = true } = {}) {
  const k = kindOf(a);
  const end = a.m4 ? ` ending in ${spell4(a.m4)}` : '';
  const sub = k === 'inv' && INV_SUB[String(a.sub || '').toLowerCase()] ? `, ${INV_SUB[String(a.sub || '').toLowerCase()]}` : '';
  const who = `${bank && String(a.bk || '').trim() ? `${bankOf(a)} ` : ''}${ONE[k]}${end}${sub}`;
  const v = amountOf(a);
  if (v == null) return `${cap(who)}: no balance from the bank right now.`;
  if (owes(k)) return cents(v) < 0 ? `${cap(who)}: a credit of ${dollars(cents(v))}.` : `${cap(who)}: you owe ${dollars(cents(v))}.`;
  if (k === 'inv') return `${cap(who)}: worth ${signed(cents(v))}.`;
  return `${cap(who)}: ${signed(cents(v))}${k === 'chk' && a.av != null ? ' available' : ''}.`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Totals by kind: { chk: { n, c, banks: [] }, ... }.
function byKind(nums) {
  const out = {};
  for (const a of usable(nums)) {
    const k = kindOf(a);
    const v = amountOf(a);
    const o = out[k] || (out[k] = { n: 0, c: 0, banks: [], none: 0 });
    o.n += 1;
    if (v == null) o.none += 1; else o.c += cents(v);
    if (!o.banks.includes(bankOf(a))) o.banks.push(bankOf(a));
  }
  return out;
}
const atBanks = (o) => (o.banks.length === 1 ? `${o.n === 2 ? 'both ' : o.n > 2 ? 'all ' : ''}at ${o.banks[0]}` : `at ${list(o.banks)}`);
// One sentence per kind, then everything together.
function kindTotal(k, o) {
  const n = o.n === 1 ? `1 ${ONE[k]}` : `${o.n} ${MANY[k]}`;
  if (owes(k)) return o.c < 0 ? `${HEAD[k]}: a credit of ${dollars(o.c)} on ${n}, ${atBanks(o)}.` : `${HEAD[k]}: you owe ${dollars(o.c)} on ${n}, ${atBanks(o)}.`;
  return `${HEAD[k]}: ${k === 'inv' ? 'worth ' : ''}${signed(o.c)} in ${n}, ${atBanks(o)}.`;
}
function worth(t) {
  let c = 0;
  for (const k of Object.keys(t)) c += owes(k) ? -t[k].c : t[k].c;
  return c;
}
function typesSay(nums) {
  const t = byKind(nums);
  const ks = KINDS.filter((k) => t[k]);
  if (!ks.length) return 'No account is linked.';
  const parts = ks.map((k) => kindTotal(k, t[k]));
  if (ks.length > 1) parts.push(`Everything together, minus what you owe: ${signed(worth(t))}.`);
  return parts.join(' ');
}
// One kind: the total, then each account, biggest first.
function kindSay(nums, k) {
  const l = usable(nums).filter((a) => kindOf(a) === k).sort(order);
  if (!l.length) return `No ${ONE[k]} is linked.${k === 'inv' ? ' An investment account, like Robinhood, is linked on your website like a bank.' : ''}`;
  const o = byKind(l)[k];
  const head = l.length === 1 ? '' : owes(k)
    ? `You owe ${dollars(o.c)} on your ${l.length} ${MANY[k]} together, ${atBanks(o)}. `
    : `Your ${l.length} ${MANY[k]} together ${k === 'inv' ? 'are worth' : 'have'} ${signed(o.c)}, ${atBanks(o)}. `;
  return `${head}${l.map((a) => lineSay(a)).join(' ')}`;
}
// Grouped by kind, each with its total, every account named with its bank.
function eachSay(nums) {
  const l = usable(nums).sort(order);
  if (!l.length) return 'No account is linked.';
  const t = byKind(l);
  const ks = KINDS.filter((k) => t[k]);
  return ks.map((k) => {
    const of = l.filter((a) => kindOf(a) === k);
    return of.length > 1 ? `${kindTotal(k, t[k])} ${of.map((a) => lineSay(a)).join(' ')}` : `${HEAD[k]}: ${lineSay(of[0])}`;
  }).join(' ');
}
const squash = (s) => String(s || '').toLowerCase().replace(/\b(bank|banks|the|of|my|na|n a|credit union|financial|accounts?)\b/g, ' ').replace(/[^a-z0-9]/g, '');
// "Santander", "Santander Bank", "my santander accounts": the bank whose
// name starts with (or holds) what was said.
function findBank(nums, said) {
  const banks = [...new Set(usable(nums).map(bankOf))];
  const raw = String(said || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const exact = banks.find((b) => b.toLowerCase().replace(/[^a-z0-9]/g, '') === raw);
  if (exact) return exact;
  const w = squash(said);
  if (w.length < 2) return '';
  return banks.find((b) => squash(b) === w) || banks.find((b) => squash(b).startsWith(w) || w.startsWith(squash(b))) || banks.find((b) => w.length >= 4 && squash(b).includes(w)) || '';
}
function bankSay(nums, said) {
  const bank = findBank(nums, said);
  const banks = [...new Set(usable(nums).map(bankOf))];
  if (!bank) return `${said ? `I did not find a bank called ${String(said).replace(/[^\w' &-]/g, '').slice(0, 40)}. ` : ''}${banks.length ? `Your banks are ${list(banks)}.` : 'No bank is linked.'}`;
  const l = usable(nums).filter((a) => bankOf(a) === bank).sort(order);
  const t = byKind(l);
  const ks = KINDS.filter((k) => t[k]);
  const head = `At ${bank} you have ${l.length === 1 ? '1 account' : `${l.length} accounts`}. `;
  const body = ks.map((k) => {
    const of = l.filter((a) => kindOf(a) === k);
    return of.length > 1 ? `${kindTotal(k, t[k]).replace(/, (?:both |all )?at [^.]*\./, '.')} ${of.map((a) => lineSay(a, { bank: false })).join(' ')}` : lineSay(of[0], { bank: false });
  }).join(' ');
  const has = ks.filter((k) => !owes(k));
  const tail = has.length > 1 || (has.length && ks.length > has.length) ? ` Everything at ${bank} together, minus what you owe there: ${signed(worth(t))}.` : '';
  return `${head}${body}${tail}`;
}

module.exports = { KINDS, ONE, MANY, kindOf, amountOf, lineSay, byKind, typesSay, kindSay, eachSay, findBank, bankSay, worth };
