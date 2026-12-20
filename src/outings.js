'use strict';
const { paged } = require('./paged');
// Family Activities & Outings, by phone (Maps, find nearby, 4). Works
// anywhere on Earth:
//  1. Checked outings from our own list (src/outings-data.js), with the
//     notes from the page it was checked on, and that page's name.
//  2. Google Maps: parks, playgrounds, zoos, farms, museums, science
//     centers, indoor play, trampoline parks, arcades, mini golf, escape
//     rooms, boating, boardwalks and trails near the place.
// For each one: its name, kind, indoor or outdoor (only when Google's kind
// or the guide says it), how far, cost (only when the guide says it), the
// phone number, and on key 3 the nearest kosher food and shul, found live.
// Nothing is made up. Results are kept 3 days per place and choice, so a
// second call costs nothing.
const { DIRECTORIES, PLACES, AREAS } = require('./outings-data');
const { sayDigits } = require('./zips');

const FILTERS = {
  1: { name: 'family activities', qs: ['family fun center', 'zoo', 'children museum', 'indoor playground', 'park', 'mini golf'] },
  2: { name: 'indoor activities, for a rainy day', qs: ['indoor playground', 'trampoline park', 'children museum', 'science center', 'aquarium', 'bowling alley', 'escape room'], type: 'indoor' },
  3: { name: 'outdoor activities', qs: ['zoo', 'petting zoo', 'farm', 'hiking trail', 'park', 'mini golf', 'boardwalk'], type: 'outdoor' },
  4: { name: 'parks, playgrounds, trails and boardwalks, which are often free', qs: ['park', 'playground', 'hiking trail', 'boardwalk', 'nature center'], free: true },
  5: { name: 'activities for little kids', qs: ['indoor playground', 'playground', 'petting zoo', 'children museum', 'farm'], ages: 'little' },
  6: { name: 'activities for teens', qs: ['trampoline park', 'escape room', 'go karts', 'arcade', 'mini golf', 'hiking trail', 'bowling alley'], ages: 'teens' },
};
const FILTER_PROMPT = 'For everything, press 1. For indoor places, for a rainy day, press 2. For outdoor places, press 3. For parks and trails, which are often free, press 4. For little kids, press 5. For teens, press 6. To go back, press star.';
const CARD_KEYS = 'For driving directions, press 1. For the address and phone slowly, press 2. For the nearest kosher food and shul, press 3. For the next one, press 4. For the previous one, press 6. To call them, press 7. For frum trip guides for this area, press 8. To repeat, press 5. To go back, press star.';
// After each place, only the main keys; 0 gives them all.
const CARD_SHORT = 'For the next one, press 4. For directions, press 1. To call, press 7. For more choices, press 0.';
const INDOOR = /\b(indoor|museum|aquarium|bowling|arcade|trampoline|escape room|science|planetarium|skating rink|ice rink|play ?(area|center|space)|laser tag|library|amusement center)\b/i;
const OUTDOOR = /\b(park|zoo|farm|trail|garden|beach|boardwalk|golf|marina|boat|nature|campground|playground|hiking|orchard|go ?karts?|lake|forest|reserve)\b/i;
// Not for a family outing, whatever Google calls it.
const NOT_FAMILY_KIND = /\b(bar|pub|tavern|lounge|night ?club|casino|hookah|vape|brewery|winery|distillery|liquor|wine|beer|cannabis|dispensary|tattoo|adult|cabaret|bingo|gambling|church|cathedral|mosque|temple|chapel|place of worship|cemetery|funeral|hotel|motel|apartment|real estate|school|daycare|day care|gym|fitness|spa|salon|massage|bus stop|bus station|transit|train station|parking|store|shop|research institute|office|university|college|corporate|consultant|travel agency|tour agency)\b/i;
const NOT_FAMILY_NAME = /\b(casino|night ?club|hookah|brewery|winery|distillery|liquor|cannabis|dispensary|tattoo|strip club|adult|cabaret|gentlemen'?s club|bar & grill|sports bar)\b/i;
// Speakable: Latin letters only (a Hebrew name would be read as noise).
const latin = (t) => String(t || '').replace(/[^\p{Script=Latin}\p{N}\s.,'&()\/-]/gu, ' ').replace(/\s*,\s*(,\s*)+/g, ', ').replace(/\s+[-'\/]+(?=\s|$)/g, ' ').replace(/^[\s,-]+|[\s,-]+$/g, '').replace(/\s+/g, ' ');
const notFamily = (d) => !/\p{Script=Latin}/u.test(d.name || '') || NOT_FAMILY_KIND.test(d.kind || '') || NOT_FAMILY_NAME.test(d.name || '');
const SHUL = /synag|shul|chabad|congregation|beth |beit |beis |bais |young israel|agud|kehill|minyan|kollel|orthodox|lubavitch|ohr |ohel |anshei|ahavas/i;
const TTL = 3 * 24 * 3600;
const hav = (a1, o1, a2, o2) => {
  const r = (x) => (x * Math.PI) / 180;
  const d = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(d));
};
const sayMi = (m) => (!Number.isFinite(m) ? '' : m < 0.15 ? 'less than a quarter mile' : `${m < 10 ? m.toFixed(1) : Math.round(m)} miles`);
const aboutMi = (m) => (m < 0.15 ? 'less than a quarter mile' : `about ${sayMi(m)}`);
// Any phone number, slowly, in the groups it is written in.
function slowPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 10 || (d.length === 11 && d[0] === '1')) { const x = d.slice(-10); return `${sayDigits(x.slice(0, 3))}, ${sayDigits(x.slice(3, 6))}, ${sayDigits(x.slice(6))}`; }
  return String(p).split(/[^\d]+/).filter(Boolean).map(sayDigits).join(', ');
}
const usNum = (p) => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}$/.test(d) ? d : ''; };

