'use strict';
// A budget for every kind of spending (envelope budgeting), by phone and on
// the website. Read-only like the rest of the money part: "moving" money
// here only changes the plan's numbers between two categories; no money
// ever moves between accounts.
//
// How it works (December 21, from the owner's request):
// - A plan: how much a month for each category (groceries, hardware...).
// - "Make a plan": from what was really spent in the last full months, each
//   category rounded up to 10 dollars, so it is a plan that fits real life.
// - Each month: available = plan + money moved in or out this month
//   + (with rollover on) what was left in that category last month.
// - When one category runs over, a category with money to spare is found:
//   its spare is what is left beyond what it still needs for the rest of
//   the month at its own pace. The owner is offered that move.
// - Store rules: "Lowe's is hardware" puts every charge there in that
//   category, past ones too.
// - 50/30/20 check: needs, wants and what is kept, as a share of income.
//
// Saved in the sealed store key "budget" (encrypted), small: amounts in
// cents, category codes, and store names the owner typed.

const money = require('./money');

const BUDGET_KEY = 'budget';
const MAX_MOVES = 40;
const MAX_RULES = 40;
const CENT_MAX = 100000000; // a million dollars
const CODES = new Set(money.CATS.map(([k]) => k));
const NAME = (k) => money.KIND_NAME[k] || 'other';
const D = 0; const AMT = 1; const KIND = 2; const NAMEF = 3;

async function load(store) {
  const v = (store && await store.get(BUDGET_KEY).catch(() => null)) || {};
  const plan = {};
  for (const [k, c] of Object.entries(v.plan && typeof v.plan === 'object' ? v.plan : {})) if (CODES.has(k) && Number.isFinite(c) && c > 0) plan[k] = Math.min(Math.round(c), CENT_MAX);
  const rules = {};
  for (const [k, c] of Object.entries(v.rules && typeof v.rules === 'object' ? v.rules : {})) if (CODES.has(c) && k) rules[k] = c;
  return {
    plan,
    // Leftover rolls into next month unless turned off (as YNAB, Goodbudget
    // "Add" and Monarch's rollover do).
    roll: v.roll === undefined ? true : !!v.roll,
    alertPct: Number.isFinite(v.alertPct) ? Math.max(0, Math.min(100, Math.round(v.alertPct))) : 80,
    moves: (Array.isArray(v.moves) ? v.moves : []).filter((m) => m && CODES.has(m.f) && CODES.has(m.to) && m.c > 0 && /^\d{4}-\d{2}$/.test(m.ym)).slice(-MAX_MOVES),
    rules,
    // The first month with a plan: money rolls over only from then on.
    since: /^\d{4}-\d{2}$/.test(v.since || '') ? v.since : '',
    // The owner's own organization (December 22):
    // - mplan: a different plan for one past month ({ '2026-11': { g: 30000 } }).
    // - tx: one charge put in another category, by its id.
    // - merge: one category counted as another ("restaurants are groceries").
    // - skip: categories left out of the budget (like rent).
    mplan: cleanMplan(v.mplan),
    tx: Object.fromEntries(Object.entries(v.tx && typeof v.tx === 'object' ? v.tx : {}).filter(([id, c]) => id && id.length < 80 && CODES.has(c)).slice(-MAX_TX)),
    merge: Object.fromEntries(Object.entries(v.merge && typeof v.merge === 'object' ? v.merge : {}).filter(([f, to]) => CODES.has(f) && CODES.has(to) && f !== to)),
    skip: (Array.isArray(v.skip) ? v.skip : []).filter((k) => CODES.has(k)),
    t: Number(v.t) || 0,
  };
}
const MAX_TX = 150;
function cleanMplan(m) {
  const out = {};
  for (const [ym, o] of Object.entries(m && typeof m === 'object' ? m : {}).sort().slice(-12)) {
    if (!/^\d{4}-\d{2}$/.test(ym) || !o || typeof o !== 'object') continue;
    const p = {};
    for (const [k, c] of Object.entries(o)) if (CODES.has(k) && Number.isFinite(c) && c >= 0) p[k] = Math.min(Math.round(c), CENT_MAX);
    out[ym] = p;
  }
  return out;
}
async function save(store, b, nowMs = Date.now()) {
  if (Object.keys(b.plan || {}).length && !b.since) b.since = ymOf(money.todayIso(nowMs));
  const out = { plan: b.plan, since: b.since || '', roll: !!b.roll, alertPct: b.alertPct, moves: b.moves.slice(-MAX_MOVES), rules: Object.fromEntries(Object.entries(b.rules).slice(0, MAX_RULES)), mplan: cleanMplan(b.mplan), tx: Object.fromEntries(Object.entries(b.tx || {}).slice(-MAX_TX)), merge: b.merge || {}, skip: b.skip || [], t: Date.now() };
  await store.set(BUDGET_KEY, out);
  return out;
}

