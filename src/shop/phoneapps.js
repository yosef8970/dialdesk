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
  { v: 'auth', name: 'Authenticator', mi: 'key', c: '#5a4a9c', cat: 'Instead of a smartphone', about: 'The 6 digit login codes that websites ask for.' },
  { v: 'help', name: 'Ask', mi: 'help_center', c: '#1f6b6b', cat: 'Instead of a smartphone', about: 'How to do things without a smartphone.' },
  { v: 'lists', name: 'Lists', mi: 'list_alt', c: '#4b6a1e', cat: 'Every day', about: 'As many lists as you like, to check off or print.' },
  { v: 'days', name: 'Birthdays', mi: 'cake', c: '#a0427c', cat: 'Family', about: 'Birthdays, anniversaries and yahrzeits, by the Hebrew or English date.' },
  { v: 'conv', name: 'Converter', mi: 'swap_horiz', c: '#2f6d8a', cat: 'Every day', about: 'Measurements, tips and Hebrew dates.' },
  { v: 'store', name: 'App Store', mi: 'storefront', c: '#2458a8', cat: '', about: '' },
  { v: 'spend', name: 'Spending', mi: 'receipt_long', c: '#6b5a14', opt: 1, cat: 'Shopping and money', about: 'Write down what you spend and see each month.' },
  { v: 'learn', name: 'Learning', mi: 'menu_book', c: '#7a4a1e', opt: 1, cat: 'Family', about: 'Keep track of what you learned and what is left.' },
  { v: 'photos', name: 'Photos', mi: 'photo_library', c: '#3a6ea5', opt: 1, cat: 'Family', about: 'Your own pictures, kept only in this computer.' },
  { v: 'puzzles', name: 'Puzzles', mi: 'extension', c: '#4a5f8f', opt: 1, cat: 'Family', about: 'Sudoku and a matching game.' },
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
    const x = { id: u.newId(), t, d: u.day(p.d), h: R.okTime(p.h) ? p.h : '', r: Object.prototype.hasOwnProperty.call(R.REPEATS, p.r || '') ? p.r || '' : '' };
    if (!x.t) return 'Please type what to remind you.';
    if (hasCard(x.t)) return CARD;
    if (decency.badText(x.t)) return 'That cannot be saved here.';
    const where = await R.place(u.store);
    if (!x.d && x.r) x.d = R.dayOf(u.now(), where.tz);
    const c = R.check(x, where, u.now());
    if (c.bad) return c.bad;
    if (!(await u.put(u.store, R.KEY, [...await u.rows(u.store, R.KEY), x]))) return FULL;
    await R.touch(u.store);
    const s = await R.settings(u.store);
    return s.on && s.to ? 'Saved. Your phone will ring.' : 'Saved. Turn on reminder calls below, so your phone rings.';
  },
  async phremdel(p, u) { const r = await u.del(R.KEY); await R.touch(u.store); return r; },
  async phremset(p, u) {
    const old = await R.settings(u.store);
    const to = p.to ? R.goodNumber(p.to) : '';
    if (p.to && !to) return 'Please type a 10 digit phone number in the United States.';
    if (p.on === '1' && !to) return 'Please type the phone number to ring.';
    const ppl = await u.rows(u.store, 'ph-people');
    const mail = ppl.filter((x) => x.e && p['m_' + x.id] === '1').slice(0, 5).map((x) => ({ n: x.n, e: x.e }));
    const n = (v, ok, d) => (ok.includes(Number(v)) ? Number(v) : d);
    await R.save(u.store, { ...old, on: p.on === '1', to, lead: n(p.lead, R.LEADS, old.lead), cal: p.cal === '1', days: p.days === '1', shab: n(p.shab, [0, 2, 3], 0), max: n(p.max, R.MAXES, old.max), mail }, u.now());
    u.log('reminder-set', { on: p.on === '1' });
    return p.on === '1' ? 'Saved. Reminder calls are on.' : 'Saved. Reminder calls are off.';
  },
  async phremtest(p, u) { return u.ctx.ring ? u.ctx.ring() : 'That is not set up on this website.'; },
  async phremclear(p, u) { await R.clearMissed(u.store); return ''; },
  // Authenticator
  async photp(p, u) {
    if (!u.ctx.sealed) return 'Turn on encryption first, on the Security page. Login keys are saved only encrypted.';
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
      case 'drop': { if (!one) return 'Already deleted.'; l.splice(l.indexOf(one), 1); break; }
      case 'add': if (!one || !t) return 'Please type something first.'; one.items = [...items(one), ...String(p.t).split(',').map((x) => u.line(x, 60)).filter(Boolean).slice(0, 20).map((x) => ({ id: u.newId(), t: x }))]; break;
      case 'tick': { const i = one && items(one).find((x) => x.id === p.i); if (!i) return ''; i.done = !i.done; break; }
      case 'clear': if (!one) return ''; one.items = items(one).filter((x) => !x.done); break;
      case 'again': if (!one) return ''; for (const i of items(one)) i.done = false; break;
      default: return '';
    }
    return (await u.put(u.store, 'ph-lists', l)) ? { new: 'Added.', drop: 'Deleted.', add: 'Added.' }[p.do] || '' : FULL;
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
    let l = [{ id: u.newId(), d: u.day(p.d) || u.today, c, t }, ...await u.rows(u.store, 'ph-spend')].sort((a, b) => (a.d < b.d ? 1 : -1));
    // The oldest go first when it is full, and the months stay as totals.
    const old = (await u.store.get('ph-spend-m')) || {};
    while (l.length > 180) { const x = l.pop(); const m = x.d.slice(0, 7); old[m] = (old[m] || 0) + x.c; }
    await u.store.set('ph-spend-m', old);
    return (await u.put(u.store, 'ph-spend', l)) ? 'Added.' : FULL;
  },
  phspenddel: (p, u) => u.del('ph-spend'),
  // Learning
  async phlearn(p, u) {
    const l = await u.rows(u.store, 'ph-learn');
    const x = l.find((y) => y.id === p.id);
    if (p.do === 'new') {
      const n = u.line(p.n, 50), total = Math.min(9999, Math.max(1, parseInt(p.total, 10) || 0));
      if (!n || !parseInt(p.total, 10)) return 'Please type a name and how many there are.';
      if (l.length >= 40) return FULL;
      l.push({ id: u.newId(), n, unit: ['pages', 'perakim', 'mishnayos', 'simanim'].includes(p.unit) ? p.unit : 'pages', total, done: 0, at: 0 });
    } else if (!x) return ''; else if (p.do === 'drop') l.splice(l.indexOf(x), 1);
    else { const n = Math.max(0, Math.min(x.total, x.done + (p.do === 'back' ? -1 : 1))); if (n !== x.done) { x.done = n; x.at = u.now(); } }
    return (await u.put(u.store, 'ph-learn', l)) ? (p.do === 'new' ? 'Added.' : p.do === 'drop' ? 'Deleted.' : '') : FULL;
  },
};
const NOT_ORDERED = {
  changed: 'The prices changed, so nothing was ordered. Please look at the new total.', 'no-address': 'Nothing was ordered. Please save your address first.', 'over-order': 'Nothing was ordered: this is more than your limit for one order.',
  'over-month': 'Nothing was ordered: this is more than your limit for the month.', 'low-balance': 'Nothing was ordered: your store account does not have enough money in it.', 'not-connected': 'Nothing was ordered: the stores are not connected yet.', empty: 'Your cart is empty.',
};

