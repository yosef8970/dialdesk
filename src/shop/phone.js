'use strict';
// Shopping by phone (main menu key 3). Short menus, the most used choice
// on key 1, star always goes back. States start with "sh".
//
//   Shopping        say what you need: its best price, 1 add it, 2 order it now
//   All choices (0) 1 your list  2 best price and order  3 add  4 remove  5 orders  6 stores near you  7 barcode
//   On "add an item" the caller can also say "remove milk", "read my list" or "that's all".
//   Best price      total only; 1 order it  2 hear the stores  3 go through items
//   Ordering        "Place the order ... up to X. Press 1 to confirm."

const T = require('../twiml');
const { money, storeName, STORES, blocked } = require('./plan');
const { REFUSAL } = require('./ai');
const { label, sizesFor, topSizes } = require('./shop');
const products = require('../products');
const recalls = require('../recalls');
const { fixItem, matchBrand, matchSize } = require('./spell');
const { priceWords, mixedSizes } = require('./units');

// A product title said short: "JBL Vibe Beam True Wireless Earbuds".
function shortTitle(t) {
  return String(t || '').replace(/\s*[-|:,(].*$/, '').replace(/\s+/g, ' ').split(' ').slice(0, 8).join(' ').replace(/[^\w '&.-]/g, '').trim();
}
// Prices said in order, like for like (tester, Dec 23): the best value
// product, its price at each store that sells that same product (per box
// or piece when the pack sizes differ), then one other choice.
function pricesSay(what, alts, products, q = 1) {
  const groups = (products && products.length ? products.map((p) => p.offers) : [alts]).filter((g) => g && g.length);
  if (!groups.length) return '';
  const say = (g) => {
    const mixed = mixedSizes(g);
    const one = (o) => (q > 1 && !mixed ? money(o.p * q) : priceWords(o, money, mixed));
    return `${one(g[0])} at ${storeName(g[0].r)}${g.length > 1 ? `. The same item is ${g.slice(1, 3).map((o) => `${one(o)} at ${storeName(o.r)}`).join(', and ')}` : '. No other store has this same item'}`;
  };
  const g = groups[0];
  const first = products && products.length ? `${what}. The best value is ${shortTitle(g[0].t)}: ` : `${what}: the best price is `;
  const other = groups[1] ? ` Another choice is ${shortTitle(groups[1][0].t)}, ${groups[1].length > 1 ? 'best ' : ''}${money(groups[1][0].p)} at ${storeName(groups[1][0].r)}.` : '';
  return `${first}${say(g)}, before shipping and tax.${other} `;
}

const PAGE = 7;

// What matters to the caller, said with the item (owner, Dec 24): "the
// cheapest paper towels", "the most popular", "good quality but not too
// expensive". Returns the preference and the item without those words.
const PREFS = [
  ['value', /\b(?:(?:good|high|nice|decent|best) quality(?: but| and| that is| that's|,)? (?:not (?:too |very |that )?(?:expensive|pricey|costly)|affordable|reasonable|cheap|well priced|a good price)|best value|good value|best bang for (?:the|my) buck|not too expensive|not too pricey|reasonably priced|affordable)\b/],
  ['cheap', /\b(?:cheapest|least expensive|lowest price[ds]?|lowest cost|cheap(?:est)? one|cheap|inexpensive|budget)\b/],
  ['pop', /\b(?:most popular|popular|best ?sell(?:er|ers|ing)|most people buy|what most people (?:buy|get)|most bought|most common)\b/],
  ['rated', /\b(?:best rated|highest rated|top rated|best reviews?|best reviewed|highest reviews?|best quality|highest quality|top quality|premium|the best one|the best)\b/],
];
function prefOf(said) {
  const t = String(said || '').toLowerCase();
  for (const [k, re] of PREFS) {
    if (re.test(t)) {
      const rest = t.replace(re, ' ').replace(/\b(?:i want|i need|give me|find me|show me|what (?:is|are)|which (?:is|are)|the|a|an|one|ones|of|for|some|please|brand|kind|type|that is|that's|but|and)\b/g, ' ').replace(/[^a-z0-9 &'-]/g, ' ').replace(/\s+/g, ' ').trim();
      return { pref: k, rest };
    }
  }
  return { pref: '', rest: '' };
}
const PREF_SAY = { '': 'Best value first', cheap: 'The cheapest first, by the price of each piece', pop: 'The most popular first', rated: 'The best rated first', value: 'Good quality at a good price first: well rated, then the lowest price' };
const PREF_ASK = 'Or tell me what matters most, like the cheapest, the most popular, the best rated, or good quality but not too expensive.';
const CH_PAGE = 4;

// "What time is sunset in Lakewood" said where an item is expected: a
// question, not an item, so no spelling fix is offered. "Can" counts only
// before a person ("can you", not "can of tuna").
const QUESTION_RE = /^(?:what|what's|whats|when|where|how)\b|^(?:is|are)\s|^can\s+(?:i|you|we|he|she|it|they|dialjet|dialdesk)\b/i;
const isQuestion = (t) => QUESTION_RE.test(String(t || '').trim());
const QUESTION_SAY = 'That sounds like a question. To ask it, press star, then say it at the main menu. ';

function createShopPhone({ shop, assistant, speech = true, directions = null, log = () => {}, waitMs = 7000, community = null }) {
  // Prices local stores advertised in the owner's community papers (private).
  const paperPrices = (name) => (community ? Promise.race([Promise.resolve().then(() => community(name)).catch(() => ''), new Promise((res) => setTimeout(() => res(''), 2500))]) : Promise.resolve(''));
  const inflight = new Map();
  // hm and hn (misses, and words the caller said no to) stay for the call.
  const heardLib = require('../confirm');
  const base = (s) => ({ c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0, hm: s.hm, hn: s.hn });
  const practice = () => (shop && shop.practice ? 'Practice mode, nothing is really bought. ' : '');
  const shipTo = shop ? require('./shipto').createShipTo({ shop, log }) : null;
  // Back to "Place the order" after an address was chosen.
  const withBack = (ctx) => ({ ...ctx, backToConfirm: (s, pre) => confirm({ ...s, s: 'shc' }, ctx, s.tot ?? null, pre) });

  // The way in is short and listens right away: say an item, like on a
  // smartphone search box. A pause, a wrong key or 0 gives all the keys.
  async function start(s, ctx, pre = '', full = false) {
    if (!shop) return ctx.menu({ ...base(s), s: 'info' }, 'Shopping is not set up yet. To go back, press star.');
    const say = speech && shop.priceOne;
    return ctx.menu({ ...base(s), s: 'sh' }, `${pre}Shopping. ${practice()}${say ? `Say what you need, and I will find the best price. Or p${HOME.slice(1)}` : HOME}`, SAY);
  }
  // Something said at the shopping menu: add, remove, the list, orders, a
  // question about brands, or an item to price (not added to the list).
  async function shopSaid(s, ctx, said) {
    const t = String(said || '').toLowerCase().replace(/[.!?]/g, '').trim();
    if (isFiller(t)) return start(s, ctx, 'I did not catch the item. ');
    const info = await infoSaid(s, ctx, said);
    if (info) return info;
    if (/^(?:please )?(?:add|put|buy)\b/.test(t)) return addSaid(s, ctx, said);
    if (/^(?:please )?(?:remove|delete|take off|take)\b/.test(t)) return removeSaid(s, ctx, said.replace(/^(?:please )?(?:remove|delete|take off|take)\s+/i, '').replace(/\s+(?:from|off) (?:my |the )?list$/i, ''));
    if (/\b(?:my list|on the list|what(?:'s| is) on)\b/.test(t)) return listPage({ ...base(s), s: 'shl' }, ctx, 0);
    if (/\b(?:my orders?|order status|where is my order)\b/.test(t)) return orderStatus(s, ctx);
    if (/\b(?:assistant|help me shop)\b/.test(t)) return assistantStart(s, ctx);
    // Is it a thing to buy, and which words are it (owner, Jan 1).
    const w0 = prefOf(said).pref ? null : whatItem(s, ctx, said);
    if (w0 && w0.page) return w0.page;
    if (w0 && w0.item) said = w0.item;
    const pf = prefOf(said);
    if (pf.pref && s.pn && (!pf.rest || pf.rest.length < 3)) return choicesStart({ ...s, pf: pf.pref }, ctx);
    const p = parseSpoken((pf.pref && pf.rest ? pf.rest : said).replace(/^(?:(?:what(?:'s| is) )?the )?(?:best |cheapest )?price (?:of |for )?|^how much (?:is|are|does|do) (?:a |an |the )?|\s+cost$/gi, ''));
    if (!p.name || isFiller(p.name) || !shop.priceOne) return start(s, ctx, 'I did not catch the item. ');
    // Looking it up can take a few seconds: "One moment" first. The brand
    // and size said ride along, so the price is for that one.
    const full = label({ name: p.name, brand: p.brand, details: p.size });
    const w = { ...base(s), s: 'shpl', pn: p.name.slice(0, 50), pb: p.brand ? p.brand.slice(0, 30) : undefined, pz: p.size ? p.size.slice(0, 30) : undefined, pf: pf.pref || undefined };
    return checking(s, ctx, w, full, p.name);
  }
  // { page } to ask, { item } the words that are the item, or null.
  function whatItem(s, ctx, said) {
    if (!ctx.checkSaid) return null;
    let r = null;
    try { r = require('../whatitem').settle(said, { do: 'shop', item: said }); } catch { r = null; }
    if (!r) return null;
    if (r.do === 'check') return { page: ctx.checkSaid({ ...base(s), s: 'sh' }, said, r) };
    if (r.do === 'ideas') return ctx.askAbout ? { page: ctx.askAbout(s, said) } : null;
    return r.do === 'shop' && r.item ? { item: r.item } : null;
  }
  // Not sure of the item: the words are said back, and star right then
  // fixes them (src/fixword.js); else "One moment" as always.
  function checking(s, ctx, w, full, item) {
    const text = `One moment, I am checking prices for ${full}.`;
    if (ctx.starFixes && s.c && !products.known(item) && !products.known(full) && !require('../whatitem').known(item)) { log('shop-unsure', {}); return T.response(ctx.starFixes(w, `I am checking prices for ${full}.`), T.redirect(ctx.url(w))); }
    return T.response(ctx.speak(w, text), T.redirect(ctx.url(w)));
  }
  // Questions about a product or its company (owner, Jan 1, src/products.js):
  // sizes, who makes it, since when, the most popular, two side by side.
  // null when it is not such a question.
  async function infoSaid(s, ctx, said) {
    const rc = recalls.latest(said) ? '-' : recalls.read(said);
    if (rc) { const w = { ...base(s), s: 'shpq', rcl: rc.slice(0, 50) }; return T.response(ctx.speak(w, `${rc === '-' ? 'Recalls.' : `Recalls for ${rc}.`} One moment.`), T.redirect(ctx.url(w))); }
    const q = products.read(said);
    if (!q) return null;
    const live = shop && shop.priceChoices && (q.ask === 'sizes' || q.ask === 'pop' || q.ask === 'compare');
    if (live) {
      const w = { ...base(s), s: 'shpq', pq: String(said).slice(0, 120) };
      return T.response(ctx.speak(w, `${q.ask === 'compare' ? `Comparing ${wordsOf(q.a)} and ${wordsOf(q.b)}.` : q.ask === 'pop' ? `The most popular ${q.said}.` : `Sizes of ${q.said}.`} One moment.`), T.redirect(ctx.url(w)));
    }
    const f = products.facts(q);
    // Not on file: the assistant looks it up (it says so itself).
    if (!f) return ctx.askAbout && q.brand && !/^ask/.test(s.s || '') ? ctx.askAbout(s, said) : null;
    return infoAnswer(s, ctx, q, f);
  }
  const wordsOf = (x) => [x.brand && x.brand.name, x.item].filter(Boolean).join(' ');
  const INFO_KEYS = 'To hear prices, press 1. Or say another item or question. To go back, press star.';
  function infoAnswer(s, ctx, q, text) {
    const pn = (q.item || (q.brand && q.brand.name) || q.said || '').slice(0, 50);
    log('shop-info', { ask: q.ask, known: !!text });
    return ctx.menu({ ...base(s), s: 'shpi', pn: pn || undefined, pb: q.brand && q.item ? q.brand.name.slice(0, 30) : undefined }, `${text || 'I could not find that right now.'} ${INFO_KEYS}`, SAY);
  }
  const within = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((res) => setTimeout(() => res(null), ms))]);
  const look = (x, pref) => within(shop.priceChoices((x.item || x.brand.name).slice(0, 50), x.brand && x.item ? { brand: x.brand.name.slice(0, 30) } : {}, pref), 6800);
  const own = (x, c) => !x.brand || products.key(`${c.b} ${c.t}`).includes(products.key(x.brand.name));
  async function infoRun(s, ctx) {
    if (s.rcl) { const item = s.rcl === '-' ? '' : s.rcl; const r = await recalls.find(item, { ms: 6500 }).catch(() => null); log('shop-recall', { found: r ? r.list.length : -1 }); return ctx.menu({ ...base(s), s: 'shpi', pn: item || undefined }, `${recalls.say(item, r)} ${item ? INFO_KEYS : 'Or say an item. To go back, press star.'}`, SAY); }
    const q = products.read(s.pq || '');
    if (!q) return start(s, ctx);
    const offer = (c) => { const o = c.offers[0]; return `${priceWords(o, money, mixedSizes(c.offers))} at ${storeName(o.r)}`; };
    const stars = (c) => (c.s && c.n ? `, ${c.s} stars from ${c.n} reviews` : '');
    if (q.ask === 'sizes') {
      const r = await look(q, '');
      const titles = ((r && r.choices) || []).filter((c) => own(q, c)).flatMap((c) => c.offers.map((o) => o.t || c.t));
      const sizes = topSizes(titles, 6);
      const numbered = [...new Set(titles.flatMap((t) => [...String(t).matchAll(/\bsize (newborn|n|\d{1,2})\b/gi)].map((m) => m[1].toLowerCase().replace(/^n$/, 'newborn'))))].sort((a, b) => (a === 'newborn' ? -1 : Number(a)) - (b === 'newborn' ? -1 : Number(b)));
      const off = products.facts(q);
      const live = `${numbered.length > 1 ? `At your stores I see size ${products.and(numbered)}. ` : ''}${sizes.length ? `${numbered.length > 1 ? 'The packs are' : 'At your stores I see'} ${products.and(sizes.map(products.sizeSay))}.` : ''}`.trim();
      return infoAnswer(s, ctx, q, live || off || `I could not find the sizes of ${q.said} right now.`);
    }
    if (q.ask === 'pop') {
      const r = await look(q, 'pop');
      const seen = new Set(); const top = [];
      for (const c of (r && r.choices) || []) { const b = (c.b || shortTitle(c.t).split(' ').slice(0, 2).join(' ')); if (!c.n || seen.has(products.key(b))) continue; seen.add(products.key(b)); top.push({ b, c }); if (top.length === 3) break; }
      return infoAnswer(s, ctx, q, top.length ? `At your stores, the ${q.said} with the most reviews: ${top.map(({ b, c }, i) => `${['first', 'second', 'third'][i]}, ${b}, ${c.n} reviews${c.s ? `, ${c.s} stars` : ''}, ${offer(c)}`).join('. ')}.` : `I could not find which ${q.said} people buy most right now.`);
    }
    const [x, y] = await Promise.all([look(q.a, 'pop'), look(q.b, 'pop')]);
    const a = ((x && x.choices) || []).find((c) => own(q.a, c)), b = ((y && y.choices) || []).find((c) => own(q.b, c));
    const line = (w, c) => (c ? `${products.say(wordsOf(w))}: ${shortTitle(c.t)}, ${offer(c)}${stars(c)}.` : `I did not find ${products.say(wordsOf(w))} at your stores.`);
    // "Cheaper" only for the same size; else the sizes are said instead.
    const za = a && topSizes([a.t], 1)[0], zb = b && topSizes([b.t], 1)[0];
    const pa = a && a.offers[0].p, pb = b && b.offers[0].p;
    const end = a && b ? (za && za === zb ? (pa === pb ? ' They cost the same.' : ` For the same size, ${products.sizeSay(za)}, ${products.say(wordsOf(pa < pb ? q.a : q.b))} costs less.`) : ` The sizes are not the same${za && zb ? `: ${products.sizeSay(za)} and ${products.sizeSay(zb)}` : ''}, so check the size too.`) : '';
    const f = [q.a, q.b].map((w) => w.brand && products.facts({ ask: 'who', brand: w.brand })).filter((t) => t && !/^I do not/.test(t) && (t.match(/belongs to (.+)\.$/) || [])[1] !== undefined).join(' ');
    return infoAnswer(s, ctx, { ask: 'compare', item: q.a.item || '', brand: q.a.brand, said: wordsOf(q.a) }, `${line(q.a, a)} ${line(q.b, b)}${end}${f ? ` ${f}` : ''}`);
  }
  // A new order of the same item (same words): "One moment", then choices.
  function choicesStart(s, ctx) {
    const w = { ...base(s), s: 'shpl', pn: s.pn, pf: s.pf || undefined };
    return T.response(ctx.speak(w, 'One moment.'), T.redirect(ctx.url(w)));
  }
  // The choices for an item, a few at a time, never a brand picked for the
  // caller (owner, Dec 24). A number picks one; 8 hears more.
  async function choicesSay(s, ctx, r, pre = '') {
    const pg = s.pg || 0;
    const list = r.choices.slice(pg * CH_PAGE, pg * CH_PAGE + CH_PAGE);
    const showStars = s.pf === 'pop' || s.pf === 'rated' || s.pf === 'value';
    const line = (c, i) => {
      const o = c.offers[0];
      const mixed = mixedSizes(c.offers);
      const more = c.offers.length > 1 ? `, also at ${c.offers.slice(1, 3).map((x) => storeName(x.r)).join(' and ')}` : '';
      const stars = showStars && (c.s || c.n) ? `${c.s ? `, ${c.s} stars` : ''}${c.n ? `${c.s ? ' from' : ','} ${c.n} reviews` : ''}` : '';
      return `For ${shortTitle(c.t)}, ${priceWords(o, money, mixed)} at ${storeName(o.r)}${more}${stars}, press ${i + 1}.`;
    };
    const head = pg === 0 ? `${r.name.charAt(0).toUpperCase() + r.name.slice(1)}: I found ${r.choices.length} choices. ${PREF_SAY[s.pf || '']}. ` : '';
    const more = (pg + 1) * CH_PAGE < r.choices.length ? ' For more choices, press 8.' : pg > 0 ? ' To start the choices again, press 8.' : '';
    const text = `${pre}${head}${list.map(line).join(' ')}${more} ${PREF_ASK} Prices are before shipping and tax. To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shpc', pn: s.pn, pf: s.pf || undefined, pg }, text, SAY);
  }
  async function choicesKey(s, ctx, k, said) {
    if (k === '*') return start(s, ctx);
    const r = await shop.priceChoices(s.pn, {}, s.pf || '').catch(() => null);
    if (!r || !r.choices.length) return start(s, ctx, 'I could not look that up again. ');
    if (k === '8') return choicesSay({ ...s, pg: (( s.pg || 0) + 1) * CH_PAGE < r.choices.length ? (s.pg || 0) + 1 : 0 }, ctx, r);
    const i = Number(k) - 1;
    const c = Number.isInteger(i) && i >= 0 && i < CH_PAGE ? r.choices[(s.pg || 0) * CH_PAGE + i] : null;
    if (c) {
      const o = c.offers[0];
      const mixed = mixedSizes(c.offers);
      const others = c.offers.length > 1 ? ` The same item is ${c.offers.slice(1, 3).map((x) => `${priceWords(x, money, mixed)} at ${storeName(x.r)}`).join(', and ')}.` : '';
      log('shop-choice', { pref: s.pf || '-', n: i + 1 });
      const st = { ...base(s), s: 'shpo', pn: s.pn, pb: (c.b || '').slice(0, 30) || undefined, pz: shortTitle(c.t).slice(0, 50) || undefined };
      return ctx.menu(st, `${shortTitle(c.t)}: ${priceWords(o, money, mixed)} at ${storeName(o.r)}, before shipping and tax.${others} To add it to your list, press 1. To order it now, press 2. To hear the other choices, press 9. Or say another item. To go back, press star.`, SAY);
    }
    if (!k && said) {
      const pf = prefOf(said);
      if (pf.pref && (!pf.rest || pf.rest.length < 3 || s.pn.toLowerCase().includes(pf.rest))) {
        const r2 = await shop.priceChoices(s.pn, {}, pf.pref).catch(() => null);
        if (r2 && r2.choices.length) return choicesSay({ ...s, pf: pf.pref, pg: 0 }, ctx, r2);
      }
      return shopSaid(s, ctx, said);
    }
    return choicesSay(s, ctx, r, 'That key is not an option. ');
  }
  async function lookOne(s, ctx, pre = '') {
    const paper = paperPrices([s.pb, s.pn].filter(Boolean).join(' '));
    const r = await Promise.race([shop.priceOne(s.pn, { brand: s.pb || '', details: s.pz || '' }).catch(() => null), new Promise((res) => setTimeout(() => res('slow'), 7000))]);
    const pp = await paper;
    if (pp) pre = `${pre}${pp} Online: `;
    const keys = 'To add it to your list, press 1. To order it now, press 2. To hear it again, press 5. Or say another item. To go back, press star.';
    const st = { ...base(s), s: 'shpo', pn: s.pn };
    if (r === 'slow') return ctx.menu(st, `${pre}Checking prices is taking too long right now. ${keys}`, SAY);
    if (!r) return start(s, ctx, `${pre}I could not look that up. `);
    // No brand said: the choices, not one product picked for the caller.
    if (!s.pb && !s.pz && shop.priceChoices) {
      const rc = await shop.priceChoices(s.pn, {}, s.pf || '').catch(() => null);
      if (rc && rc.choices.length > 1) { log('shop-price', { found: rc.choices.length, look: 1, choices: 1 }); return choicesSay({ ...s, pg: 0 }, ctx, rc, pre); }
    }
    const alts = (r.alts || []).slice(0, 3);
    log('shop-price', { found: alts.length, look: 1 });
    const text = alts.length
      ? `${pricesSay(r.name, alts, r.products)}It is not on your list. `
      : `I could not find a price for ${r.name} at your stores right now. `;
    return ctx.menu(st, `${pre}${text}${keys}`, SAY);
  }
  // "3 items on your list: milk, eggs and bread." Long lists say the first few.
  function listLine(items, l) {
    if (l && l.readFailed) return 'Your list cannot be read right now. Please try again in a minute. ';
    if (!items.length) return 'Your list is empty. ';
    return `You have ${items.length} item${items.length === 1 ? '' : 's'} on your list. `;
  }
  function listLineLong(items, l) {
    if (!items.length) return 'Your list is empty. ';
    const n = items.length;
    const said = items.slice(0, n > 5 ? 3 : 5).map((it) => `${it.qty > 1 ? `${it.qty} ` : ''}${it.name}`);
    const rest = n > 5 ? `, and ${n - 3} more` : '';
    const words = rest ? said.join(', ') + rest : said.length > 1 ? said.slice(0, -1).join(', ') + ' and ' + said[said.length - 1] : said[0];
    return `${n} item${n === 1 ? '' : 's'} on your list: ${words}. `;
  }
  // At most 5 choices are said; 0 gives all of them.
  // Short, like the bank menus (tester list 7): one line of keys.
  // Sorted the way people shop (tester, Dec 23): the list, its best
  // price and ordering, then adding and removing. The list is not read
  // out here: press 1 to hear it.
  // Shopping (MENUS.md): a new order, the list, orders, stores and settings.
  const HOME = 'Press 1 for a new order, 2 for your list, 3 for orders and packages, or 4 for stores and settings. To go back, press star.';
  const HOME_ALL = HOME;
  const NEW_KEYS = 'New order. To say the item, press 1. To type a barcode, press 2. To order from your list, press 3. Or just say the item now. To go back, press star.';
  const MY_KEYS = 'To hear it, press 1. To add an item, press 2. To remove an item, press 3. To order everything, press 4. To go back, press star.';
  // Stores near you have one home, Getting around, places nearby (owner, D2).
  const SET_KEYS = 'Stores and settings. To hear which stores I compare, press 1. To hear your Zinc balance, press 2. To go back, press star.';
  const count = (n) => `${n} item${n === 1 ? '' : 's'}`;
  async function myList(s, ctx, pre = '') {
    const l = await shop.getList();
    const head = l.readFailed ? 'My list cannot be read right now. ' : l.items.length ? `My list, ${count(l.items.length)}. ` : 'My list, empty. ';
    return ctx.menu({ ...base(s), s: 'shml' }, `${pre}${head}${MY_KEYS}`, SAY);
  }
  function newOrder(s, ctx, pre = '') { return ctx.menu({ ...base(s), s: 'shno' }, pre + NEW_KEYS, SAY); }
  // Packages and orders have one home (owner, D2): this screen also opens
  // the packages found in the email.
  const PKG_KEY = (ctx) => (ctx.packages ? 'For packages from your email, press 3. ' : '');
  async function ordersMenu(s, ctx, pre = '') {
    const list = await shop.orders().catch(() => []);
    const head = list.length ? `You have ${list.length} recent order${list.length === 1 ? '' : 's'}. ` : 'No orders yet. ';
    return ctx.menu({ ...base(s), s: 'shor' }, `${pre}My orders and packages. ${head}To hear where an order is, press 1. To cancel an order, press 2. ${PKG_KEY(ctx)}To go back, press star.`);
  }
  const BARCODE_ASK = 'Type the barcode number under the bars, with the small numbers on both ends, then press pound. To go back, press star.';
  // A barcode's best price at the connected stores; 1 adds it to the list.
  async function lookBarcode(s, ctx, pre = '') {
    const r = await Promise.race([shop.priceBarcode(s.pu).catch(() => null), new Promise((res) => setTimeout(() => res('slow'), 7000))]);
    const keys = 'To add it to your list, press 1. To type another barcode, press 7. To hear it again, press 5. To go back, press star.';
    const st = { ...base(s), s: 'shpo', pu: s.pu, pn: undefined };
    if (r === 'slow') return ctx.menu(st, `${pre}Checking prices is taking too long right now. ${keys}`);
    if (!r || !r.ok) {
      const why = r && r.why === 'blocked' ? REFUSAL : r && r.why === 'barcode-check' ? 'That barcode number does not look right. Please check the numbers.' : 'I could not look up that barcode.';
      return ctx.menu({ ...base(s), s: 'shbc' }, `${pre}${why} ${BARCODE_ASK}`, { numDigits: 14, finishOnKey: '#', timeout: 15 });
    }
    const what = r.name || 'That barcode';
    const alts = (r.alts || []).slice(0, 3);
    log('shop-price', { found: alts.length, barcode: 1 });
    const text = alts.length
      ? pricesSay(what, alts, r.products)
      : `I could not find ${r.name ? r.name : 'that barcode'} at your stores right now. `;
    return ctx.menu(st, `${pre}${text}${keys}`);
  }

  // ---------- best price ----------
  // Price searches can take longer than the 10 seconds Twilio waits, so a
  // slow one says "Still checking prices" and comes back for the answer.
  // The same search keeps running meanwhile (one per call), and its
  // results are saved, so nothing is searched twice.
  async function best(s, ctx, pre = '') {
    const key = s.c || 'call';
    if (!inflight.has(key)) inflight.set(key, shop.plan().finally(() => setTimeout(() => inflight.delete(key), 60000)));
    const p = await Promise.race([inflight.get(key).catch(() => null), new Promise((ok) => setTimeout(() => ok('slow'), waitMs))]);
    if (p === 'slow' || !p) {
      if (!p) inflight.delete(key);
      if (p === 'slow' && (s.bt || 0) < 4) {
        const w = { ...base(s), s: 'shbw', bt: (s.bt || 0) + 1 };
        return T.response(ctx.speak(w, s.bt ? 'Still checking prices.' : 'One moment, I am checking prices at your stores.') + T.pause(1), T.redirect(ctx.url(w)));
      }
      return ctx.menu({ ...base(s), s: 'sh' }, pre + 'Checking prices is taking too long right now. Please try again in a minute. ' + HOME);
    }
    if (!p.count) {
      const why = p.list.items.length ? (p.missing.length ? `I found no prices for ${names(p.missing)}. ` : 'Every item is skipped. ') : 'Your list is empty. ';
      return ctx.menu({ ...base(s), s: 'sh' }, pre + why + HOME);
    }
    const miss = p.missing.length ? ` I could not find ${names(p.missing)}.` : '';
    const stores = p.groups.length > 1 ? `, in ${p.groups.length} orders` : '';
    const text = `${pre}Best total, ${money(p.total)}${stores}, with shipping, tax and fees, for ${p.count} item${p.count === 1 ? '' : 's'}.${miss} ` + BEST;
    return ctx.menu({ ...base(s), s: 'shb', tot: p.total, rm: s.rm, at: s.at }, text);
  }
  const BEST = 'To order it, press 1. To hear the stores, press 2. To go through the items, press 3. To remove an item, press 4. To go back, press star.';

  async function stores(s, ctx, pre = '') {
    const p = await shop.plan({ refresh: false });
    const l = p.list;
    const parts = p.groups.map((g, k) => `${g.name}, ${g.items.length} item${g.items.length === 1 ? '' : 's'}, ${money(g.total)}. To skip ${g.name}, press ${k + 1}.`);
    const again = l.avoid.length ? ` Not using ${l.avoid.map(storeName).join(' and ')}. To use all stores again, press 9.` : '';
    return ctx.menu({ ...base(s), s: 'shs', tot: p.total, g: p.groups.map((g) => g.r) }, `${pre}${parts.join(' ')}${again} To go back, press star.`);
  }

  async function itemWalk(s, ctx, i, pre = '') {
    const p = await shop.plan({ refresh: false });
    const rows = p.groups.flatMap((g) => g.items.map((it) => ({ ...it, r: g.r })));
    if (!rows.length) return best(s, ctx);
    const k = Math.max(0, Math.min(i, rows.length - 1));
    const it = rows[k];
    const last = k + 1 >= rows.length;
    const text = `${pre}${k + 1} of ${rows.length}. ${it.name}${it.qty > 1 ? `, quantity ${it.qty}` : ''}, ${money(it.price)}, ${storeName(it.r)}. ${last ? 'That is the last item. ' : 'For the next item, press 1. '}To change the store, press 2. To skip it this time, press 3. To remove it, press 4. To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shi', i: k, id: it.id, tot: p.total }, text);
  }

  async function storeChoice(s, ctx, id, back) {
    const alts = await shop.itemAlternatives(id);
    const l = await shop.getList();
    const it = l.items.find((x) => x.id === id);
    if (!it) return start(s, ctx);
    const opts = alts.slice(0, 7);
    const parts = opts.map((a, k) => `${storeName(a.r)}, ${money(a.p * (it.qty || 1))}, press ${k + 1}.`);
    const text = opts.length ? `Choose a store for ${it.name}. ${parts.join(' ')} For any store at the best price, press 9. To go back, press star.` : `I have no other prices for ${it.name}. To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shk', id, i: s.i, pg: s.pg, g: opts.map((a) => a.r), bk: back }, text);
  }

  // ---------- the list ----------
  async function listPage(s, ctx, pg = 0, pre = '') {
    const l = await shop.getList();
    if (!l.items.length) {
      return ctx.menu({ ...base(s), s: 'shl', pg: 0 }, `${pre}Your list is empty. To add an item, press 8. To go back, press star.`);
    }
    const p = Math.max(0, Math.min(pg, Math.floor((l.items.length - 1) / PAGE)));
    const page = l.items.slice(p * PAGE, p * PAGE + PAGE);
    // Read like a list: "1, 2 gallons of milk. 2, paper towels, skipped."
    const parts = page.map((it, k) => `${k + 1}, ${it.qty > 1 ? `${it.qty} ` : ''}${label(it)}${it.skip ? ', skipped this time' : ''}.`);
    const more = (p + 1) * PAGE < l.items.length ? ' For more items, press 9.' : '';
    const n = l.items.length;
    const intro = p === 0 ? `Your list, ${n} item${n === 1 ? '' : 's'}. ` : '';
    const text = `${pre}${intro}${parts.join(' ')} To change an item, press its number. For the best price and to order, press 8.${more} To add an item, just say it. To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shl', pg: p }, text, SAY);
  }

  async function itemMenu(s, ctx, id, pre = '') {
    const l = await shop.getList();
    const it = l.items.find((x) => x.id === id);
    if (!it) return listPage(s, ctx, s.pg || 0);
    const text = `${pre}${label(it)}, quantity ${it.qty}${it.store ? `, from ${storeName(it.store)} only` : ''}. To remove it, press 1. ${it.skip ? 'To include it again' : 'To skip it this time'}, press 2. To change the amount, press 3. To choose the store, press 4. To choose the brand and size, press 5. To choose only the size, press 6. To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shm', id, pg: s.pg || 0 }, text);
  }

  // Brands, the most popular first, 7 at a time. After a brand, the sizes
  // that brand sells.
  const BPAGE = 7;
  // A question about the choices, not a choice: "what brands are available",
  // "which ones do you have", "what are my options", "read them again".
  const BRAND_Q = /\b(what|which|list|tell me|read|say|repeat|again|options|choices|available|do you have|are there|kinds?)\b/i;
  const SAY = speech ? { input: 'dtmf speech', timeout: 7, speechTimeout: 'auto' } : {};
  async function brandMenu(s, ctx, id, pre = '', bp = 0) {
    const l = await shop.getList();
    const it = l.items.find((x) => x.id === id);
    if (!it) return listPage(s, ctx, s.pg || 0);
    const ch = await shop.itemChoices(id).catch(() => ({ brands: [] }));
    const all = ch.brands;
    const p = bp > 0 && bp * BPAGE < all.length ? bp : 0;
    const brands = all.slice(p * BPAGE, p * BPAGE + BPAGE);
    const now = it.brand ? `Now ${it.brand}. ` : '';
    const intro = !all.length ? (ch.kosher ? 'Food is kosher only, and I found nothing kosher for this at your stores. You can add a brand you trust on your website. ' : 'I could not find brands in the stores right now. ') : p === 0 ? (ch.kosher ? 'Kosher only. ' : 'Most popular first. ') : '';
    const opts = brands.map((b, k) => `For ${b}, press ${k + 1}.`).join(' ');
    const more = (p + 1) * BPAGE < all.length ? ' For more brands, press 8.' : p > 0 ? ' To go back to the first brands, press 8.' : '';
    const text = `${pre}Brand for ${it.name}. ${now}${intro}${opts}${more} For any brand, press 9.${speech ? ' Or say a brand.' : ''} To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shn', id, pg: s.pg || 0, g: brands, bp: p }, text, SAY);
  }

  async function sizeMenu(s, ctx, id, pre = '', zp = 0) {
    const l = await shop.getList();
    const it = l.items.find((x) => x.id === id);
    if (!it) return listPage(s, ctx, s.pg || 0);
    const all = sizesFor(await shop.itemChoices(id).catch(() => ({})), it.brand);
    const p = zp > 0 && zp * BPAGE < all.length ? zp : 0;
    const sizes = all.slice(p * BPAGE, p * BPAGE + BPAGE);
    const who = it.brand ? `${it.brand} sells` : 'The stores sell';
    const intro = !all.length ? 'I could not find sizes in the stores right now. ' : p === 0 ? `${who} these sizes. ` : '';
    const opts = sizes.map((z, k) => `For ${z}, press ${k + 1}.`).join(' ');
    const more = (p + 1) * BPAGE < all.length ? ' For more sizes, press 8.' : p > 0 ? ' To go back to the first sizes, press 8.' : '';
    const text = `${pre}Size for ${it.name}. ${it.details ? `Now ${it.details}. ` : ''}${intro}${opts}${more} For any size, press 9.${speech ? ' Or say a size.' : ''} To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shz', id, pg: s.pg || 0, g: sizes, zp: p }, text, SAY);
  }

  // "Did you mean ...?" Nothing is used until the caller presses 1.
  function didYouMean(s, ctx, fk, fx, raw, extra = {}) {
    return ctx.menu({ ...base(s), s: 'shy', fk, fx, raw: String(raw).slice(0, 60), id: s.id, pg: s.pg || 0, ...extra }, `Did you mean ${fx}? If yes, press 1. To use what you said, press 2. To say it again, press 3. To go back, press star.`);
  }

  async function setBrand(s, ctx, b) {
    const it = await shop.changeItem(s.id, { brand: b });
    if (!it) return listPage(s, ctx, s.pg || 0);
    log('shop-brand', {});
    return sizeMenu({ ...s, s: 'shz' }, ctx, s.id, it.brand ? `Now ${it.brand}. ` : 'Any brand. ');
  }
  async function setSize(s, ctx, z) {
    const it = await shop.changeItem(s.id, { details: z });
    if (!it) return listPage(s, ctx, s.pg || 0);
    log('shop-size', {});
    return itemMenu({ ...s, s: 'shm' }, ctx, s.id, `Now ${label(it)}. `);
  }
  // Nothing said is put on the list without asking first: speech mishears
  // ("yes", a town, a shul), so the caller hears what would be added and
  // presses 1.
  // "milk, eggs and two challahs" -> three items. Only commas and "and"
  // split ("chocolate milk" stays one item); each part 1 to 5 words; a
  // brand-and-item pair ("salt and pepper", "macaroni and cheese") stays.
  const PAIRS = /^(salt and pepper|macaroni and cheese|mac and cheese|peanut butter and jelly|fish and chips|black and white cookies?|half and half|rice and beans|lox and cream cheese)$/i;
  function splitItems(t) {
    const x = String(t || '').trim();
    if (PAIRS.test(x) || !/,|\band\b/i.test(x)) return [];
    const parts = x.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map((y) => y.trim()).filter(Boolean);
    if (parts.length < 2 || parts.length > 8 || parts.some((y) => y.split(/\s+/).length > 5 || isQuestion(y) || isFiller(y))) return [];
    return parts.map((y) => parseSpoken(y)).filter((p) => p.name).slice(0, 8);
  }
  function askMany(s, ctx, items, pre = '') {
    const list = items.map((p) => ({ n: String(p.name).slice(0, 40), q: p.qty > 1 ? Math.min(p.qty, 99) : undefined, b: p.brand ? String(p.brand).slice(0, 30) : undefined }));
    if (list.some((p) => blocked([p.n, p.b].filter(Boolean).join(' ')))) return addPrompt({ ...s, s: 'shv' }, ctx, REFUSAL + ' ');
    const said = list.map((p) => addedText({ name: p.n, qty: p.q || 1, brand: p.b || '', details: '' }));
    const all = said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0];
    return ctx.menu({ ...s, s: 'shmi', am: list }, `${pre}Add ${all} to your list? Press 1. To say it again, press 2. To go back, press star.`, SAY);
  }
  async function addMany(s, ctx) {
    const done = [];
    for (const p of s.am || []) { const r = await shop.addItem(p.n, p.q || 1, { brand: p.b || '' }); if (r.ok) done.push(p.n); }
    log('shop-add', { voice: true, many: done.length });
    if (!done.length) return addPrompt({ ...s, s: 'shv', am: undefined }, ctx, 'I could not add those. ');
    return addPrompt({ ...s, s: 'shv', am: undefined }, ctx, `Added ${done.length} items. `);
  }
  function askAdd(s, ctx, name, qty, extra = {}, pre = '') {
    if (isQuestion(name)) return addPrompt({ ...s, s: 'shv' }, ctx, QUESTION_SAY);
    // Said again after a "no": not offered again; spelling or the barcode instead.
    if (heardLib.rejected(name, s.hn)) return addPrompt({ ...s, s: 'shv', hm: (s.hm || 0) + 1 }, ctx, heardLib.sameAgain(name).replace('Please spell it, letter by letter.', 'Please spell it, letter by letter, or type the barcode.') + ' ');
    // What is never sold here is refused at once, not offered.
    if (blocked([name, extra.brand, extra.size].filter(Boolean).join(' '))) return addPrompt({ ...s, s: 'shv' }, ctx, REFUSAL + ' ');
    const st = { ...base(s), s: 'sha', an: String(name).slice(0, 50), aq: qty > 1 ? Math.min(qty, 99) : undefined, ab: extra.brand ? String(extra.brand).slice(0, 30) : undefined, az: extra.size ? String(extra.size).slice(0, 30) : undefined };
    const what = addedText({ name: st.an, qty: st.aq || 1, brand: st.ab || '', details: st.az || '' });
    return ctx.menu(st, `${pre}Add ${what} to your list? Press 1. To say it again, press 2. To go back, press star.`, SAY);
  }
  async function addSpoken(s, ctx, name, qty, extra = {}) {
    return askAdd({ ...s, s: 'shv' }, ctx, name, qty, extra);
  }
  async function doAdd(s, ctx, name, qty, extra = {}) {
    const r = await shop.addItem(name, qty, { brand: extra.brand || '', details: extra.size || '' });
    if (!r.ok) return addPrompt(s, ctx, (r.why === 'blocked' ? REFUSAL : r.why === 'full' ? 'Your list is full.' : 'I could not add that.') + ' ');
    log('shop-add', { voice: true, brand: !!extra.brand, size: !!extra.size });
    return addPrompt({ ...s, id: r.item.id }, ctx, `Added ${addedText(r.item)}. ${pickMore(r.item)}Or say the next item, or press star when done. `);
  }
  // "Added 2 Bounty paper towels, 12 rolls."
  // "2 gallons of Haddar milk", "a half gallon of milk".
  const addedText = (it) => {
    const g = /^(half )?gallon$/.exec(it.details || '');
    if (g) {
      const what = label({ ...it, details: '' });
      const unit = g[1] ? 'half gallon' : 'gallon';
      return `${it.qty > 1 ? `${it.qty} ${unit}s` : `a ${unit}`} of ${what}`;
    }
    return `${it.qty > 1 ? `${it.qty} ` : ''}${label(it)}`;
  };
  const pickMore = (it) => (it.brand && it.details ? 'To change the brand or size, press 1. ' : it.brand ? 'To pick its size, press 1. ' : it.details ? 'To pick its brand, press 1. ' : 'To pick its brand and size, press 1. ');

  // Words the phone should expect: what is on the list, then common groceries.
  const GROCERIES = ['milk', 'eggs', 'bread', 'challah', 'paper towels', 'toilet paper', 'tissues', 'chicken', 'butter', 'cheese', 'yogurt', 'apples', 'bananas', 'potatoes', 'onions', 'tomatoes', 'cucumbers', 'rice', 'pasta', 'oil', 'sugar', 'flour', 'grape juice', 'water', 'seltzer', 'cereal', 'diapers', 'wipes', 'dish soap', 'laundry detergent', 'aluminum pans', 'foil', 'garbage bags', 'batteries'];
  async function addHints() {
    const l = await shop.getList().catch(() => ({ items: [] }));
    const mine = (l.items || []).map((x) => String(x.name || '').replace(/[^\p{L}\p{N} .'&-]/gu, '').trim()).filter(Boolean);
    return [...new Set([...mine, ...GROCERIES])].join(', ').slice(0, 1500);
  }
  async function addPrompt(s, ctx, pre = '') {
    const hints = speech ? await addHints() : undefined;
    const text = /when done\. $/.test(pre) ? pre.trim() : pre + (speech
      ? 'Say the item, like, two gallons of milk. To take one off, say remove, and the item. Or type the barcode number. To go back, press star.'
      : 'Type the barcode number. To go back, press star.');
    return ctx.menu({ ...base(s), s: 'shv', pg: s.pg || 0, id: s.id, af: s.af }, text, { input: speech ? 'dtmf speech' : 'dtmf', numDigits: 14, finishOnKey: '#', timeout: 4, speechTimeout: speech ? 'auto' : undefined, hints });
  }

  // ---------- ordering ----------
  async function confirm(s, ctx, tot, pre = '') {
    const p = await shop.plan({ refresh: !!s.on && tot === null, only: s.on || '' });
    if (s.on && !p.count) { const gone = shop.dropOnce ? await shop.dropOnce(s.on).catch(() => false) : false; return start(s, ctx, `I could not get a price to order it right now. ${gone ? '' : 'It is on your list. '}`, true); }
    if (tot !== null && p.total !== tot) return best(s, ctx, 'Prices changed. ');
    const to = shipTo ? await shipTo.current(s, ctx).catch(() => null) : null;
    const ok = await shop.canOrder(p, to && to.once ? to : null);
    // No delivery address yet: choose or say one by phone (tester S10).
    if (!ok.ok && ok.why === 'no-address' && shipTo) return shipTo.pick({ ...base(s), tot: p.total, on: s.on }, withBack(ctx), 'Your delivery address is missing. ');
    if (!ok.ok) return ctx.menu({ ...base(s), s: 'sh' }, whyNot(ok) + ' ' + HOME);
    // The Zinc balance first (tester 1a); too low means no order is offered.
    const funds = shop.fundsFor ? await shop.fundsFor(p).catch(() => ({ known: false })) : { known: false };
    if (funds.known && !funds.ok) return ctx.menu({ ...base(s), s: 'sh' }, `${pre}${whyNot({ why: 'low-balance', funds })} Nothing was ordered. ` + HOME);
    const bal = funds.known && !funds.practice ? `Your Zinc balance is ${money(funds.balance)}. ` : '';
    const where = p.groups.length > 1 ? ` in ${p.groups.length} orders` : '';
    // The total, broken down (owner, C7): items, shipping, tax and Zinc's
    // fee, and a plain word when shipping costs more than the items.
    const sum = (k) => p.groups.reduce((a, g) => a + (g[k] || 0), 0);
    const items = sum('subtotal'), ship = sum('ship'), tax = sum('tax'), fee = sum('fee');
    const parts = [`items ${money(items)}`, ship ? `shipping ${money(ship)}` : 'free shipping', tax ? `tax about ${money(tax)}` : '', fee ? `Zinc's fee ${money(fee)}` : ''].filter(Boolean);
    const breakdown = items ? ` That is ${parts.join(', ')}.${ship > items ? ' Shipping costs more than the items.' : ''}` : '';
    const goes = to ? ` It goes to ${to.label}, ${to.line1}. For another address, press 2.` : '';
    return ctx.menu({ ...base(s), s: 'shc', tot: p.total, on: s.on }, `${pre}${practice()}${bal}Place the order: ${p.count} item${p.count === 1 ? '' : 's'}${where}, total ${money(p.total)}.${breakdown}${goes} To confirm, press 1. To cancel, press star.`);
  }

  async function place(s, ctx, tot) {
    const to = shipTo ? await shipTo.current(s, ctx).catch(() => null) : null;
    const r = await shop.placeOrder(tot, `${s.c}-${tot}${s.on ? '-' + s.on : ''}`, s.on || '', to && to.once ? to : null);
    if (r.ok && shipTo) await shipTo.clearOnce(s, ctx);
    if (!r.ok) {
      if (r.why === 'changed') return best(s, ctx, 'Prices changed, nothing was ordered. ');
      return ctx.menu({ ...base(s), s: 'sh' }, whyNot(r) + (r.why === 'unsure' ? ' ' : ' Nothing was ordered. ') + HOME);
    }
    const n = r.placed.length;
    if (ctx.act && n) ctx.act(s, 'order');
    const failed = r.failed.length ? ` The ${names(r.failed)} order did not go through.` : '';
    const maybe = r.unsure && r.unsure.length ? ` ${names(r.unsure)} did not answer, so that order may have gone through. Please check at zinc.com before ordering it again.` : '';
    return ctx.menu({ ...base(s), s: 'sh' }, `${practice()}Done. ${n === 1 ? 'Your order was' : `${n} orders were`} sent.${failed}${maybe} To hear how it is going, press 3 for your orders. ` + HOME);
  }

  async function orderStatus(s, ctx) {
    const list = await shop.orders();
    if (!list.length) return ordersMenu(s, ctx);
    const parts = list.slice(0, 3).map((o) => `${o.name}, ${money(o.total)}, ${spokenStatus(o)}.`);
    return ctx.menu({ ...base(s), s: 'shor' }, `${parts.join(' ')} To hear it again, press 1. To cancel an order, press 2. ${PKG_KEY(ctx)}To go back, press star.`);
  }

  // ---------- assistant ----------
  function assistantStart(s, ctx) {
    if (!assistant) return ctx.menu({ ...base(s), s: 'sh' }, 'The shopping assistant is not set up yet. ' + HOME);
    if (!speech) return ctx.menu({ ...base(s), s: 'sh' }, 'Talking is turned off. ' + HOME);
    return listen({ ...base(s), s: 'shx' }, ctx, 'Shopping assistant. Tell me what you need, like, add two gallons of milk, or, what is the best price. To finish, press star.');
  }
  async function answer(s, ctx, go) {
    let r;
    try { r = await go(); } catch (e) { log('assistant-error', { kind: e.kind || 'internal' }); r = { text: 'Sorry, I had trouble. Please say that again.' }; }
    if (r.pending) {
      const w = { ...base(s), s: 'shw', pr: s.pr };
      return T.response(ctx.speak(w, (s.s === 'shw' ? 'Still working on it.' : 'One moment.')) + T.pause(1), T.redirect(ctx.url(w)));
    }
    return listen({ ...base(s), s: 'shx', pr: r.order || undefined }, ctx, r.text + (r.order ? ' Press 1 to place it.' : ''));
  }
  function listen(s, ctx, text) {
    return ctx.menu(s, text, { input: 'dtmf speech', timeout: 6, speechTimeout: 'auto' });
  }

  // ---------- keys ----------
  async function key(s, k, said, ctx) {
    switch (s.s) {
      case 'sh':
        if (k === '*') return ctx.back(s);
        if (!k && said) return shopSaid(s, ctx, said);
        if (k === '1') return newOrder(s, ctx);
        if (k === '2') return myList(s, ctx);
        if (k === '3') return ordersMenu(s, ctx);
        if (k === '4') return ctx.menu({ ...base(s), s: 'shst' }, SET_KEYS);
        return start(s, ctx, 'That key is not an option. ');
      // New order: say the item (or just say it here), a barcode, or the list.
      case 'shno':
        if (k === '*') return start(s, ctx);
        if (!k && said) return priceSaid({ ...s, s: 'sh' }, ctx, said);
        if (k === '1') return ctx.menu({ ...base(s), s: 'shns' }, 'Say the item, like two gallons of milk, or a box of Kleenex. To go back, press star.', SAY);
        if (k === '2') return ctx.menu({ ...base(s), s: 'shbc', bf: 'n' }, BARCODE_ASK, { numDigits: 14, finishOnKey: '#', timeout: 15 });
        if (k === '3') return best({ ...s, bf: 'n' }, ctx);
        return newOrder(s, ctx, k ? 'That key is not an option. ' : 'I did not catch that. ');
      case 'shns':
        if (k === '*') return newOrder(s, ctx);
        if (!said) return ctx.menu(s, `${k ? 'That key is not an option. ' : 'I did not catch that. '}Say the item. To go back, press star.`, SAY);
        return priceSaid({ ...s, s: 'sh' }, ctx, said);
      // My list: hear it, add, remove, order everything.
      case 'shml':
        if (k === '*') return start(s, ctx);
        if (!k && said) return shopSaid(s, ctx, /^(?:please )?(?:add|put|buy|remove|delete|take)\b|\b(?:list|orders?|price|cost|assistant)\b/i.test(said) ? said : 'add ' + said);
        if (k === '1') return listPage(s, ctx, 0);
        if (k === '2') return addPrompt({ ...s, af: 'm' }, ctx);
        if (k === '3') return removeMenu({ ...base(s), s: 'shrm', bk: 'my' }, ctx);
        if (k === '4') return best({ ...s, bf: 'm' }, ctx);
        return myList(s, ctx, 'That key is not an option. ');
      // My orders: where each one is, and how to cancel (at the store).
      case 'shor': {
        if (k === '*') return start(s, ctx);
        if (k === '1') return orderStatus(s, ctx);
        if (k === '3' && ctx.packages) return ctx.packages(s);
        if (k === '2') {
          const o = (await shop.orders().catch(() => []))[0];
          if (!o) return ordersMenu(s, ctx);
          const who = storeName(o.r);
          return ctx.menu({ ...base(s), s: 'shoc', cn: who }, `Dialjet cannot cancel an order by itself. To cancel your ${who} order, call ${who} customer service, or use the ${who} website. ${ctx.findNumber ? `To call ${who} customer service, press 1. ` : ''}To go back, press star.`);
        }
        return ordersMenu(s, ctx, 'That key is not an option. ');
      }
      case 'shoc':
        if (k === '*') return ordersMenu(s, ctx);
        if (k === '1' && ctx.findNumber && s.cn) return ctx.findNumber(s, `${s.cn} customer service`);
        return ordersMenu(s, ctx);
      // Stores and settings.
      case 'shst': {
        if (k === '*') return start(s, ctx);
        if (k === '1') {
          const l = await shop.getList();
          const on = (l.stores || []).filter((r) => !(l.avoid || []).includes(r)).map(storeName);
          const names = on.length > 1 ? `${on.slice(0, -1).join(', ')} and ${on[on.length - 1]}` : on[0] || 'no stores';
          return ctx.menu({ ...base(s), s: 'shst' }, `I compare prices at ${names}. To change the stores, use the shopping page on your website. ${SET_KEYS}`);
        }
        if (k === '2') return ctx.menu({ ...base(s), s: 'shst' }, `${await balanceText()} ${SET_KEYS}`);
        return ctx.menu(s, `That key is not an option. ${SET_KEYS}`);
      }
      case 'shbc': {
        if (k === '*' || (!k && !said)) return s.bf === 'n' ? newOrder(s, ctx) : start(s, ctx);
        const code = String(k || '').replace(/\D/g, '');
        if (code.length < 8) return ctx.menu(s, `That is too short for a barcode. ${BARCODE_ASK}`, { numDigits: 14, finishOnKey: '#', timeout: 15 });
        // A mistyped number is said at once, before any wait.
        if (!require('./upc').normalizeUpc(code).ok) return ctx.menu(s, `That barcode number does not look right. Please check the numbers. ${BARCODE_ASK}`, { numDigits: 14, finishOnKey: '#', timeout: 15 });
        const w = { ...base(s), s: 'shbl', pu: code.slice(0, 14) };
        return T.response(ctx.speak(w, 'One moment, I am checking prices for that barcode.'), T.redirect(ctx.url(w)));
      }
      case 'shbl': return lookBarcode(s, ctx);
      case 'shb':
        if (k === '*') return s.bf === 'n' ? newOrder(s, ctx) : s.bf === 'm' ? myList(s, ctx) : start(s, ctx);
        if (k === '1') return confirm(s, ctx, s.tot);
        if (k === '2') return stores(s, ctx);
        if (k === '3') return itemWalk(s, ctx, 0);
        if (k === '4') return removeMenu({ ...base(s), s: 'shrm', bk: 'best' }, ctx);
        if (k === '9' && s.rm) { await shop.restoreItem(s.rm, s.at || 0); inflight.delete(s.c || 'call'); return best(base(s), ctx, `Put back ${s.rm.name}. `); }
        return ctx.menu(s, 'That key is not an option. ' + BEST);
      case 'shrm': {
        const back = (pre = '') => (s.bk === 'best' ? best(s, ctx, pre) : s.bk === 'list' ? listPage(s, ctx, 0, pre) : s.bk === 'my' ? myList(s, ctx, pre) : start(s, ctx, pre, true));
        if (k === '*') return back();
        if (!k && said) return removeSaid(s, ctx, said.replace(/^(?:please )?(?:remove|delete|take off|take)\s+/i, ''));
        const l = await shop.getList();
        const at = Number(k) - 1;
        const it = /^[1-9]$/.test(k || '') ? l.items[at] : null;
        if (!it) return removeMenu(s, ctx, 'That key is not an option. ');
        await shop.changeItem(it.id, { remove: true });
        log('shop-remove', {});
        inflight.delete(s.c || 'call'); // the total is worked out again without it
        if (s.bk === 'best') return best({ ...base(s), rm: it, at }, ctx, `Removed ${it.name}. To put it back, press 9. `);
        return ctx.menu({ ...base(s), s: 'shr', rm: it, at, bk: s.bk }, `Removed ${it.name}. To put it back, press 1. To go on, press star.`);
      }
      case 'shs': {
        if (k === '*') return best(s, ctx);
        if (k === '9') { await shop.setAvoid(null, false); return best(s, ctx, 'All stores are back. '); }
        const r = (s.g || [])[Number(k) - 1];
        if (!r) return stores(s, ctx, 'That key is not an option. ');
        await shop.setAvoid(r, true);
        log('shop-avoid', {});
        return best(s, ctx, `${storeName(r)} will not be used. `);
      }
      case 'shi':
        if (k === '*') return best(s, ctx);
        if (k === '1') return itemWalk(s, ctx, s.i + 1);
        if (k === '2') return storeChoice(s, ctx, s.id, 'walk');
        if (k === '3') { await shop.changeItem(s.id, { skip: true }); return itemWalk(s, ctx, s.i, 'Skipped this time. '); }
        if (k === '4') { const l = await shop.getList(); const at = l.items.findIndex((x) => x.id === s.id); const it = l.items[at]; await shop.changeItem(s.id, { remove: true }); return undo(s, ctx, it, at, 'walk'); }
        return itemWalk(s, ctx, s.i, 'That key is not an option. ');
      case 'shk': {
        const back = (pre) => (s.bk === 'walk' ? itemWalk(s, ctx, s.i || 0, pre) : itemMenu({ ...s, s: 'shm' }, ctx, s.id, pre));
        if (k === '*') return back('');
        if (k === '9') { await shop.changeItem(s.id, { store: null }); return back('Best price from any store. '); }
        const r = (s.g || [])[Number(k) - 1];
        if (!r) return storeChoice(s, ctx, s.id, s.bk);
        await shop.changeItem(s.id, { store: r });
        return back(`Now from ${storeName(r)}. `);
      }
      case 'shl': {
        if (k === '*') return myList(s, ctx);
        if (!k && said) return shopSaid(s, ctx, /^(?:please )?(?:add|put|buy|remove|delete|take)\b|\b(?:list|orders?|price|cost|assistant)\b/i.test(said) ? said : 'add ' + said);
        const empty = !(await shop.getList()).items.length;
        if (k === '8' && empty) return addPrompt(s, ctx, 'Add an item. The barcode number is under the bars. Type all of it, with the small number on the far left and the far right. ');
        if (k === '8') return best(s, ctx);
        if (k === '9') return listPage(s, ctx, (s.pg || 0) + 1);
        const l = await shop.getList();
        const it = l.items[(s.pg || 0) * PAGE + Number(k) - 1];
        if (!it || !/^[1-7]$/.test(k)) return listPage(s, ctx, s.pg || 0, 'That key is not an option. ');
        return itemMenu({ ...s, s: 'shm' }, ctx, it.id);
      }
      case 'shm': {
        if (k === '*') return listPage(s, ctx, s.pg || 0);
        const l = await shop.getList();
        const at = l.items.findIndex((x) => x.id === s.id);
        const it = l.items[at];
        if (!it) return listPage(s, ctx, s.pg || 0);
        if (k === '1') { await shop.changeItem(it.id, { remove: true }); return undo(s, ctx, it, at, 'list'); }
        if (k === '2') { await shop.changeItem(it.id, { skip: !it.skip }); return listPage(s, ctx, s.pg || 0, it.skip ? `${it.name} is back in. ` : `${it.name} skipped this time. `); }
        if (k === '3') return ctx.menu({ ...base(s), s: 'shq', id: it.id, pg: s.pg }, `How many ${it.name}? Type the number.`, { numDigits: 2, finishOnKey: '#', timeout: 3 });
        if (k === '4') return storeChoice({ ...s, i: 0 }, ctx, it.id, 'list');
        if (k === '5') return brandMenu(s, ctx, it.id);
        if (k === '6') return sizeMenu(s, ctx, it.id);
        return itemMenu(s, ctx, s.id, 'That key is not an option. ');
      }
      case 'shn': {
        if (k === '*') return itemMenu({ ...s, s: 'shm' }, ctx, s.id);
        if (k === '9') return setBrand(s, ctx, '');
        if (k === '8') return brandMenu(s, ctx, s.id, '', (s.bp || 0) + 1);
        if (/^[1-7]$/.test(k || '') && (s.g || [])[Number(k) - 1]) return setBrand(s, ctx, s.g[Number(k) - 1]);
        // "What brands are there?": read the brands again, never taken as a brand.
        if (!k && said && BRAND_Q.test(said)) return brandMenu(s, ctx, s.id, 'Here are the brands. ', s.bp || 0);
        if (!k && said) {
          const all = (await shop.itemChoices(s.id).catch(() => ({ brands: [] }))).brands;
          const m = matchBrand(said, all);
          if (m && m.exact) return setBrand(s, ctx, m.brand);
          const raw = String(said).replace(/[.!?]/g, '').replace(/\b(brand|please|the)\b/gi, ' ').replace(/\s+/g, ' ').trim();
          if (m) return didYouMean(s, ctx, 'brand', m.brand, raw);
          if (raw) return setBrand(s, ctx, raw);
        }
        return brandMenu(s, ctx, s.id, 'That key is not an option. ', s.bp || 0);
      }
      case 'shz': {
        if (k === '*') return itemMenu({ ...s, s: 'shm' }, ctx, s.id);
        if (k === '9') return setSize(s, ctx, '');
        if (k === '8') return sizeMenu(s, ctx, s.id, '', (s.zp || 0) + 1);
        if (/^[1-7]$/.test(k || '') && (s.g || [])[Number(k) - 1]) return setSize(s, ctx, s.g[Number(k) - 1]);
        if (!k && said && BRAND_Q.test(said)) return sizeMenu(s, ctx, s.id, 'Here are the sizes. ', s.zp || 0);
        if (!k && said) {
          const l = await shop.getList();
          const it = l.items.find((x) => x.id === s.id);
          const all = sizesFor(await shop.itemChoices(s.id).catch(() => ({})), it && it.brand);
          const m = matchSize(said, all);
          if (m && m.exact) return setSize(s, ctx, m.size);
          const raw = String(said).replace(/[.!?]/g, '').replace(/\b(size|please|the)\b/gi, ' ').replace(/\s+/g, ' ').trim();
          if (m) return didYouMean(s, ctx, 'size', m.size, raw);
          if (raw) return setSize(s, ctx, raw.slice(0, 60));
        }
        return sizeMenu(s, ctx, s.id, 'That key is not an option. ', s.zp || 0);
      }
      case 'shy': {
        const again = () => (s.fk === 'add' ? addPrompt(s, ctx) : s.fk === 'brand' ? brandMenu(s, ctx, s.id) : sizeMenu(s, ctx, s.id));
        if (k === '*') return s.fk === 'add' ? listPage(s, ctx, s.pg || 0) : itemMenu({ ...s, s: 'shm' }, ctx, s.id);
        if (k === '3') return again();
        if (k !== '1' && k !== '2') return didYouMean(s, ctx, s.fk, s.fx, s.raw, { q: s.q });
        const v = k === '1' ? s.fx : s.raw;
        if (s.fk === 'add') return doAdd(s, ctx, v, s.q || 1);
        if (s.fk === 'brand') return setBrand(s, ctx, v);
        return setSize(s, ctx, v);
      }
      case 'shq': {
        const q = Number(k);
        if (k === '*' || !(q >= 1 && q <= 99)) return itemMenu({ ...s, s: 'shm' }, ctx, s.id, k === '*' ? '' : 'Enter 1 to 99. ');
        const it = await shop.changeItem(s.id, { qty: q });
        return listPage(s, ctx, s.pg || 0, it ? `${it.name}, now ${it.qty}. ` : '');
      }
      case 'shr':
        {
          const put = k === '1' && s.rm ? (await shop.restoreItem(s.rm, s.at || 0), 'Put back. ') : '';
          if (s.bk === 'walk') return itemWalk(s, ctx, s.i || 0, put);
          if (s.bk === 'best') return best({ ...base(s) }, ctx, put);
          if (s.bk === 'home') return start(s, ctx, put || ' ', true);
          return listPage(s, ctx, s.pg || 0, put);
        }
      case 'shv': {
        // Star goes back where adding started: the shopping menu or the list.
        if (k === '*') return s.af === 'h' ? start({ ...base(s), s: 'sh' }, ctx) : s.af === 'm' ? myList(s, ctx) : listPage(s, ctx, s.pg || 0);
        if (/^\d{6,}$/.test(k || '')) {
          const r = await shop.addBarcode(k, 1);
          log('shop-add', { barcode: true, found: !!r.found });
          if (!r.ok) {
            const why = r.why === 'blocked' ? REFUSAL : r.why === 'barcode-check' ? 'That barcode number does not look right. Please check the numbers.' : r.why === 'full' ? 'Your list is full.' : 'A barcode number has 12 numbers. Please check it.';
            return addPrompt(s, ctx, why + ' ');
          }
          const what = r.found ? `Added ${label(r.item)}.` : 'Added. I could not find the name for that barcode, so I will search stores by its number.';
          return addPrompt(s, ctx, `${what} To change the amount, find it on your list. Add another, or press star when done. `);
        }
        if (k === '1' && s.id) return brandMenu(s, ctx, s.id);
        if (!said || isFiller(said)) return addPrompt(s, ctx, 'I did not catch that. ');
        // Not an item: "remove milk", "read my list", "that's all", "the best price".
        const cmd = listCommand(said);
        if (cmd.do === 'remove') return removeSaid(s, ctx, cmd.item);
        if (cmd.do === 'read') return listPage(s, ctx, 0);
        if (cmd.do === 'done') return start(s, ctx, 'Done. ');
        if (cmd.do === 'best') return best(s, ctx);
        // A question is not an item: no spelling fix ("what time" is not "hat tissue").
        if (isQuestion(said)) return addPrompt(s, ctx, QUESTION_SAY);
        const { name, qty, brand, size } = parseSpoken(said);
        if (isFiller(name)) return addPrompt(s, ctx, 'I did not catch that. ');
        const fx = fixItem(name);
        if (fx.changed && !brand && !size) return didYouMean(s, ctx, 'add', fx.text, name, { q: qty });
        return addSpoken(s, ctx, fx.changed ? fx.text : name, qty, { brand, size });
      }
      case 'shc':
        if (k === '1') return place(s, ctx, s.tot);
        if (k === '2' && shipTo) return shipTo.pick(s, withBack(ctx));
        if (s.on && shop.dropOnce && await shop.dropOnce(s.on).catch(() => false)) return start(s, ctx, 'Not ordered, and nothing was added to your list. ', true);
        return best(s, ctx, 'Not ordered. ');
      case 'shad': return shipTo.pickKey(s, k, said, withBack(ctx), (x) => confirm({ ...x, s: 'shc' }, ctx, x.tot ?? null));
      case 'shan': return k === '*' ? shipTo.pick(s, withBack(ctx)) : said ? shipTo.heard(s, withBack(ctx), said) : shipTo.ask(s, withBack(ctx), 'Please say the address. ');
      case 'shab': return shipTo.backKey(s, k, said, withBack(ctx));
      case 'shaf': return shipTo.fixKey(s, k, said, withBack(ctx));
      case 'shap': return shipTo.pinKey(s, k, said, withBack(ctx));
      case 'shanm': return shipTo.nameKey(s, k, said, withBack(ctx));
      case 'shx': {
        if (k === '*') return start(s, ctx);
        if (k === '1' && s.pr) return place(s, ctx, s.pr);
        if (!said) return listen(s, ctx, s.pr ? 'Press 1 to place the order, or tell me what to change. To finish, press star.' : 'Go ahead, I am listening. To finish, press star.');
        return answer(s, ctx, () => assistant.turn(s.c, said));
      }
      case 'shbw': return best({ ...s, s: 'shb' }, ctx);
      case 'shpl': return lookOne(s, ctx);
      case 'shpq': return infoRun(s, ctx);
      case 'sha': {
        const yesNo = !k && said ? String(said).toLowerCase().replace(/[^a-z ]/g, '').trim() : '';
        if (k === '1' || /^(yes|yeah|yep|correct|right|thats right|add it|sure)( please)?$/.test(yesNo)) return doAdd({ ...s, s: 'shv' }, ctx, s.an, s.aq || 1, { brand: s.ab, size: s.az });
        // A "no" is remembered for the call: that item is not offered again (owner, R5).
        if (k === '2' || /^(no|nope|wrong|not right|thats wrong|no thanks)( thank you)?$/.test(yesNo)) return addPrompt({ ...s, s: 'shv', hn: heardLib.remember(s.an, s.hn), hm: (s.hm || 0) + 1 }, ctx, heardLib.afterNo(s.an, 'item') + ' ');
        if (k === '*') return listPage({ ...s, s: 'shl' }, ctx, s.pg || 0);
        if (!k && said) return key({ ...s, s: 'shv' }, '', said, ctx);
        return askAdd({ ...s, s: 'shv' }, ctx, s.an, s.aq || 1, { brand: s.ab, size: s.az }, k ? 'That key is not an option. ' : 'I did not catch that. ');
      }
      case 'shmi': {
        const yn = !k && said ? String(said).toLowerCase().replace(/[^a-z ]/g, '').trim() : '';
        if (k === '1' || /^(yes|yeah|yep|correct|right|thats right|add them|add it|sure)( please)?$/.test(yn)) return addMany(s, ctx);
        if (k === '2' || /^(no|nope|wrong|not right)( thank you)?$/.test(yn)) return addPrompt({ ...s, s: 'shv', am: undefined }, ctx, 'Okay. Say the items again. ');
        if (k === '*') return listPage({ ...s, s: 'shl', am: undefined }, ctx, s.pg || 0);
        if (!k && said) return key({ ...s, s: 'shv', am: undefined }, '', said, ctx);
        return askMany(s, ctx, (s.am || []).map((p) => ({ name: p.n, qty: p.q || 1, brand: p.b })), k ? 'That key is not an option. ' : 'I did not catch that. ');
      }
      case 'shpc': return choicesKey(s, ctx, k, said);
      case 'shpi': {
        if (k === '*') return start(s, ctx);
        if (k === '1' && s.pn) { const w = { ...base(s), s: 'shpl', pn: s.pn, pb: s.pb }; return T.response(ctx.speak(w, 'One moment.'), T.redirect(ctx.url(w))); }
        if (!k && said) return shopSaid(s, ctx, said);
        return ctx.menu(s, `${k ? 'That key is not an option. ' : 'I did not catch that. '}${INFO_KEYS}`, SAY);
      }
      case 'shpo': {
        if (k === '*') return start(s, ctx);
        if (k === '9' && !s.pu && s.pz) return choicesStart({ ...s, pb: undefined, pz: undefined }, ctx);
        if (s.pu && k === '5') return lookBarcode(s, ctx);
        if (s.pu && k === '7') return ctx.menu({ ...base(s), s: 'shbc' }, BARCODE_ASK, { numDigits: 14, finishOnKey: '#', timeout: 15 });
        if (s.pu && k === '1') {
          const r = await shop.addBarcode(s.pu, 1);
          if (!r.ok) return start(s, ctx, (r.why === 'full' ? 'Your list is full.' : 'I could not add that.') + ' ');
          log('shop-add', { barcode: true, found: !!r.found, look: 1 });
          return start(s, ctx, `Added ${label(r.item)} to your list. `);
        }
        if (k === '5') return lookOne(s, ctx);
        if (k === '2' && !s.pu) {
          // Order just this item now: with the prices just heard, then the
          // total, and nothing is ordered until 1. It is not put on the list
          // (owner, Dec 24); if the order is cancelled it is gone.
          const r = await shop.addItem(s.pn, 1, { brand: s.pb || '', details: s.pz || '', once: true });
          if (!r.ok) return start(s, ctx, (r.why === 'full' ? 'Your list is full.' : 'I could not add that.') + ' ');
          log('shop-order-now', {});
          return confirm({ ...base(s), on: r.item.id }, ctx, null);
        }
        if (k === '1') {
          const r = await shop.addItem(s.pn, 1, { brand: s.pb || '', details: s.pz || '' });
          if (!r.ok) return start(s, ctx, (r.why === 'full' ? 'Your list is full.' : 'I could not add that.') + ' ');
          log('shop-add', { look: 1 });
          if (s.pz) return addPrompt({ ...base(s), s: 'shv', id: r.item.id }, ctx, `Added ${s.pz} to your list. Say the next item, or press star when done. `);
          return addPrompt({ ...base(s), s: 'shv', id: r.item.id }, ctx, `Added ${r.item.name} to your list. To pick its brand and size, press 1. Or say the next item, or press star when done. `);
        }
        if (!k && said) return shopSaid(s, ctx, said);
        return lookOne(s, ctx, 'That key is not an option. ');
      }
      case 'shw':
        // Back after "one moment": finish the same answer.
        return answer(s, ctx, () => assistant.resume(s.c));
      default:
        return start(s, ctx);
    }
  }

  function undo(s, ctx, it, at, bk) {
    return ctx.menu({ ...base(s), s: 'shr', rm: it, at, bk, pg: s.pg, i: s.i }, `Removed ${it.name}. To put it back, press 1. To go on, press star.`);
  }

  async function render(s, opt, ctx) {
    if (opt.help && s.s === 'sh') {
      const l = await shop.getList();
      return ctx.menu({ ...base(s), s: 'sh', hp: s.hp }, `${speech && shop.priceOne ? 'Say any item to hear its best price. ' : ''}${listLine(l.items, l)}${HOME_ALL} Your list is also on the shopping website. Nothing is ordered until you hear the total and confirm it.`, SAY);
    }
    if (opt.reprompt && s.s === 'sh') return start(s, ctx, '', true);
    if (opt.help) return start({ ...s, hp: undefined }, ctx, 'Help. Nothing is ordered until you hear the total and confirm it. ');
    switch (s.s) {
      case 'shb': return best(s, ctx);
      case 'shno': return newOrder(s, ctx);
      case 'shns': return ctx.menu(s, 'Say the item, like two gallons of milk. To go back, press star.', SAY);
      case 'shml': return myList(s, ctx);
      case 'shor': return ordersMenu(s, ctx);
      case 'shoc': return ordersMenu(s, ctx);
      case 'shst': return ctx.menu(s, SET_KEYS);
      case 'shbl': return lookBarcode(s, ctx);
      case 'shbc': return ctx.menu(s, BARCODE_ASK, { numDigits: 14, finishOnKey: '#', timeout: 15 });
      case 'shpc': return lookOne({ ...s, pb: undefined, pz: undefined }, ctx);
      case 'shpi': return ctx.menu(s, INFO_KEYS, SAY);
      case 'shpo': if (s.pu) return lookBarcode(s, ctx); return lookOne(s, ctx);
      case 'shpl': return lookOne(s, ctx);
      case 'shpq': return infoRun(s, ctx);
      case 'shs': return stores(s, ctx);
      case 'shi': return itemWalk(s, ctx, s.i || 0);
      case 'shl': return listPage(s, ctx, s.pg || 0);
      case 'shm': return itemMenu(s, ctx, s.id);
      case 'shc': return confirm(s, ctx, s.tot);
      case 'shad': case 'shan': case 'shab': case 'shaf': case 'shap': case 'shanm': return shipTo.render(s, withBack(ctx));
      case 'shx': return listen(s, ctx, 'Go ahead, I am listening. To finish, press star.');
      case 'shv': return addPrompt(s, ctx);
      case 'shn': return brandMenu(s, ctx, s.id, '', s.bp || 0);
      case 'shz': return sizeMenu(s, ctx, s.id, '', s.zp || 0);
      case 'shy': return didYouMean(s, ctx, s.fk, s.fx, s.raw, { q: s.q });
      case 'sha': return askAdd({ ...s, s: 'shv' }, ctx, s.an, s.aq || 1, { brand: s.ab, size: s.az });
      case 'shmi': return askMany(s, ctx, (s.am || []).map((p) => ({ name: p.n, qty: p.q || 1, brand: p.b })));
      default: return start(s, ctx);
    }
  }

  // "add milk to my shopping list", "buy paper towels": add what was said,
  // then the shopping menu, whose first choice is the best price.
  async function addSaid(s, ctx, text) {
    if (!shop) return start(s, ctx);
    const body = String(text || '').replace(/^(?:please )?(?:add|put|buy)\s+/i, '').replace(/\s+(?:to|on) (?:my |the )?(?:shopping )?list$/i, '');
    // Several items in one sentence: "milk, eggs and two challahs" (T35).
    const many = splitItems(body);
    if (many.length > 1) return askMany({ ...base(s), s: 'shmi' }, ctx, many);
    const p = parseSpoken(body);
    if (!p.name || isFiller(p.name)) return start(s, ctx, 'I did not catch the item. ');
    return askAdd({ ...base(s), s: 'shv' }, ctx, p.name, p.qty, { brand: p.brand, size: p.size });
  }
  // "Remove milk", "take the eggs off my list": the closest item on the
  // list goes, with a way to put it back.
  // "Which item should I remove?" Press its number or say it.
  async function removeMenu(s, ctx, pre = '') {
    const l = await shop.getList();
    if (!l.items.length) return start(s, ctx, `${pre}Your list is empty. `, true);
    const parts = l.items.slice(0, 9).map((it, k) => `${k + 1}, ${label(it)}.`);
    return ctx.menu({ ...base(s), s: 'shrm', bk: s.bk }, `${pre}Which item should I remove? ${parts.join(' ')} Press its number, or say it. To go back, press star.`, SAY);
  }
  async function removeSaid(s, ctx, text) {
    if (!shop) return start(s, ctx);
    const l = await shop.getList();
    const at = findItem(l.items, text);
    if (at < 0) return listPage({ ...base(s), s: 'shl' }, ctx, 0, `I did not find ${String(text).replace(/[^\w' -]/g, '').slice(0, 40)} on your list. `);
    const it = l.items[at];
    await shop.changeItem(it.id, { remove: true });
    log('shop-remove', { voice: true });
    return undo({ ...base(s), pg: 0 }, ctx, it, at, 'list');
  }
  // "The best price for paper towels": that item's cheapest stores, not the
  // whole list. The item goes on the list (or is found there) so it can be
  // ordered or changed right after.
  async function priceSaid(s, ctx, text, yes = false) {
    if (!shop) return start(s, ctx);
    const info = await infoSaid(s, ctx, text);
    if (info) return info;
    if (!yes) { const w0 = whatItem(s, ctx, text); if (w0 && w0.page) return w0.page; if (w0 && w0.item) text = w0.item; }
    if (isQuestion(text)) return start(s, ctx, QUESTION_SAY);
    const l = await shop.getList();
    let at = findItem(l.items, text);
    let it = at >= 0 ? l.items[at] : null;
    const added = '';
    if (!it) {
      // Not on the list: the price only, then "To add it to your list, press 1".
      const p = parseSpoken(text);
      if (!p.name || isFiller(p.name) || !shop.priceOne) return start(s, ctx, 'I did not catch the item. ');
      const full = label({ name: p.name, brand: p.brand, details: p.size });
      const w = { ...base(s), s: 'shpl', pn: p.name.slice(0, 50), pb: p.brand ? p.brand.slice(0, 30) : undefined, pz: p.size ? p.size.slice(0, 30) : undefined };
      return yes ? T.response(ctx.speak(w, `One moment, I am checking prices for ${full}.`), T.redirect(ctx.url(w))) : checking(s, ctx, w, full, p.name);
    }
    const paper = paperPrices([it.brand, it.name].filter(Boolean).join(' '));
    const alts = (await shop.itemAlternatives(it.id).catch(() => [])).slice(0, 3);
    const products = shop.itemProducts ? await shop.itemProducts(it.id).catch(() => []) : [];
    const pp = await paper;
    log('shop-price', { found: alts.length, paper: pp ? 1 : 0 });
    const q = it.qty || 1;
    const what = `${q > 1 ? `${q} ` : ''}${label(it)}`;
    const text2 = alts.length
      ? `${pp ? `${pp} Online: ` : ''}${pricesSay(what, alts, products, q)}${added}`
      : pp ? `${pp} ` : `I could not find a price for ${what} right now.${added} `;
    return itemMenu({ ...base(s), s: 'shm', pg: 0 }, ctx, it.id, text2);
  }
  // "What is on my list": the list read out loud, then its keys.
  async function list(s, ctx) {
    if (!shop) return start(s, ctx);
    return listPage({ ...base(s), s: 'shl' }, ctx, 0);
  }
  // Storage that is slow or down never ends the call: the caller hears
  // one short line and stays in shopping (tester list 8, item 1).
  const SLOW = 'Your shopping list cannot be reached right now. Please try again in a minute. ';
  const safe = (fn) => async (...a) => {
    try { return await fn(...a); } catch (e) {
      const ctx = a.find((x) => x && typeof x.menu === 'function');
      if (!ctx) throw e;
      if (ctx.log) ctx.log('shop-store-failed');
      return ctx.menu({ ...base(a[0] || {}), s: 'sh' }, `${SLOW}To go back, press star.`);
    }
  };
  // "What's my Zinc balance": the wallet orders are paid from (tester 1a).
  async function balanceText() {
    if (!shop || !shop.connected) return 'Ordering is not connected yet, so there is no Zinc balance.';
    const w = await shop.wallet();
    const money = (c) => (c === 0 ? '0 dollars' : moneyOf(c));
    if (!w || w.spendable === null) return 'I could not reach Zinc to check your balance right now. Please try again later.';
    if (w.practice) return `Zinc is in practice mode, so nothing is really bought. The practice wallet has ${money(w.spendable)}. Real orders need the live Zinc key on your website.`;
    if (w.invoice) return 'Your Zinc account is billed by invoice, so orders do not use a balance.';
    return `Your Zinc balance is ${money(w.spendable)}. Each order also has Zinc's fee of ${money(w.fee)}.${w.spendable < 500 ? ' To add money, open Top up Zinc on the shopping page of your website.' : ''}`;
  }
  async function zincBalance(s, ctx) {
    return ctx.menu({ ...base(s), s: 'shst' }, `${await balanceText()} ${SET_KEYS}`);
  }

  return { zincBalance: safe(zincBalance), hasOrders: async () => ((await shop.orders().catch(() => [])) || []).length > 0, ordersHome: safe((s, ctx) => ordersMenu(s, ctx)), start: safe(start), key: safe(key), render: safe(render), addSaid: safe(addSaid), removeSaid: safe(removeSaid), infoSaid: safe(infoSaid), priceSaid: safe(priceSaid), list: safe(list), orders: safe(orderStatus) };
}

// At most 5 names in one sentence: "milk, eggs, bread, rice, water and 8 more".
function names(list) {
  const n = list.map((x) => x.name);
  if (n.length > 5) return `${n.slice(0, 5).join(', ')} and ${n.length - 5} more`;
  return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || '';
}

const moneyOf = (c) => money(c);
function whyNot(r) {
  switch (r.why) {
    case 'over-order': return `One order is over your ${money(r.limit)} limit. Skip or remove some items first.`;
    case 'over-month': return `That is over your monthly limit. You have ${money(r.left)} left this month.`;
    case 'no-address': return 'Your delivery address is missing. Add it on the shopping website.';
    case 'not-connected': return 'Ordering is not connected yet.';
    case 'low-balance': return `Your Zinc balance is ${money(r.funds.balance)}, and this order needs about ${money(r.funds.need)}, with Zinc's fee and room for tax. To add money, open Top up Zinc on the shopping page of your website.`;
    case 'insufficient_funds': return 'Your shopping wallet needs more money. That can only be done online, at zinc.com, on a computer. Dialjet never takes card numbers by phone. One of your agents can help: ' + require('../menumap').pressFrom('agents') + '.';
    case 'unsure': return 'The store did not answer, so your order may have gone through. I will not send it again. Please check your orders at zinc.com. If it is not there, take the item off your list and add it again.';
    case 'empty': return 'There is nothing to order.';
    default: return 'The order did not go through.';
  }
}

function spokenStatus(o) {
  if (o.unsure) return 'not confirmed, please check at zinc.com';
  const items = o.items_status || [];
  if (items.length && items.every((x) => x === 'delivered')) return 'delivered';
  if (items.some((x) => x === 'shipped')) return 'on its way';
  if (o.status === 'order_placed') return 'placed';
  if (o.status === 'order_failed') return 'did not go through, and the money comes back to your wallet';
  if (o.status === 'cancelled') return 'cancelled';
  return 'being placed';
}

// What was said on the "add an item" prompt, when it is not an item.
function listCommand(said) {
  const t = String(said || '').toLowerCase().replace(/[.!?,]/g, '').replace(/\s+/g, ' ').trim();
  const rm = t.match(/^(?:please )?(?:remove|delete|take off|take out|cross off|scratch|no more|drop)\s+(?:the\s+)?(.{2,50}?)(?:\s+(?:from|off)\s+(?:my|the)\s+(?:shopping\s+)?list)?$/)
    || t.match(/^(?:please )?take\s+(?:the\s+)?(.{2,50}?)\s+off\s+(?:my|the)\s+(?:shopping\s+)?list$/);
  if (rm) return { do: 'remove', item: rm[1] };
  if (/^(?:what(?:'s| is) on (?:my|the) (?:shopping )?list|read (?:me )?(?:my|the) list|(?:my|the) list|hear (?:my|the) list)$/.test(t)) return { do: 'read' };
  if (/^(?:that'?s (?:all|it)|that is (?:all|it)|i'?m done|i am done|done|nothing else|no more|finished|stop)$/.test(t)) return { do: 'done' };
  if (/\b(best price|cheapest|how much (?:is|will) it cost|total)\b/.test(t)) return { do: 'best' };
  return { do: '' };
}

// The list item a spoken name means: every word said is in its name, or
// the most words in common. -1 when nothing matches.
function findItem(items, said) {
  const words = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !/^(the|a|an|some|of|my|please)$/.test(w)).map((w) => w.replace(/(?:es|s)$/, ''));
  const want = words(said);
  if (!want.length) return -1;
  let best = -1;
  let score = 0;
  items.forEach((it, i) => {
    const have = words(`${it.name} ${it.brand || ''} ${it.details || ''}`);
    const common = want.filter((w) => have.includes(w)).length;
    const sc = common === want.length ? 100 + common : common;
    if (sc > score) { score = sc; best = i; }
  });
  return score >= 1 && (score >= 100 || score * 2 >= want.length) ? best : -1;
}

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, a_dozen: 12 };
// "2 Bounty paper towels, 12 rolls", "Tide pods 81 count", "a gallon of
// Haddar milk": how many, the item, its brand and its size, from one
// sentence. The brand is one Dialjet knows (BRANDS) or said with "brand";
// the size is a number with a unit, or a size word (family size, gallon).
// Nothing is guessed: what is not said stays empty.
const BRANDS = ['Bounty', 'Charmin', 'Scott', 'Cottonelle', 'Angel Soft', 'Quilted Northern', 'Kleenex', 'Puffs', 'Tide', 'Gain', 'All', 'Persil', 'Arm and Hammer', 'Downy', 'Bounce', 'Clorox', 'Lysol', 'Dawn', 'Palmolive', 'Cascade', 'Finish', 'Glad', 'Hefty', 'Ziploc', 'Reynolds', 'Handi-foil', 'Pampers', 'Huggies', 'Luvs', 'Kirkland', 'Great Value', 'Member\'s Mark', 'Amazon Basics', 'Presto', 'Up and Up', 'Duracell', 'Energizer', 'Colgate', 'Crest', 'Oral B', 'Dove', 'Head and Shoulders', 'Pantene', 'Johnson\'s', 'Purell', 'Heinz', 'Hellmann\'s', 'Kellogg\'s', 'Cheerios', 'General Mills', 'Post', 'Quaker', 'Barilla', 'Ronzoni', 'Domino', 'Gold Medal', 'King Arthur', 'Crisco', 'Mazola', 'Wesson', 'Tropicana', 'Minute Maid', 'Poland Spring', 'Deer Park', 'Nestle', 'Coca Cola', 'Coke', 'Pepsi', 'Sprite', 'Snapple', 'Gatorade', 'Polar', 'Vintage', 'Canada Dry', 'Starbucks', 'Folgers', 'Maxwell House', 'Lipton', 'Tetley', 'Wissotzky', 'Elite', 'Osem', 'Telma', 'Haddar', 'Gefen', 'Kedem', 'Manischewitz', 'Streit\'s', 'Lieber\'s', 'Mehadrin', 'Golden Flow', 'Natural and Kosher', 'Tnuva', 'Lucky', 'Pereg', 'Bartenura', 'Kemach', 'Paskesz', 'Glicks', 'Gold\'s', 'Joyva', 'Empire', 'Meal Mart', 'Abeles and Heymann', 'Tuscanini', 'Yehuda', 'Shibolim', 'Mishpacha', 'Flaum\'s', 'Kineret', 'Dagim', 'Ungar\'s', 'Season', 'Galil', 'Jack\'s', 'Bnei Darom', 'Rokeach', 'Savion', 'Liebers', 'Lipskys', 'Schick', 'Gillette', 'Tylenol', 'Advil', 'Motrin', 'Similac', 'Enfamil', 'Gerber', 'Ensure', 'Nature Valley', 'Ritz', 'Oreo', 'Pringles', 'Lay\'s', 'Doritos', 'Hershey\'s', 'Skippy', 'Jif', 'Smucker\'s', 'Philadelphia', 'Breakstone', 'Land O Lakes', 'Organic Valley', 'Horizon', 'Fairlife', 'Chobani', 'Yoplait', 'Dannon', 'Ben and Jerry\'s', 'Haagen Dazs'];
const SIZE_UNIT = "(?:rolls?|mega rolls?|double rolls?|triple rolls?|family rolls?|ounces?|oz|fluid ounces?|fl oz|pounds?|lbs?|lb|liters?|litres?|ml|milliliters?|gallons?|quarts?|pints?|count|ct|packs?|pk|pieces?|sheets?|loads?|cans?|bottles?|bags?|boxes?|grams?|kg|kilos?|pods?|wipes|diapers|tablets?|capsules?|caplets?|bars?|cups?|feet|foot|inch(?:es)?)";
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, sixteen: 16, eighteen: 18, twenty: 20, 'twenty four': 24, thirty: 30, 'thirty two': 32, forty: 40, 'forty eight': 48, fifty: 50, sixty: 60, 'sixty four': 64, hundred: 100, half: 0.5 };
const WNUM = Object.keys(NUMW).sort((a, b) => b.length - a.length).join('|');
// Words that are not an item: "yes", "okay", "um", "thank you". Heard as
// no answer, so the question is asked again.
const FILLER = /^(?:(?:oh |um |uh |well |no |ok |okay |yes )?(?:yes|yeah|yep|yup|ya|ok|okay|o k|no|nope|nah|sure|alright|all right|fine|right|hello|hi|hey|what|huh|sorry|thanks|thank you|thank you very much|thanks a lot|never mind|nevermind|nothing|i don'?t know|wait|hold on|one moment|one second)|um+|uh+|uh huh|mm+|hmm+|hm+|er+|erm|ah+|oh+|eh|so|and|the|a|an)(?: please)?$/;
function isFiller(text) {
  const t = String(text || '').toLowerCase().replace(/[.,!?]/g, '').replace(/\s+/g, ' ').trim();
  return !t || FILLER.test(t);
}
function parseSpoken(text) {
  let t = String(text).toLowerCase().replace(/[.!?]/g, '').replace(/,/g, ' ').replace(/\s+/g, ' ').replace(/^(please |add |i need |i want |get me |buy |order |look for |find |find me |i'?m looking for )+/g, '').trim();
  t = t.replace(/\s+(?:to|on|in(?:to)?) (?:my |the )?(?:shopping |grocery )?list$/, '').replace(/\s+please$/, '');
  t = t.replace(/^a dozen /, '12 ');
  // "2 gallons of milk", "3 boxes of cereal": how many, of that container.
  let qty0 = 0;
  const cont = t.match(new RegExp(`^(\\d{1,2}|${WNUM})\\s+(gallons?|half gallons?|bottles?|cans?|boxes?|bags?|packs?|packages?|cases?|jars?|containers?|cartons?|loaves|loaf)\\s+(?:of\\s+)?(.+)$`));
  if (cont && !/^half$/.test(cont[1])) {
    qty0 = Number(cont[1]) || NUMW[cont[1]] || 1;
    t = cont[3];
    if (/gallon/.test(cont[2])) t = `${/half/.test(cont[2]) ? 'half gallon' : 'gallon'} ${t}`;
  }
  // "Pampers size 4 diapers": a numbered size.
  let size0 = '';
  const ns = t.match(/(?:^|\s)(size \d{1,2}|size (?:newborn|n))(?=\s|$)/);
  if (ns) { size0 = ns[1]; t = (t.slice(0, ns.index) + ' ' + t.slice(ns.index + ns[0].length)).replace(/\s+/g, ' ').trim(); }
  // Size first, wherever it is: "12 rolls", "64 ounce", "half gallon", "2 liter".
  let size = '';
  const sz = t.match(new RegExp(`(?:^|\\s)(?:(?:a|an|one)\\s+)?((?:\\d+(?:\\.\\d+)?|${WNUM})(?:\\s|-)?${SIZE_UNIT}|half (?:a )?gallon|a gallon|gallon|family size|party size|family pack|value pack|travel size|king size|jumbo size|bulk size|large size|small size|club pack)(?:\\s+(?:pack|size|bottle|box|bag|can|jug))?(?=\\s|$)`));
  if (sz) {
    size = sz[1].replace(new RegExp(`\\b(${WNUM})\\b`, 'g'), (w) => String(NUMW[w])).replace(/^a gallon$/, '1 gallon').replace(/^half (?:a )?gallon$/, 'half gallon').replace(/(\d)-/, '$1 ').trim();
    t = (t.slice(0, sz.index) + ' ' + t.slice(sz.index + sz[0].length)).replace(/\s+/g, ' ').trim().replace(/^of\s+|\s+of$/g, '').trim();
  }
  if (/^0\.5 gallons?$/.test(size)) size = 'half gallon';
  if (size0) size = size ? `${size0}, ${size}` : size0;
  let qty = qty0 || 1;
  const m = !qty0 && t.match(/^(\d{1,2}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:(?:packs?|boxes|bags|bottles|cans|cases?|jars?|containers?) of\s+)?(.+)$/);
  if (m) { qty = Number(m[1]) || NUMBERS[m[1]] || 1; t = m[2]; }
  t = t.replace(/^(?:of|the|some)\s+/, '');
  // Brand: "Bounty paper towels", "paper towels by Bounty", "Haddar brand milk".
  let brand = '';
  const said = t.match(/^(.{2,30}?) brand\s+(.+)$/) || t.match(/^(.+?)\s+(?:by|from|made by)\s+(.{2,30})$/);
  if (said) {
    if (/ brand /.test(` ${t} `) && t.indexOf(' brand ') > 0) { brand = said[1]; t = said[2]; } else { brand = said[2]; t = said[1]; }
  } else {
    const flat = ` ${t.replace(/'/g, '')} `;
    const hit = BRANDS.filter((b) => b.length > 3 || b === 'All').map((b) => [b, ` ${b.toLowerCase().replace(/'/g, '').replace(/-/g, ' ')} `]).filter(([b, w]) => (b === 'All' ? / all (?:free|clear|liquid|detergent|laundry|mighty|pods?)\b/.test(flat) : flat.includes(w))).sort((a, b) => b[1].length - a[1].length)[0];
    if (hit) {
      brand = hit[0];
      const rest = flat.replace(hit[1], ' ').replace(/\s+/g, ' ').trim();
      // "Bounty" alone stays the item: a brand needs an item with it.
      if (rest) t = rest; else brand = '';
    }
  }
  brand = brand.replace(/\b\w/g, (c) => c.toUpperCase()).trim();
  return { name: t.trim(), qty, brand, size };
}

module.exports = { createShopPhone, isFiller, parseSpoken, spokenStatus, listCommand, findItem, names };