// ---------- categories ----------
// The owner's store rules first ("Lowe's is hardware"), then the bank's kind.
// Then one charge moved by hand, then a category counted as another.
// Takes the budget (or, as before, just the store rules).
function withRules(txs, b) {
  const o = b && (b.rules || b.tx || b.merge) ? b : { rules: b || {} };
  const r = o.rules || {}; const one = o.tx || {}; const mg = o.merge || {};
  if (!Object.keys(r).length && !Object.keys(one).length && !Object.keys(mg).length) return txs;
  return txs.map((x) => {
    if (x[KIND] === 'x' || x[KIND] === 'i') return x;
    let k = one[x[6]] || r[money.squash(x[NAMEF])] || x[KIND];
    if (mg[k]) k = mg[k];
    return k !== x[KIND] ? Object.assign(x.slice(), { [KIND]: k }) : x;
  });
}
// "groceries", "the hardware store", "tzedakah", or its number ("12").
function findCat(said) {
  const s = String(said || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) { const c = money.CATS[Number(s) - 1]; return c ? c[0] : null; }
  let best = null; let score = 0;
  for (const [k, name, , words] of money.CATS) {
    const all = `${name} ${words}`.toLowerCase();
    let sc = 0;
    if (s === name) sc = 100;
    for (const w of s.split(' ')) if (w.length >= 3 && new RegExp(`\\b${w}`).test(all)) sc += w.length;
    // Two-word names ("home depot", "car repair") count more.
    for (const ph of words.split(' ').map((_, i, a) => `${a[i]} ${a[i + 1] || ''}`.trim())) if (ph.includes(' ') && s.includes(ph)) sc += 10;
    if (sc > score) { score = sc; best = k; }
  }
  return score >= 3 ? best : null;
}

