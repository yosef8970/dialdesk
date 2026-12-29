'use strict';
// More of our own apps for My phone (src/shop/myphone.js draws the phone
// and calls these). Each one works on the phone's own screen and keeps its
// own things: Shopping has its own cart, stores and address, and Bank shows
// the accounts right there. None of them sends the owner to another page.
//   APPS   name, icon and color; `opt` is not on the phone until "Get"
//   ACTS   what a form does; returns the words to show
//   VIEWS  one screen: { body, title, back }
// Only our own apps are in the App Store: no videos, no chats with
// strangers, no ads and no open internet.
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const Z = require('../zmanim');
const R = require('../reminders');
const totp = require('../totp');
const howto = require('../howto');
const calls = require('../alertcalls');

const APPS = [
  { v: 'rem', name: 'Reminders', mi: 'notifications', c: '#a13d2d', cat: 'Every day', about: 'Your regular phone rings to remind you. Wake-up calls and medicine too.' },
  { v: 'shop', name: 'Shopping', mi: 'shopping_cart', c: '#a34a16', cat: 'Shopping and money', about: 'Search stores, compare prices, fill your cart and check out.' },
  { v: 'bank', name: 'Bank', mi: 'account_balance', c: '#22577a', cat: 'Shopping and money', about: 'Balances, activity, spending and bills from your own banks.' },
  { v: 'vm', name: 'Voicemail', mi: 'voicemail', c: '#8c3b6b', cat: 'Keep in touch', about: 'Messages that callers left for you.' },
  { v: 'qr', name: 'QR reader', mi: 'qr_code_scanner', c: '#34476b', cat: 'Instead of a smartphone', about: 'Reads a QR code from a picture or your computer\'s camera. Makes them too.' },
  { v: 'auth', name: 'Authenticator', mi: 'key', c: '#4b3fa0', cat: 'Instead of a smartphone', about: 'The 6 digit login codes that websites ask for.' },
  { v: 'help', name: 'Ask', mi: 'help_center', c: '#1f6b6b', cat: 'Instead of a smartphone', about: 'How to do things without a smartphone.' },
  { v: 'lists', name: 'Lists', mi: 'list_alt', c: '#4b6a1e', cat: 'Every day', about: 'As many lists as you like, to check off or print.' },
  { v: 'days', name: 'Birthdays', mi: 'cake', c: '#a0427c', cat: 'Family', about: 'Birthdays, anniversaries and yahrzeits, by the Hebrew or English date.' },
  { v: 'conv', name: 'Converter', mi: 'swap_horiz', c: '#0f6b6e', cat: 'Every day', about: 'Measurements, money, tips and Hebrew dates.' },
  { v: 'store', name: 'App Store', mi: 'storefront', c: '#2458a8', cat: '', about: '' },
  { v: 'spend', name: 'Spending', mi: 'receipt_long', c: '#6b5a14', opt: 1, cat: 'Shopping and money', about: 'Write down what you spend and see each month.' },
  { v: 'learn', name: 'Learning', mi: 'menu_book', c: '#7a4a1e', opt: 1, cat: 'Family', about: 'Keep track of what you learned and what is left.' },
  { v: 'photos', name: 'Photos', mi: 'photo_library', c: '#2c62a0', cat: 'Family', about: 'Your own pictures, and this computer\'s camera. Kept only on this computer.' },
  { v: 'puzzles', name: 'Puzzles', mi: 'extension', c: '#4a5f8f', opt: 1, cat: 'Family', about: 'Sudoku, matching, 2048 and a sliding puzzle.' },
];
const dollars = (c) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const CARD = 'That looks like a card number, so it was not saved.';
const FULL = 'There is no more room. Please delete something first.';
const cents = (v) => { const n = Math.round(Number(String(v || '').replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) && n > 0 && n <= 10000000 ? n : 0; };

// ---------- which apps are on this phone ----------
async function installed(store) {
  const s = (await store.get('ph-apps').catch(() => null)) || {};
  return { on: Array.isArray(s.on) ? s.on : [], off: Array.isArray(s.off) ? s.off : [] };
}
const isOn = (s, a) => a.v === 'store' || (a.opt ? s.on.includes(a.v) : !s.off.includes(a.v));

// ---------- what a form does ----------
// u: { store, now, log, line, para, day, rows, put, newId, okId, del, ctx }
const ACTS = {
  // App Store
  async phappget(p, u) {
    const a = u.apps.find((x) => x.v === p.id);
    if (!a || a.v === 'store') return '';
    const s = await installed(u.store);
    const on = p.on === '1';
    await u.store.set('ph-apps', { on: s.on.filter((x) => x !== a.v).concat(on && a.opt ? [a.v] : []), off: s.off.filter((x) => x !== a.v).concat(!on && !a.opt ? [a.v] : []) });
    return on ? `${a.name} is on your phone.` : `${a.name} was taken off your screen. What you saved in it is kept.`;
  },
  // Shopping: its own cart (createShopping in src/app.js), nothing shared
  // with the list on the Dialjet phone line.
  phfind: async () => '',
  async phcart(p, u) {
    const sh = u.ctx.cart;
    if (!sh) return 'Shopping is not ready yet.';
    const r = await sh.addItem(p.name, p.qty, { brand: p.brand || '' });
    return r.ok ? 'Added to your cart.' : r.why === 'card' ? CARD : r.why === 'blocked' ? 'That item is not sold here.' : r.why === 'full' ? FULL : 'Please type an item.';
  },
  async phqty(p, u) {
    if (!u.ctx.cart) return '';
    if (p.drop) { await u.ctx.cart.changeItem(p.id, { remove: true }); return 'Removed.'; }
    await u.ctx.cart.changeItem(p.id, { qty: p.qty });
    return 'Saved.';
  },
  async phaddr(p, u) {
    const sh = u.ctx.cart; if (!sh) return '';
    const t = (v, n) => u.line(v, n);
    const a = { first: t(p.first, 30), last: t(p.last, 30), line1: t(p.line1, 60), line2: t(p.line2, 40), city: t(p.city, 40), state: t(p.state, 2).toUpperCase(), zip: t(p.zip, 10), phone: String(p.phone || '').replace(/\D/g, '').slice(-10) };
    if (Object.values(a).some((x) => hasCard(x))) return CARD;
    if (!require('./shop').validAddress(a)) return 'Please fill in every line (apartment is optional), a 5 digit ZIP and a 10 digit phone number.';
    const l = await sh.getList();
    l.address = a; l.addresses = [{ ...a, label: 'home' }];
    await sh.saveList(l);
    return 'Address saved.';
  },
  async phstores(p, u) {
    const sh = u.ctx.cart; if (!sh) return '';
    const { STORES } = require('./plan');
    const l = await sh.getList();
    const pick = Object.keys(STORES).filter((r) => p['s_' + r] === 'on');
    if (!pick.length) return 'Please choose at least one store.';
    l.stores = pick;
    await sh.saveList(l);
    return 'Saved.';
  },
  async phorder(p, u) {
    const sh = u.ctx.cart; if (!sh) return '';
    const r = await sh.placeOrder(Number(p.total), 'phone-' + p.total + '-' + String(p.n || '').slice(0, 24));
    if (r.ok) return `Ordered: ${r.placed.map((o) => `${o.name}, ${dollars(o.total)}`).join('; ')}.${r.failed.length ? ' One store did not take the order. Those items are still in your cart.' : ''}`;
    return NOT_ORDERED[r.why] || 'Nothing was ordered. Please try again.';
  },
  // Bank: the same safe, read-only bank link, all inside this app.
  async phbank(p, u) {
    if (!['banklink', 'bankdone', 'bankcheck', 'bankfix', 'bankdel', 'banktest'].includes(p.do) || !u.ctx.bank) return '';
    const said = await u.ctx.bank.act(p.do, p);
    // These words are for the phone line's own bank page: shorter here.
    return String(said || '').replace(/ On your next call.*$/, '').replace(/ On the phone press.*$/, '').replace(/\b(is ready|were listed|is listed) below\b/, '$1 below');
  },
  // Voicemail
  async phvmset(p, u) { const VM = require('../voicemail'); const b = await VM.box(u.store); await VM.save(u.store, { ...b, on: p.on === '1' }); return p.on === '1' ? 'Voicemail is on.' : 'Voicemail is off.'; },
  async phvmdel(p, u) { await require('../voicemail').remove(u.store, String(p.id || '')); return 'Deleted.'; },
  async phvmheard(p, u) { await require('../voicemail').markHeard(u.store, String(p.id || '')); return ''; },
  // Reminders
  async phrem(p, u) {
    const t = u.line(p.t, 120) || { wake: 'Good morning. This is your wake-up call', med: 'It is time for your medicine' }[p.kind] || '';
    const l = await u.rows(u.store, R.KEY), was = l.find((y) => y.id === p.id);
    const x = { id: was ? was.id : u.newId(), t, d: u.day(p.d), h: R.okTime(p.h) ? p.h : '', r: Object.prototype.hasOwnProperty.call(R.REPEATS, p.r || '') ? p.r || '' : '' };
    if (!x.t) return 'Please type what to remind you.';
    if (hasCard(x.t)) return CARD;
    if (decency.badText(x.t)) return 'That cannot be saved here.';
    const where = await R.place(u.store);
    if (!x.d && x.r) x.d = R.dayOf(u.now(), where.tz);
    const c = R.check(x, where, u.now());
    if (c.bad) return c.bad;
    if (!(await u.put(u.store, R.KEY, was ? l.map((y) => (y === was ? x : y)) : [...l, x]))) return FULL;
    await R.touch(u.store);
    const s = await R.settings(u.store);
    return s.on && s.to ? 'Saved. Your phone will ring.' : 'Saved. Turn on reminder calls, so your phone rings.';
  },
  async phremdel(p, u) { const r = await u.del(R.KEY); await R.touch(u.store); return r; },
  async phremset(p, u) {
    const old = await R.settings(u.store);
    const to = p.to ? R.goodNumber(p.to) : '';
    if (p.to && !to) return 'Please type a 10 digit phone number in the United States.';
    if (p.on === '1' && !to) return 'Please choose the phone to ring.';
    if (to && !(await R.owned(u.store, u.ctx.trusted, old)).includes(to)) return R.NOT_MINE;
    const ppl = await u.rows(u.store, 'ph-people');
    const mail = ppl.filter((x) => x.e && p['m_' + x.id] === '1').slice(0, 5).map((x) => ({ n: x.n, e: x.e }));
    const n = (v, ok, d) => (ok.includes(Number(v)) ? Number(v) : d);
    await R.save(u.store, { ...old, on: p.on === '1', to, lead: n(p.lead, R.LEADS, old.lead), cal: p.cal === '1', days: p.days === '1', shab: n(p.shab, [0, 2, 3], 0), max: n(p.max, R.MAXES, old.max), mail }, u.now());
    u.log('reminder-set', { on: p.on === '1' });
    return p.on === '1' ? 'Saved. Reminder calls are on.' : 'Saved. Reminder calls are off.';
  },
  async phremtest(p, u) { return u.ctx.ring ? u.ctx.ring() : 'That is not set up on this website.'; },
  async phremclear(p, u) { await R.clearMissed(u.store); return ''; },
  // Authenticator: only the logins to be heard by phone come here.
  async phcodes(p, u) {
    if (p.on === '1' && !u.ctx.sealed) return 'Turn on encryption first, on the Security page.';
    if (p.on === '1' && p.sure !== '1') return 'Please check the box first.';
    await totp.turn(u.store, p.on === '1');
    u.log('codes-set', { on: p.on === '1' });
    return p.on === '1' ? 'Saved. Now add the logins to hear by phone.' : 'Saved. Codes are not read by phone, and their keys were deleted from Dialjet.';
  },
  async photp(p, u) {
    if (!u.ctx.sealed || !(await totp.isOn(u.store))) return 'Hearing codes by phone is off. Turn it on first.';
    const x = totp.read(p.key, p.n);
    if (x.bad) return x.bad;
    const l = await totp.list(u.store);
    if (l.some((y) => y.s === x.s)) return 'That one is already here.';
    if (l.length >= totp.MAX) return FULL;
    await u.store.set(totp.KEY, [...l, { id: u.newId(), ...x }]);
    return `Added ${x.n}. Now type its code on the other website to finish.`;
  },
  async photpdel(p, u) { if (p.sure !== '1') return 'Please check the box first.'; const l = await totp.list(u.store); await u.store.set(totp.KEY, l.filter((x) => x.id !== p.id)); return 'Deleted.'; },
  // Ask
  phask: async () => '',
  phmake: async () => '',
  // Lists
  async phlist(p, u) {
    const l = await u.rows(u.store, 'ph-lists');
    const t = u.line(p.t, 100);
    if (hasCard(t)) return CARD;
    const one = l.find((x) => x.id === p.id);
    const items = (x) => (Array.isArray(x.items) ? x.items : []);
    switch (p.do) {
      case 'new': if (!t) return 'Please type a name for the list.'; if (l.length >= 30) return FULL; l.push({ id: u.newId(), n: t.slice(0, 40), items: [] }); break;
      case 'ready': { if (!Object.prototype.hasOwnProperty.call(TEMPLATES, t)) return ''; if (l.length >= 30) return FULL; l.push({ id: u.newId(), n: t, items: TEMPLATES[t].map((x) => ({ id: u.newId(), t: x })) }); break; }
      case 'name': if (!one || !t) return 'Please type a name for the list.'; one.n = t.slice(0, 40); break;
      case 'off': if (!one) return ''; one.items = items(one).filter((x) => x.id !== p.i); break;
      case 'drop': { if (!one) return 'Already deleted.'; l.splice(l.indexOf(one), 1); break; }
      case 'add': if (!one || !t) return 'Please type something first.'; one.items = [...items(one), ...String(p.t).split(',').map((x) => u.line(x, 60)).filter(Boolean).slice(0, 20).map((x) => ({ id: u.newId(), t: x }))]; break;
      case 'tick': { const i = one && items(one).find((x) => x.id === p.i); if (!i) return ''; i.done = !i.done; break; }
      case 'clear': if (!one) return ''; one.items = items(one).filter((x) => !x.done); break;
      case 'again': if (!one) return ''; for (const i of items(one)) i.done = false; break;
      default: return '';
    }
    return (await u.put(u.store, 'ph-lists', l)) ? { new: 'Added.', ready: 'Added.', name: 'Saved.', drop: 'Deleted.', add: 'Added.' }[p.do] || '' : FULL;
  },
  // Birthdays
  async phday(p, u) {
    const n = u.line(p.n, 50), d = u.day(p.d);
    if (!n || !d) return 'Please type a name and choose the date.';
    if (hasCard(n)) return CARD;
    const x = { id: u.newId(), n, k: ['b', 'a', 'y'].includes(p.kind) ? p.kind : 'b', c: p.c === 'e' ? 'e' : 'h', d, ...(p.night === '1' ? { night: 1 } : {}) };
    if (!(await u.put(u.store, 'ph-days', [...await u.rows(u.store, 'ph-days'), x]))) return FULL;
    await R.touch(u.store);
    return 'Added.';
  },
  async phdaydel(p, u) { const r = await u.del('ph-days'); await R.touch(u.store); return r; },
  // Spending
  async phspend(p, u) {
    const c = cents(p.c), t = u.line(p.t, 60);
    if (!c || !t) return 'Please type what it was and how much.';
    if (hasCard(t)) return CARD;
    let l = [{ id: u.newId(), d: u.day(p.d) || u.today, c, t, ...(CATS.some((k) => k[0] === p.g) && p.g !== 'Other' ? { g: p.g } : {}) }, ...await u.rows(u.store, 'ph-spend')].sort((a, b) => (a.d < b.d ? 1 : -1));
    // The oldest go first when it is full, and the months stay as totals.
    const old = (await u.store.get('ph-spend-m')) || {};
    while (l.length > 180) { const x = l.pop(); const m = x.d.slice(0, 7); old[m] = (old[m] || 0) + x.c; }
    await u.store.set('ph-spend-m', old);
    return (await u.put(u.store, 'ph-spend', l)) ? 'Added.' : FULL;
  },
  async phbudget(p, u) { const c = cents(p.c); if (p.c && !c) return 'Please type an amount.'; await u.store.set('ph-spend-b', { c }); return 'Saved.'; },
  phspenddel: (p, u) => u.del('ph-spend'),
  // Learning
  async phlearn(p, u) {
    const l = await u.rows(u.store, 'ph-learn');
    const x = l.find((y) => y.id === p.id);
    if (p.do === 'new') {
      const n = u.line(p.n, 50), total = Math.min(9999, Math.max(1, parseInt(p.total, 10) || 0));
      if (!n || !parseInt(p.total, 10)) return 'Please type a name and how many there are.';
      if (l.length >= 40) return FULL;
      l.push({ id: u.newId(), n, unit: ['pages', 'perakim', 'mishnayos', 'simanim'].includes(p.unit) ? p.unit : 'pages', total, done: 0, at: 0, ...(u.day(p.by) >= u.today ? { by: u.day(p.by) } : {}) });
    } else if (!x) return ''; else if (p.do === 'drop') l.splice(l.indexOf(x), 1);
    else { const n = Math.max(0, Math.min(x.total, x.done + (p.do === 'back' ? -1 : p.do === 'five' ? 5 : 1))); if (n !== x.done) {
      // How many each day, for the last month.
      const log = (await u.store.get('ph-learn-d')) || {}, from = R.plus(u.today, -31);
      log[u.today] = Math.max(0, (log[u.today] || 0) + n - x.done);
      await u.store.set('ph-learn-d', Object.fromEntries(Object.entries(log).filter(([d]) => d >= from)));
      x.done = n; x.at = u.now();
    } }
    return (await u.put(u.store, 'ph-learn', l)) ? (p.do === 'new' ? 'Added.' : p.do === 'drop' ? 'Deleted.' : '') : FULL;
  },
};
const NOT_ORDERED = {
  changed: 'The prices changed, so nothing was ordered. Please look at the new total.', 'no-address': 'Nothing was ordered. Please save your address first.', 'over-order': 'Nothing was ordered: this is more than your limit for one order.',
  'over-month': 'Nothing was ordered: this is more than your limit for the month.', 'low-balance': 'Nothing was ordered: your store account does not have enough money in it.', 'not-connected': 'Nothing was ordered: the stores are not connected yet.', empty: 'Your cart is empty.',
};

// ---------- the screens ----------
const UI = require('./phoneui');
const { opt, icon, esc } = UI;
const CATS = [['Food', 'shopping_basket', '#3c6e2f'], ['Home', 'home', '#7a52b8'], ['Car', 'directions_car', '#2f6fc4'], ['Clothing', 'checkroom', '#a0427c'], ['Tuition', 'school', '#8a5a12'], ['Tzedaka', 'volunteer_activism', '#1f6b6b'], ['Medical', 'medication', '#b83a30'], ['Bills', 'receipt', '#34476b'], ['Gifts', 'redeem', '#a34a16'], ['Other', 'sell', '#5b6b7a']];
const cat = (n) => CATS.find((c) => c[0] === n) || CATS[9];
const TEMPLATES = { Shabbos: ['Challah', 'Wine or grape juice', 'Candles', 'Fish', 'Chicken', 'Potatoes', 'Salad vegetables', 'Dessert'], Packing: ['Tefillin', 'Siddur', 'Medicine', 'Toothbrush', 'Shirts', 'Socks', 'Shoes', 'Phone charger', 'Tickets'], 'Pesach cleaning': ['Kitchen cabinets', 'Refrigerator', 'Oven', 'Dining room', 'Bedrooms', 'Coat pockets', 'Car', 'Toys'], 'New school year': ['Knapsack', 'Notebooks', 'Pens and pencils', 'Lunch box', 'Shoes', 'Shirts', 'School forms'] };
// The picture and color for a kind of spending at the bank.
const BANKPIC = [[/grocer|food|restaur|dining/i, 'shopping_basket', '#3c6e2f'], [/gas|transport|car|travel/i, 'directions_car', '#2f6fc4'], [/rent|mortgage|home|utilit/i, 'home', '#7a52b8'], [/medic|health/i, 'medication', '#b83a30'], [/shop|merch|store/i, 'shopping_bag', '#a34a16'], [/bill|loan|fee/i, 'receipt', '#34476b']];
const bankPic = (k, out) => { if (!out) return UI.dot('#1f6b4f', 'savings'); const m = BANKPIC.find(([re]) => re.test(k)); return UI.dot(m ? m[2] : '#5b6b7a', m ? m[1] : 'payments'); };

const VIEWS = {
  async store(p, u) {
    const s = u.mine;
    const all = u.apps.filter((a) => a.v !== 'store' && a.v !== 'set').map((a) => ({ ...a, cat: a.cat || 'Basics', on: isOn(s, a) }));
    const cats = [...new Set(all.map((a) => a.cat))];
    const get = (a, big = '') => (a.on ? u.to('&v=' + a.v, 'Open', 'btn small' + big) : u.f('phappget', `${u.hid({ id: a.v, on: 1, ...(big ? { s: 'one', app: a.v } : {}) })}<button class="small" aria-label="Get ${esc(a.name)}">Get</button>`, 'inline'));
    const pic = (a, z = '') => `<span class="appi" style="background:${a.c}${z}">${icon(a.mi)}</span>`;
    const one = all.find((a) => a.v === (p.app || ''));
    if (one && u.s === 'one') return { back: '&v=store', title: one.name, body: `<div class="pnow">${pic(one, ';margin:0 auto 12px;width:96px;height:96px;border-radius:26px')}<h3>${esc(one.name)}</h3><p class="muted">By Dialjet. Free. No ads.</p>${get(one, ' big')}</div><div class="pcard"><p>${esc(one.about || BASIC[one.v] || '')}</p>${(FEATURES[one.v] || []).length ? `<ul>${FEATURES[one.v].map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>${one.on ? u.f('phappget', `${u.hid({ id: one.v, s: 'one', app: one.v })}<button class="ghost small" aria-label="Remove ${esc(one.name)}">Remove</button>`) + '<p class="muted">What you saved in it is kept.</p>' : ''}` };
    const isNew = all.filter((a) => !a.on).slice(0, 6);
    const row = (a) => `<li data-name="${esc((a.name + ' ' + (a.about || BASIC[a.v] || '')).toLowerCase())}"><div class="prow">${u.to(`&v=store&s=one&app=${a.v}`, `${pic(a, ';width:52px;height:52px;border-radius:15px;margin:0')}<span class="g"><b>${esc(a.name)}</b><span class="muted">${esc(a.about || BASIC[a.v] || '')}</span></span>`, 'prow g')}${get(a)}</div></li>`;
    return { body: `<div class="psrch"><input type="search" data-find="phstore" autocomplete="off" placeholder="Search ${all.length} apps" aria-label="Search the App Store"></div>${isNew.length ? `<div class="phero"><p>Not on your phone yet</p><div class="pfav">${isNew.map((a) => u.to(`&v=store&s=one&app=${a.v}`, `${pic(a, ';margin:0')}<span>${esc(a.name)}</span>`)).join('')}</div></div>` : ''}<div id="phstore">${cats.map((c) => `<h3>${esc(c)}</h3><ul class="phlist">${all.filter((a) => a.cat === c).map(row).join('')}</ul>`).join('')}</div><p id="phstore-none" role="status" hidden>No app with that name.</p><p class="muted">Every app here is free, made by Dialjet, and works on this page. There are no videos, no chats with strangers and no ads.</p>` };
  },

  async shop(p, u) {
    const sh = u.ctx.cart;
    if (!sh) return { body: '<p>Shopping is not ready yet.</p>' };
    const { STORES, storeName } = require('./plan');
    const { label } = require('./shop');
    const l = await sh.getList();
    if (/^ph(order|qty|addr|stores)$/.test(p.a || '')) u.s = u.s || 'cart';
    const tab = ['shop', [['&v=shop', 'Shop', 'storefront'], ['&v=shop&s=cart', 'Cart', 'shopping_cart', l.items.length], ['&v=shop&s=orders', 'Orders', 'local_shipping'], ['&v=shop&s=set', 'Delivery', 'location_on']], '&v=shop' + (['cart', 'orders', 'set'].includes(u.s) ? '&s=' + u.s : '')];
    const SORT = [['', 'Best value'], ['cheap', 'Lowest price'], ['rated', 'Best rated'], ['pop', 'Most bought']];
    const search = (q = '') => u.f('phfind', `<div class="psrch"><input name="q" type="search" required maxlength="60" value="${esc(q)}" placeholder="What are you looking for?" aria-label="What are you looking for?"><button aria-label="Search the stores">${icon('search')}</button></div>${q ? `<label class="f">Show first <select name="by" data-auto>${opt(SORT, p.by || '')}</select></label>` : ''}`);
    if (u.s === 'cart') {
      if (!l.items.length) return { tab, title: 'Your cart', body: UI.empty('shopping_cart', 'Your cart is empty.', `<p>${u.to('&v=shop', 'Start shopping', 'btn')}</p>`) };
      const items = l.items.map((i) => `<li><div class="prow">${UI.dot('#a34a16', 'shopping_bag')}<span class="g"><b>${esc(label(i))}</b>${u.f('phqty', `${u.hid({ s: 'cart', id: i.id })}<span class="row"><label class="vh" for="q${i.id}">How many</label><input id="q${i.id}" name="qty" type="number" min="1" max="99" value="${i.qty}" style="width:76px" data-auto><button class="small">Save</button><button class="ghost small" name="drop" value="1" aria-label="Remove ${esc(label(i))}">${icon('delete')}</button></span>`)}</span></div></li>`).join('');
      let sum = '';
      if (sh.connected && p.go === '1') {
        const r = await Promise.race([sh.plan().catch(() => null), new Promise((ok) => setTimeout(() => ok('slow'), 7000))]);
        if (r === 'slow') sum = `<meta http-equiv="refresh" content="4;url=${u.base}/shop?p=apps&amp;v=shop&amp;s=cart&amp;go=1"><p role="status">Checking the prices. This page updates by itself.</p>`;
        else if (!r) sum = '<p class="warn">The prices could not be checked right now. Please try again in a minute.</p>';
        else {
          const can = await sh.canOrder(r);
          sum = `<div class="phero"><p>Total</p><b class="n">${dollars(r.total)}</b><p>With estimated shipping, tax, and the $1 ordering fee for each store.</p></div>${r.groups.map((g) => `<div class="pcard"><p class="prow"><b class="g">${esc(g.name)}</b><b class="end">${dollars(g.total)}</b></p><ul>${g.items.map((i) => `<li>${esc(i.title || i.name)}, ${i.qty} for ${dollars(i.price)}</li>`).join('')}</ul></div>`).join('')}${r.missing.length ? `<p>Not found: ${esc(r.missing.map((i) => i.name).join(', '))}</p>` : ''}${can.ok ? `<p>${icon('local_shipping')} Delivered to ${l.address ? esc(`${l.address.line1}, ${l.address.city}`) : 'a practice address'}.</p>${u.f('phorder', `${u.hid({ s: 'cart', total: r.total, n: u.newId() })}<button class="big">Order it for ${dollars(r.total)}</button>`)}${sh.practice ? '<p class="muted">Practice: nothing is really bought.</p>' : ''}` : `<p class="warn">${esc((NOT_ORDERED[can.why] || 'This cannot be ordered yet.').replace(/^Nothing was ordered[:.] ?/, '').replace(/^./, (c) => c.toUpperCase()))}</p>`}`;
        }
      } else if (sh.connected) sum = `<p>${u.to('&v=shop&s=cart&go=1', 'See the total', 'btn big')}</p>`;
      else sum = '<p class="muted">Prices and ordering start once a store account is connected. Until then, this is your shopping list.</p>';
      return { tab, title: 'Your cart', head: UI.printBtn('<span class="vh">Print</span>'), body: `<ul class="phlist">${items}</ul>${sum}` };
    }
    const orders = ((await u.store.get('orders')) || []).slice(-10).reverse();
    const again = [...new Set(orders.flatMap((o) => o.items || []).map((x) => String(x).replace(/^\d+ (x )?/, '').slice(0, 60)))].filter(Boolean).slice(0, 8);
    if (u.s === 'orders') {
      const sp = await sh.spent().catch(() => ({}));
      return { tab, title: 'Your orders', body: orders.length ? `<div class="phero"><p>Ordered this month</p><b class="n">${dollars(sp.orders || 0)}</b></div><ul class="phlist">${orders.map((x) => `<li><div class="prow">${UI.dot('#3c6e2f', 'package_2')}<span class="g"><b>${esc(x.name)}</b><span>${esc((x.items || []).join(', '))}</span><span class="muted">${esc(u.when(x.at))}${x.practice ? ', practice' : ''}</span></span><b class="end">${dollars(x.total)}</b></div></li>`).join('')}</ul><p>${u.to('&v=pack', 'Where are my packages?', 'btn out')}</p>` : UI.empty('local_shipping', 'No orders yet.') };
    }
    if (u.s === 'set') {
      const a = l.address || {}, F = (k, n, more = '') => `<label class="f">${n} <input name="${k}" maxlength="60" value="${esc(a[k] || '')}"${k === 'line2' ? '' : ' required'}${more}></label>`;
      return { tab, title: 'Delivery', body: `<h3>Where to deliver</h3><div class="pcard">${u.f('phaddr', `${u.hid({ s: 'set' })}<div class="two">${F('first', 'First name')}${F('last', 'Last name')}</div>${F('line1', 'Street address')}${F('line2', 'Apartment (optional)')}${F('city', 'City')}<div class="two">${F('state', 'State (2 letters)', ' autocapitalize="characters"')}${F('zip', 'ZIP code', ' inputmode="numeric"')}</div>${F('phone', 'Phone', ' type="tel"')}<button>Save the address</button>`)}</div><h3>Stores to search</h3><div class="pcard">${u.f('phstores', `${u.hid({ s: 'set' })}${Object.keys(STORES).map((r) => `<label class="chk"><input type="checkbox" name="s_${r}"${l.stores.includes(r) ? ' checked' : ''}> ${esc(storeName(r))}</label>`).join('')}<button>Save the stores</button>`)}</div><p class="muted">Food is shown only when its listing says that it is kosher. Always check the hechsher yourself.</p>` };
    }
    if (p.a === 'phfind') {
      const q = u.line(p.q, 60); let out;
      if (hasCard(q)) out = `<p class="warn">${CARD}</p>`;
      else if (decency.badText(q)) out = '<p class="warn">That item is not sold here.</p>';
      else if (!sh.connected) out = `<div class="pcard"><p><b>${esc(q)}</b></p><p>Prices start once a store account is connected. You can still keep it in your cart.</p>${u.f('phcart', `${u.hid({ name: q, qty: 1 })}<button>${icon('shopping_cart')} Add to cart</button>`)}</div>`;
      else {
        const r = await Promise.race([sh.priceChoices(q, {}, ['cheap', 'rated', 'pop'].includes(p.by) ? p.by : 'value').catch(() => null), new Promise((ok) => setTimeout(() => ok('slow'), 8000))]);
        const add = (name, brand) => u.f('phcart', `${u.hid({ name, brand })}<span class="row"><label>How many <input name="qty" type="number" min="1" max="99" value="1" style="width:76px"></label><button>Add to cart</button></span>`);
        if (r === 'slow') out = '<p>The stores are slow to answer. Press Search again in a few seconds.</p>';
        else if (!r || !r.choices.length) out = `<p>Nothing was found for "${esc(q)}". Try other words. Food is shown only when it is kosher.</p>`;
        else out = `<h3>${esc(r.name)}</h3>${r.choices.map((c, i) => { const o = [...c.offers].sort((a, b) => a.p - b.p), save = o.length > 1 ? o[o.length - 1].p - o[0].p : 0; return `<div class="pcard">${i ? '' : `<span class="pbest">${esc((SORT.find((x) => x[0] === (p.by || '')) || SORT[0])[1])}</span>`}<p><b>${esc(c.t)}</b></p>${c.s ? `<p class="muted">${icon('star')} ${c.s} out of 5${c.n ? `, ${c.n} reviews` : ''}</p>` : ''}${o.length ? `<p><span class="pprice">${dollars(o[0].p)}</span> at ${esc(storeName(o[0].r))}${save > 0 ? `<br><span class="up">Save ${dollars(save)} by choosing the right store</span>` : ''}</p>` : ''}${o.length > 1 ? `<details><summary>Compare ${Math.min(o.length, 6)} stores</summary><table class="keys">${o.slice(0, 6).map((x) => `<tr><td>${esc(storeName(x.r))}</td><td><b>${dollars(x.p)}</b></td></tr>`).join('')}</table></details>` : ''}${add(String(c.t).slice(0, 60), c.b)}</div>`; }).join('')}`;
      }
      return { tab, back: '&v=shop', body: search(q) + out };
    }
    const DEPT = [['Paper towels', 'home'], ['Diapers', 'package_2'], ['Cleaning', 'water_drop'], ['Kitchen', 'restaurant'], ['Clothing', 'checkroom'], ['Toys', 'extension'], ['School', 'school'], ['Vitamins', 'medication']];
    return { tab, body: `${search()}<div class="phero"><p>Everything in one cart</p><b style="font-size:24px;line-height:30px">${Object.keys(STORES).length} stores, one search</b><p>${l.items.length ? `${l.items.length} in your cart now` : 'Compare prices, then check out here.'}</p></div><h3>Shop by kind</h3><div class="pcats">${DEPT.map(([n, i]) => u.f('phfind', `${u.hid({ q: ({ Cleaning: 'cleaning spray', Kitchen: 'kitchen utensils', Clothing: 'white shirts', Toys: 'building toys', School: 'school supplies' })[n] || n.toLowerCase() })}<button>${icon(i)}${n}</button>`)).join('')}</div>${again.length ? `<h3>Buy again</h3><ul class="phlist">${again.map((n) => `<li><div class="prow"><span class="g">${esc(n)}</span>${u.f('phcart', `${u.hid({ name: n, qty: 1 })}<button class="small" aria-label="Add ${esc(n)} to the cart">Add</button>`, 'inline')}</div></li>`).join('')}</ul>` : ''}<p class="muted">This cart is only for this app.</p>` };
  },

  async bank(p, u) {
    const b = u.ctx.bank;
    if (!b || !b.ready) return { body: `${UI.empty('account_balance', esc((b && b.why) || 'Bank linking is not set up on this website yet.'))}<p class="muted">Until then, Spending in the App Store can keep track of your money by hand.</p>` };
    if (p.a === 'phbank' && !u.s) u.s = p.do === 'bankcheck' ? '' : 'banks';
    const A = require('../connectors/plaid/accounts'); const M = require('../connectors/plaid/money');
    const tab = ['bank', [['&v=bank', 'Accounts', 'account_balance'], ['&v=bank&s=act', 'Activity', 'history'], ['&v=bank&s=spend', 'Spending', 'payments'], ['&v=bank&s=bills', 'Bills', 'receipt'], ['&v=bank&s=banks', 'Banks', 'link']], '&v=bank' + (['act', 'spend', 'bills', 'banks'].includes(u.s) ? '&s=' + u.s : '')];
    const d = await b.read();
    const doit = (what, name, more = {}, cls = '') => u.f('phbank', `${u.hid({ do: what, ...more })}<button class="${cls}">${name}</button>`, 'inline');
    const pend = d.pending ? `<div class="phnote"><p><a class="btn" href="${esc(d.pending.url)}" target="_blank" rel="noopener noreferrer">${d.pending.fix ? 'Sign in to your bank again' : 'Choose your bank'}</a></p><p>It opens the secure sign-in window of Plaid, the company that connects banks. Dialjet never sees your bank password. When you finish there, come back and press:</p>${doit('bankdone', 'I finished')}</div>` : '';
    if (!d.banks.length) return { tab, body: `<div class="phero">${icon('lock')}<b style="font-size:24px;line-height:32px;display:block">All your banks in one place</b><p>This app can only look. It can never move money.</p></div>${pend}<p>${doit('banklink', 'Link my bank', {}, pend ? 'ghost' : 'big')}</p>${d.test ? doit('banktest', 'Add a test bank (fake money)', {}, 'ghost') : ''}` };
    const today = M.todayIso(u.now());
    const say = (t) => String(t || '').replace(/ [AP] M\b/g, (x) => ' ' + x.trim().replace(' ', '')).replace(/ending in ((?:\d ){3}\d)/g, (_, x) => 'ending in ' + x.replace(/ /g, ''))
      .replace(/([\d,]+) dollars?(?: and (\d+) cents?)?/g, (_, a, c) => `$${a}.${String(c || 0).padStart(2, '0')}`).replace(/\b(\d+) cents?\b/g, (_, c) => `$0.${c.padStart(2, '0')}`);
    const kind = (x) => (M.KIND_NAME[x[2]] || 'other').replace(/^./, (z) => z.toUpperCase());
    const row = (x) => `<li><div class="prow">${bankPic(`${kind(x)} ${x[3]}`, x[1] >= 0)}<span class="g"><b>${esc(x[3] || (x[1] < 0 ? 'Money in' : 'A charge'))}</b><span class="muted">${esc(x[1] < 0 ? 'Money in' : kind(x))}${x[4] ? ', ending in ' + esc(x[4]) : ''}${String(x[5] || '').includes('p') ? ', pending' : ''}</span></span><b class="end${x[1] < 0 ? ' up' : ''}">${x[1] < 0 ? '+' : ''}${dollars(Math.abs(x[1]))}</b></div></li>`;
    const byDay = (l) => { let last = ''; return l.map((x) => { const h = x[0] === last ? '' : `${last ? '</ul>' : ''}<h3 class="psec">${esc(x[0] === today ? 'Today' : u.nice(x[0]))}</h3><ul class="phlist">`; last = x[0]; return h + row(x); }).join('') + (l.length ? '</ul>' : ''); };
    if (u.s === 'act') {
      const n = Math.max(0, Math.min(50, parseInt(p.pg, 10) || 0)), q = u.line(p.q, 40).toLowerCase();
      const all = d.txs.filter((x) => !q || `${x[3]} ${kind(x)}`.toLowerCase().includes(q)), part = all.slice(n * 25, n * 25 + 25), link = (k) => `&v=bank&s=act&pg=${k}${q ? '&q=' + encodeURIComponent(q) : ''}`;
      return { tab, title: 'Activity', body: `<form method="get" action="${u.base}/shop" class="psrch">${u.hid({ p: 'apps', v: 'bank', s: 'act' })}<input name="q" type="search" maxlength="40" value="${esc(q)}" placeholder="Search a store or a kind" aria-label="Search your activity"><button aria-label="Search">${icon('search')}</button></form>${q && all.length ? `<p>${all.length} found, ${dollars(all.reduce((m, x) => m + Math.max(0, x[1]), 0))} spent in all.</p>` : ''}${byDay(part)}${part.length ? '' : UI.empty('history', 'No activity to show yet.')}<p class="row">${n ? u.to(link(n - 1), 'Newer', 'btn out') : ''}${all.length > (n + 1) * 25 ? u.to(link(n + 1), 'Older', 'btn out') : ''}</p>${all.length ? `<p>${UI.file('activity.csv', 'text/csv', UI.csv([['Day', 'What', 'Kind', 'Amount'], ...all.slice(0, 1500).map((x) => [x[0], x[3], kind(x), (-x[1] / 100).toFixed(2)])]), 'Save for Excel')}</p>` : ''}` };
    }
    const spent = (m) => d.txs.filter((x) => x[0].slice(0, 7) === m && x[1] > 0 && x[2] !== 'x' && x[2] !== 'i');
    const sum = (l) => l.reduce((n, x) => n + x[1], 0);
    if (u.s === 'spend') {
      const ym = today.slice(0, 7), last = M.lastMonth(u.now());
      const by = (m) => { const o = {}; for (const x of spent(m)) o[kind(x)] = (o[kind(x)] || 0) + x[1]; return Object.entries(o).sort((a, c) => c[1] - a[1]); };
      const months = [...new Set(d.txs.map((x) => x[0].slice(0, 7)))].sort().slice(-4);
      const table = (m, name) => { const r = by(m), t = r.reduce((n, [, c]) => n + c, 0); return `<h3>${name}: ${dollars(t)}</h3>${r.length ? r.map(([k, c]) => `<div class="prow" style="margin:0 0 12px">${bankPic(k, true)}<span class="g"><span class="prow"><b class="g">${esc(k)}</b><b class="end">${dollars(c)}</b></span>${UI.bar((c / t) * 100)}</span></div>`).join('') : '<p>Nothing yet.</p>'}`; };
      const inn = d.txs.filter((x) => x[0].slice(0, 7) === ym && x[1] < 0 && x[2] !== 'x').reduce((n, x) => n - x[1], 0);
      return { tab, title: 'Spending', body: `<div class="pgrid"><div class="ptile">${icon('trending_down')}<span>Money in this month</span><b class="up">${dollars(inn)}</b></div><div class="ptile">${icon('trending_up')}<span>Money out this month</span><b>${dollars(sum(spent(ym)))}</b></div></div>${months.length > 1 ? `<div class="pcard"><b>Month by month</b>${UI.cols(months.map((m) => [new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' }), sum(spent(m)), '$' + Math.round(sum(spent(m)) / 100).toLocaleString('en-US')]))}</div>` : ''}${table(ym, 'This month')}${table(last, 'Last month')}` };
    }
    if (u.s === 'bills') return { tab, title: 'Bills', body: `<div class="pcard">${icon('receipt')} <b>Bills</b><p>${esc(say(M.billsSay([], d.txs, u.now(), { emailOn: false })))}</p></div><div class="pcard">${icon('event_repeat')} <b>Payments that repeat</b><p>${esc(say(M.subsSay(d.txs, u.now())))}</p></div><p>${u.to('&v=rem&s=new&t=' + encodeURIComponent('Pay the bill') + '&r=month', `${icon('notifications')} Ring my phone for a bill`, 'btn out')}</p><p class="muted">Worked out from your last 3 months of charges.</p>` };
    if (u.s === 'banks') return { tab, title: 'Your banks', body: `<ul class="phlist">${d.banks.map((x) => `<li><div class="prow">${UI.dot('#22577a', 'account_balance')}<span class="g"><b>${esc(x.name || 'Your bank')}</b>${x.need === 'login' ? `<span class="dn">Needs you to sign in again</span>${doit('bankfix', 'Sign in again', { id: x.id }, 'small')}` : '<span class="muted">Linked, look only</span>'}<details><summary>Unlink</summary>${doit('bankdel', 'Yes, unlink it', { id: x.id }, 'ghost small')}</details></span></div></li>`).join('')}</ul>${pend}${doit('banklink', 'Link another bank', {}, pend ? 'ghost' : '')}<h3>Depositing a check</h3><p>${esc(require('./appcatalog').CHECKS)}</p>` };
    const kinds = A.KINDS.filter((k) => d.nums.some((a) => A.kindOf(a) === k));
    // "Chase checking ending in 1234: $1,200.50 available."
    const card = (k, t) => { const c = t.indexOf(': '), a = c < 0 ? t : t.slice(0, c), m = c < 0 ? '' : t.slice(c + 2).replace(/\.$/, ''); return `<div class="pcrd ${k}"><span>${esc(a)}</span>${m ? `<b>${esc(m.replace(/^./, (z) => z.toUpperCase()))}</b>` : ''}</div>`; };
    return { tab, body: `<div class="phero"><p>${esc(d.banks.map((x) => x.name || 'Your bank').join(', '))}</p><b class="n">${d.nums.length ? `${d.nums.length} ${d.nums.length === 1 ? 'account' : 'accounts'}` : 'Ready'}</b><p>${d.at ? 'Last checked ' + esc(u.when(d.at)) : 'Press Check now to see your balances.'}</p><p>${doit('bankcheck', `${icon('refresh')} Check now`, {}, 'ghost')}</p></div>${kinds.map((k) => `<h3>${esc(({ chk: 'Checking', sav: 'Savings', cd: 'Certificates', inv: 'Investments', card: 'Credit cards' })[k] || 'Accounts')}</h3>${d.nums.filter((a) => A.kindOf(a) === k).map((a) => `${card(k, say(A.lineSay(a)))}`).join('')}`).join('')}${d.txs.length ? `<h3>Lately</h3>${byDay(d.txs.slice(0, 5))}` : ''}<p class="muted">${icon('lock')} This app can only look: it can never move money.</p>` };
  },

  async vm(p, u) {
    const VM = require('../voicemail'), b = await VM.box(u.store);
    const ppl = await u.rows(u.store, 'ph-people');
    const who = (m) => { const l = m.from ? ppl.filter((c) => [c.ph, c.p2].some((x) => x && x.endsWith(m.from))) : []; return l.length === 1 ? `Maybe ${l[0].n}` : m.from ? 'Number ending in ' + m.from : 'Unknown number'; };
    const s = u.s === 'new' ? 'new' : '', l = b.list.filter((m) => !s || !m.heard);
    return { body: `${b.list.length ? UI.chips(u.to, [['&v=vm', 'All'], ['&v=vm&s=new', `New (${b.list.filter((m) => !m.heard).length})`]], '&v=vm' + (s ? '&s=new' : '')) : ''}${l.length ? l.map((m) => `<div class="pcard"><div class="prow">${UI.ava(who(m).replace(/^Maybe |Number ending in /, ''))}<span class="g"><b>${esc(who(m))}</b><span class="muted">${esc(VM.when(m.at))}, ${m.secs} seconds</span></span>${m.heard ? '' : '<span class="pbest">New</span>'}</div>${VM.okUrl(m.url) ? `<audio controls preload="none" src="${esc(m.url)}.mp3"></audio>` : ''}<p class="row">${m.heard ? '' : u.f('phvmheard', `${u.hid({ id: m.id })}<button class="small">I heard it</button>`, 'inline')}${u.to('&v=rem&s=new&t=' + encodeURIComponent('Call back ' + who(m).replace(/^Maybe /, '')), 'Remind me to call back', 'btn out small')}${u.x('phvmdel', m.id, 'this message')}</p></div>`).join('') : UI.empty('voicemail', 'No messages.')}<div class="pcard"><b>Voicemail is ${b.on ? 'on' : 'off'}</b><p>${b.on ? 'Someone who calls your Dialjet line without your PIN can leave a message of up to 2 minutes.' : 'When it is on, someone who calls your Dialjet line without your PIN can leave a message. Twilio charges about a quarter of a cent for each minute.'}</p>${u.f('phvmset', `${u.hid({ on: b.on ? 0 : 1 })}<button class="${b.on ? 'ghost' : ''}">Turn it ${b.on ? 'off' : 'on'}</button>`)}</div>` };
  },

  async rem(p, u) {
    const [s, l, where, miss, nx] = await Promise.all([R.settings(u.store), u.rows(u.store, R.KEY), R.place(u.store), R.missedList(u.store), u.store.get(R.NEXT).catch(() => null)]);
    const up = R.upcoming(l, where, u.now()), gone = l.filter((x) => !up.some((y) => y.x.id === x.id)), n = await R.used(u.store, u.now());
    const page = u.s === 'set' ? 'set' : u.s === 'new' && (!p.a || u.bad) ? 'new' : '';
    const tab = ['rem', [['&v=rem', 'Reminders', 'notifications'], ['&v=rem&s=set', 'My phone', 'call']], page === 'set' ? '&v=rem&s=set' : '&v=rem'];
    const chk = (k, on, t) => `<label class="chk"><input type="checkbox" name="${k}" value="1"${on ? ' checked' : ''}> ${t}</label>`;
    if (page === 'new') {
      const one = u.okId(p.i || p.id) && l.find((x) => x.id === (p.i || p.id)), k = ['wake', 'med'].includes(p.kind) ? p.kind : '';
      const v = { t: u.line(p.t, 120), h: '', d: u.today, r: k === 'med' ? 'day' : u.line(p.r, 6), ...(one || {}), ...(u.bad ? { t: u.line(p.t, 120), h: p.h, d: u.day(p.d) || u.today, r: p.r } : {}) };
      const T = [['8:00 in the morning', '08:00'], ['Noon', '12:00'], ['4:00', '16:00'], ['8:00 at night', '20:00']];
      return { back: '&v=rem', title: one ? 'Change reminder' : k === 'wake' ? 'Wake-up call' : k === 'med' ? 'Medicine' : 'New reminder', body: `${u.f('phrem', `${u.hid({ s: 'new', ...(k ? { kind: k } : {}), ...(one ? { id: one.id } : {}) })}${k === 'wake' ? '' : `<label class="f">${k ? 'Which medicine (optional)' : 'Remind me to'} <input name="t" maxlength="120"${k ? '' : ' required'} value="${esc(v.t)}" placeholder="${k ? 'Take the white pill' : 'Call the school'}"></label>`}<label class="f">Time <input name="h" id="remh" type="time" required value="${esc(R.okTime(v.h) ? v.h : '')}"></label><p class="row">${T.map(([n2, h]) => `<button type="button" class="ghost small" data-put="remh" data-val="${h}">${n2}</button>`).join('')}</p><label class="f">Day <input name="d" type="date" min="${u.today}" value="${esc(v.d < u.today ? u.today : v.d)}" required></label><label class="f">How often <select name="r">${opt(Object.entries(R.REPEATS), v.r)}</select></label><button>Save</button>`)}${k === 'med' ? '<p class="muted">Dialjet does not call on Shabbos or Yom Tov, and a call can fail. Do not depend on it alone for medicine you must not miss.</p>' : ''}` };
    }
    if (page === 'set') {
      const ppl = (await u.rows(u.store, 'ph-people')).filter((x) => x.e), own = await R.owned(u.store, u.ctx.trusted, s);
      return { tab, title: 'Reminder calls', body: `${u.f('phremset', `${u.hid({ s: 'set' })}<div class="pcard">${chk('on', s.on, '<b>Ring my phone</b>')}${own.length ? `<label class="f">Your phone <select name="to">${opt(own.map((x) => [x, x.replace(/^\+1(\d{3})(\d{3})/, '$1-$2-')]), s.to || own[0])}</select></label>` : ''}<p class="muted">${own.length ? 'To ring another phone of yours, c' : 'First show Dialjet which phone is yours. C'}all Dialjet from that phone, press 5, 3, 4, then 3. Your trusted numbers are here too.</p></div>
<h3>Also ring me for</h3><div class="pcard">${chk('cal', s.cal, 'My calendar')}<label class="f">How long before <select name="lead">${opt([[0, 'At the time'], [10, '10 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours']], s.lead)}</select></label>${chk('days', s.days, 'Birthdays and yahrzeits, at 9 in the morning')}<label class="f">Before candle lighting <select name="shab">${opt([[0, 'No call'], [2, '2 hours before'], [3, '3 hours before']], s.shab)}</select></label></div>
<h3>New email from</h3><div class="pcard">${ppl.length ? `<p class="muted">Up to 5 people</p>${ppl.slice(0, 40).map((x) => chk('m_' + x.id, s.mail.some((m) => m.e === x.e), esc(x.n))).join('')}` : '<p class="muted">To be called about emails from someone, add them in Contacts with an email address.</p>'}</div>
<label class="f">Most calls in a month <select name="max">${opt(R.MAXES.map((m) => [m, `${m} (about $${(m * 0.02).toFixed(2)})`]), s.max)}</select></label><button>Save</button>`)}<h3>This month</h3>${UI.bar((n / s.max) * 100)}<p>${n} of ${s.max} calls</p><p class="muted">Each call costs about 2 cents, from your own Twilio account. The call says the reminder out loud to whoever answers. It rings once more if nobody does. From 11 at night to 7 in the morning it rings only for a time you set yourself, like a wake-up call. It never calls on Shabbos or Yom Tov.</p>${s.on && s.to ? u.f('phremtest', `${u.hid({ s: 'set' })}<button class="ghost">Ring my phone now, to try it</button>`) : ''}` };
    }
    const late = s.on && nx && nx.hb && u.now() - nx.hb > 3 * 3600000;
    const t12 = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: u.tz, hour: 'numeric', minute: '2-digit' });
    const row = ({ x, at }) => `<li class="prem"><span class="t">${esc(t12(at))}</span>${u.to('&v=rem&s=new&i=' + x.id, `<b>${esc(x.t)}</b><span class="muted">${x.r ? `${icon('event_repeat')} ${R.REPEATS[x.r]}` : esc(u.nice(R.dayOf(at, u.tz)))}</span>`, 'g')}${u.x('phremdel', x.id, x.t)}</li>`;
    const day = (a) => R.dayOf(a, u.tz), t1 = up.filter((x) => day(x.at) === u.today), t2 = up.filter((x) => day(x.at) !== u.today);
    return { tab, fab: ['&v=rem&s=new', 'New', 'add'], body: `${miss.length ? `<div class="phnote"><b>Reminders you may have missed</b><ul>${miss.map((m) => `<li>${esc(m.t)} <span class="muted">${esc(u.when(m.at))}</span></li>`).join('')}</ul>${u.f('phremclear', '<button class="small">I saw them</button>', 'inline')}</div>` : ''}${s.on && s.to ? `<p>${icon('call')} Your phone ending in ${esc(s.to.slice(-4))} rings.</p>` : `<div class="phnote"><p><b>Reminder calls are off, so your phone does not ring yet.</b></p>${u.to('&v=rem&s=set', 'Turn them on', 'btn')}</div>`}${late ? '<p class="warn">The timer has not checked in for a few hours, so a call may be late.</p>' : ''}
<div class="pact">${u.to('&v=rem&s=new&kind=wake', icon('alarm') + 'Wake-up call')}${u.to('&v=rem&s=new&kind=med', icon('medication') + 'Medicine')}${u.to('&v=cal&s=edit', icon('calendar_month') + 'Plan')}</div>
${t1.length ? `<h3>Today</h3><ul class="prems">${t1.map(row).join('')}</ul>` : ''}${t2.length ? `<h3>Coming up</h3><ul class="prems">${t2.map(row).join('')}</ul>` : ''}${gone.length ? `<h3>Done</h3><ul class="phlist">${gone.map((x) => `<li><div class="prow"><span class="g phdone">${esc(x.t)}</span>${u.x('phremdel', x.id, x.t)}</div></li>`).join('')}</ul>` : ''}${l.length ? '' : UI.empty('notifications', 'No reminders yet.')}
<p class="muted">By phone: call Dialjet and say "remind me to call the school tomorrow at 3", or press 5, 3, then 4.</p>` };
  },

  async qr(p, u) {
    if (u.s === 'make' || p.a === 'phmake') {
      const K = { text: ['Words or a website', 'article'], wifi: ['Wi-Fi', 'public'], call: ['Phone number', 'call'] }, k = Object.prototype.hasOwnProperty.call(K, p.kind || '') ? p.kind : 'text';
      let made = '';
      if (p.a === 'phmake') {
        const e = (t) => String(t).replace(/([\\;,":])/g, '\\$1');
        const raw = u.para(p.t, 600), t = !raw ? '' : k === 'wifi' ? `WIFI:T:${p.pw ? 'WPA' : 'nopass'};S:${e(raw)};${p.pw ? `P:${e(u.line(p.pw, 80))};` : ''};` : k === 'call' ? 'tel:' + raw.replace(/[^\d+]/g, '') : raw;
        made = !t ? '<p class="warn">Please type something first.</p>' : decency.badText(t) ? '<p class="warn">That cannot be made here.</p>' : hasCard(t) ? '<p class="warn">That looks like a card number, so no code was made.</p>' : `<div class="pcard">${UI.qrSvg(t, 'Your QR code')}<p>${UI.printBtn('Print it')}</p></div>`;
      }
      const v = p.a === 'phmake' ? u.para(p.t, 600) : '';
      return { title: 'Make a code', tab: ['qr', QRTAB, '&v=qr&s=make'], body: `${UI.chips(u.to, Object.entries(K).map(([x, [n]]) => ['&v=qr&s=make&kind=' + x, n]), '&v=qr&s=make&kind=' + k)}${made}${u.f('phmake', `${u.hid({ kind: k })}${k === 'text' ? `<label class="f">Words or a web address <textarea name="t" rows="3" maxlength="600" required>${esc(v)}</textarea></label>` : k === 'wifi' ? `<label class="f">Network name <input name="t" required maxlength="60" value="${esc(v)}"></label><label class="f">Its password <input name="pw" maxlength="80" autocomplete="off"></label><p class="muted">It is not saved. Visitors scan the code to get on.</p>` : `<label class="f">Phone number <input name="t" type="tel" required maxlength="25" value="${esc(v)}"></label>`}<button>Make the code</button>`)}` };
    }
    return { scripts: 'qr', tab: ['qr', QRTAB, '&v=qr'], body: `<div data-qr data-block="${esc(require('./apps').BLOCKED.source)}" data-host="${esc(decency.HOST.source)}" data-words="${esc(decency.BAD_TEXT.source)}" data-joined="${esc(decency.JOINED.source)}"><div class="phero" style="text-align:center">${icon('qr_code_scanner')}<p>Someone sent you a square code, or it is on your screen?</p><label class="btn big phfile">Choose a picture of the code <input type="file" accept="image/*"></label></div><p class="row"><button type="button" class="ghost" data-qr-cam>Use this computer's camera</button></p><p class="muted">You can also paste a screenshot here with Control and V. The picture stays on this computer.</p><video hidden muted playsinline></video><p role="status" data-qr-msg></p><div class="phnote" data-qr-out hidden><b data-qr-kind></b><div class="phtext" data-qr-text></div><p class="row"><button type="button" class="small" data-qr-copy>Copy</button><a class="btn small" data-qr-open target="_blank" rel="noopener noreferrer" hidden>Open this website</a></p><p class="row" data-qr-otp hidden><button type="button">Add it to Authenticator</button></p></div><h3>Codes you read before</h3><ul class="phlist" data-qr-old></ul><p class="muted">Kept only in this browser. Login codes are never kept here.</p></div>` };
  },

  // Login codes: this page happens in the browser (src/shop/phoneapps-js.js).
  // The setup keys stay on that computer; nothing on it is ever sent. So
  // there is no form: the fields have no names and the button only a script.
  // Only "By phone", off until the owner turns it on, keeps a key here.
  auth: (p, u) => (u.s === 'phone' ? codesByPhone(p, u) : { scripts: 'qr', tab: ['auth', AUTHTAB, '&v=auth'], body: `<div data-auth data-now="${u.now()}"><noscript><p class="warn">This app needs scripts to be on in your browser.</p></noscript><div class="psrch" data-au-find hidden><input type="search" autocomplete="off" placeholder="Search" aria-label="Search your logins"></div><ul class="phlist" data-au-list></ul>
<div data-au-first hidden>${UI.empty('key', 'When a website asks for an "authenticator app", use this one.')}</div>
<details data-au-new><summary>Add a login</summary><ol class="psteps"><li><b>1</b><span>On that website, choose "authenticator app".</span></li><li><b>2</b><span>It shows a square code. Take a screenshot of it, or press "can't scan" to see a setup key.</span></li><li><b>3</b><span>Add it here. Then type the 6 digits on that website.</span></li></ol>
<div data-qr data-otp-add><label class="btn big phfile">Choose the picture of the code <input type="file" accept="image/*"></label><p class="muted">Or paste a screenshot here with Control and V.</p><p role="status" data-qr-msg></p><label class="f">Or type its setup key <input data-au-key autocomplete="off" spellcheck="false" maxlength="600"></label><label class="f">Name <input data-au-name maxlength="40" placeholder="Google" autocomplete="off"></label><button type="button" data-au-add>Add</button></div></details>
<p role="status" data-au-msg></p><div class="phnote"><p><b>Only on this computer.</b> Dialjet never gets the keys or codes on this page. Clearing this browser deletes them, so save each website's backup codes on paper.</p></div><p class="muted">Never tell a code to someone who called you.</p></div>` }),

  async help(p, u) {
    const q = u.para(p.q, 300);
    let out = '';
    if (p.a === 'phask' && q) {
      const it = (t) => `<div class="pbub it">${t}</div>`;
      if (hasCard(q)) out = it(`<p class="warn">${CARD}</p>`);
      else {
        const r = p.ai === '1' ? [] : howto.find(q);
        const app = (k) => { const a = u.apps.find((x) => x.v === k); return a ? `<p>${u.to('&v=' + a.v, 'Open ' + esc(a.name), 'btn small')}</p>` : ''; };
        const more = (t) => (u.ctx.ask ? u.f('phask', `${u.hid({ q, ai: 1 })}<button class="${r.length ? 'ghost' : ''}">${t}</button>`) + '<p class="muted">About a cent or two, from your own AI account.</p>' : '<p class="muted">To ask anything at all, connect the AI key once on the Connections page.</p>');
        const l = r.map((x, i) => (i ? `<details><summary><b>${esc(x.q)}</b></summary><p>${esc(x.a)}</p>${app(x.app)}</details>` : it(`<b>${esc(x.q)}</b><p>${esc(x.a)}</p>${app(x.app)}`))).join('');
        if (p.ai === '1' && u.ctx.ask) { const a = await u.ctx.ask(q).catch(() => null); out = it(`<div class="phtext" style="margin:0">${esc((a && a.text) || 'There is no answer right now. Please try again in a minute.')}</div>`) + '<p class="muted">The assistant can make mistakes. Check anything important.</p>'; } else if (r[0] && r[0].sure) out = l + more('Ask the assistant for more'); else out = it(r.length ? 'These may help:' : 'There is no ready answer for that.') + l + more('Ask the assistant');
      }
      out = `<div class="pbub me">${esc(q)}</div>${out}`;
    }
    const tip = ['How can I scan a QR code?', 'How can I create an email address?', 'How do I get a login code?', 'How do I deposit a check?'];
    return { body: `${out || UI.empty('help_center', 'Ask how to do anything without a smartphone.')}${u.f('phask', `<div class="psrch"><input name="q" required maxlength="300" placeholder="Ask anything" aria-label="Ask anything"><button aria-label="Ask">${icon('send')}</button></div>`)}${out ? '' : `<div class="row">${tip.map((t) => u.f('phask', `${u.hid({ q: t })}<button class="ghost small">${t}</button>`, 'inline')).join('')}</div>`}<h3>Ready answers</h3><div class="psrch"><input type="search" data-find="phhow" autocomplete="off" placeholder="Search the answers" aria-label="Search the answers"></div><ul class="phlist" id="phhow">${howto.LIST.map(([a, k, t]) => `<li data-name="${esc((a + ' ' + k).toLowerCase())}"><details><summary>${esc(a)}</summary><p>${esc(t)}</p></details></li>`).join('')}</ul><p id="phhow-none" role="status" hidden>Nothing with those words. Try asking above.</p>` };
  },

  async lists(p, u) {
    const l = await u.rows(u.store, 'ph-lists'), id = p.id || p.i0;
    const one = p.do !== 'drop' ? l.find((x) => x.id === id) : null;
    const pct = (x) => { const i = x.items || []; return i.length ? (i.filter((y) => y.done).length / i.length) * 100 : 0; };
    if (!one) return { body: `<div class="pgrid">${l.map((x) => u.to('&v=lists&id=' + x.id, `${UI.ring(pct(x), String((x.items || []).filter((i) => !i.done).length), 56)}<b>${esc(x.n)}</b><span class="muted">${(x.items || []).filter((i) => !i.done).length} left</span>`, 'ptile')).join('')}</div>${l.length ? '' : UI.empty('list_alt', 'Make a list for anything.')}<h3>New list</h3>${u.f('phlist', `${u.hid({ do: 'new' })}<label class="f">Name <input name="t" required maxlength="40" placeholder="Camp shopping"></label><button>Add</button>`)}<h3>Or start with a ready one</h3><p class="row">${Object.keys(TEMPLATES).map((n) => u.f('phlist', `${u.hid({ do: 'ready', t: n })}<button class="ghost small">${n}</button>`, 'inline')).join('')}</p>` };
    const it = [...(one.items || [])].sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0));
    return { title: one.n, back: '&v=lists', head: UI.printBtn('<span class="vh">Print</span>'), body: `${it.length ? UI.bar(pct(one), 'How much is done') : ''}${u.f('phlist', `${u.hid({ do: 'add', id: one.id })}<label class="f">Add (a comma between things) <input name="t" required maxlength="200"></label><button>Add</button>`)}<ul class="phlist">${it.map((i) => `<li><div class="prow">${u.f('phlist', `${u.hid({ do: 'tick', id: one.id, i: i.id })}<button class="pck${i.done ? ' on' : ''}" aria-label="${i.done ? 'Not done' : 'Done'}: ${esc(i.t)}">${icon('check')}</button>`, 'inline')}<span class="g ${i.done ? 'phdone' : ''}">${esc(i.t)}</span>${u.f('phlist', `${u.hid({ do: 'off', id: one.id, i: i.id })}<button class="ghost small" aria-label="Take off ${esc(i.t)}">${icon('close')}</button>`, 'inline')}</div></li>`).join('')}</ul><p class="row">${it.some((i) => i.done) ? u.f('phlist', `${u.hid({ do: 'clear', id: one.id })}<button class="ghost small">Take off what is done</button>`, 'inline') + u.f('phlist', `${u.hid({ do: 'again', id: one.id })}<button class="ghost small">Start it over</button>`, 'inline') : ''}</p><details><summary>Rename or delete this list</summary>${u.f('phlist', `${u.hid({ do: 'name', id: one.id })}<label class="f">Name <input name="t" required maxlength="40" value="${esc(one.n)}"></label><button class="small">Rename</button>`)}${u.f('phlist', `${u.hid({ do: 'drop', id: one.id })}<button class="ghost small">Yes, delete it</button>`)}</details>` };
  },

  async days(p, u) {
    const l = (await u.rows(u.store, 'ph-days')).filter((x) => x.n && u.day(x.d)).map((x) => ({ ...x, next: R.nextSpecial(x, u.today) })).sort((a, b) => ((a.next || '9') < (b.next || '9') ? -1 : 1));
    const { HDate } = require('@hebcal/core');
    const hd = (d) => { const [y, m, n] = d.split('-').map(Number); return new HDate(new Date(y, m - 1, n)); }, heb = (d) => u.jew(d).hebrew;
    const inDays = (d) => Math.round((Date.parse(d) - Date.parse(u.today)) / 86400000), soon = (n) => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`);
    const years = (x) => (x.next ? (x.c === 'h' ? hd(x.next).getFullYear() - (x.night ? hd(x.d).next() : hd(x.d)).getFullYear() : +x.next.slice(0, 4) - +x.d.slice(0, 4)) : 0);
    const what = (x) => { const n = years(x); return x.k === 'y' ? `Yahrzeit${n > 0 ? `, ${n} years` : ''}` : x.k === 'a' ? `Anniversary${n > 0 ? `, ${n} years` : ''}` : `Birthday${n > 0 ? `, turning ${n}` : ''}`; };
    if ((u.s === 'new' && (!p.a || u.bad)) || !l.length) return { back: l.length ? '&v=days' : '', title: 'Add a date', body: `${l.length ? '' : UI.empty('cake', 'Never forget a birthday, an anniversary or a yahrzeit.')}${u.f('phday', `${u.hid({ s: 'new' })}<label class="f">Name <input name="n" required maxlength="50" value="${esc(u.bad ? p.n : '')}"></label><label class="f">What <select name="kind">${opt([['b', 'Birthday'], ['a', 'Anniversary'], ['y', 'Yahrzeit']], 'b')}</select></label><label class="f">The day it happened <input name="d" type="date" required max="${u.today}" min="1900-01-01"></label><label class="chk"><input type="checkbox" name="night" value="1"> It was after sunset</label><label class="f">Each year, follow <select name="c">${opt([['h', 'The Hebrew date'], ['e', 'The English date']], 'h')}</select></label><button>Add</button>`)}<p class="muted">In some months (Adar, or the 30th) there are different customs for the day of a yahrzeit. Please ask your Rav.</p>` };
    const f1 = l[0];
    return { fab: ['&v=days&s=new', 'Add', 'add'], body: `${f1.next ? `<div class="phero" style="text-align:center">${icon(f1.k === 'y' ? 'candle' : 'cake')}<b class="n">${soon(inDays(f1.next))}</b><p style="font-size:20px"><b>${esc(f1.n)}</b></p><p>${what(f1)}</p></div>` : ''}<ul class="phlist">${l.map((x) => `<li><div class="prow">${UI.ava(x.n)}<span class="g"><b>${esc(x.n)}</b><span>${what(x)}</span>${x.next ? `<span class="muted">${esc(u.nice(x.next))}${x.next.slice(0, 4) !== u.today.slice(0, 4) ? ', ' + x.next.slice(0, 4) : ''}<br>${esc(heb(x.next))}${x.c === 'h' && x.k === 'y' ? ', beginning the night before' : ''}</span>` : ''}</span><span class="end">${x.next ? `<b>${soon(inDays(x.next))}</b><br>` : ''}${u.x('phdaydel', x.id, x.n)}</span></div></li>`).join('')}</ul><p class="muted">With reminder calls on, your phone rings. For customs about the day of a yahrzeit, please ask your Rav.</p>` };
  },

  async conv(p, u) {
    const { HDate, months } = require('@hebcal/core');
    const s = ['tip', 'cur', 'heb'].includes(u.s) ? u.s : '';
    const tab = ['conv', [['&v=conv', 'Measure', 'swap_horiz'], ['&v=conv&s=cur', 'Money', 'payments'], ['&v=conv&s=tip', 'Tip', 'receipt'], ['&v=conv&s=heb', 'Dates', 'calendar_month']], '&v=conv' + (s ? '&s=' + s : '')];
    if (s === 'tip') return { tab, title: 'Tip and split', body: `<div data-tip><div class="phero"><output class="phout" style="background:none;padding:0;margin:0;font-size:24px;line-height:34px;text-align:left" aria-live="polite">$0.00</output></div><label class="f">Bill, in dollars <input type="number" step="0.01" min="0"></label><label class="f">Tip, percent <input type="number" min="0" max="100" value="15" id="tipp"></label><p class="row">${[10, 15, 18, 20, 25].map((n) => `<button type="button" class="ghost small" data-put="tipp" data-val="${n}">${n}%</button>`).join('')}</p><label class="f">People <input type="number" min="1" max="99" value="1"></label></div>` };
    if (s === 'cur') {
      const r = u.ctx.today ? await u.ctx.today.rates().catch(() => null) : null;
      if (!r) return { tab, title: 'Money', body: '<p>The rates could not be read right now. Please try again in a minute.</p>' };
      const N = { USD: 'US dollars', ILS: 'Israeli shekels', EUR: 'Euros', GBP: 'British pounds', CAD: 'Canadian dollars' }, R1 = { USD: 1, ...r.rates }, K = Object.keys(R1).filter((k) => N[k]).map((k) => [k, N[k]]);
      return { tab, title: 'Money', body: `<div data-cur="${esc(JSON.stringify(Object.fromEntries(K.map(([k]) => [k, R1[k]]))))}"><label class="f">Amount <input type="number" step="any" min="0" value="100"></label><label class="f">From <select>${opt(K, 'USD')}</select></label><p style="text-align:center"><button type="button" class="ghost" data-swap aria-label="The other way around">${icon('swap_vert')}</button></p><label class="f">To <select>${opt(K, 'ILS')}</select></label><output class="phout" aria-live="polite">0</output></div><table class="keys">${K.slice(1).map(([k, n]) => `<tr><td>$1 is</td><td><b>${Number(R1[k]).toFixed(3)}</b> ${n}</td></tr>`).join('')}</table><p class="muted">European Central Bank rates${r.date ? ' of ' + esc(r.date) : ''}. A bank or a card adds its own fee.</p>` };
    }
    if (s === 'heb') {
      const d = u.day(p.d) || u.today, [y, m, n] = d.split('-').map(Number), h = new HDate(new Date(y, m - 1, n)), now = new HDate(new Date(+u.today.slice(0, 4), +u.today.slice(5, 7) - 1, +u.today.slice(8)));
      const M = [['7', 'Tishrei'], ['8', 'Cheshvan'], ['9', 'Kislev'], ['10', 'Teves'], ['11', 'Shvat'], ['12', 'Adar (or Adar 1)'], ['13', 'Adar 2'], ['1', 'Nissan'], ['2', 'Iyar'], ['3', 'Sivan'], ['4', 'Tamuz'], ['5', 'Av'], ['6', 'Elul']];
      const hy = Math.floor(Number(p.hy)), hm = Math.floor(Number(p.hm)), hn = Math.floor(Number(p.hn)); let back = '';
      if (p.hy) {
        const ok = hy >= 5000 && hy <= 6000 && hm >= 1 && hm <= HDate.monthsInYear(hy) && hn >= 1 && hn <= HDate.daysInMonth(hm, hy);
        const g = ok ? new HDate(hn, hm, hy).greg() : null;
        back = g ? `<div class="pcard"><b>${esc(g.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</b><p class="muted">It begins at sunset the evening before.</p></div>` : '<p class="warn">There is no such day in that year.</p>';
      }
      return { tab, title: 'Hebrew dates', body: `<div class="phero" style="text-align:center"><p>${esc(u.nice(d))}, ${y}</p><b class="n" style="font-size:28px;line-height:36px">${esc(u.jew(d).hebrew)}</b><p><bdi lang="he" dir="rtl" style="font-size:22px">${esc(h.renderGematriya())}</bdi></p><p>After sunset it is already ${esc(u.jew(R.plus(d, 1)).hebrew)}.</p></div><h3>English to Hebrew</h3><form method="get" action="${u.base}/shop">${u.hid({ p: 'apps', v: 'conv', s: 'heb' })}<label class="f">Day <input type="date" name="d" value="${d}" min="1900-01-01"></label><button>Show</button></form><h3>Hebrew to English</h3>${back}<form method="get" action="${u.base}/shop">${u.hid({ p: 'apps', v: 'conv', s: 'heb' })}<div class="two"><label class="f">Day <input type="number" name="hn" min="1" max="30" required value="${esc(p.hn || now.getDate())}"></label><label class="f">Month <select name="hm">${opt(M, p.hm || now.getMonth())}</select></label></div><label class="f">Year <input type="number" name="hy" min="5000" max="6000" required value="${esc(p.hy || now.getFullYear())}"></label><button>Show</button></form>` };
    }
    return { tab, body: `<div data-conv><label class="f">Amount <input type="number" step="any" value="1"></label><label class="f">From <select></select></label><p style="text-align:center"><button type="button" class="ghost" data-swap aria-label="The other way around">${icon('swap_vert')}</button></p><label class="f">To <select></select></label><output class="phout" aria-live="polite">0</output></div>` };
  },

  async spend(p, u) {
    const l = await u.rows(u.store, 'ph-spend'), old = (await u.store.get('ph-spend-m')) || {}, bud = Number(((await u.store.get('ph-spend-b')) || {}).c) || 0;
    const by = { ...old }; for (const x of l) by[x.d.slice(0, 7)] = (by[x.d.slice(0, 7)] || 0) + x.c;
    const ym = u.today.slice(0, 7), name = (m, how = 'long') => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: how, ...(how === 'long' ? { year: 'numeric' } : {}) });
    if (u.s === 'new' && (!p.a || u.bad)) return { back: '&v=spend', title: 'Add', body: u.f('phspend', `${u.hid({ s: 'new' })}<label class="f">How much? <input name="c" required inputmode="decimal" maxlength="12" placeholder="24.50" style="font-size:32px;height:64px"></label><label class="f">What was it? <input name="t" required maxlength="60" placeholder="Groceries"></label><fieldset class="pick"><legend>Kind</legend>${CATS.map(([n, i], k) => `<label><input type="radio" name="g" value="${n}"${k === 9 ? ' checked' : ''}><span>${icon(i)} ${n}</span></label>`).join('')}</fieldset><label class="f">Day <input name="d" type="date" value="${u.today}" max="${u.today}"></label><button>Add</button>`) };
    const now = l.filter((x) => x.d.slice(0, 7) === ym), o = {}; for (const x of now) o[cat(x.g)[0]] = (o[cat(x.g)[0]] || 0) + x.c;
    const k = Object.entries(o).sort((a, b) => b[1] - a[1]), tot = by[ym] || 0, left = bud - tot, mm = Object.keys(by).sort().slice(-6);
    return { fab: ['&v=spend&s=new', 'Add', 'add'], body: `<div class="pcard" style="text-align:center"><p class="muted">${name(ym)}</p>${bud ? UI.ring((tot / bud) * 100, `<span class="pprice">${dollars(tot)}</span><br><span class="${left < 0 ? 'dn' : 'muted'}">${left < 0 ? dollars(-left) + ' over' : dollars(left) + ' left'}</span>`, 190) : `<p class="phtime">${dollars(tot)}</p>`}</div>${k.map(([n, c]) => `<div class="prow" style="margin:0 0 12px">${UI.dot(cat(n)[2], cat(n)[1])}<span class="g"><span class="prow"><b class="g">${n}</b><b class="end">${dollars(c)}</b></span>${UI.bar((c / tot) * 100)}</span></div>`).join('')}${mm.length > 1 ? `<div class="pcard"><b>Month by month</b>${UI.cols(mm.map((m) => [name(m, 'short'), by[m], '$' + Math.round(by[m] / 100).toLocaleString('en-US')]))}</div>` : ''}<h3>Lately</h3><ul class="phlist">${l.slice(0, 40).map((x) => `<li><div class="prow">${UI.dot(cat(x.g)[2], cat(x.g)[1])}<span class="g"><b>${esc(x.t)}</b><span class="muted">${esc(u.nice(x.d))}</span></span><b class="end">${dollars(x.c)}</b>${u.x('phspenddel', x.id, x.t)}</div></li>`).join('')}</ul>${l.length ? '' : '<p>Nothing written down yet.</p>'}<details><summary>Budget and saving a copy</summary>${u.f('phbudget', `<label class="f">Most to spend in a month, in dollars <input name="c" inputmode="decimal" maxlength="12" value="${bud ? (bud / 100).toFixed(2) : ''}"></label><button class="small">Save</button>`)}${l.length ? UI.file('spending.csv', 'text/csv', UI.csv([['Day', 'What', 'Kind', 'Amount'], ...l.map((x) => [x.d, x.t, cat(x.g)[0], (x.c / 100).toFixed(2)])]), 'Save for Excel') : ''}</details>` };
  },

  async learn(p, u) {
    const l = await u.rows(u.store, 'ph-learn'), log = (await u.store.get('ph-learn-d')) || {};
    const b = (x, k, t, cls = 'small') => u.f('phlearn', `${u.hid({ do: k, id: x.id })}<button class="${cls}" aria-label="${t}: ${esc(x.n)}">${t}</button>`, 'inline');
    const wk = [6, 5, 4, 3, 2, 1, 0].map((i) => R.plus(u.today, -i)), tot = wk.reduce((n, d) => n + (log[d] || 0), 0);
    if ((u.s === 'new' && (!p.a || u.bad)) || !l.length) return { back: l.length ? '&v=learn' : '', title: 'Add a sefer', body: `${l.length ? '' : UI.empty('menu_book', 'Keep track of what you learned and what is left.')}${u.f('phlearn', `${u.hid({ do: 'new', s: 'new' })}<label class="f">Name <input name="n" required maxlength="50"></label><label class="f">How many <input name="total" type="number" min="1" max="9999" required></label><label class="f">Count by <select name="unit">${opt([['pages', 'Pages'], ['perakim', 'Perakim'], ['mishnayos', 'Mishnayos'], ['simanim', 'Simanim']], 'pages')}</select></label><label class="f">Finish by (optional) <input name="by" type="date" min="${u.today}"></label><button>Add</button>`)}` };
    const need = (x) => { if (!x.by || x.done >= x.total) return ''; const d = Math.round((Date.parse(x.by) - Date.parse(u.today)) / 86400000) + 1; return d > 0 ? `${Math.ceil((x.total - x.done) / d)} a day to finish by ${u.nice(x.by)}` : 'The day you chose has passed'; };
    return { fab: ['&v=learn&s=new', 'Add', 'add'], body: `<div class="pcard"><b>${tot} learned this week</b>${UI.cols(wk.map((d) => [new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' }).replace('Sat', 'Shab'), log[d] || 0, String(log[d] || 0)]))}</div>${l.map((x) => `<div class="pcard"><div class="prow">${UI.ring((x.done / x.total) * 100, Math.floor((x.done / x.total) * 100) + '%', 76)}<span class="g"><b style="font-size:20px">${esc(x.n)}</b><span>${x.done} of ${x.total} ${esc(x.unit)}${x.done >= x.total ? '. Finished!' : `, ${x.total - x.done} left`}</span>${need(x) ? `<span class="muted">${esc(need(x))}</span>` : ''}</span></div><p class="row">${x.done < x.total ? b(x, 'done', 'One more done') + b(x, 'five', '+5', 'ghost small') : ''}${x.done ? b(x, 'back', 'Undo', 'ghost small') : ''}</p><details><summary>Delete</summary>${b(x, 'drop', 'Yes, delete', 'ghost small')}</details></div>`).join('')}` };
  },
  photos: async () => ({ scripts: 'more', body: `<div data-photos><div class="pact"><label class="phfile">${icon('add')}Add pictures <input type="file" accept="image/*" multiple></label><button type="button" data-ph-cam>${icon('photo_camera')}Camera</button><button type="button" data-ph-show>${icon('play_circle')}Slideshow</button></div><p role="status" data-ph-msg></p><div data-ph-cambox hidden><video muted playsinline></video><p class="row"><button type="button" data-ph-snap>${icon('photo_camera')} Take the picture</button><button type="button" class="ghost" data-ph-camoff>Close the camera</button></p></div><div class="phpics" data-ph-list></div><div data-ph-one hidden><canvas></canvas><p class="row"><button type="button" class="ghost small" data-ph-prev>Before</button><button type="button" class="ghost small" data-ph-next>Next</button><button type="button" class="ghost small" data-ph-back>Back to all</button></p><p class="row"><button type="button" class="ghost small" data-ed="turn">Turn</button><button type="button" class="ghost small" data-ed="light">Lighter</button><button type="button" class="ghost small" data-ed="dark">Darker</button><button type="button" class="ghost small" data-ed="gray">Black and white</button><button type="button" class="ghost small" data-ed="scan">Clean up a paper</button></p><p class="row"><button type="button" class="small" data-ph-keep hidden>Save the change</button><button type="button" class="ghost small" data-ph-save>Save a copy</button><button type="button" class="ghost small" data-ph-del>Delete</button></p></div></div><p class="muted">Your pictures stay in this browser, on this computer. They are not sent to Dialjet, and clearing the browser deletes them, so keep your own copy too.</p>` }),
  async puzzles(p, u) {
    const G = { '': ['Sudoku', 'grid_view'], pairs: ['Matching', 'extension'], tiles: ['2048', 'apps'], slide: ['Slide', 'swap_horiz'] }, s = Object.prototype.hasOwnProperty.call(G, u.s) ? u.s : '';
    const body = { '': '<div data-sudoku><p class="row"><button type="button" data-sd-new="36">Easy</button><button type="button" data-sd-new="46">Medium</button><button type="button" data-sd-new="52">Hard</button><b data-sd-time style="margin-left:auto">0:00</b></p><table class="phsud" aria-label="Sudoku"></table><p role="status" data-sd-msg></p><p class="row"><button type="button" class="ghost" data-sd-check>Check it</button><button type="button" class="ghost" data-sd-hint>Give me one</button></p></div>', pairs: '<div data-match><div class="phmatch"></div><p role="status" data-mt-msg></p><button type="button" class="ghost" data-mt-new>New game</button></div>', tiles: '<div data-2048 tabindex="0"><p class="prow"><b class="g">Points: <span data-pts>0</span></b><span class="end">Best: <span data-best>0</span></span></p><div class="p2048" role="img" aria-label="The board"></div><p role="status" data-msg>Push the tiles. Two of the same number join into one.</p><div class="ppad"><span></span><button type="button" data-mv="u" aria-label="Up">↑</button><span></span><button type="button" data-mv="l" aria-label="Left">←</button><button type="button" data-mv="d" aria-label="Down">↓</button><button type="button" data-mv="r" aria-label="Right">→</button></div><button type="button" class="ghost" data-new>New game</button></div>', slide: '<div data-15><div class="p15"></div><p role="status" data-msg></p><button type="button" class="ghost" data-new>New game</button></div>' }[s];
    return { scripts: 'more', title: G[s][0], tab: ['puzzles', Object.entries(G).map(([k, [n, i]]) => ['&v=puzzles' + (k ? '&s=' + k : ''), n, i]), '&v=puzzles' + (s ? '&s=' + s : '')], body };
  },
};
const AUTHTAB = [['&v=auth', 'Codes', 'key'], ['&v=auth&s=phone', 'By phone', 'call']];
async function codesByPhone(p, u) {
  const on = u.ctx.sealed && await totp.isOn(u.store), l = on ? (await totp.list(u.store)).sort((a, b) => a.n.localeCompare(b.n)) : [];
  const own = await R.owned(u.store, u.ctx.trusted, {});
  const warn = '<ul><li>Dialjet then keeps the key of each login you add below, locked with encryption. Someone who breaks into Dialjet could get your codes too.</li><li><b>Do not add your bank, or the email that resets your other passwords.</b></li><li>A code is read only to your trusted numbers, and only after your confirmation PIN each time.</li><li>Dialjet writes no code in its records. The phone company that runs the line may keep the words of a call. A code stops working in about a minute.</li></ul>';
  const page = (body) => ({ scripts: 'qr', tab: ['auth', AUTHTAB, '&v=auth&s=phone'], title: 'Hear codes by phone', body });
  if (!u.ctx.sealed) return page(UI.empty('lock', 'This needs encryption, and it is not on yet for this Dialjet.', '<p>Turn it on first, on the Security page.</p>'));
  if (!on) return page(`<p><b>This is off.</b> Turn it on to call Dialjet and hear a login code when you are away from the computer.</p><div class="phnote"><p><b>Before you turn it on</b></p>${warn}</div>${u.f('phcodes', `${u.hid({ s: 'phone', on: '1' })}<label class="chk"><input type="checkbox" name="sure" value="1" required> I understand</label><button>Turn it on</button>`)}`);
  return page(`<p><b>This is on.</b> Call Dialjet from a trusted number and say "my login code for Google", or press 5, 5, then 3.</p>${own.length ? '' : '<p class="warn">You have no trusted numbers yet, so no phone can hear a code. Add yours on the Security page.</p>'}
${l.length ? `<ul class="phlist">${l.map((x) => `<li><b>${esc(x.n)}</b><details><summary>Delete</summary>${u.f('photpdel', `${u.hid({ s: 'phone', id: x.id })}<label class="chk"><input type="checkbox" name="sure" value="1" required> I have another way to get this code</label><button class="ghost small">Delete ${esc(x.n)}</button>`)}</details></li>`).join('')}</ul>` : '<p>No logins to hear by phone yet.</p>'}
<h3>Add a login</h3><p class="muted">It is added to this computer's codes too. To add one that is already there, get a new square code from its website.</p><div data-qr data-otp-add><label class="btn big phfile">Choose the picture of the code <input type="file" accept="image/*"></label><p role="status" data-qr-msg></p>${u.f('photp', `${u.hid({ s: 'phone' })}<label class="f">Or type its setup key <input name="key" required autocomplete="off" spellcheck="false" maxlength="600"></label><label class="f">Name <input name="n" maxlength="40" placeholder="Google" autocomplete="off"></label><button>Add</button>`, 'potpadd')}</div>
<details><summary>What to know</summary>${warn}</details>${u.f('phcodes', `${u.hid({ s: 'phone', on: '0' })}<button class="ghost">Turn it off and delete these keys</button>`)}`);
}
const QRTAB = [['&v=qr', 'Read', 'qr_code_scanner'], ['&v=qr&s=make', 'Make', 'edit']];
const BASIC = { mail: 'Read, search, write, answer and forward your email.', people: 'Names, phone numbers, emails and groups.', cal: 'Your plans, with the Hebrew date.', maps: 'Directions, and places near you.', weather: 'Every hour, the whole week, and warnings.', zmanim: 'Zmanim and Shabbos times, any day and any place.', notes: 'Colored notes you can search, print and email.', todo: 'What you have to do, and by when.', calc: 'Regular and advanced, with a memory.', clock: 'World clock, alarms, timer and stopwatch.', web: 'Useful company websites, checked and kept short.' };
const FEATURES = {
  mail: ['Inbox, unread, starred, sent and drafts', 'Search all your email', 'Reply, forward and quick answers', 'Save files that people send you'], people: ['Favorites and groups', 'Bring in contacts from another phone', 'Share a contact as a QR code'], cal: ['Month, week and list', 'Plans that repeat', 'Colors, places and notes'], maps: ['By car, bus or walking', 'Gas, pharmacy, groceries and more near you', 'Print the directions'], clock: ['An alarm rings your regular phone', 'Laps on the stopwatch', '21 cities'],
  shop: ['Compare stores', 'One cart', 'Buy again'], bank: ['Balances and activity', 'Spending by kind and by month', 'Bills that repeat', 'Save for Excel'], rem: ['Rings a flip phone or a home phone', 'Wake-up calls and medicine', 'Before candle lighting'], photos: ['Use this computer\'s camera', 'Turn, lighten, darken', 'Clean up a picture of a paper'], puzzles: ['Sudoku', 'Matching', '2048', 'Slide'], conv: ['Measurements', 'Dollars, shekels, euros and pounds', 'Tip and split', 'Hebrew dates both ways'], spend: ['A monthly budget', 'Kinds and months'], learn: ['How much a day to finish on time', 'Your week at a glance'],
};
module.exports = { APPS, ACTS, VIEWS, installed, isOn, dollars };
