'use strict';
// Investment accounts (like Robinhood): what each one holds, what it is
// worth, and how much it went up or down today. Read-only, through Plaid's
// Investments product (/investments/holdings/get). Asked for only when the
// owner asks for investments, and kept (encrypted) for 15 minutes, so it
// uses few Plaid calls. Today's change: the price now (the same free quote
// the Today menu uses) against yesterday's close.

const accounts = require('./accounts');
const money = require('./money');

const INV_KEY = 'bankinv';
const FRESH_MS = 15 * 60 * 1000;
const MAX_HOLD = 25;
// Plaid answers that mean the owner must allow investments for that bank
// once, on the website (Plaid's update mode: no new link).
const NEEDS_CONSENT = /^(ADDITIONAL_CONSENT_REQUIRED|PRODUCTS_NOT_SUPPORTED|PRODUCT_NOT_ENABLED|INVALID_PRODUCT|ACCESS_NOT_GRANTED)$/;

const cents = (v) => Math.round(Number(v) * 100);
function dollars(c) {
  const v = Math.abs(Math.round(c));
  const d = Math.floor(v / 100).toLocaleString('en-US');
  const r = v % 100;
  return `${d} dollar${d === '1' ? '' : 's'}${r ? ` and ${r} cent${r === 1 ? '' : 's'}` : ''}`;
}
const spell4 = (m) => String(m || '').replace(/\D/g, '').slice(-4).split('').join(' ');
const KEEP = /^(ETF|S&P|REIT|USA|US|ADR|LLC|INC|CORP|NV|SA|PLC|AG|II|III|IV|SPDR|QQQ|VTI|VOO|SPY|NASDAQ)$/;
// "APPLE INC" -> "Apple", "VANGUARD S&P 500 ETF" -> "Vanguard S&P 500 E T F".
function nameSay(s) {
  let t = String(s || '').replace(/[^\p{L}\p{N} .,'&-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (t === t.toUpperCase()) t = t.split(' ').map((w) => (KEEP.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
  t = t.replace(/,?\s+(Inc|Corp|Corporation|Co|Ltd|Plc|LLC|N\.?V|S\.?A|Class [A-C]|Cl [A-C]|Common Stock|Ordinary Shares)\.?$/i, '').replace(/,?\s+(Inc|Corp)\.?$/i, '');
  return t.replace(/\bETF\b/g, 'E T F').replace(/\bREIT\b/g, 'R E I T').replace(/\bADR\b/g, 'A D R');
}
const sharesSay = (q) => {
  const n = Math.round(Number(q) * 1000) / 1000;
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 3 })} share${n === 1 ? '' : 's'}`;
};
const pct = (chg, value) => {
  const base = value - chg;
  if (!(base > 0)) return '';
  const p = Math.round((Math.abs(chg) / base) * 1000) / 10;
  return `, ${p.toLocaleString('en-US')} percent`;
};
const moveSay = (c, value) => (c === 0 ? 'unchanged' : `${c > 0 ? 'up' : 'down'} ${dollars(c)}${pct(c, value)}`);

// Plaid's answer for one bank -> plain numbers (no account numbers).
function fromPlaid(j, bankName, today) {
  const secs = new Map((j.securities || []).map((x) => [x.security_id, x]));
  const out = [];
  for (const a of j.accounts || []) {
    if (accounts.kindOf({ type: a.type, sub: a.subtype }) !== 'inv') continue;
    const hs = (j.holdings || []).filter((h) => h.account_id === a.account_id).map((h) => {
      const s = secs.get(h.security_id) || {};
      const cash = !!s.is_cash_equivalent || s.type === 'cash';
      // Plaid's own day change: the bank's price today against yesterday's close.
      const own = !cash && Number.isFinite(s.close_price) && Number.isFinite(h.institution_price) && h.institution_price_as_of === today && s.close_price_as_of && s.close_price_as_of < today
        ? cents((h.institution_price - s.close_price) * (Number(h.quantity) || 0)) : null;
      return { n: nameSay(s.name || s.ticker_symbol || 'An investment'), tk: cash ? '' : String(s.ticker_symbol || '').replace(/[^A-Z0-9.\-]/gi, '').slice(0, 12), q: Number(h.quantity) || 0, v: cents(h.institution_value || 0), cash, prev: Number.isFinite(s.close_price) ? s.close_price : null, chg: own };
    }).sort((x, y) => y.v - x.v).slice(0, MAX_HOLD);
    const bal = a.balances || {};
    out.push({ bk: String(bankName || 'Your bank').slice(0, 30), m4: String(a.mask || '').replace(/\D/g, '').slice(-4), sub: String(a.subtype || '').toLowerCase().slice(0, 30), v: Number.isFinite(Number(bal.current)) ? cents(bal.current) : hs.reduce((s, h) => s + h.v, 0), hs });
  }
  return out;
}
// Today's move for every holding with a ticker, from a live quote.
async function withQuotes(accts, quote, waitMs) {
  if (!quote) return accts;
  const tks = [...new Set(accts.flatMap((a) => a.hs.filter((h) => h.tk).map((h) => h.tk)))].slice(0, 15);
  const got = new Map();
  await Promise.race([
    Promise.all(tks.map(async (tk) => { try { const q = await quote(tk); if (q && Number.isFinite(q.price) && Number.isFinite(q.prev)) got.set(tk, q); } catch { /* no quote: no move for it */ } })),
    new Promise((res) => setTimeout(res, waitMs)),
  ]);
  for (const a of accts) {
    for (const h of a.hs) {
      const q = h.tk && got.get(h.tk);
      if (!q) continue;
      h.chg = cents((q.price - q.prev) * h.q);
      h.v = cents(q.price * h.q);
      a.live = true;
    }
    // With live prices, the account is worth its holdings now.
    if (a.live && a.hs.length) a.v = a.hs.reduce((sum, h) => sum + h.v, 0);
  }
  return accts;
}
function holdSay(h) {
  if (h.cash) return `Cash: ${dollars(h.v)}.`;
  return `${h.n}, ${sharesSay(h.q)}, ${dollars(h.v)}${h.chg != null ? `, ${moveSay(h.chg, h.v)} today` : ''}.`;
}
function accountSay(a, { many = false } = {}) {
  const sub = { brokerage: ', a brokerage account', ira: ', an I R A', roth: ', a Roth I R A', '401k': ', a 4 0 1 k' }[a.sub] || '';
  const value = a.v;
  const moves = a.hs.filter((h) => h.chg != null);
  const chg = moves.reduce((s, h) => s + h.chg, 0);
  const parts = [`${a.bk} investment account${a.m4 ? ` ending in ${spell4(a.m4)}` : ''}${sub}: worth ${dollars(value)}.`];
  if (moves.length) parts.push(`Today it is ${moveSay(chg, value)}${moves.length < a.hs.filter((h) => !h.cash).length ? ', from the investments with a price today' : ''}.`);
  const inv = a.hs.filter((h) => !h.cash);
  const cash = a.hs.filter((h) => h.cash);
  if (inv.length) {
    const top = inv.slice(0, many ? 5 : 8);
    parts.push(`It holds ${inv.length === 1 ? '1 investment' : `${inv.length} investments`}${inv.length > 1 ? ', biggest first' : ''}: ${top.map(holdSay).join(' ')}`);
    const rest = inv.slice(top.length);
    if (rest.length) parts.push(`And ${rest.length} more, worth ${dollars(rest.reduce((s, h) => s + h.v, 0))} together.`);
  } else if (!cash.length) parts.push('No holdings were listed by the bank.');
  if (cash.length) parts.push(`Cash: ${dollars(cash.reduce((s, h) => s + h.v, 0))}.`);
  return parts.join(' ');
}
// Every investment account, then all of them together (and the same
// investment held in several accounts, combined).
function investSay(accts) {
  if (!accts.length) return '';
  const parts = accts.map((a) => accountSay(a, { many: accts.length > 1 }));
  if (accts.length > 1) {
    const value = accts.reduce((s, a) => s + a.v, 0);
    const moves = accts.flatMap((a) => a.hs.filter((h) => h.chg != null));
    const chg = moves.reduce((s, h) => s + h.chg, 0);
    parts.push(`All your investments together: worth ${dollars(value)}${moves.length ? `, ${moveSay(chg, value)} today` : ''}.`);
    const by = new Map();
    for (const h of accts.flatMap((a) => a.hs.filter((x) => !x.cash))) {
      const k = h.tk || h.n;
      const o = by.get(k) || { ...h, q: 0, v: 0, chg: h.chg == null ? null : 0 };
      o.q += h.q; o.v += h.v; if (o.chg != null && h.chg != null) o.chg += h.chg; else o.chg = null;
      by.set(k, o);
    }
    const shared = [...by.values()].filter((h) => accts.filter((a) => a.hs.some((x) => (x.tk || x.n) === (h.tk || h.n))).length > 1).sort((x, y) => y.v - x.v);
    if (shared.length) parts.push(`Held in more than one account, combined: ${shared.slice(0, 5).map(holdSay).join(' ')}`);
  }
  return parts.join(' ');
}

// The investment accounts from every linked bank that has one.
async function investments({ plaid, store, nums, items, now = () => Date.now(), quote = null, waitMs = 5500, force = false, log = () => {} }) {
  const today = money.todayIso(now());
  const invBanks = new Set((nums || []).filter((a) => accounts.kindOf(a) === 'inv').map((a) => String(a.bk || '')));
  const which = (items || []).filter((it) => invBanks.has(String(it.name || 'Your bank').slice(0, 30)));
  if (!which.length) return { accts: [], need: [], none: true };
  const saved = store ? await store.get(INV_KEY).catch(() => null) : null;
  if (!force && saved && now() - Number(saved.t || 0) < FRESH_MS && Array.isArray(saved.accts)) return { accts: saved.accts, need: saved.need || [], cached: true };
  const start = now();
  const left = () => Math.max(500, waitMs - (now() - start));
  const need = []; const slow = []; let accts = [];
  await Promise.all(which.map(async (it) => {
    const r = await Promise.race([plaid.holdings(it.at).then((j) => ({ j }), (e) => ({ e })), new Promise((res) => setTimeout(() => res({ late: true }), left()))]);
    const name = String(it.name || 'Your bank').slice(0, 30);
    if (r.late) { slow.push(name); return; }
    if (r.e) {
      const code = String(r.e.code || '');
      log('bank-invest-fail', { code });
      if (NEEDS_CONSENT.test(code)) need.push({ bk: name, id: it.id, why: 'consent' });
      else if (code === 'PRODUCT_NOT_READY') need.push({ bk: name, why: 'wait' });
      else if (code === 'ITEM_LOGIN_REQUIRED') need.push({ bk: name, why: 'login' });
      else slow.push(name);
      return;
    }
    accts = accts.concat(fromPlaid(r.j, name, today));
  }));
  accts = await withQuotes(accts, quote, Math.max(800, Math.min(3500, left())));
  if (store && (accts.length || need.length)) await store.set(INV_KEY, { t: now(), accts, need }).catch(() => {});
  return { accts, need, slow };
}
function needSay(need) {
  return (need || []).map((n) => (n.why === 'consent'
    ? `To hear what your ${n.bk} account holds, allow investments for ${n.bk} once: on your website, go to Money, Banks and budget, and click "Allow investments" next to ${n.bk}.`
    : n.why === 'wait' ? `Plaid is still getting your ${n.bk} investments. Please try again in a few minutes.`
      : `${n.bk} needs you to sign in again. On your website, go to Money, Banks and budget to reconnect it.`)).join(' ');
}

module.exports = { INV_KEY, NEEDS_CONSENT, nameSay, fromPlaid, withQuotes, investSay, accountSay, investments, needSay };
