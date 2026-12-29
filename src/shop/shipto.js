'use strict';
// Delivery address by phone (tester S10). Saved addresses are picked by a
// key; a new address is said once, checked, read back, and fixed one part
// at a time (never the whole thing again, never spelled). It can be used
// for one order, or saved with the confirmation PIN. Nothing here is put in
// a log: addresses stay in the store only.
const { lookupZip, sayDigits } = require('../zips');
const T = require('../twiml');

const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'D C', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const NUM = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const SUFFIX = /\b(street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|place|pl|boulevard|blvd|way|terrace|ter|circle|cir|parkway|pkwy|highway|hwy|square|sq)\b\.?/i;
const APT = /\b(?:apartment|apt|unit|suite|ste|number|#)\s*([a-z0-9-]{1,6})\b/i;

// Spoken digits become digits: "zero eight seven oh one" -> "08701".
const TEEN = { eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
function digitWords(t) {
  t = String(t || '')
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/gi, (m, a, b) => String(TENS[a.toLowerCase()] + Number(NUM[b.toLowerCase()])))
    .replace(/\b(eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/gi, (w) => String(TEEN[w.toLowerCase()]))
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/gi, (w) => String(TENS[w.toLowerCase()]));
  return t.replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi, (w) => NUM[w.toLowerCase()])
    .replace(/(\d)\s+(?=\d\b)/g, '$1');
}
const cap = (w) => w.replace(/\b([a-z])/g, (m) => m.toUpperCase());

// "12 Main Street apartment 3B Lakewood New Jersey 08701" -> parts. The
// ZIP must be a real one; the town and state come from it when not said.
function parse(said) {
  let t = digitWords(said).replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
  const out = {};
  const zip = t.match(/\b(\d{5})(?:-\d{4})?\s*$/) || t.match(/\b(\d{5})\b(?!.*\b\d{5}\b)/);
  if (zip) { out.zip = zip[1]; t = (t.slice(0, zip.index) + t.slice(zip.index + zip[0].length)).trim(); }
  const apt = t.match(APT);
  if (apt) { out.line2 = 'Apt ' + apt[1].toUpperCase(); t = (t.slice(0, apt.index) + ' | ' + t.slice(apt.index + apt[0].length)).trim(); }
  const st = Object.entries(STATES).find(([k, v]) => new RegExp(`\\b(${v}|${k})\\s*$`, 'i').test(t.replace(/\|/g, '').trim()));
  if (st) { out.state = st[0]; t = t.replace(/\|/g, ' ').replace(new RegExp(`\\b(${st[1]}|${st[0]})\\s*$`, 'i'), '').trim(); }
  t = t.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
  const street = t.match(new RegExp(`^(\\d+[a-z]?\\s+.*?${SUFFIX.source})(.*)$`, 'i')) || t.match(/^(\d+[a-z]?\s+(?:\S+\s+){0,3}\S+?)(?:\s+(\S+(?:\s+\S+)?))?$/i);
  if (street) { out.line1 = cap(street[1].toLowerCase()).replace(/\s+/g, ' ').trim(); if ((street[street.length - 1] || '').trim()) out.city = cap(street[street.length - 1].trim().toLowerCase()); }
  const z = out.zip ? lookupZip(out.zip) : null;
  if (out.zip && !z) out.badZip = true;
  if (z) {
    if (out.city && out.city.toLowerCase() !== z.city.toLowerCase()) out.cityOff = z.city;
    if (!out.city) out.city = z.city;
    if (out.state && out.state !== z.state) out.cityOff = out.cityOff || z.city;
    out.state = out.state || z.state;
  }
  return out;
}

// What is missing or does not fit, one part at a time.
function problem(a) {
  if (!a.line1) return 'street';
  if (!a.zip || a.badZip) return 'zip';
  if (a.cityOff) return 'zipcity';
  if (!a.city || !a.state) return 'zip';
  return '';
}

// "12 Main Street, apartment 3B, Lakewood, New Jersey, 0 8 7 0 1".
function spoken(a) {
  if (!a) return '';
  const apt = a.line2 ? `, ${String(a.line2).replace(/^apt\b\.?\s*/i, 'apartment ')}` : '';
  return `${a.line1}${apt}, ${a.city}, ${STATES[a.state] || a.state}, ${sayDigits(a.zip || '')}`;
}
const short = (a) => (a && a.line1 ? a.line1 : '');