// The guides for a place: its own areas first, then two worldwide ones.
function guidesFor(lat, lng) {
  const inArea = Object.entries(AREAS).filter(([, a]) => hav(lat, lng, a.lat, a.lng) <= a.mi).map(([k]) => k);
  const local = DIRECTORIES.filter((d) => d.areas.some((a) => inArea.includes(a)));
  const world = DIRECTORIES.filter((d) => d.areas.includes('world') && !local.includes(d)).slice(0, 2);
  return [...local.slice(0, 5), ...world];
}
// Checked places from our own list near the point, nearest first.
function curatedNear(lat, lng, f, max = 4) {
  return PLACES.map((p) => ({ ...p, mi: hav(lat, lng, p.lat, p.lng) }))
    .filter((p) => p.mi <= 60)
    .filter((p) => (!f.type || !p.type || p.type === f.type || p.type === 'both') && (!f.ages || !p.ages || p.ages === f.ages || p.ages === 'all') && (!f.free || p.cost !== 'paid'))
    .sort((a, b) => a.mi - b.mi).slice(0, max);
}

function createOutings({ provider, log = () => {}, communityOk = () => true }) {
  const cacheKey = (s) => `out:${Number(s.ola).toFixed(2)},${Number(s.olo).toFixed(2)}:${s.of}`;
  const typeOf = (d) => { const t = `${d.name} ${d.kind}`; return /\bindoor\b/i.test(t) || (INDOOR.test(d.kind || '') && !OUTDOOR.test(d.kind || '')) ? 'indoor' : OUTDOOR.test(d.kind || '') ? 'outdoor' : ''; };

  // Start: where, then which kind of outing.
  function start(s, ctx, c, pre = '') {
    const st = { ...s, s: 'dir', d: 'outf', ola: c.lat, olo: c.lng, oln: String(c.label || 'there').slice(0, 60), of: undefined, oi: undefined };
    ctx.log('outings', { step: 'start' });
    return ctx.menu({ ...st, pg: 0 }, paged(`${pre}Family activities and outings near ${st.oln}. ${FILTER_PROMPT}`));
  }
  function filterKey(s, k, ctx, back) {
    if (k === '*') return back(s);
    if (k === '9') return ctx.menu({ ...s, pg: s.pg ? 0 : 1 }, paged(FILTER_PROMPT, s.pg ? 0 : 1));
    if (!FILTERS[k]) return ctx.menu({ ...s, pg: 0 }, paged(`That key is not an option. ${FILTER_PROMPT}`));
    return ctx.goOn({ ...s, d: 'outload', of: k, oi: 0, go: 1 }, `One moment. I am looking for ${FILTERS[k].name} near ${s.oln}.`);
  }

  async function find(s) {
    const f = FILTERS[s.of];
    const lat = Number(s.ola); const lng = Number(s.olo);
    // 1. Our own checked list, found on Google Maps for the live details.
    const cur = await Promise.all(curatedNear(lat, lng, f).map(async (p) => {
      const ids = await provider.search(p.q || p.name, { lat: p.lat, lng: p.lng, radius: 20000, max: 1 }).catch(() => []);
      const g = ids[0] ? await provider.details(ids[0]).catch(() => null) : null;
      // Use Google's details only when it found the same place (a shared word in the name).
      const words = (x) => String(x || '').toLowerCase().match(/[a-z]{4,}/g) || [];
      const d = g && words(g.name).some((w) => words(p.name + ' ' + p.q).includes(w)) ? g : null;
      return { name: p.name, kind: (d && d.kind) || '', type: p.type || (d ? typeOf(d) : ''), cost: p.cost || '', notes: p.notes || [], src: p.src || '', id: d ? d.id : '', address: d ? d.address : '', short: d ? d.short : '', phone: d ? d.phone : '', lat: d ? d.lat : p.lat, lng: d ? d.lng : p.lng };
    }));
    // 2. Google Maps near the place: a few of each kind, the best known.
    const found = await Promise.all(f.qs.map((q) => provider.search(q, { lat, lng, radius: 25000, max: 3 }).catch(() => [])));
    const ids = [...new Set(found.flat())].filter((id) => !cur.some((c) => c.id === id)).slice(0, 14);
    const dets = await Promise.all(ids.map((id) => provider.details(id).catch(() => null)));
    const live = dets.filter((d) => d && !d.closed && Number.isFinite(d.lat) && !notFamily(d) && communityOk(d, false))
      .map((d) => ({ name: latin(d.name), kind: d.kind || '', type: typeOf(d), cost: '', notes: [], src: '', id: d.id, address: latin(d.address), short: latin(d.short), phone: d.phone, lat: d.lat, lng: d.lng }))
      .filter((d) => !f.type || d.type !== (f.type === 'indoor' ? 'outdoor' : 'indoor'))
      .filter((d) => hav(lat, lng, d.lat, d.lng) <= 30);
    const all = [...cur, ...live].map((x) => ({ ...x, mi: Number.isFinite(x.lat) ? Math.round(hav(lat, lng, x.lat, x.lng) * 10) / 10 : null }));
    const firstCur = all.slice(0, cur.length);
    const rest = all.slice(cur.length).sort((a, b) => (a.mi ?? 99) - (b.mi ?? 99));
    return [...firstCur, ...rest].slice(0, 15);
  }

  async function load(s, ctx, back) {
    let list = ctx.store ? await ctx.store.get(cacheKey(s)).catch(() => null) : null;
    if (!list || !Array.isArray(list.items)) {
      const items = await find(s).catch(() => []);
      list = { items };
      if (ctx.store && items.length) await ctx.store.set(cacheKey(s), list, TTL).catch(() => {});
    }
    log('outings', { step: 'found', n: list.items.length });
    if (!list.items.length) return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(`I did not find ${FILTERS[s.of].name} near ${s.oln} on Google Maps. For the frum trip guides for this area, press 8. Or choose another kind. ${FILTER_PROMPT}`));
    const tested = list.items.filter((x) => x.src).length;
    const head = `I found ${list.items.length}. ${FILTERS[s.of].free ? 'Many are free, but call to check. ' : ''}`;
    return card({ ...s, d: 'outr', oi: 0 }, ctx, list, head);
  }
  async function getList(s, ctx) { return ctx.store ? ctx.store.get(cacheKey(s)).catch(() => null) : null; }

  function card(s, ctx, list, pre = '') {
    const it = list.items[s.oi];
    if (!it) return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(`That was the last one. ${FILTER_PROMPT}`));
    const kind = it.kind ? `, ${it.kind}` : '';
    const type = it.type === 'indoor' ? ', indoors' : it.type === 'outdoor' ? ', outdoors' : it.type === 'both' ? ', indoors and outdoors' : '';
    const far = Number.isFinite(it.mi) ? ` ${aboutMi(it.mi).replace(/^./, (x) => x.toUpperCase())} from ${s.oln}, in a straight line.` : '';
    const cost = it.cost === 'free' ? ' Free, says ' + it.src + '.' : it.cost === 'paid' ? ' There is a charge, says ' + it.src + '.' : '';
    const notes = it.notes && it.notes.length ? ` From ${it.src}: ${it.notes.slice(0, 3).join('; ')}.` : '';
    const where = it.short ? ` At ${it.short}.` : '';
    const ph = it.phone ? ` Phone: ${slowPhone(it.phone)}.` : ' I do not have a phone number for it.';
    const notes1 = it.notes && it.notes.length ? ` From ${it.src}: ${it.notes[0]}.` : '';
    return ctx.menu(s, `${pre}${s.oi + 1} of ${list.items.length}. ${it.name}${kind}${type}.${far}${cost}${notes1}${it.phone ? '' : ' I do not have a phone number for it.'} ${CARD_SHORT}`, { timeout: 8 });
  }

  // The nearest kosher food and shul to an outing, from Google Maps.
  const FOOD_MI = 15;
  const SHUL_MI = 12;
  async function nearestFrum(it, ctx) {
    const k = `outnear:${Number(it.lat).toFixed(3)},${Number(it.lng).toFixed(3)}`;
    const hit = ctx.store ? await ctx.store.get(k).catch(() => null) : null;
    if (hit && hit.done) return hit;
    const near = { lat: it.lat, lng: it.lng, radius: 20000, byDistance: true, max: 4 };
    const [f, sh] = await Promise.all([provider.search('kosher restaurant', near).catch(() => []), provider.search('synagogue', near).catch(() => [])]);
    const [fd, sd] = await Promise.all([Promise.all(f.map((id) => provider.details(id).catch(() => null))), Promise.all(sh.map((id) => provider.details(id).catch(() => null)))]);
    // Google can return far-away places: kosher food within 15 miles, a shul within 12.
    const pick = (arr, ok, maxMi) => arr.filter((d) => d && !d.closed && Number.isFinite(d.lat) && /\p{Script=Latin}/u.test(d.name || '') && ok(d)).map((d) => ({ name: latin(d.name), phone: d.phone || '', mi: Math.round(hav(it.lat, it.lng, d.lat, d.lng) * 10) / 10 })).filter((d) => d.mi <= maxMi).sort((a, b) => a.mi - b.mi)[0] || null;
    const out = { food: pick(fd, (d) => /\bkosher\b/i.test(`${d.name} ${d.kind}`) || communityOk(d, true), FOOD_MI), shul: pick(sd, (d) => SHUL.test(`${d.name} ${d.kind}`) && !/reform|reconstructionist|conservative|messianic|humanistic|\btemple\b/i.test(`${d.name} ${d.kind}`), SHUL_MI), done: true };
    if (ctx.store && !require('./net').wasSlow()) await ctx.store.set(k, out, 7 * 24 * 3600).catch(() => {});
    return out;
  }

  async function cardKey(s, k, ctx, back, hooks) {
    const list = await getList(s, ctx);
    if (!list || !list.items || !list.items[s.oi]) return start(s, ctx, { lat: s.ola, lng: s.olo, label: s.oln }, 'That list expired. ');
    const it = list.items[s.oi];
    switch (k) {
      case '4': return s.oi + 1 < list.items.length ? card({ ...s, oi: s.oi + 1 }, ctx, list) : ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(`That was the last one. ${FILTER_PROMPT}`));
      case '6': return s.oi > 0 ? card({ ...s, oi: s.oi - 1 }, ctx, list) : card(s, ctx, list, 'This is the first one. ');
      case '5': return card(s, ctx, list);
      case '2': return ctx.menu(s, `${it.name}. ${it.address ? it.address.replace(/,?\s*(USA|United States)$/i, '') : 'I do not have its address'}. ${it.phone ? `The phone number is ${slowPhone(it.phone)}. Again: ${slowPhone(it.phone)}.` : 'I do not have a phone number for it.'} ${CARD_SHORT}`, { timeout: 10 });
      case '1':
        if (!it.id || !hooks.directionsTo) return ctx.menu(s, `I cannot get directions to this one. ${CARD_KEYS}`);
        return hooks.directionsTo(s, ctx, it.id, it.name);
      case '3': {
        if (!Number.isFinite(it.lat)) return ctx.menu(s, `I do not know where it is. ${CARD_KEYS}`);
        const n = await nearestFrum(it, ctx);
        ctx.log('outings', { step: 'near-frum' });
        const food = n.food ? `The nearest kosher food I found on Google Maps is ${n.food.name}, ${aboutMi(n.food.mi)} from it${n.food.phone ? `, phone ${slowPhone(n.food.phone)}` : ''}. Check the hechsher.` : 'I did not find kosher food within 15 miles of it on Google Maps. Bring food along.';
        const shul = n.shul ? ` The nearest shul is ${n.shul.name}, ${aboutMi(n.shul.mi)} from it${n.shul.phone ? `, phone ${slowPhone(n.shul.phone)}` : ''}.` : ' I did not find a shul within about 12 miles of it on Google Maps.';
        return ctx.menu(s, `${food}${shul} ${CARD_SHORT}`, { timeout: 10 });
      }
      case '7': {
        const num = usNum(it.phone);
        if (!num) return ctx.menu(s, `${it.phone ? 'I can only connect calls to numbers in the United States. ' : 'I do not have a phone number for it. '}${CARD_KEYS}`);
        if (!ctx.connect) return ctx.menu(s, `Connecting calls is turned off on your website, in Settings. ${CARD_KEYS}`);
        return ctx.connect({ ...s }, num, it.name) || ctx.menu(s, `I cannot call that number from here. ${CARD_KEYS}`);
      }
      case '8': return guides(s, ctx);
      case '*': return ctx.menu({ ...s, d: 'outf', oi: undefined, pg: 0 }, paged(FILTER_PROMPT));
      default: return card(s, ctx, list, 'That key is not an option. ');
    }
  }

  function guides(s, ctx, pre = '') {
    const g = guidesFor(Number(s.ola), Number(s.olo));
    const names = g.map((x) => x.name).join(', ');
    return ctx.menu({ ...s, d: 'outg' }, `${pre}Frum family trip guides for ${s.oln}: ${names}. To have the links emailed to you, press 1. To hear what each one has, press 2. To go back, press star.`, { timeout: 8 });
  }
  async function guidesKey(s, k, ctx, hooks) {
    const g = guidesFor(Number(s.ola), Number(s.olo));
    if (k === '2') return ctx.menu(s, `${g.slice(0, 4).map((x) => `${x.name}: ${String(x.covers).split(',').slice(0, 3).join(',')}.`).join(' ')} To have the links emailed, press 1. To go back, press star.`, { timeout: 8 });
    if (k === '1') {
      const to = (hooks.emailTo && hooks.emailTo()) || [];
      if (!to.length && hooks.addEmail) return hooks.addEmail(s, 'No one with an email address is in your address book yet. ', true);
      if (!to.length || !hooks.sendEmail) return guides(s, ctx, 'No one with an email address is in your address book yet. Add yourself on your website, under Settings. ');
      try {
        await hooks.sendEmail(to[0].email, `Family trip guides near ${s.oln}`, g.map((x) => `${x.name}: ${x.url}\n  ${x.covers}`).join('\n\n'));
        ctx.log('outings', { step: 'guides-email' });
        return guides(s, ctx, `Sent to ${to[0].name}. `);
      } catch { return guides(s, ctx, 'Sorry, the email did not go through. '); }
    }
    if (Number.isFinite(s.oi)) { const list = await getList(s, ctx); if (list && list.items[s.oi]) return card({ ...s, d: 'outr' }, ctx, list); }
    return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(FILTER_PROMPT));
  }

  // Routing, for maps.js (s.s === 'dir', s.d starting with 'out').
  async function key(s, k, ctx, back, hooks) {
    switch (s.d) {
      case 'outf': return k === '8' ? guides(s, ctx) : filterKey(s, k, ctx, back);
      case 'outr': return cardKey(s, k, ctx, back, hooks);
      case 'outg': return guidesKey(s, k, ctx, hooks);
      default: return back(s);
    }
  }
  async function render(s, opt, ctx, back) {
    switch (s.d) {
      case 'outload': return load(s, ctx, back);
      case 'outr': { const list = await getList(s, ctx); if (opt.help && list && list.items[s.oi]) return ctx.menu(s, `Help. ${CARD_KEYS}`, { timeout: 8 }); return list && list.items[s.oi] ? card(s, ctx, list) : ctx.menu({ ...s, d: 'outf', pg: 0 }, paged(FILTER_PROMPT)); }
      case 'outg': return guides(s, ctx, opt.help ? 'Help. ' : '');
      default: return ctx.menu({ ...s, d: 'outf', pg: 0 }, paged((opt.help ? 'Help. I find family outings on Google Maps, and frum trip guides for the area. ' : '') + FILTER_PROMPT));
    }
  }
  return { start, key, render };
}

module.exports = { createOutings, guidesFor, curatedNear, slowPhone, FILTERS };
