'use strict';
// Credit cards: what the last statement says, when it is due, how it is
// paid, and warnings when the money will not be there.
//
// Where the due date comes from, best first:
//  1. Plaid's card statements (Liabilities): the statement balance, the
//     minimum and the due date. Free in the Sandbox; with real banks it is
//     used only when the owner turns it on (Plaid may charge for it).
//  2. The card company's statement or payment-due email (account alerts).
//  3. The day the card was paid in past months ("usually paid around the
//     5th"), with today's balance as the amount: said as an estimate.
//
// Paydays come from deposits marked as income that repeat (weekly, every
// 2 weeks, twice a month or monthly). Nothing here can move money.

const money = require('./money');
const accounts = require('./accounts');

const LIAB_KEY = 'bankliab';
const FRESH_MS = 8 * 3600 * 1000;
const HORIZON = 35; // days ahead that warnings look at
const D = 0; const AMT = 1; const KIND = 2; const NAME = 3; const M4 = 4; const FL = 5; const BANK = 7;

const { todayIso, addDays, daySay, dollars, squash } = money;
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
const spell4 = (m) => String(m || '').replace(/\D/g, '').slice(-4).split('').join(' ');
const cents = (v) => Math.round(Number(v) * 100);
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const list = (w) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`);
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;

// The words a bank's payments carry ("CHASE CREDIT CRD AUTOPAY", "AMEX
// EPAYMENT ACH PMT", "CITI AUTOPAY PAYMENT").
const ALIASES = [
  [/american express|amex/, ['amex', 'americanexpress']],
  [/bank of america/, ['bankofamerica', 'bkofamer', 'bofa']],
  [/capital one/, ['capitalone', 'capone']],
  [/chase|jpmorgan/, ['chase']],
  [/citi/, ['citi']],
  [/discover/, ['discover']],
  [/wells fargo/, ['wellsfargo']],
  [/barclay/, ['barclay']],
  [/synchrony/, ['synchrony', 'syncb']],
  [/us bank|u\.s\. bank/, ['usbank']],
  [/apple/, ['applecard', 'gsbank', 'goldmansachs']],
];
function issuerWords(bk) {
  const b = String(bk || '').toLowerCase();
  for (const [re, w] of ALIASES) if (re.test(b)) return w;
  const first = squash(b.split(/\s+/)[0] || '');
  return first.length >= 4 ? [first, squash(b)] : [squash(b)].filter((x) => x.length >= 4);
}
const PAYWORDS = /auto ?-?pay|autopymt|e-?pay|payment|pymt|pmt|\bcrd\b|credit card|card/i;
const AUTOWORDS = /auto ?-?pay|autopymt|automatic/i;

const isCash = (a) => ['chk', 'sav'].includes(accounts.kindOf(a));
const cardName = (c) => `${c.bk ? `${c.bk} ` : ''}card${c.m4 ? ` ending in ${spell4(c.m4)}` : ''}`;
const acctName = (a) => `${a.bk ? `${a.bk} ` : ''}${accounts.kindOf(a) === 'sav' ? 'savings' : 'checking'}${a.m4 ? ` ending in ${spell4(a.m4)}` : ''}`;

// ---------- Plaid's card statements (Liabilities) ----------
function liabFrom(j, bank) {
  const accts = new Map((j && Array.isArray(j.accounts) ? j.accounts : []).map((a) => [a.account_id, a]));
  const credit = j && j.liabilities && Array.isArray(j.liabilities.credit) ? j.liabilities.credit : [];
  return credit.map((c) => {
    const a = accts.get(c.account_id) || {};
    return {
      bk: String(bank || '').slice(0, 30),
      m4: String(a.mask || '').replace(/\D/g, '').slice(-4),
      sb: num(c.last_statement_balance) == null ? null : cents(c.last_statement_balance),
      min: num(c.minimum_payment_amount) == null ? null : cents(c.minimum_payment_amount),
      due: String(c.next_payment_due_date || '').slice(0, 10),
      si: String(c.last_statement_issue_date || '').slice(0, 10),
      lp: num(c.last_payment_amount) == null ? null : cents(c.last_payment_amount),
      lpd: String(c.last_payment_date || '').slice(0, 10),
      od: c.is_overdue ? 1 : 0,
    };
  });
}
// Used in the Sandbox, or with real banks once the owner turns it on.
const liabAllowed = (plaid, set) => !!plaid && (plaid.mode === 'sandbox' || !!(set && set.liab));
async function statements({ plaid, store, items, nums, set, now = () => Date.now(), waitMs = 4500, force = false, log = () => {} }) {
  if (!liabAllowed(plaid, set) || typeof plaid.liabilities !== 'function') return { cards: [], off: true };
  const cardBanks = new Set((nums || []).filter((a) => accounts.kindOf(a) === 'card').map((a) => String(a.bk || '')));
  const which = (items || []).filter((it) => cardBanks.has(String(it.name || 'Your bank').slice(0, 30)));
  if (!which.length) return { cards: [] };
  const saved = store ? await store.get(LIAB_KEY).catch(() => null) : null;
  if (!force && saved && now() - Number(saved.t || 0) < FRESH_MS && Array.isArray(saved.cards)) return { cards: saved.cards, need: saved.need || [], cached: true };
  const need = []; let cards = [];
  await Promise.all(which.map(async (it) => {
    const name = String(it.name || 'Your bank').slice(0, 30);
    const r = await Promise.race([plaid.liabilities(it.at).then((j) => ({ j }), (e) => ({ e })), new Promise((res) => setTimeout(() => res({ late: true }), waitMs))]);
    if (r.late) return;
    if (r.e) {
      const code = String(r.e.code || '');
      log('bank-liab-fail', { code });
      if (/ADDITIONAL_CONSENT_REQUIRED|ACCESS_NOT_GRANTED/.test(code)) need.push({ bk: name, why: 'consent' });
      return;
    }
    cards = cards.concat(liabFrom(r.j, name));
  }));
  if (store && (cards.length || need.length)) await store.set(LIAB_KEY, { t: now(), cards, need }).catch(() => {});
  return { cards, need };
}

// ---------- how each card is paid ----------
// Payments to a card from a checking or savings account, seen in the
// saved charges: which account, on what day of the month, and whether it
// looks automatic (the bank calls it autopay, or it came on about the same
// day 2 months or more).
function payments(card, cardsAll, txs) {
  const words = issuerWords(card.bk);
  if (!words.length) return [];
  const same = cardsAll.filter((c) => issuerWords(c.bk).some((w) => words.includes(w)));
  return (txs || []).filter((x) => {
    if (x[KIND] !== 'x' || !(x[AMT] > 0) || String(x[FL]).includes('c')) return false;
    const nm = String(x[NAME] || '');
    const sq = squash(nm);
    if (!words.some((w) => sq.includes(w)) || !PAYWORDS.test(nm)) return false;
    if (same.length > 1) { const m = nm.match(/\d{4}/g) || []; return m.includes(card.m4); }
    return true;
  });
}
function payPlan(card, cardsAll, txs) {
  const ps = payments(card, cardsAll, txs);
  if (!ps.length) return null;
  const last = ps[0];
  const days = ps.map((x) => Number(x[D].slice(8, 10)));
  const months = new Set(ps.map((x) => x[D].slice(0, 7))).size;
  const steady = months >= 2 && Math.max(...days) - Math.min(...days) <= 4;
  return { bk: String(last[BANK] || ''), m4: String(last[M4] || ''), day: median(days), auto: AUTOWORDS.test(String(last[NAME] || '')) || steady, months, last: last[D], amt: last[AMT] };
}
function nextDay(today, day) {
  let d = `${today.slice(0, 8)}${String(Math.min(day, 28)).padStart(2, '0')}`;
  if (d < today) { const t = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); t.setUTCMonth(t.getUTCMonth() + 1); d = `${t.toISOString().slice(0, 8)}${String(Math.min(day, 28)).padStart(2, '0')}`; }
  return d;
}

// ---------- every card, with what is due ----------
function cardList({ nums = [], liab = [], bills = [], sites = [], txs = [], today }) {
  const cardsAll = (nums || []).filter((a) => accounts.kindOf(a) === 'card' && a.usd !== 0);
  return cardsAll.map((a) => {
    const c = { bk: String(a.bk || ''), m4: a.m4 || '', now: num(a.cur) == null ? null : cents(a.cur), left: num(a.av) == null ? null : cents(a.av) };
    const pp = payPlan(c, cardsAll, txs);
    const words = issuerWords(c.bk);
    const st = (liab || []).find((l) => l.m4 && l.m4 === c.m4 && (!l.bk || !c.bk || squash(l.bk) === squash(c.bk))) || null;
    const bill = (bills || []).concat(sites || []).filter((b) => b && b.co && b.due && words.some((w) => squash(b.co).includes(w))).sort((x, y) => (x.due < y.due ? 1 : -1))[0] || null;
    if (st && st.due) Object.assign(c, { sb: st.sb, min: st.min, due: st.due, od: st.od, lp: st.lp, lpd: st.lpd, si: st.si, src: 'statement' });
    else if (bill && daysBetween(today, bill.due) >= -10) Object.assign(c, { sb: bill.a || null, due: bill.due, src: 'email', paidMail: !!bill.paid, autoMail: !!bill.auto });
    else if (pp && pp.months >= 2) Object.assign(c, { due: nextDay(today, pp.day), src: 'guess' });
    c.pay = pp;
    c.auto = !!((pp && pp.auto) || c.autoMail);
    // Paid since the statement: Plaid's last payment after it was issued,
    // the email said paid, or a payment from the bank after the statement.
    const paidAmt = (c.lpd && c.si && c.lpd >= c.si ? c.lp || 0 : 0) + (pp && c.si && pp.last >= c.si && !(c.lpd && c.lpd >= pp.last) ? pp.amt : 0);
    c.paid = !!(c.paidMail || (c.sb != null && c.sb > 0 && paidAmt >= c.sb));
    // What still has to be paid by the due date.
    if (c.src === 'guess') c.owe = c.now != null && c.now > 0 ? c.now : 0;
    else c.owe = c.paid ? 0 : Math.max(0, (c.sb != null ? c.sb : (c.now || 0)) - (c.si ? paidAmt : 0));
    return c;
  });
}

// ---------- paydays ----------
function paydays(txs, today) {
  const by = new Map();
  for (const x of txs || []) {
    if (x[KIND] !== 'i' || !(x[AMT] < 0) || String(x[FL]).includes('c') || String(x[FL]).includes('p')) continue;
    if (-x[AMT] < 10000) continue; // under 100 dollars: interest, refunds
    const k = squash(String(x[NAME] || '').replace(/\d+/g, '')) || 'pay';
    const g = by.get(k) || { name: x[NAME] || 'your pay', ds: [], as: [] };
    g.ds.push(x[D]); g.as.push(-x[AMT]); by.set(k, g);
  }
  const out = [];
  for (const g of by.values()) {
    if (g.ds.length < 2) continue;
    const ds = [...new Set(g.ds)].sort();
    const gaps = ds.slice(1).map((d, i) => daysBetween(ds[i], d));
    const gap = median(gaps);
    let every = 0;
    if (gap >= 6 && gap <= 8) every = 7;
    else if (gap >= 13 && gap <= 16) every = 14;
    else if (gap >= 27 && gap <= 33) every = 30;
    if (!every) continue;
    const last = ds[ds.length - 1];
    let next = every === 30 ? nextDay(addDays(last, 20), Number(last.slice(8, 10))) : addDays(last, every);
    let guard = 0;
    while (next <= today && guard++ < 12) next = every === 30 ? nextDay(addDays(next, 20), Number(last.slice(8, 10))) : addDays(next, every);
    // A pay that stopped: last seen more than 2 gaps ago.
    if (daysBetween(last, today) > every * 2 + 3) continue;
    out.push({ name: String(g.name).slice(0, 40), every, next, amt: median(g.as), last, n: ds.length });
  }
  return out.sort((a, b) => (a.next < b.next ? -1 : 1));
}
// Every expected pay up to a day, from each source.
function paysUntil(pays, today, end) {
  const out = [];
  for (const p of pays) {
    let d = p.next; let guard = 0;
    while (d <= end && guard++ < 10) {
      out.push({ d, amt: p.amt, name: p.name });
      d = p.every === 30 ? nextDay(addDays(d, 20), Number(p.last.slice(8, 10))) : addDays(d, p.every);
    }
  }
  return out.filter((x) => x.d > today).sort((a, b) => (a.d < b.d ? -1 : 1));
}
const everySay = (e) => (e === 7 ? 'every week' : e === 14 ? 'every 2 weeks' : 'every month');

// ---------- warnings ----------
function cardWarnings({ nums = [], cards = [], txs = [], today }) {
  const out = [];
  const due = cards.filter((c) => c.due && c.owe > 0 && !c.paid && daysBetween(today, c.due) >= 0 && daysBetween(today, c.due) <= HORIZON).sort((a, b) => (a.due < b.due ? -1 : 1));
  for (const c of cards) if (c.od) out.push(`Your ${cardName(c)} is past due.`);
  if (!due.length) return out;
  // 1. Automatic payments from one account that does not have enough.
  const cashAccts = (nums || []).filter((a) => isCash(a) && a.usd !== 0);
  const byAcct = new Map();
  for (const c of due) {
    if (!c.auto || !c.pay) continue;
    const src = cashAccts.find((a) => a.m4 && a.m4 === c.pay.m4 && (!c.pay.bk || squash(a.bk) === squash(c.pay.bk))) || cashAccts.find((a) => c.pay.bk && squash(a.bk) === squash(c.pay.bk) && accounts.kindOf(a) === 'chk');
    if (!src) continue;
    const k = `${src.bk}|${src.m4}`;
    const g = byAcct.get(k) || { src, cs: [] };
    g.cs.push(c); byAcct.set(k, g);
  }
  for (const { src, cs } of byAcct.values()) {
    const have = cents(src.av != null ? src.av : src.cur);
    let run = 0;
    for (const c of cs) {
      run += c.owe;
      if (run > have) {
        const what = cs.length > 1 && cs.indexOf(c) > 0 ? `Your automatic card payments from your ${acctName(src)} come to ${dollars(run)} by ${daySay(c.due, today)}` : `Your ${cardName(c)} is paid automatically from your ${acctName(src)}: ${c.src === 'guess' ? 'about ' : ''}${dollars(c.owe)} ${c.src === 'guess' ? 'around' : 'on'} ${daySay(c.due, today)}`;
        out.push(`${what}, but that account has ${dollars(have)}. That is ${dollars(run - have)} short. Move money into it before then.`);
        break;
      }
    }
  }
  // 2 and 3. All card payments against checking and savings, plus the pay
  // that usually comes in before each due date.
  const cash = cashAccts.reduce((s, a) => s + cents(a.av != null ? a.av : (a.cur || 0)), 0);
  const pays = paydays(txs, today);
  const end = due[due.length - 1].due;
  const ins = paysUntil(pays, today, end);
  const later = paysUntil(pays, today, addDays(end, 35));
  const events = due.map((c) => ({ d: c.due, out: c.owe, c })).concat(ins.map((p) => ({ d: p.d, in: p.amt, p }))).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.out ? 1 : -1));
  let run = cash; let owedBy = 0;
  for (const e of events) {
    if (e.in) { run += e.in; continue; }
    run -= e.out; owedBy += e.out;
    if (run < 0) {
      const before = ins.filter((p) => p.d <= e.d);
      const nextPay = pays.length ? later.find((p) => p.d > e.d) || null : null;
      let why = `Your card payments due by ${daySay(e.d, today)} come to ${dollars(owedBy)}, and your checking and savings have ${dollars(cash)}`;
      if (before.length) why += `, plus about ${dollars(before.reduce((s, p) => s + p.amt, 0))} of pay that usually comes in before then`;
      why += `. That is about ${dollars(-run)} short.`;
      if (nextPay) why += ` Going by your pay the last months, your next pay, about ${dollars(nextPay.amt)} from ${nextPay.name}, should come ${daySay(nextPay.d, today)}, after the ${cardName(e.c)} is due.`;
      else if (!pays.length) why += ' I do not see a steady paycheck in your bank activity, so none is counted.';
      out.push(why);
      break;
    }
  }
  return out;
}

// ---------- what is said ----------
function oneSay(c, today) {
  const parts = [`${cap(cardName(c))}:`];
  if (c.src === 'statement' || c.src === 'email') {
    const word = c.src === 'statement' ? 'statement balance' : 'the bill in your email';
    if (c.paid) parts.push(`the last statement${c.sb ? ` of ${dollars(c.sb)}` : ''} is paid.`);
    else parts.push(`${c.sb != null ? `${word} ${dollars(c.sb)}` : 'a payment'}${c.owe && c.sb != null && c.owe < c.sb ? `, ${dollars(c.owe)} still to pay` : ''}, ${daysBetween(today, c.due) < 0 ? 'was due' : 'due'} ${daySay(c.due, today)}${c.min ? `; minimum payment ${dollars(c.min)}` : ''}.`);
  } else if (c.src === 'guess') {
    parts.push(`usually paid around the ${ordinal(Number(c.due.slice(8, 10)))} of the month, so about ${daySay(c.due, today)}. The exact due date and statement balance are not known.`);
  } else parts.push('the due date is not known.');
  if (c.now != null) parts.push(c.now < 0 ? `It has a credit of ${dollars(c.now)} now.` : `The balance now is ${dollars(c.now)}${c.left != null ? `, with ${dollars(c.left)} of credit left` : ''}.`);
  if (c.pay) parts.push(`${c.auto ? 'It is paid automatically' : 'It was last paid'} from your ${c.pay.bk || 'bank'} account${c.pay.m4 ? ` ending in ${spell4(c.pay.m4)}` : ''}${c.auto ? '' : ` on ${daySay(c.pay.last, today)}`}.`);
  return parts.join(' ');
}
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
function cardsSay(cards, today, warn = [], { need = [], liabOn = true } = {}) {
  if (!cards.length) return 'No credit card is linked. To add one, link the bank that gives the card on your website, under Money, Banks and budget.';
  const sorted = [...cards].sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1);
  const owedNow = cards.reduce((s, c) => s + Math.max(0, c.now || 0), 0);
  const soon = cards.filter((c) => c.due && c.owe > 0 && !c.paid && daysBetween(today, c.due) >= 0 && daysBetween(today, c.due) <= 30);
  const head = [`Credit cards${cards.length > 1 && cards.some((c) => c.due) ? ', the next one due first' : ''}.`];
  if (cards.length > 1) head.push(`You owe ${dollars(owedNow)} on your ${cards.length} cards together.`);
  if (soon.length) head.push(`To pay in the next 30 days: ${dollars(soon.reduce((s, c) => s + c.owe, 0))}.`);
  const body = sorted.map((c) => oneSay(c, today));
  const tail = [];
  if (warn.length) tail.push(`Warnings: ${warn.join(' ')}`);
  if (cards.some((c) => !c.src || c.src === 'guess')) tail.push(liabOn ? 'For exact due dates, turn on card alert emails from your card company.' : 'For exact statement balances and due dates, turn on card statements on your website, under Money, Banks and budget, or card alert emails from your card company.');
  for (const n of need || []) if (n.why === 'consent') tail.push(`To read ${n.bk} card statements, allow it once on your website: Money, Banks and budget, then "Allow card statements" next to ${n.bk}.`);
  return [...head, ...body, ...tail].join(' ');
}
// Paydays, said: "Your pay from Acme comes every 2 weeks, about 1,800 dollars; next about Friday, January 2."
function paySay(pays, today) {
  if (!pays.length) return 'I do not see a steady paycheck in your bank activity yet.';
  return pays.slice(0, 3).map((p) => `Pay from ${p.name} comes ${everySay(p.every)}, about ${dollars(p.amt)}; the next one about ${daySay(p.next, today)}.`).join(' ');
}

module.exports = { LIAB_KEY, liabFrom, liabAllowed, statements, issuerWords, payments, payPlan, cardList, paydays, paysUntil, cardWarnings, cardsSay, paySay, oneSay, nextDay };
