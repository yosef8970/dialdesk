'use strict';
// Questions about your own money, in your own words (December 22): "how
// much did I spend at Evergreen last week", "when was my last Amazon
// order", "how much did I spend on food this month", "how much is in all
// my Santander accounts".
//
// Claude only turns the question into exact searches (which stores,
// categories, accounts and dates); Dialdesk then does the counting and
// adding itself, from the saved charges, so every number said is exact and
// comes from the bank. Claude sees store names, categories, dates and
// amounts, and the bank's name with the last 4 digits; never an account
// number, a password or a code.

const money = require('./money');
const accounts = require('./accounts');

const MODEL = 'claude-opus-5-5';
const D = 0; const AMT = 1; const KIND = 2; const NAME = 3; const M4 = 4; const FL = 5; const BANK = 7;
const { todayIso, addDays, daySay, dollars } = money;
const spell4 = (m) => String(m || '').replace(/\D/g, '').slice(-4).split('').join(' ');
const list = (w) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`);
const isSpend = (x) => x[KIND] !== 'x' && x[KIND] !== 'i';
const OPS = ['spent', 'received', 'count', 'last', 'first', 'list', 'biggest', 'top_stores', 'top_categories', 'per_month', 'balance', 'cards_due'];

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['queries', 'cannot'],
  properties: {
    cannot: { type: ['string', 'null'], description: 'When the question is not about the caller\'s own accounts or cannot be answered from them: one short sentence saying why. Otherwise null.' },
    queries: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op', 'stores', 'categories', 'accounts', 'from', 'to', 'label'],
        properties: {
          op: { type: 'string', enum: OPS },
          stores: { type: 'array', items: { type: 'string' }, description: 'Exact store names from the list, or empty for any store.' },
          categories: { type: 'array', items: { type: 'string' }, description: 'Category codes from the list, or empty for any.' },
          accounts: { type: 'array', items: { type: 'string' }, description: 'Account ids from the list (like a1), or empty for every account.' },
          from: { type: ['string', 'null'], description: 'First day, YYYY-MM-DD, or null.' },
          to: { type: ['string', 'null'], description: 'Last day, YYYY-MM-DD, or null.' },
          label: { type: 'string', description: 'A few words that say what this search is, for the spoken answer, like "at Evergreen last week" or "on food this month".' },
        },
      },
    },
  },
};

const SYSTEM = `You turn a phone caller's question about their own bank and card accounts into exact searches. A program then runs the searches on their saved charges and says the answer, so you never add numbers or guess amounts yourself.

Ops:
- spent: total spent (refunds subtract). Transfers between their own accounts and card payments are never spending.
- received: total money that came in (pay, deposits).
- count: how many charges.
- last / first: the most recent / earliest matching charge (date, amount, store, account).
- list: the 5 most recent matching charges.
- biggest: the 3 biggest matching charges.
- top_stores / top_categories: where the most was spent.
- per_month: the total for each month in the range.
- balance: the balances of the chosen accounts (or all), with totals.
- cards_due: credit card balances and due dates.