// ---------- months ----------
const ymOf = (iso) => String(iso).slice(0, 7);
function daysIn(ym) { const d = new Date(`${ym}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.getUTCDate(); }
function spentBy(txs, ym, skip = []) {
  const by = {};
  for (const x of txs) if (ymOf(x[D]) === ym && x[KIND] !== 'x' && x[KIND] !== 'i' && !skip.includes(x[KIND])) by[x[KIND]] = (by[x[KIND]] || 0) + x[AMT];
  return by;
}
// The full months the saved charges cover (oldest charge by the 3rd).
function fullMonths(txs, nowMs, max = 3) {
  const today = money.todayIso(nowMs);
  const oldest = txs.length ? txs.reduce((a, x) => (x[D] < a ? x[D] : a), today) : today;
  const out = [];
  let ym = money.prevMonthOf(today);
  while (out.length < max && `${ym}-03` >= oldest) { out.push(ym); ym = money.prevMonthOf(`${ym}-15`); }
  return out;
}

// ---------- make a plan ----------
// Average of the last full months (up to 3), each category rounded up to
// 10 dollars; categories under 10 dollars a month are left out. If there
// is no full month yet, this month so far, stretched to a whole month.
function suggest(txs, nowMs) {
  const months = fullMonths(txs, nowMs);
  const plan = {};
  let basis = months.length;
  if (months.length) {
    const sum = {};
    for (const ym of months) for (const [k, c] of Object.entries(spentBy(txs, ym))) sum[k] = (sum[k] || 0) + c;
    for (const [k, c] of Object.entries(sum)) { const avg = c / months.length; if (avg >= 1000) plan[k] = Math.ceil(avg / 1000) * 1000; }
  } else {
    const today = money.todayIso(nowMs);
    const ym = ymOf(today);
    const day = Number(today.slice(8, 10));
    if (day >= 7) for (const [k, c] of Object.entries(spentBy(txs, ym))) { const m = (c / day) * daysIn(ym); if (m >= 1000) plan[k] = Math.ceil(m / 1000) * 1000; }
    basis = 0;
  }
  // Old one-letter codes are folded into their newer category.
  for (const [old, k] of [['u', 'ut'], ['v', 'sv'], ['h', 'hw']]) if (plan[old]) { plan[k] = (plan[k] || 0) + plan[old]; delete plan[old]; }
  for (const k of Object.keys(plan)) if (!CODES.has(k)) delete plan[k];
  return { plan, months: basis };
}
const sumOf = (o) => Object.values(o).reduce((a, b) => a + b, 0);
// To fit a monthly total: wants are cut first (evenly), then everything.
function fitTo(plan, total) {
  const out = { ...plan };
  const all = sumOf(out);
  if (!total || all <= total) return out;
  let over = all - total;
  const wants = Object.keys(out).filter((k) => money.CAT_GROUP[k] === 'want');
  const wsum = wants.reduce((a, k) => a + out[k], 0);
  if (wsum) {
    const cut = Math.min(over, wsum);
    for (const k of wants) out[k] = Math.max(0, Math.floor((out[k] - (cut * out[k]) / wsum) / 500) * 500);
    over = sumOf(out) - total;
  }
  if (over > 0) { const s2 = sumOf(out); for (const k of Object.keys(out)) out[k] = Math.max(0, Math.floor((out[k] * total) / s2 / 500) * 500); }
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

// ---------- this month ----------
function status(b, txs, nowMs) {
  const today = money.todayIso(nowMs);
  const ym = ymOf(today);
  const day = Number(today.slice(8, 10));
  const dim = daysIn(ym);
  const skip = b.skip || [];
  const spent = spentBy(txs, ym, skip);
  const lastYm = money.prevMonthOf(today);
  const lastSpent = spentBy(txs, lastYm, skip);
  const covered = txs.some((x) => x[D] <= `${lastYm}-03`);
  const adj = {};
  for (const m of b.moves) if (m.ym === ym) { adj[m.f] = (adj[m.f] || 0) - m.c; adj[m.to] = (adj[m.to] || 0) + m.c; }
  const keys = new Set([...Object.keys(b.plan), ...Object.keys(adj)]);
  const rows = [];
  for (const k of keys) {
    const plan = b.plan[k] || 0;
    const lastAdj = b.moves.filter((m) => m.ym === lastYm).reduce((a, m) => a + (m.to === k ? m.c : m.f === k ? -m.c : 0), 0);
    const roll = b.roll && covered && plan && b.since && lastYm >= b.since ? Math.max(0, plan + lastAdj - (lastSpent[k] || 0)) : 0;
    const avail = plan + (adj[k] || 0) + roll;
    const sp = Math.max(0, spent[k] || 0);
    const left = avail - sp;
    // What it still needs this month at its own plan pace.
    const need = Math.round((plan * (dim - day)) / dim);
    rows.push({ k, name: NAME(k), plan, moved: adj[k] || 0, roll, avail, spent: sp, left, spare: Math.max(0, left - need), pct: avail > 0 ? Math.round((sp / avail) * 100) : (sp ? 999 : 0) });
  }
  // Spending in a category with no plan: shown as "not in the plan".
  const unplanned = Object.entries(spent).filter(([k, c]) => !keys.has(k) && c > 0).map(([k, c]) => ({ k, name: NAME(k), spent: c })).sort((a, b2) => b2.spent - a.spent);
  rows.sort((a, b2) => b2.avail - a.avail);
  return { ym, day, dim, rows, unplanned, total: sumOf(b.plan), spentAll: sumOf(Object.fromEntries(Object.entries(spent).filter(([, c]) => c > 0))) };
}
// One move that would cover a category that is over (or will be, at its
// pace): from the category with the most to spare. Rounded up to 5 dollars.
function suggestMove(st) {
  const over = st.rows.filter((r) => r.left < 0).sort((a, b) => a.left - b.left);
  for (const to of over) {
    const from = st.rows.filter((r) => r.k !== to.k && r.spare >= 500).sort((a, b) => b.spare - a.spare)[0];
    if (!from) continue;
    const c = Math.min(Math.ceil(-to.left / 500) * 500, Math.floor(from.spare / 500) * 500);
    if (c > 0) return { f: from.k, to: to.k, c, fromName: from.name, toName: to.name, short: -to.left };
  }
  return null;
}
async function move(store, b, from, to, cents, nowMs) {
  if (!CODES.has(from) || !CODES.has(to) || from === to) throw Object.assign(new Error('bad move'), { kind: 'bad-move' });
  const c = Math.round(cents);
  if (!(c > 0) || c > CENT_MAX) throw Object.assign(new Error('bad amount'), { kind: 'bad-amount' });
  b.moves.push({ ym: ymOf(money.todayIso(nowMs)), f: from, to, c, t: nowMs });
  await save(store, b, nowMs);
  return b;
}
async function setCat(store, b, k, cents, nowMs = Date.now()) {
  if (!CODES.has(k)) throw Object.assign(new Error('bad category'), { kind: 'bad-cat' });
  const c = Math.round(cents);
  if (!Number.isFinite(c) || c < 0 || c > CENT_MAX) throw Object.assign(new Error('bad amount'), { kind: 'bad-amount' });
  if (c) b.plan[k] = c; else delete b.plan[k];
  await save(store, b, nowMs);
  return b;
}
// ---------- past months, and the owner's own organization ----------
// A month that is over: its plan (with any change made for that month),
// money moved in it, and what was really spent.
function monthStatus(b, txs, ym) {
  const plan = { ...b.plan, ...((b.mplan || {})[ym] || {}) };
  for (const k of Object.keys(plan)) if (!plan[k]) delete plan[k];
  const spent = spentBy(txs, ym, b.skip || []);
  const adj = {};
  for (const m of b.moves) if (m.ym === ym) { adj[m.f] = (adj[m.f] || 0) - m.c; adj[m.to] = (adj[m.to] || 0) + m.c; }
  const keys = new Set([...Object.keys(plan), ...Object.keys(adj), ...Object.keys(spent).filter((k) => spent[k] > 0)]);
  const rows = [...keys].map((k) => {
    const avail = (plan[k] || 0) + (adj[k] || 0);
    const sp = Math.max(0, spent[k] || 0);
    return { k, name: NAME(k), plan: plan[k] || 0, moved: adj[k] || 0, roll: 0, avail, spent: sp, left: avail - sp, pct: avail > 0 ? Math.round((sp / avail) * 100) : 0 };
  }).sort((a, c) => c.spent - a.spent || c.avail - a.avail);
  return { ym, rows, total: sumOf(plan), spentAll: sumOf(Object.fromEntries(Object.entries(spent).filter(([, c]) => c > 0))), changed: Object.keys((b.mplan || {})[ym] || {}).length > 0 };
}
function monthSay(st, page = 0, per = 5) {
  const name = money.monthNameOf(st.ym);
  const rows = st.rows.filter((r) => r.avail || r.spent);
  if (!rows.length) return { text: `I have no spending for ${name}.`, more: false };
  const part = rows.slice(page * per, page * per + per);
  const head = page ? '' : `${name}: you spent ${R(st.spentAll)}${st.total ? `, with a plan of ${R(st.total)}${st.changed ? ', as you changed it for that month' : ''}. ${st.spentAll > st.total ? `That is ${R(st.spentAll - st.total)} over.` : `${R(st.total - st.spentAll)} was left.`}` : '.'} `;
  return { text: `${head}${part.map(rowSay).join(' ').replace(/ left\./g, ' left over.')}`, more: rows.length > (page + 1) * per };
}
async function setMonthCat(store, b, ym, k, cents, nowMs = Date.now()) {
  if (!CODES.has(k) || !/^\d{4}-\d{2}$/.test(ym)) throw Object.assign(new Error('bad category'), { kind: 'bad-cat' });
  const c = Math.round(cents);
  if (!Number.isFinite(c) || c < 0 || c > CENT_MAX) throw Object.assign(new Error('bad amount'), { kind: 'bad-amount' });
  b.mplan = b.mplan || {};
  b.mplan[ym] = { ...(b.mplan[ym] || {}), [k]: c };
  await save(store, b, nowMs);
  return b;
}
async function setTxCat(store, b, id, k, nowMs = Date.now()) {
  if (!id || !CODES.has(k)) throw Object.assign(new Error('bad category'), { kind: 'bad-cat' });
  b.tx = { ...(b.tx || {}) };
  delete b.tx[id];
  b.tx[id] = k;
  await save(store, b, nowMs);
  return b;
}
async function setMerge(store, b, from, to, nowMs = Date.now()) {
  if (!CODES.has(from) || (to && !CODES.has(to)) || from === to) throw Object.assign(new Error('bad category'), { kind: 'bad-cat' });
  b.merge = { ...(b.merge || {}) };
  // "Restaurants are groceries": anything counted as restaurants follows too.
  if (to) { for (const [f, t] of Object.entries(b.merge)) if (t === from) b.merge[f] = to; b.merge[from] = to; delete b.merge[to]; } else delete b.merge[from];
  await save(store, b, nowMs);
  return b;
}
async function toggleSkip(store, b, k, nowMs = Date.now()) {
  if (!CODES.has(k)) throw Object.assign(new Error('bad category'), { kind: 'bad-cat' });
  const on = !(b.skip || []).includes(k);
  b.skip = on ? [...(b.skip || []), k] : b.skip.filter((x) => x !== k);
  await save(store, b, nowMs);
  return on;
}
async function resetOwn(store, b, nowMs = Date.now()) {
  b.merge = {}; b.skip = []; b.tx = {}; b.rules = {}; b.mplan = {};
  await save(store, b, nowMs);
  return b;
}
function ownSay(b) {
  const parts = [];
  const mg = Object.entries(b.merge || {});
  if (mg.length) parts.push(`Counted as another category: ${mg.map(([f, t]) => `${NAME(f)} as ${NAME(t)}`).join('; ')}.`);
  if ((b.skip || []).length) parts.push(`Left out of the budget: ${b.skip.map(NAME).join(', ')}.`);
  const rl = Object.entries(b.rules || {});
  if (rl.length) parts.push(`${rl.length} store${rl.length === 1 ? ' is' : 's are'} always put in a category you chose (the list is on your website).`);
  const n = Object.keys(b.tx || {}).length;
  if (n) parts.push(`${n} charge${n === 1 ? ' was' : 's were'} moved to another category by you.`);
  const ms = Object.keys(b.mplan || {}).sort();
  if (ms.length) parts.push(`You changed the plan for ${ms.map(money.monthNameOf).join(' and ')}.`);
  return parts.length ? parts.join(' ') : 'Your categories are the way the banks sort them. You have not changed anything yet.';
}

async function addRule(store, b, storeNameSaid, k, nowMs = Date.now()) {
  const key = money.squash(storeNameSaid);
  if (!key || !CODES.has(k)) throw Object.assign(new Error('bad rule'), { kind: 'bad-rule' });
  if (!b.rules[key] && Object.keys(b.rules).length >= MAX_RULES) throw Object.assign(new Error('full'), { kind: 'full' });
  b.rules[key] = k;
  await save(store, b, nowMs);
  return b;
}

// ---------- spoken ----------
const R = (c) => { const d = Math.round(Math.abs(c) / 100).toLocaleString('en-US'); return `${d} dollar${d === '1' ? '' : 's'}`; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function rowSay(r) {
  if (!r.avail && r.spent) return `${cap(r.name)}: ${R(r.spent)} spent, with nothing planned.`;
  const extra = r.moved ? ` (${r.moved > 0 ? `${R(r.moved)} moved in` : `${R(-r.moved)} moved out`})` : '';
  const roll = r.roll ? ` including ${R(r.roll)} left from last month` : '';
  if (r.left < 0) return `${cap(r.name)}: ${R(r.spent)} of ${R(r.avail)}${roll}${extra}. That is ${R(-r.left)} over.`;
  return `${cap(r.name)}: ${R(r.spent)} of ${R(r.avail)}${roll}${extra}. ${R(r.left)} left.`;
}
// The top of the budget page: totals, what is over or close, and a move.
function headSay(b, st, set = {}) {
  if (!Object.keys(b.plan).length) {
    return `You do not have a plan for each kind of spending yet. So far this month you spent ${R(st.spentAll)}. To make a plan from what you really spend, press 3.`;
  }
  const avail = st.rows.reduce((a, r) => a + r.avail, 0);
  const parts = [`Your plan is ${R(st.total)} a month in ${Object.keys(b.plan).length} categories. So far this month you spent ${R(st.spentAll)}.`];
  if (set.budget && set.budget !== st.total) parts.push(set.budget > st.total ? `Your monthly budget of ${R(set.budget)} leaves ${R(set.budget - st.total)} not planned, for savings or extras.` : `That is ${R(st.total - set.budget)} more than your monthly budget of ${R(set.budget)}.`);
  const over = st.rows.filter((r) => r.left < 0);
  const near = st.rows.filter((r) => r.left >= 0 && r.avail && r.pct >= b.alertPct);
  if (over.length) parts.push(`Over: ${over.map((r) => `${r.name}, by ${R(-r.left)}`).join('; ')}.`);
  if (near.length) parts.push(`Close to the limit: ${near.map((r) => `${r.name}, ${r.pct} percent used`).join('; ')}.`);
  if (!over.length && !near.length) parts.push(`Every category is within its plan, with ${R(avail - st.rows.reduce((a, r) => a + Math.min(r.spent, r.avail), 0))} left in all.`);
  if (st.unplanned.length) parts.push(`Not in the plan: ${st.unplanned.slice(0, 3).map((u) => `${u.name}, ${R(u.spent)}`).join('; ')}.`);
  const mv = suggestMove(st);
  if (mv) parts.push(`${cap(mv.fromName)} has money to spare. To move ${R(mv.c)} from ${mv.fromName} to ${mv.toName}, press 2.`);
  return parts.join(' ');
}
function rowsSay(st, page = 0, per = 4) {
  const rows = st.rows.filter((r) => r.avail || r.spent);
  if (!rows.length) return { text: 'There is no category in your plan yet.', more: false };
  const part = rows.slice(page * per, page * per + per);
  if (!part.length) return { text: 'That was every category.', more: false };
  return { text: part.map(rowSay).join(' '), more: rows.length > (page + 1) * per };
}
function planSay(plan, months) {
  const l = Object.entries(plan).sort((a, b) => b[1] - a[1]);
  if (!l.length) return 'There is not enough spending yet to make a plan. Banks send charges over the first days after linking; please try again in a few days.';
  const from = months ? `from your last ${months === 1 ? 'full month' : `${months} full months`}` : 'from this month so far';
  return `Here is a plan ${from}: ${R(sumOf(plan))} a month. ${l.map(([k, c]) => `${NAME(k)}, ${R(c)}`).join('. ')}.`;
}
// The 50/30/20 check: needs, wants (and charity), and what is kept, as a
// share of the income this month (or last month's, early in the month).
function fiftySay(txs, nowMs) {
  const today = money.todayIso(nowMs);
  let ym = ymOf(today);
  const inc = (m) => txs.filter((x) => ymOf(x[D]) === m && x[KIND] === 'i').reduce((a, x) => a - x[AMT], 0);
  let income = inc(ym);
  if (income <= 0 || Number(today.slice(8, 10)) < 20) { const lm = money.prevMonthOf(today); if (inc(lm) > 0) { ym = lm; income = inc(lm); } }
  if (income <= 0) return 'I do not see pay or other income in your linked accounts, so I cannot do the 50, 30, 20 check.';
  const by = spentBy(txs, ym);
  const g = { need: 0, want: 0, give: 0, debt: 0 };
  for (const [k, c] of Object.entries(by)) g[money.CAT_GROUP[k] || 'want'] += Math.max(0, c);
  const pct = (c) => Math.round((c / income) * 100);
  const kept = income - g.need - g.want - g.give - g.debt;
  return `In ${money.monthNameOf(ym)}, ${R(income)} came in. Needs, like groceries, rent, utilities and tuition: ${pct(g.need)} percent. Wants, like restaurants and shopping: ${pct(g.want)} percent.${g.give ? ` Charity: ${pct(g.give)} percent.` : ''}${g.debt ? ` Loan payments: ${pct(g.debt)} percent.` : ''} ${kept >= 0 ? `Kept: ${pct(kept)} percent.` : `You spent ${R(-kept)} more than came in.`} A common guide is 50 percent needs, 30 percent wants, and 20 percent kept or paying debt.`;
}
// One category: this month, last month, and its biggest stores.
function catSay(txs, k, nowMs) {
  const today = money.todayIso(nowMs);
  const ym = ymOf(today); const lm = money.prevMonthOf(today);
  const mine = txs.filter((x) => x[KIND] === k && x[AMT] > 0);
  if (!mine.length) return `I do not see any ${NAME(k)} charges in the last 3 months.`;
  const sum = (m) => mine.filter((x) => ymOf(x[D]) === m).reduce((a, x) => a + x[AMT], 0);
  // "Shoprite" and "ShopRite" are one store.
  const stores = {};
  for (const x of mine.filter((y) => ymOf(y[D]) === ym || ymOf(y[D]) === lm)) {
    const key = money.squash(x[NAMEF]) || 'a store';
    const e = stores[key] || (stores[key] = { n: x[NAMEF] || 'a store', c: 0 });
    if (/[a-z][A-Z]/.test(x[NAMEF] || '')) e.n = x[NAMEF];
    e.c += x[AMT];
  }
  const top = Object.values(stores).sort((a, b) => b.c - a.c).slice(0, 3).map((e) => [e.n, e.c]);
  return `${cap(NAME(k))}: ${R(sum(ym))} so far this month, and ${R(sum(lm))} in ${money.monthNameOf(lm)}.${top.length ? ` Most at ${top.map(([n, c]) => `${n}, ${R(c)}`).join('; ')}.` : ''}`;
}
// Every category this month, biggest first ("hear what you spent in the
// grocery and the hardware store").
function catsSay(txs, nowMs, page = 0, per = 6) {
  const by = Object.entries(spentBy(txs, ymOf(money.todayIso(nowMs)))).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
  if (!by.length) return { text: 'There is no spending so far this month.', more: false };
  const part = by.slice(page * per, page * per + per);
  if (!part.length) return { text: 'That was every category.', more: false };
  return { text: `${page ? '' : 'This month by category: '}${part.map(([k, c]) => `${NAME(k)}, ${R(c)}`).join('. ')}.`, more: by.length > (page + 1) * per };
}

module.exports = { BUDGET_KEY, MAX_RULES, MAX_TX, monthStatus, monthSay, setMonthCat, setTxCat, setMerge, toggleSkip, resetOwn, ownSay, ymOf, load, save, withRules, findCat, spentBy, fullMonths, suggest, fitTo, status, suggestMove, move, setCat, addRule, rowSay, headSay, rowsSay, planSay, fiftySay, catSay, catsSay, sumOf };