function createShipTo({ shop, log = () => {} }) {
  const ONCE = (s) => 'shiponce:' + s.c;
  const DRAFT = (s) => 'shipdraft:' + s.c;
  const LONG = { input: 'dtmf speech', timeout: 8, speechTimeout: 3, long: true, speechKind: 'address' };
  const base = (s) => ({ c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0, tot: s.tot, on: s.on });

  // The addresses to choose from: saved ones, then people in the address
  // book who have an address.
  async function choices(ctx) {
    const l = await shop.getList();
    const saved = (l.addresses || []).filter((a) => a && a.line1);
    const book = ctx.book ? (await ctx.book().catch(() => [])).filter((x) => x.line1 && x.city && x.zip) : [];
    return { saved, book: book.slice(0, Math.max(0, 7 - saved.length)), list: l };
  }

  // The address an order will go to now: one chosen for this order, or the
  // first saved one (home).
  async function current(s, ctx) {
    const once = ctx.store ? await ctx.store.get(ONCE(s)).catch(() => null) : null;
    if (once && once.a && once.a.line1) return { ...once.a, label: once.label || 'the new address', once: true };
    const { saved } = await choices(ctx);
    return saved[0] ? { ...saved[0], label: saved[0].label || 'home' } : null;
  }

  async function pick(s, ctx, pre = '') {
    const { saved, book } = await choices(ctx);
    const parts = [];
    saved.forEach((a, i) => parts.push(`For ${a.label || 'home'}, ${short(a)}, press ${i + 1}.`));
    book.forEach((b, i) => parts.push(`For ${b.name}, ${b.line1}, press ${saved.length + i + 1}.`));
    const text = `${pre}Where should it go? ${parts.join(' ')} To say a new address, press 8. Or say a name from your address book, like send it to Avi. To go back, press star.`;
    return ctx.menu({ ...base(s), s: 'shad' }, text, { input: 'dtmf speech', timeout: 6, speechTimeout: 2 });
  }

  async function pickKey(s, k, said, ctx, back) {
    if (k === '*') return back(s);
    if (k === '8') return ask(s, ctx);
    const { saved, book, list } = await choices(ctx);
    let chosen = null; let label = '';
    const n = Number(k);
    if (n >= 1 && n <= saved.length) { chosen = saved[n - 1]; label = chosen.label || 'home'; }
    else if (n > saved.length && n <= saved.length + book.length) { chosen = book[n - saved.length - 1]; label = chosen.name; }
    else if (said) {
      const w = String(said).toLowerCase().replace(/^(?:send|ship|deliver)?\s*(?:it|them)?\s*(?:to|for)\s+/, '').replace(/^(?:my|the)\s+/, '').replace(/['’]s\s+(house|home|place|address)$/, '').replace(/[^a-z ]/g, '').trim();
      const all = [...saved.map((a) => ({ a, label: a.label || 'home', name: a.label || 'home' })), ...book.map((b) => ({ a: b, label: b.name, name: b.name }))];
      const hit = all.find((x) => String(x.name).toLowerCase() === w) || all.find((x) => w && String(x.name).toLowerCase().includes(w));
      if (hit) { chosen = hit.a; label = hit.label; }
      else if (/\d/.test(digitWords(said))) return heard(s, ctx, said);
      else return pick(s, ctx, `I do not have an address for ${w || 'that'}. `);
    }
    if (!chosen) return pick(s, ctx, 'That key is not an option. ');
    const home = (list.addresses || [])[0] || list.address || {};
    // A person's address: the order still needs the name and phone on the
    // order, so the person's name goes on it with your phone.
    const [first, ...rest] = String(chosen.first ? `${chosen.first} ${chosen.last}` : chosen.name || '').trim().split(/\s+/);
    const a = { first: chosen.first || first || home.first, last: chosen.last || rest.join(' ') || home.last || first, line1: chosen.line1, line2: chosen.line2 || '', city: chosen.city, state: chosen.state, zip: chosen.zip, phone: chosen.phone || home.phone };
    if (ctx.store) await ctx.store.set(ONCE(s), { a, label }, 3600).catch(() => {});
    log('shop-shipto', { how: n ? 'key' : 'name' });
    return ctx.backToConfirm(s, `It will go to ${label}, ${spoken(a)}. `);
  }

  function ask(s, ctx, pre = '') {
    return ctx.menu({ ...base(s), s: 'shan' }, `${pre}Say the full address: house number and street, apartment, town, state and ZIP. Take your time. To go back, press star.`, LONG);
  }

  async function heard(s, ctx, said, pre = '') {
    const a = parse(said);
    if (ctx.store) await ctx.store.set(DRAFT(s), a, 1800).catch(() => {});
    return readBack(s, ctx, a, pre);
  }

  function readBack(s, ctx, a, pre = '') {
    const p = problem(a);
    if (p === 'street') return fixAsk(s, ctx, 'street', `${pre}I did not catch the house number and street. `);
    if (p === 'zip') return fixAsk(s, ctx, 'zip', `${pre}${a.line1}. I need the ZIP code. `);
    if (p === 'zipcity') return fixAsk(s, ctx, 'zip', `${pre}I heard ${a.city}, but ZIP ${sayDigits(a.zip)} is in ${a.cityOff}. Was the ZIP wrong? `);
    return ctx.menu({ ...base(s), s: 'shab' }, `${pre}I have: ${spoken(a)}. To use it for this order, press 1. To use it and save it to your addresses, press 2. To fix the street, press 3. The apartment, press 4. The ZIP code, press 5. To go back, press star.`);
  }

  const FIX = { street: 'Say just the house number and street, like 12 Main Street.', apt: 'Say just the apartment, like apartment 3B. Or press 0 for no apartment.', zip: 'Say just the ZIP code, or type it.' };
  function fixAsk(s, ctx, part, pre = '') {
    return ctx.menu({ ...base(s), s: 'shaf', fx: part }, `${pre}${FIX[part]} To go back, press star.`, part === 'zip' ? { input: 'dtmf speech', numDigits: 5, timeout: 8, speechTimeout: 3, speechKind: 'spell' } : LONG);
  }

  async function draft(s, ctx) { return (ctx.store ? await ctx.store.get(DRAFT(s)).catch(() => null) : null) || {}; }

  async function fixKey(s, k, said, ctx) {
    let a = await draft(s, ctx);
    if (k === '*') return a.line1 ? readBack(s, ctx, a) : ask(s, ctx);
    const v = digitWords(k && /^\d+$/.test(k) && s.fx === 'zip' ? k : said || '').trim();
    if (s.fx === 'zip') {
      const z = (v.match(/\b\d{5}\b/) || [])[0];
      const zz = z && lookupZip(z);
      if (!zz) return fixAsk(s, ctx, 'zip', z ? `I do not know ZIP ${sayDigits(z)}. ` : 'I did not get five digits. ');
      a = { ...a, zip: z, city: zz.city, state: zz.state, cityOff: undefined, badZip: undefined };
    } else if (s.fx === 'apt') {
      a = { ...a, line2: k === '0' ? '' : (v.match(APT) ? 'Apt ' + v.match(APT)[1].toUpperCase() : v ? 'Apt ' + v.replace(/^apartment\s*/i, '').toUpperCase().slice(0, 6) : a.line2) };
    } else {
      const p = parse(v + (a.zip ? ' ' + a.zip : ''));
      if (!p.line1) return fixAsk(s, ctx, 'street', 'I did not catch the house number and street. ');
      a = { ...a, line1: p.line1 };
    }
    if (ctx.store) await ctx.store.set(DRAFT(s), a, 1800).catch(() => {});
    return readBack(s, ctx, a, 'Thank you. ');
  }

  async function backKey(s, k, said, ctx) {
    const a = await draft(s, ctx);
    if (k === '*') return pick(s, ctx);
    if (k === '3') return fixAsk(s, ctx, 'street');
    if (k === '4') return fixAsk(s, ctx, 'apt');
    if (k === '5') return fixAsk(s, ctx, 'zip');
    if (said && !k) return heard(s, ctx, said);
    if (k !== '1' && k !== '2') return readBack(s, ctx, a, 'That key is not an option. ');
    const l = await shop.getList();
    const home = (l.addresses || [])[0] || l.address || {};
    const full = { first: home.first, last: home.last, phone: home.phone, ...a, cityOff: undefined, badZip: undefined };
    if (k === '2') {
      if (ctx.store) await ctx.store.set(ONCE(s), { a: full, label: 'the new address' }, 3600).catch(() => {});
      return ctx.menu({ ...base(s), s: 'shap' }, 'To save it, enter your confirmation PIN. To skip saving and just use it, press star.', { numDigits: 12, finishOnKey: '#', timeout: 10 });
    }
    if (ctx.store) await ctx.store.set(ONCE(s), { a: full, label: 'the new address' }, 3600).catch(() => {});
    return ctx.backToConfirm(s, `It will go to ${spoken(full)}. `);
  }

  async function pinKey(s, k, said, ctx) {
    const once = ctx.store ? await ctx.store.get(ONCE(s)).catch(() => null) : null;
    if (!once) return pick(s, ctx);
    if (k === '*' || !ctx.checkPin) return ctx.backToConfirm(s, `Not saved. It will go to ${spoken(once.a)} for this order. `);
    if (!(await ctx.checkPin(k))) {
      if ((s.pa || 0) >= 1) return ctx.backToConfirm(s, `That PIN is not correct, so it was not saved. It will go to ${spoken(once.a)} for this order. `);
      return ctx.menu({ ...s, pa: 1 }, 'That PIN is not correct. Enter your confirmation PIN, or press star to skip saving.', { numDigits: 12, finishOnKey: '#', timeout: 10 });
    }
    // A short name for it, said (tester 2e): never "Address 2".
    return nameAsk({ ...s, s: 'shanm', pa: undefined }, ctx);
  }
  const NAME_ASK = 'What should I call this address? For example, office, or Mom. Or press 1 to skip.';
  function nameAsk(s, ctx, pre = '') {
    return ctx.menu(s, pre + NAME_ASK, { input: 'dtmf speech', numDigits: 1, timeout: 6, speechTimeout: 'auto', hints: 'office,work,home,Mom,Bubby,Zeidy,shul,yeshiva,school' });
  }
  async function nameKey(s, k, said, ctx) {
    const once = ctx.store ? await ctx.store.get(ONCE(s)).catch(() => null) : null;
    if (!once || !once.a) return pick(s, ctx);
    const l = await shop.getList();
    const n = ((l.addresses || []).length + 1);
    let name = '';
    if (said && !k) {
      name = String(said).replace(/^(?:call it|name it|it is|it's|the)\s+/i, '').replace(/[^a-zA-Z0-9' -]/g, '').trim().slice(0, 30);
      name = name.replace(/\b\w/g, (c) => c.toUpperCase());
      if (!name) return nameAsk(s, ctx, 'I did not catch that. ');
    } else if (k !== '1') return nameAsk(s, ctx, k ? 'That key is not an option. ' : 'I did not hear you. ');
    await shop.saveAddress(once.a, name || 'Address ' + n);
    log('shop-address-saved', { named: !!name });
    return ctx.backToConfirm(s, `Saved${name ? ' as ' + name : ''}. It will go to ${spoken(once.a)}. `);
  }

  async function clearOnce(s, ctx) { if (ctx.store) await ctx.store.set(ONCE(s), {}, 5).catch(() => {}); }

  return { pick, pickKey, ask, heard, fixKey, backKey, pinKey, nameKey, current, clearOnce, spoken, render: (s, ctx) => (s.s === 'shan' ? ask(s, ctx) : s.s === 'shaf' ? fixAsk(s, ctx, s.fx) : s.s === 'shap' ? ctx.menu(s, 'To save it, enter your confirmation PIN. To skip saving, press star.', { numDigits: 12, finishOnKey: '#', timeout: 10 }) : s.s === 'shab' ? draft(s, ctx).then((a) => readBack(s, ctx, a)) : s.s === 'shanm' ? nameAsk(s, ctx) : pick(s, ctx)) };
}

module.exports = { createShipTo, parse, problem, spoken };