// ---------- the screens ----------
const opt = (list, sel) => list.map(([k, n]) => `<option value="${k}"${String(k) === String(sel) ? ' selected' : ''}>${n}</option>`).join('');
const VIEWS = {
  async store(p, u) {
    const s = await installed(u.store);
    const all = u.apps.filter((a) => a.v !== 'store').map((a) => ({ ...a, cat: a.cat || 'Basics', on: isOn(s, a) }));
    const cats = [...new Set(all.map((a) => a.cat))];
    const row = (a) => `<li data-name="${u.esc((a.name + ' ' + (a.about || '')).toLowerCase())}"><div class="phapp"><span class="appi" style="background:${a.c}">${u.icon(a.mi)}</span><span><b>${u.esc(a.name)}</b><span class="muted">${u.esc(a.about || BASIC[a.v] || '')}</span></span>${a.on ? u.to('&v=' + a.v, 'Open', 'btn small') + u.f('phappget', `${u.hid({ id: a.v })}<button class="ghost small" aria-label="Remove ${u.esc(a.name)}">Remove</button>`, 'inline') : u.f('phappget', `${u.hid({ id: a.v, on: 1 })}<button class="small" aria-label="Get ${u.esc(a.name)}">Get</button>`, 'inline')}</div></li>`;
    return { body: `<label class="f">Search <input type="search" data-find="phstore" autocomplete="off"></label><div id="phstore">${cats.map((c) => `<h3>${u.esc(c)}</h3><ul class="phlist">${all.filter((a) => a.cat === c).map(row).join('')}</ul>`).join('')}</div><p id="phstore-none" role="status" hidden>No app with that name.</p><p class="muted">Every app here is free, made by Dialjet, and works on this page. There are no videos, no chats with strangers and no ads.</p>` };
  },
  async shop(p, u) {
    const sh = u.ctx.cart;
    if (!sh) return { body: '<p>Shopping is not ready yet.</p>' };
    const { STORES, storeName } = require('./plan');
    const { label, validAddress } = require('./shop');
    const l = await sh.getList();
    const tabs = `<nav class="phtabs" aria-label="Shopping">${[['', 'Search'], ['cart', `Cart${l.items.length ? ' (' + l.items.length + ')' : ''}`], ['orders', 'Orders'], ['set', 'Delivery']].map(([k, n]) => u.to(`&v=shop${k ? '&s=' + k : ''}`, n, (u.s === k ? 'on' : ''))).join('')}</nav>`;
    const search = (q = '') => u.f('phfind', `<label class="f">What are you looking for? <input name="q" required maxlength="60" value="${u.esc(q)}" placeholder="Paper towels"></label><label class="f">Show first <select name="by">${opt([['', 'Best value'], ['cheap', 'Lowest price'], ['rated', 'Best rated'], ['pop', 'Most bought']], p.by || '')}</select></label><button>Search the stores</button>`);
    if (p.a === 'phorder' || p.a === 'phqty' || p.a === 'phaddr' || p.a === 'phstores') u.s = u.s || 'cart';
    if (u.s === 'cart') {
      if (!l.items.length) return { body: tabs + '<p>Your cart is empty.</p>' };
      const items = l.items.map((i) => `<li><div><b>${u.esc(label(i))}</b>${u.f('phqty', `${u.hid({ s: 'cart', id: i.id })}<span class="row"><label>How many <input name="qty" type="number" min="1" max="99" value="${i.qty}"></label><button class="small">Save</button><button class="ghost small" name="drop" value="1">Remove</button></span>`)}</div></li>`).join('');
      let sum = '';
      if (sh.connected && p.go === '1') {
        const r = await Promise.race([sh.plan().catch(() => null), new Promise((ok) => setTimeout(() => ok('slow'), 7000))]);
        if (r === 'slow') sum = `<meta http-equiv="refresh" content="4;url=${u.base}/shop?p=apps&amp;v=shop&amp;s=cart&amp;go=1"><p role="status">Checking the prices. This page updates by itself.</p>`;
        else if (!r) sum = '<p class="warn">The prices could not be checked right now. Please try again in a minute.</p>';
        else {
          const can = await sh.canOrder(r);
          sum = `<h3>Total: ${dollars(r.total)}</h3><p class="muted">With estimated shipping, tax, and the $1 ordering fee for each store.</p>${r.groups.map((g) => `<p><b>${u.esc(g.name)}: ${dollars(g.total)}</b></p><ul>${g.items.map((i) => `<li>${u.esc(i.title || i.name)}, ${i.qty} for ${dollars(i.price)}</li>`).join('')}</ul>`).join('')}${r.missing.length ? `<p>Not found: ${u.esc(r.missing.map((i) => i.name).join(', '))}</p>` : ''}${can.ok ? `<p>Delivered to ${l.address ? u.esc(`${l.address.line1}, ${l.address.city}`) : 'a practice address'}.</p>${u.f('phorder', `${u.hid({ s: 'cart', total: r.total, n: u.newId() })}<button class="big">Order it for ${dollars(r.total)}</button>`)}${sh.practice ? '<p class="muted">Practice: nothing is really bought.</p>' : ''}` : `<p class="warn">${u.esc((NOT_ORDERED[can.why] || 'This cannot be ordered yet.').replace(/^Nothing was ordered[:.] ?/, '').replace(/^./, (c) => c.toUpperCase()))}</p>`}`;
        }
      } else if (sh.connected) sum = `<p>${u.to('&v=shop&s=cart&go=1', 'See the total', 'btn big')}</p>`;
      else sum = '<p class="muted">Prices and ordering start once a store account is connected. Until then, this is your shopping list.</p>';
      return { title: 'Your cart', body: `${tabs}<ul class="phlist">${items}</ul>${sum}` };
    }
    if (u.s === 'orders') {
      const o = ((await u.store.get('orders')) || []).slice(-10).reverse();
      const sp = await sh.spent().catch(() => ({}));
      return { title: 'Your orders', body: `${tabs}${o.length ? `<ul class="phlist">${o.map((x) => `<li><div><b>${u.esc(x.name)}, ${dollars(x.total)}</b><span>${u.esc((x.items || []).join(', '))}</span><span class="muted">${u.esc(u.when(x.at))}${x.practice ? ', practice' : ''}</span></div></li>`).join('')}</ul><p>This month: ${dollars(sp.orders || 0)}</p>` : '<p>No orders yet.</p>'}` };
    }
    if (u.s === 'set') {
      const a = l.address || {};
      return { title: 'Delivery', body: `${tabs}<h3>Where to deliver</h3>${u.f('phaddr', u.hid({ s: 'set' }) + [['first', 'First name'], ['last', 'Last name'], ['line1', 'Street address'], ['line2', 'Apartment (optional)'], ['city', 'City'], ['state', 'State (2 letters)'], ['zip', 'ZIP code'], ['phone', 'Phone']].map(([k, n]) => `<label class="f">${n} <input name="${k}" maxlength="60" value="${u.esc(a[k] || '')}"${k === 'line2' ? '' : ' required'}></label>`).join('') + '<button>Save the address</button>')}<h3>Stores to search</h3>${u.f('phstores', `${u.hid({ s: 'set' })}${Object.keys(STORES).map((r) => `<label class="chk"><input type="checkbox" name="s_${r}"${l.stores.includes(r) ? ' checked' : ''}> ${u.esc(storeName(r))}</label>`).join('')}<button>Save the stores</button>`)}<p class="muted">Food is shown only when its listing says that it is kosher. Always check the hechsher yourself.</p>${validAddress(a) ? '' : ''}` };
    }
    let out = '';
    if (p.a === 'phfind') {
      const q = u.line(p.q, 60);
      if (hasCard(q)) out = `<p class="warn">${CARD}</p>`;
      else if (!sh.connected) out = `<p>Prices start once a store account is connected. You can still keep it in your cart.</p>${u.f('phcart', `${u.hid({ name: q, qty: 1 })}<button>Add "${u.esc(q)}" to the cart</button>`)}`;
      else {
        const r = await Promise.race([sh.priceChoices(q, {}, ['cheap', 'rated', 'pop'].includes(p.by) ? p.by : 'value').catch(() => null), new Promise((ok) => setTimeout(() => ok('slow'), 8000))]);
        const add = (name, brand, big) => u.f('phcart', `${u.hid({ name, brand })}<span class="row"><label>How many <input name="qty" type="number" min="1" max="99" value="1"></label><button class="${big ? '' : 'small'}">Add to cart</button></span>`);
        if (r === 'slow') out = `<p>The stores are slow to answer. Press Search again in a few seconds.</p>`;
        else if (!r || !r.choices.length) out = `<p>Nothing was found for "${u.esc(q)}". Try other words. Food is shown only when it is kosher.</p>`;
        else out = `<h3>${u.esc(r.name)}</h3><ul class="phlist">${r.choices.map((c) => `<li><div><b>${u.esc(c.t)}</b>${c.offers.slice(0, 4).map((o) => `<span>${u.esc(storeName(o.r))}: ${dollars(o.p)}</span>`).join('')}${c.s ? `<span class="muted">${c.s} out of 5 stars${c.n ? `, ${c.n} reviews` : ''}</span>` : ''}${add(String(c.t).slice(0, 60), c.b)}</div></li>`).join('')}</ul>`;
      }
      return { body: tabs + search(q) + out };
    }
    return { body: tabs + search() + (l.items.length ? '' : '<p class="muted">Search, add to your cart, and check out here. This cart is only for this app.</p>') };
  },
  async bank(p, u) {
    const b = u.ctx.bank;
    if (!b || !b.ready) return { body: `<p>${u.esc((b && b.why) || 'Bank linking is not set up on this website yet.')}</p><p class="muted">Until then, Spending in the App Store can keep track of your money by hand.</p>` };
    if (p.a === 'phbank' && !u.s) u.s = p.do === 'bankcheck' ? '' : 'banks';
    const A = require('../connectors/plaid/accounts'); const M = require('../connectors/plaid/money');
    const tabs = `<nav class="phtabs" aria-label="Bank">${[['', 'Accounts'], ['act', 'Activity'], ['spend', 'Spending'], ['bills', 'Bills'], ['banks', 'Banks']].map(([k, n]) => u.to(`&v=bank${k ? '&s=' + k : ''}`, n, u.s === k ? 'on' : '')).join('')}</nav>`;
    const d = await b.read();
    const doit = (what, name, more = {}, cls = '') => u.f('phbank', `${u.hid({ do: what, ...more })}<button class="${cls}">${name}</button>`, 'inline');
    const pend = d.pending ? `<div class="phnote"><p><a class="btn" href="${u.esc(d.pending.url)}" target="_blank" rel="noopener noreferrer">${d.pending.fix ? 'Sign in to your bank again' : 'Choose your bank'}</a></p><p>It opens the secure sign-in window of Plaid, the company that connects banks. Dialjet never sees your bank password. When you finish there, come back and press:</p>${doit('bankdone', 'I finished')}</div>` : '';
    if (!d.banks.length) return { body: `${tabs}<p>See your balances and activity here. This app can only look: it can never move money.</p>${pend}${doit('banklink', 'Link my bank', {}, pend ? 'ghost' : 'big')}${d.test ? doit('banktest', 'Add a test bank (fake money)', {}, 'ghost') : ''}` };
    const today = M.todayIso(u.now());
    const say = (t) => String(t || '').replace(/ [AP] M\b/g, (x) => ' ' + x.trim().replace(' ', '')).replace(/ending in ((?:\d ){3}\d)/g, (_, x) => 'ending in ' + x.replace(/ /g, ''));
    if (u.s === 'act') {
      const n = Math.max(0, Math.min(20, parseInt(p.pg, 10) || 0));
      const q = u.line(p.q, 40).toLowerCase();
      const all = d.txs.filter((x) => !q || String(x[3]).toLowerCase().includes(q));
      const part = all.slice(n * 20, n * 20 + 20);
      return { title: 'Activity', body: `${tabs}<form method="get" action="${u.base}/shop">${u.hid({ p: 'apps', v: 'bank', s: 'act' })}<label class="f">Search a store <input name="q" type="search" maxlength="40" value="${u.esc(q)}"></label><button class="small">Search</button></form>${q && all.length ? `<p>${all.length} found, ${dollars(all.reduce((m, x) => m + Math.max(0, x[1]), 0))} in all.</p>` : ''}<ul class="phlist">${part.map((x) => `<li><div><b>${u.esc(x[3] || (x[1] < 0 ? 'Money in' : 'A charge'))}</b><span>${x[1] < 0 ? '+' : ''}${dollars(Math.abs(x[1]))}</span><span class="muted">${u.esc(u.nice(x[0]))}${x[4] ? ', ending in ' + u.esc(x[4]) : ''}${String(x[5] || '').includes('p') ? ', pending' : ''}</span></div></li>`).join('')}</ul>${part.length ? '' : '<p>No activity to show yet.</p>'}<p class="row">${n ? u.to(`&v=bank&s=act&pg=${n - 1}${q ? '&q=' + encodeURIComponent(q) : ''}`, 'Newer', 'btn out') : ''}${all.length > (n + 1) * 20 ? u.to(`&v=bank&s=act&pg=${n + 1}${q ? '&q=' + encodeURIComponent(q) : ''}`, 'Older', 'btn out') : ''}</p>` };
    }
    if (u.s === 'spend') {
      const ym = today.slice(0, 7), last = M.lastMonth(u.now());
      const by = (m) => { const o = {}; for (const x of d.txs) if (x[0].slice(0, 7) === m && x[1] > 0 && x[2] !== 'x' && x[2] !== 'i') o[x[2]] = (o[x[2]] || 0) + x[1]; return Object.entries(o).sort((a, c) => c[1] - a[1]); };
      const table = (m, name) => { const r = by(m); const t = r.reduce((n, [, c]) => n + c, 0); return `<h3>${name}: ${dollars(t)}</h3>${r.length ? `<ul class="phbars">${r.map(([k, c]) => `<li><span>${u.esc((M.KIND_NAME[k] || 'other').replace(/^./, (z) => z.toUpperCase()))}</span><b>${dollars(c)}</b><i style="width:${Math.max(2, Math.round((c / r[0][1]) * 100))}%"></i></li>`).join('')}</ul>` : '<p>Nothing yet.</p>'}`; };
      return { title: 'Spending', body: `${tabs}${table(ym, 'This month')}${table(last, 'Last month')}` };
    }
    if (u.s === 'bills') return { title: 'Bills', body: `${tabs}<p>${u.esc(say(M.billsSay([], d.txs, u.now(), { emailOn: false })))}</p><h3>Payments that repeat</h3><p>${u.esc(say(M.subsSay(d.txs, u.now())))}</p><p class="muted">Worked out from your last 3 months of charges.</p>` };
    if (u.s === 'banks') return { title: 'Your banks', body: `${tabs}<ul class="phlist">${d.banks.map((x) => `<li><div><b>${u.esc(x.name || 'Your bank')}</b><span class="row">${x.need === 'login' ? doit('bankfix', 'Sign in again', { id: x.id }, 'small') : ''}<details><summary>Unlink</summary>${doit('bankdel', 'Yes, unlink it', { id: x.id }, 'ghost small')}</details></span></div></li>`).join('')}</ul>${pend}${doit('banklink', 'Link another bank', {}, pend ? 'ghost' : '')}<h3>Depositing a check</h3><p>${u.esc(require('./appcatalog').CHECKS)}</p>` };
    const kinds = A.KINDS.filter((k) => d.nums.some((a) => A.kindOf(a) === k));
    return { body: `${tabs}${d.nums.length ? kinds.map((k) => `<h3>${u.esc(({ chk: 'Checking', sav: 'Savings', cd: 'Certificates', inv: 'Investments', card: 'Credit cards' })[k] || 'Accounts')}</h3><ul class="phlist">${d.nums.filter((a) => A.kindOf(a) === k).map((a) => `<li><div><b>${u.esc(say(A.lineSay(a)))}</b></div></li>`).join('')}</ul>`).join('') : '<p>Press the button to see your balances.</p>'}<p>${doit('bankcheck', 'Check now')}</p>${d.at ? `<p class="muted">Last checked ${u.esc(u.when(d.at))}. This app can only look: it can never move money.</p>` : ''}` };
  },
  async vm(p, u) {
    const VM = require('../voicemail');
    const b = await VM.box(u.store);
    return { body: `${b.list.length ? `<ul class="phlist">${b.list.map((m) => `<li><div><b>${m.heard ? '' : '<span class="pill on">New</span> '}${m.from ? 'Number ending in ' + u.esc(m.from) : 'Unknown number'}</b><span class="muted">${u.esc(VM.when(m.at))}, ${m.secs} seconds</span>${VM.okUrl(m.url) ? `<audio controls preload="none" src="${u.esc(m.url)}.mp3"></audio>` : ''}<span class="row">${m.heard ? '' : u.f('phvmheard', `${u.hid({ id: m.id })}<button class="small">I heard it</button>`, 'inline')}${u.x('phvmdel', m.id, 'this message')}</span></div></li>`).join('')}</ul>` : '<p>No messages.</p>'}<h3>Voicemail is ${b.on ? 'on' : 'off'}</h3><p>${b.on ? 'Someone who calls your Dialjet line without your PIN can leave a message of up to 2 minutes.' : 'When it is on, someone who calls your Dialjet line without your PIN can leave a message. Twilio charges about a quarter of a cent for each minute.'}</p>${u.f('phvmset', `${u.hid({ on: b.on ? 0 : 1 })}<button class="${b.on ? 'ghost' : ''}">Turn it ${b.on ? 'off' : 'on'}</button>`)}` };
  },
  async rem(p, u) {
    const [s, l, where, miss, nx, ac] = await Promise.all([R.settings(u.store), u.rows(u.store, R.KEY), R.place(u.store), R.missedList(u.store), u.store.get(R.NEXT).catch(() => null), calls.settings(u.store)]);
    const up = R.upcoming(l, where, u.now());
    const gone = l.filter((x) => !up.some((y) => y.x.id === x.id));
    const n = await R.used(u.store, u.now());
    const form = (kind, name, what, open) => `<details${open ? ' open' : ''}><summary><b>${name}</b></summary>${u.f('phrem', `${kind ? u.hid({ kind }) : ''}${what}<label class="f">Time <input name="h" type="time" required></label><label class="f">Day <input name="d" type="date" min="${u.today}" value="${u.today}" required></label><label class="f">How often <select name="r">${opt(Object.entries(R.REPEATS), kind === 'med' ? 'day' : '')}</select></label><button>Save</button>`)}</details>`;
    const ppl = (await u.rows(u.store, 'ph-people')).filter((x) => x.e);
    const late = s.on && nx && nx.hb && u.now() - nx.hb > 3 * 3600000;
    const chk = (k, on, t) => `<label class="chk"><input type="checkbox" name="${k}" value="1"${on ? ' checked' : ''}> ${t}</label>`;
    const body = `${miss.length ? `<div class="phnote"><b>Reminders you may have missed</b><ul>${miss.map((m) => `<li>${u.esc(m.t)} <span class="muted">${u.esc(u.when(m.at))}</span></li>`).join('')}</ul>${u.f('phremclear', '<button class="small">I saw them</button>', 'inline')}</div>` : ''}${s.on && s.to ? `<p><span class="pill on">On</span> Your phone ending in ${u.esc(s.to.slice(-4))} rings.</p>` : '<p class="warn">Reminder calls are off, so your phone does not ring yet. Turn them on below.</p>'}${late ? '<p class="warn">The timer has not checked in for a few hours, so a call may be late.</p>' : ''}
<ul class="phlist">${up.map(({ x, at }) => `<li><div><b>${u.esc(x.t)}</b><span>${u.esc(u.when(at))}${x.r ? '. ' + R.REPEATS[x.r] : ''}</span>${u.x('phremdel', x.id, x.t)}</div></li>`).join('')}${gone.map((x) => `<li><div><span class="phdone">${u.esc(x.t)}</span>${u.x('phremdel', x.id, x.t)}</div></li>`).join('')}</ul>${l.length ? '' : '<p>No reminders yet.</p>'}
${form('', 'New reminder', '<label class="f">Remind me to <input name="t" required maxlength="120" placeholder="Call the school"></label>', !l.length)}${form('wake', 'Wake-up call', '', false)}${form('med', 'Medicine', '<label class="f">Which medicine (optional) <input name="t" maxlength="120" placeholder="Take the white pill"></label><p class="muted">Dialjet does not call on Shabbos or Yom Tov, and a call can fail. Do not depend on it alone for medicine you must not miss.</p>', false)}
<details${s.on ? '' : ' open'}><summary><b>Reminder calls</b></summary>${u.f('phremset', `${chk('on', s.on, '<b>Ring my phone</b>')}<label class="f">Phone number to ring (a flip phone or a home phone) <input name="to" type="tel" maxlength="20" value="${u.esc((s.to || ac.to || '').replace(/^\+1/, ''))}"></label>
<p><b>Also ring me for</b></p>${chk('cal', s.cal, 'My calendar')}<label class="f">How long before <select name="lead">${opt([[0, 'At the time'], [10, '10 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours']], s.lead)}</select></label>${chk('days', s.days, 'Birthdays and yahrzeits, at 9 in the morning')}<label class="f">Before candle lighting <select name="shab">${opt([[0, 'No call'], [2, '2 hours before'], [3, '3 hours before']], s.shab)}</select></label>
${ppl.length ? `<p><b>New email from</b> (up to 5 people)</p>${ppl.slice(0, 40).map((x) => chk('m_' + x.id, s.mail.some((m) => m.e === x.e), u.esc(x.n))).join('')}` : '<p class="muted">To be called about emails from someone, add them in Contacts with an email address.</p>'}
<label class="f">Most calls in a month <select name="max">${opt(R.MAXES.map((m) => [m, `${m} (about $${(m * 0.02).toFixed(2)})`]), s.max)}</select></label><button>Save</button>`)}<p class="muted">Each call costs about 2 cents, from your own Twilio account. ${n} so far this month. The call says the reminder out loud to whoever answers. It rings once more if nobody does. It never calls on Shabbos or Yom Tov.</p>${s.on && s.to ? u.f('phremtest', '<button class="ghost">Ring my phone now, to try it</button>') : ''}</details>
<p class="muted">By phone: call Dialjet and say "remind me to call the school tomorrow at 3", or press 5, 3, then 4.</p>`;
    return { body };
  },
  async qr(p, u) {
    let made = '';
    if (p.a === 'phmake') {
      const t = u.para(p.t, 600);
      if (!t) made = '<p class="warn">Please type something first.</p>';
      else if (hasCard(t)) made = '<p class="warn">That looks like a card number, so no code was made.</p>';
      else {
        const g = require('../vendor/qrcode'); g.stringToBytes = (s) => [...Buffer.from(s, 'utf8')];
        const q = g(0, 'M'); q.addData(t); q.make();
        const n = q.getModuleCount(); let d = '';
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
        made = `<svg class="phqr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="Your QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg><p class="muted">Print this page, or right-click to copy the picture of the screen.</p>`;
      }
    }
    return { scripts: 'qr', body: `<div data-qr data-block="${u.esc(require('./apps').BLOCKED.source)}"><label class="btn big phfile">Choose a picture of the code <input type="file" accept="image/*"></label><p class="row"><button type="button" class="ghost" data-qr-cam>Use this computer's camera</button></p><p class="muted">You can also paste a screenshot here with Control and V. The picture stays on this computer.</p><video hidden muted playsinline></video><p role="status" data-qr-msg></p><div class="phnote" data-qr-out hidden><b data-qr-kind></b><div class="phtext" data-qr-text></div><p class="row"><button type="button" class="small" data-qr-copy>Copy</button><a class="btn small" data-qr-open target="_blank" rel="noopener noreferrer" hidden>Open this website</a></p>${u.f('photp', '<input type="hidden" name="key"><button>Add it to Authenticator</button>', 'photpadd').replace('name="v" value="qr"', 'name="v" value="auth"').replace('<form ', '<form hidden ')}</div></div>
<details${made ? ' open' : ''}><summary><b>Make a code</b></summary>${made}${u.f('phmake', `<label class="f">Words or a web address <textarea name="t" rows="3" maxlength="600" required>${u.esc(p.a === 'phmake' ? u.para(p.t, 600) : '')}</textarea></label><button>Make the code</button>`)}</details>` };
  },
  async auth(p, u) {
    if (!u.ctx.sealed) return { body: '<p>Login keys are saved only encrypted, and encryption is not on yet for this Dialjet.</p><p>Turn it on first, on the Security page.</p>' };
    const l = (await totp.list(u.store)).sort((a, b) => a.n.localeCompare(b.n));
    const t = u.now();
    const sp = (c) => (c.length === 6 ? c.slice(0, 3) + ' ' + c.slice(3) : c);
    return { scripts: 'qr', body: `${l.length ? `<ul class="phlist" data-otps data-now="${t}">${l.map((x) => { const p1 = (x.p || 30) * 1000; return `<li><div><b>${u.esc(x.n)}</b><output class="phcode" data-otp="${sp(totp.code(x, t))}" data-next="${sp(totp.code(x, t + p1))}" data-end="${(Math.floor(t / p1) + 1) * p1}" data-p="${p1}">${sp(totp.code(x, t))}</output><span class="muted" data-left>&nbsp;</span><details><summary>Delete</summary>${u.f('photpdel', `${u.hid({ id: x.id })}<label class="chk"><input type="checkbox" name="sure" value="1" required> I turned off 2-step login on that website, or I have another way in</label><button class="ghost small">Delete ${u.esc(x.n)}</button>`)}</details></div></li>`; }).join('')}</ul>` : '<p>When a website asks for an "authenticator app", use this one.</p><ol><li>On that website, choose "authenticator app".</li><li>It shows a square code. Take a screenshot of it, or press "can\'t scan" to see a setup key.</li><li>Add it here. Then type the 6 digits on that website.</li></ol>'}
<details${l.length ? '' : ' open'}><summary><b>Add a login</b></summary><div data-qr data-otp-add><label class="btn phfile">Choose the picture of the code <input type="file" accept="image/*"></label><p class="muted">Or paste a screenshot here with Control and V.</p><p role="status" data-qr-msg></p>${u.f('photp', '<label class="f">Or type its setup key <input name="key" required autocomplete="off" spellcheck="false" maxlength="600"></label><label class="f">Name <input name="n" maxlength="40" placeholder="Google" autocomplete="off"></label><button>Add</button>')}</div></details>
<p class="muted">Save each website's backup codes on paper too. Never tell a code to someone who called you. Away from the computer? Call Dialjet and say "my login code".</p>` };
  },
  async help(p, u) {
    const q = u.para(p.q, 300);
    let out = '';
    if (p.a === 'phask' && q) {
      if (hasCard(q)) out = `<p class="warn">${CARD}</p>`;
      else {
        const r = p.ai === '1' ? [] : howto.find(q);
        const app = (k) => { const a = u.apps.find((x) => x.v === k); return a ? `<p>${u.to('&v=' + a.v, 'Open ' + u.esc(a.name), 'btn small')}</p>` : ''; };
        out = r.map((x, i) => `<details${i ? '' : ' open'}><summary><b>${u.esc(x.q)}</b></summary><p>${u.esc(x.a)}</p>${app(x.app)}</details>`).join('');
        const more = (t) => (u.ctx.ask ? u.f('phask', `${u.hid({ q, ai: 1 })}<button class="${r.length ? 'ghost' : ''}">${t}</button>`) + '<p class="muted">About a cent or two, from your own AI account.</p>' : '<p class="muted">To ask anything at all, connect the AI key once on the Connections page.</p>');
        if (p.ai === '1' && u.ctx.ask) { const a = await u.ctx.ask(q).catch(() => null); out = `<h3>${u.esc(q)}</h3><p class="phtext">${u.esc((a && a.text) || 'There is no answer right now. Please try again in a minute.')}</p><p class="muted">The assistant can make mistakes. Check anything important.</p>`; } else if (r[0] && r[0].sure) out += more('Ask the assistant for more'); else out = (r.length ? '<p>These may help:</p>' : '<p>There is no ready answer for that.</p>') + out + more('Ask the assistant');
      }
    }
    return { body: `${u.f('phask', `<label class="f">Ask anything <input name="q" required maxlength="300" value="${u.esc(q)}" placeholder="How can I scan a QR code?"></label><button>Ask</button>`)}${out}<h3>Ready answers</h3><label class="f">Search <input type="search" data-find="phhow" autocomplete="off"></label><ul class="phlist" id="phhow">${howto.LIST.map(([a, k, t]) => `<li data-name="${u.esc((a + ' ' + k).toLowerCase())}"><details><summary>${u.esc(a)}</summary><p>${u.esc(t)}</p></details></li>`).join('')}</ul><p id="phhow-none" role="status" hidden>Nothing with those words. Try asking above.</p>` };
  },
  async lists(p, u) {
    const l = await u.rows(u.store, 'ph-lists');
    const one = l.find((x) => x.id === (p.id || p.i0)) && p.do !== 'drop' ? l.find((x) => x.id === (p.id || p.i0)) : null;
    if (!one) return { body: `<ul class="phlist">${l.map((x) => `<li>${u.to('&v=lists&id=' + x.id, `<b>${u.esc(x.n)}</b><span class="muted">${(x.items || []).filter((i) => !i.done).length} left</span>`)}</li>`).join('')}</ul>${u.f('phlist', `${u.hid({ do: 'new' })}<label class="f">New list <input name="t" required maxlength="40" placeholder="Pesach cleaning"></label><button>Add</button>`)}` };
    const it = one.items || [];
    return { title: one.n, back: '&v=lists', body: `${u.f('phlist', `${u.hid({ do: 'add', id: one.id })}<label class="f">Add (a comma between things) <input name="t" required maxlength="200"></label><button>Add</button>`)}<ul class="phlist">${it.map((i) => `<li><div class="phrow"><span class="${i.done ? 'phdone' : ''}">${u.esc(i.t)}</span>${u.f('phlist', `${u.hid({ do: 'tick', id: one.id, i: i.id })}<button class="small${i.done ? ' ghost' : ''}" aria-label="${i.done ? 'Not done' : 'Done'}: ${u.esc(i.t)}">${i.done ? 'Not done' : 'Done'}</button>`, 'inline')}</div></li>`).join('')}</ul><p class="row">${it.some((i) => i.done) ? u.f('phlist', `${u.hid({ do: 'clear', id: one.id })}<button class="ghost small">Take off what is done</button>`, 'inline') + u.f('phlist', `${u.hid({ do: 'again', id: one.id })}<button class="ghost small">Start it over</button>`, 'inline') : ''}</p><details><summary>Delete this list</summary>${u.f('phlist', `${u.hid({ do: 'drop', id: one.id })}<button class="ghost small">Yes, delete it</button>`)}</details>` };
  },
  async days(p, u) {
    const l = (await u.rows(u.store, 'ph-days')).filter((x) => x.n && u.day(x.d)).map((x) => ({ ...x, next: R.nextSpecial(x, u.today) })).sort((a, b) => ((a.next || '9') < (b.next || '9') ? -1 : 1));
    const { HDate } = require('@hebcal/core');
    const heb = (d) => { const [y, m, n] = d.split('-').map(Number); return new HDate(new Date(y, m - 1, n)).render('en'); };
    return { body: `<ul class="phlist">${l.map((x) => `<li><div><b>${u.esc(x.n)}</b><span>${{ b: 'Birthday', a: 'Anniversary', y: 'Yahrzeit' }[x.k] || 'Birthday'}: ${x.next ? `${u.esc(u.nice(x.next))}${x.next.slice(0, 4) !== u.today.slice(0, 4) ? ', ' + x.next.slice(0, 4) : ''}` : ''}</span>${x.next ? `<span class="muted">${u.esc(heb(x.next))}${x.c === 'h' && x.k === 'y' ? ', beginning the night before' : ''}</span>` : ''}${u.x('phdaydel', x.id, x.n)}</div></li>`).join('')}</ul>${l.length ? '' : '<p>No dates yet.</p>'}
<details${l.length ? '' : ' open'}><summary><b>Add a date</b></summary>${u.f('phday', `<label class="f">Name <input name="n" required maxlength="50"></label><label class="f">What <select name="kind">${opt([['b', 'Birthday'], ['a', 'Anniversary'], ['y', 'Yahrzeit']], 'b')}</select></label><label class="f">The day it happened <input name="d" type="date" required max="${u.today}"></label><label class="chk"><input type="checkbox" name="night" value="1"> It was after sunset</label><label class="f">Each year, follow <select name="c">${opt([['h', 'The Hebrew date'], ['e', 'The English date']], 'h')}</select></label><button>Add</button>`)}</details><p class="muted">In some months (Adar, or the 30th) there are different customs for the day of a yahrzeit. Please ask your Rav. With reminder calls on, your phone rings.</p>` };
  },
  async conv(p, u) {
    const { HDate } = require('@hebcal/core');
    const d = u.day(p.d) || u.today; const [y, m, n] = d.split('-').map(Number);
    const h = new HDate(new Date(y, m - 1, n));
    return { body: `<h3>Measurements</h3><div data-conv><label class="f">Amount <input type="number" step="any" value="1"></label><label class="f">From <select></select></label><label class="f">To <select></select></label><output class="phout" aria-live="polite">0</output></div>
<h3>Tip and split</h3><div data-tip><label class="f">Bill, in dollars <input type="number" step="0.01" min="0"></label><label class="f">Tip, percent <input type="number" min="0" max="100" value="15"></label><label class="f">People <input type="number" min="1" max="99" value="1"></label><output class="phout" aria-live="polite">$0.00</output></div>
<h3>Hebrew date</h3><form method="get" action="${u.base}/shop">${u.hid({ p: 'apps', v: 'conv' })}<label class="f">Day <input type="date" name="d" value="${d}"></label><button>Show</button></form><p><b>${u.esc(h.render('en'))}</b><br><bdi lang="he" dir="rtl">${u.esc(h.renderGematriya())}</bdi></p><p class="muted">After sunset it is already ${u.esc(h.next().render('en'))}.</p>` };
  },
  async spend(p, u) {
    const l = await u.rows(u.store, 'ph-spend'); const old = (await u.store.get('ph-spend-m')) || {};
    const by = { ...old }; for (const x of l) by[x.d.slice(0, 7)] = (by[x.d.slice(0, 7)] || 0) + x.c;
    const ym = u.today.slice(0, 7);
    const name = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
    return { body: `<p class="phtime">${dollars(by[ym] || 0)}</p><p class="muted">${name(ym)}</p>${u.f('phspend', `<label class="f">What was it? <input name="t" required maxlength="60" placeholder="Groceries"></label><label class="f">How much? <input name="c" required inputmode="decimal" maxlength="12" placeholder="24.50"></label><label class="f">Day <input name="d" type="date" value="${u.today}" max="${u.today}"></label><button>Add</button>`)}<ul class="phlist">${l.slice(0, 40).map((x) => `<li><div><b>${u.esc(x.t)}</b><span>${dollars(x.c)}, ${u.esc(u.nice(x.d))}</span>${u.x('phspenddel', x.id, x.t)}</div></li>`).join('')}</ul>${Object.keys(by).length > 1 ? `<h3>Months</h3><table class="keys">${Object.keys(by).sort().reverse().slice(0, 24).map((m) => `<tr><td>${name(m)}</td><td><b>${dollars(by[m])}</b></td></tr>`).join('')}</table>` : ''}` };
  },
  async learn(p, u) {
    const l = await u.rows(u.store, 'ph-learn');
    const b = (x, k, t, cls = 'small') => u.f('phlearn', `${u.hid({ do: k, id: x.id })}<button class="${cls}" aria-label="${t}: ${u.esc(x.n)}">${t}</button>`, 'inline');
    return { body: `<ul class="phlist">${l.map((x) => `<li><div><b>${u.esc(x.n)}</b><progress max="${x.total}" value="${x.done}" aria-label="${x.done} of ${x.total}"></progress><span>${x.done} of ${x.total} ${u.esc(x.unit)}${x.done >= x.total ? '. Finished!' : `, ${x.total - x.done} left`}</span><span class="row">${x.done < x.total ? b(x, 'done', 'One more done') : ''}${x.done ? b(x, 'back', 'Undo', 'ghost small') : ''}<details><summary>Delete</summary>${b(x, 'drop', 'Yes, delete', 'ghost small')}</details></span></div></li>`).join('')}</ul><details${l.length ? '' : ' open'}><summary><b>Add a sefer</b></summary>${u.f('phlearn', `${u.hid({ do: 'new' })}<label class="f">Name <input name="n" required maxlength="50"></label><label class="f">How many <input name="total" type="number" min="1" max="9999" required></label><label class="f">Count by <select name="unit">${opt([['pages', 'Pages'], ['perakim', 'Perakim'], ['mishnayos', 'Mishnayos'], ['simanim', 'Simanim']], 'pages')}</select></label><button>Add</button>`)}</details>` };
  },
  photos: async () => ({ scripts: 'more', body: '<div data-photos><label class="btn phfile">Add pictures <input type="file" accept="image/*" multiple></label><p role="status" data-ph-msg></p><div class="phpics" data-ph-list></div><div data-ph-one hidden><canvas></canvas><p class="row"><button type="button" class="ghost" data-ph-back>Back to all</button><button type="button" class="ghost" data-ph-save>Save a copy</button><button type="button" class="ghost" data-ph-del>Delete</button></p></div></div><p class="muted">Your pictures stay in this browser, on this computer. They are not sent to Dialjet, and clearing the browser deletes them, so keep your own copy too.</p>' }),
  puzzles: async () => ({ scripts: 'more', body: '<h3>Sudoku</h3><div data-sudoku><p class="row"><button type="button" data-sd-new="36">Easy</button><button type="button" data-sd-new="46">Medium</button><button type="button" data-sd-new="52">Hard</button></p><table class="phsud" aria-label="Sudoku"></table><p role="status" data-sd-msg></p><p class="row"><button type="button" class="ghost" data-sd-check>Check it</button></p></div><h3>Matching</h3><div data-match><div class="phmatch"></div><p role="status" data-mt-msg></p><button type="button" class="ghost" data-mt-new>New game</button></div>' }),
};
const BASIC = { mail: 'Read, write and answer your email.', people: 'Names, phone numbers and emails.', cal: 'Your plans, with the Hebrew date.', maps: 'Directions to print.', weather: 'The forecast for your ZIP code.', zmanim: 'Zmanim and Shabbos times for your home.', notes: 'Anything you want to remember.', todo: 'What you have to do.', calc: 'Adds, subtracts and percents.', clock: 'Clock, timer, stopwatch and world times.', web: 'Useful company websites, checked and kept short.' };
module.exports = { APPS, ACTS, VIEWS, installed, isOn };