Rules:
- Dates: today is given. "Last week" is the last full week, Sunday to Saturday. "This week" is Sunday to today. "Last month" is the last full calendar month. "2 weeks ago" is the full week before last week. A month name with no year is the latest such month up to today. With no time said, use every date (null to null) for last/first/list/count, and this month for spent.
- Stores: choose every name from the store list that is the store the caller means (sound-alikes and spelling from speech: "ever green" is Evergreen; "Amazon" includes "Amazon Marketplace" and "Amazon Prime"). If none matches, use the closest name and the program will say what it found, or set cannot.
- "Food" means the grocery, restaurant and coffee categories. "Order" usually means a purchase at that store.
- Comparisons ("more than last month?") are 2 queries.
- Up to 4 queries. Never invent a store, account or category that is not listed.`;

// The facts Claude gets: store names, categories, accounts (bank, kind,
// last 4) and the dates the saved charges cover.
function context(txs, nums, today) {
  const counts = new Map();
  for (const x of txs) if (x[NAME]) counts.set(x[NAME], (counts.get(x[NAME]) || 0) + 1);
  const stores = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 250).map(([n]) => n);
  const cats = money.CATS.map(([k, n]) => `${k}: ${n}`);
  const accts = (nums || []).map((a, i) => `a${i + 1}: ${a.bk || 'bank'} ${accounts.kindOf(a)}${a.m4 ? ` ending ${a.m4}` : ''}`);
  const oldest = txs.length ? txs[txs.length - 1][D] : today;
  return { stores, text: `Today is ${daySay(today)}, ${today}.\nSaved charges cover ${oldest} to ${today}.\nAccounts (kinds: chk checking, sav savings, cd certificate of deposit, inv investments, card credit card, loan):\n${accts.join('\n') || 'none'}\nCategories:\n${cats.join('\n')}\nStores seen (most used first):\n${stores.join('\n') || 'none'}` };
}

async function plan(question, ctx, { apiKey, fetchImpl = fetch, timeoutMs = 9000, model = MODEL } = {}) {
  if (!apiKey) return { err: 'no-ai' };
  const body = {
    model, max_tokens: 1500, system: SYSTEM,
    messages: [{ role: 'user', content: `${ctx.text}\n\n<question>${String(question).slice(0, 300)}</question>` }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const post = (b) => fetchImpl('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(b) });
    let res = await post(body);
    if (res.status === 400) { // a setting this model does not take: ask for plain JSON
      const { output_config, ...rest } = body;
      res = await post({ ...rest, system: `${SYSTEM}\nAnswer with only a JSON object: {"cannot": string or null, "queries": [{"op","stores","categories","accounts","from","to","label"}]}.` });
    }
    if (!res.ok) return { err: `http-${res.status}` };
    const j = await res.json();
    if (j.stop_reason === 'refusal') return { err: 'refusal' };
    const raw = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { err: 'no-json' };
    const out = JSON.parse(m[0]);
    return { plan: clean(out, ctx), usage: j.usage || {} };
  } catch (e) {
    return { err: e && e.name === 'AbortError' ? 'slow' : 'error' };
  } finally { clearTimeout(timer); }
}
// Only names, codes and dates that exist; nothing else is used.
function clean(p, ctx) {
  const iso = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const stores = new Set(ctx.stores);
  const cats = new Set(money.CATS.map(([k]) => k));
  const all = (Array.isArray(p && p.queries) ? p.queries : []).slice(0, 4).filter((q) => q && OPS.includes(q.op));
  p = { ...p, queries: all };
  const qs = all.map((q) => ({
    op: q.op,
    stores: (Array.isArray(q.stores) ? q.stores : []).filter((s) => stores.has(s)),
    asked: (Array.isArray(q.stores) ? q.stores : []).filter((s) => typeof s === 'string' && !stores.has(s)).slice(0, 2),
    categories: (Array.isArray(q.categories) ? q.categories : []).filter((c) => cats.has(c)),
    accounts: (Array.isArray(q.accounts) ? q.accounts : []).filter((a) => /^a\d{1,3}$/.test(a)),
    from: iso(q.from), to: iso(q.to),
    label: String(q.label || '').replace(/[<>{}]/g, '').slice(0, 80),
  })).map((q, i) => {
    // A store or account asked for that is not there: never fall back to
    // every store or every account.
    const orig = p.queries[i] || {};
    return { ...q, noStore: Array.isArray(orig.stores) && orig.stores.length > 0 && !q.stores.length, noAcct: Array.isArray(orig.accounts) && orig.accounts.length > 0 && !q.accounts.length };
  });
  return { cannot: p && typeof p.cannot === 'string' ? p.cannot.slice(0, 200) : null, queries: qs };
}

// ---------- running a search ----------
function pick(txs, nums, q) {
  const acc = q.accounts.map((id) => nums[Number(id.slice(1)) - 1]).filter(Boolean);
  if (q.accounts.length && !acc.length) return [];
  return txs.filter((x) => {
    if (q.from && x[D] < q.from) return false;
    if (q.to && x[D] > q.to) return false;
    if (q.stores.length && !q.stores.includes(x[NAME])) return false;
    if (q.categories.length && !q.categories.includes(x[KIND])) return false;
    if (acc.length && !acc.some((a) => (!a.m4 || a.m4 === x[M4]) && (!a.bk || !x[BANK] || a.bk === x[BANK]))) return false;
    return true;
  });
}
const where = (x) => `${x[NAME] || 'a charge'}`;
const onAcct = (x) => (x[M4] ? `, on your ${x[FL].includes('c') ? 'card' : 'account'} ending in ${spell4(x[M4])}` : '');
const chargeSay = (x, today) => `${where(x)}, ${dollars(Math.abs(x[AMT]))}${x[AMT] < 0 ? ' back' : ''}, ${daySay(x[D], today)}${onAcct(x)}${x[FL].includes('p') ? ', still pending' : ''}`;
const rangeSay = (q, today) => (q.from && q.to ? (q.from === q.to ? ` (${daySay(q.from, today)})` : ` (${daySay(q.from, today)} to ${daySay(q.to, today)})`) : '');

function run(q, { txs, nums, today, cardsSay }) {
  const lab = q.label ? `${q.label}${rangeSay(q, today)}` : rangeSay(q, today).replace(/^ \((.*)\)$/, 'from $1');
  if (q.noStore) return `I found no store called ${list(q.asked.length ? q.asked : ['that'])} in your bank activity.`;
  if (q.noAcct) return 'I did not find that account.';
  const rows = pick(txs, nums, q);
  const spend = rows.filter(isSpend);
  const ins = rows.filter((x) => x[AMT] < 0 && (x[KIND] === 'i' || (x[KIND] === 'x' && !x[FL].includes('c'))));
  switch (q.op) {
    case 'spent': {
      const t = spend.reduce((s, x) => s + x[AMT], 0);
      if (!spend.length) return `I found no spending ${lab}.`;
      return `${cap(lab)}, you spent ${dollars(t)} in ${spend.length} charge${spend.length === 1 ? '' : 's'}.${spend.length <= 3 ? ` ${spend.map((x) => chargeSay(x, today)).join('. ')}.` : ''}`;
    }
    case 'received': {
      const t = ins.reduce((s, x) => s - x[AMT], 0);
      return ins.length ? `${cap(lab)}, ${dollars(t)} came in, in ${ins.length} deposit${ins.length === 1 ? '' : 's'}.` : `I found no money coming in ${lab}.`;
    }
    case 'count': return `${cap(lab)}: ${spend.length} charge${spend.length === 1 ? '' : 's'}${spend.length ? `, ${dollars(spend.reduce((s, x) => s + x[AMT], 0))} together` : ''}.`;
    case 'last': case 'first': {
      const r = spend.length ? spend : rows;
      if (!r.length) return `I found nothing ${lab}.`;
      const x = q.op === 'last' ? r[0] : r[r.length - 1];
      return `The ${q.op === 'last' ? 'last' : 'first'} one ${lab}: ${chargeSay(x, today)}.`;
    }
    case 'list': {
      const r = (spend.length ? spend : rows).slice(0, 5);
      return r.length ? `${cap(lab)}, the latest ${r.length}: ${r.map((x) => chargeSay(x, today)).join('. ')}.` : `I found nothing ${lab}.`;
    }
    case 'biggest': {
      const r = [...spend].sort((a, b) => b[AMT] - a[AMT]).slice(0, 3);
      return r.length ? `The biggest ${lab}: ${r.map((x) => chargeSay(x, today)).join('. ')}.` : `I found no charges ${lab}.`;
    }
    case 'top_stores': case 'top_categories': {
      const by = new Map();
      for (const x of spend) { const k = q.op === 'top_stores' ? x[NAME] || 'other' : money.KIND_NAME[x[KIND]] || 'other'; by.set(k, (by.get(k) || 0) + x[AMT]); }
      const top = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
      return top.length ? `Where you spent the most ${lab}: ${top.map(([k, v]) => `${k}, ${dollars(v)}`).join('. ')}.` : `I found no spending ${lab}.`;
    }
    case 'per_month': {
      const by = new Map();
      for (const x of spend) by.set(x[D].slice(0, 7), (by.get(x[D].slice(0, 7)) || 0) + x[AMT]);
      const ms = [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
      return ms.length ? `${cap(lab)}, by month: ${ms.map(([m, v]) => `${money.monthNameOf(m)}, ${dollars(v)}`).join('. ')}.` : `I found no spending ${lab}.`;
    }
    case 'balance': {
      const acc = q.accounts.length ? q.accounts.map((id) => nums[Number(id.slice(1)) - 1]).filter(Boolean) : nums;
      if (!acc.length) return 'I found no such account.';
      const bks = [...new Set(acc.map((a) => a.bk))];
      if (bks.length === 1 && acc.length > 1) return accounts.bankSay(nums, bks[0]);
      return acc.length > 1 ? accounts.typesSay(acc) : accounts.lineSay(acc[0]);
    }
    case 'cards_due': return cardsSay ? cardsSay() : 'For your cards, press 3 on the money menu.';
    default: return '';
  }
}
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

// The whole answer, said in order; and what the saved charges do not cover.
function answer(p, data) {
  if (!p) return 'Sorry, I could not understand that question.';
  if (!p.queries.length) return p.cannot ? `${p.cannot.replace(/\.?$/, '.')}` : 'Sorry, I could not find an answer to that in your accounts.';
  const oldest = data.txs.length ? data.txs[data.txs.length - 1][D] : data.today;
  const parts = p.queries.map((q) => run(q, data)).filter(Boolean);
  const early = p.queries.some((q) => q.op !== 'balance' && q.op !== 'cards_due' && q.from && q.from < oldest);
  if (early) parts.push(`I only have your bank activity from ${daySay(oldest, data.today)} on, so anything before that is not counted.`);
  return parts.join(' ');
}

module.exports = { MODEL, SCHEMA, SYSTEM, context, plan, clean, pick, run, answer };
