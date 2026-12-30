'use strict';
// The clothing on the owner's other website, dressthemwell.com, read live
// for the Clothing app of My phone (src/shop/phonewear.js). That website is
// the only place where pieces are added or changed; nothing is copied here.
//   - Only what that website itself shows is shown: its own tznius minimum,
//     its photo check and its list of stores that are on.
//   - Then every word passes this phone's filter too.
//   - A photo is used only when that website marked it "garment only", with
//     no person, it was also looked at here (photosok.js), and it comes from
//     one of the few picture addresses in PHOTO_HOSTS.
//     Anything else, and any cropped photo of a person, is drawn instead.
const decency = require('./decency');
const { seen } = require('./photosok');
const HOST = 'https://dressthemwell.com';
const FRESH = 20 * 60000;
// Where the clothing photos come from: that website and its stores' own
// picture servers. Only the Clothing pages may load them (web.js, cspFor).
const PHOTO_HOSTS = ['dressthemwell.com', 'image.uniqlo.com', 'slimages.macysassets.com', 'assets.theplace.com', 'content.gapinc.com', 'i5.walmartimages.com', 'image.hm.com'];
const WHO = { women: 'Women', girls: 'Girls', boys: 'Boys', baby: 'Baby and toddler' };
const KIND = { skirt: 'Skirts', dress: 'Dresses', top: 'Tops and shells', layer: 'Sweaters and layers', coat: 'Coats and rainwear', shirt: 'Shirts', pants: 'Pants', baby: 'Sets and one-pieces', acc: 'Head coverings and more' };
const COLOR = { black: '#1d1d22', white: '#f6f6f4', cream: '#eadfc6', grey: '#9a9ca6', navy: '#1f2f5c', camel: '#b98a55', blue: '#4a78bd', teal: '#1f8a86', green: '#3f7d4e', plum: '#6b2d5b', pink: '#e59ab0', purple: '#7a58b5', yellow: '#e8bf3a', red: '#b5342f' };
const SLEEVE = ['Sleeveless', 'Cap sleeve', 'Elbow sleeve', 'Three-quarter sleeve', 'Long sleeve'];
const HEM = ['Above the knee', 'At the knee', 'Below the knee', 'Midi', 'Maxi'];
const NECK = ['Low or V-neck', 'Scoop neck', 'Crew neck', 'High neck'];
const FOR = { shabbos: 'Shabbos', yomtov: 'Yom Tov', school: 'School', simcha: 'Simcha', everyday: 'Every day', winter: 'Winter', summer: 'Summer', rain: 'Rain' };
const NOT = /\b(sheer|see[- ]?through|strapless|bandeau|tube top|halter|backless|open back|off[- ]the[- ]shoulder|cold[- ]shoulder|cut[- ]?outs?|plunge|plunging|low[- ]cut|bodycon|body[- ]con|mini|micro|bikini|crop(ped)? top|slit|split hem|thigh[- ]high|lingerie|bras?|bralettes?|panty|panties|underwear|briefs|swim\w*|leggings?)\b/i;

const words = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const cents = (v) => { const n = Math.round(Number(v) * 100); return v != null && v !== '' && n >= 0 && n < 1e6 ? n : null; };
const step = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : null);
const list = (v, n, len) => (Array.isArray(v) ? v.map((x) => words(x, len)).filter(Boolean).slice(0, n) : []);

// Whose sleeve, hem and neckline are checked.
const covers = (i) => (i.w === 'women' || i.w === 'girls') && ['skirt', 'dress', 'top', 'layer'].includes(i.c);
// What is short of a standard { sl, ln, nk }, and what the store does not say.
function check(i, std) {
  const no = [], ask = [];
  if (!covers(i)) return { no, ask };
  const one = (on, v, min, name, say) => { if (!on) return; if (v === null) ask.push(name); else if (v < min) no.push(say[v].toLowerCase()); };
  one(['top', 'dress', 'layer'].includes(i.c), i.sl, std.sl, 'sleeve length', SLEEVE);
  one(['skirt', 'dress'].includes(i.c), i.ln, std.ln, 'length', HEM);
  one(['top', 'dress'].includes(i.c), i.nk, std.nk, 'neckline', NECK);
  return { no, ask };
}

// The same size has many names: "L (10/12)" is L, 10 and 12; "Age12-18M(80)"
// is 12-18M; "3 YRS" is 3 and 3T. A number of 50 or more is centimeters.
function sizesOf(label) {
  let s = String(label).toUpperCase().replace(/\((\d+)\)/g, (m, n) => (Number(n) >= 50 ? '' : m)).replace(/\s+/g, ' ').trim();
  if (/ONE SIZE/.test(s)) return ['One size'];
  if (/^(NB|NEWBORN|UP TO 7)/.test(s)) return ['Newborn'];
  const mo = /(\d+)(?:\s*-\s*(\d+))?\s*(?:M|MOS?|MONTHS?)\b/.exec(s);
  if (mo) return [mo[2] ? `${mo[1]}-${mo[2]}M` : `${mo[1]}M`];
  const out = new Set(), l = /^(XXS|XS|S|M|L|XL|XXL|XXXL|[2-5]XL|[1-5]X)(?![A-Z0-9])/.exec(s);
  if (l) { out.add({ '2XL': 'XXL', '3XL': 'XXXL' }[l[1]] || l[1]); s = s.slice(l[1].length); }
  s = s.replace(/(\d+)\s*\/\s*(\d+)T/g, '$1T $2T').replace(/6X\b/g, () => { out.add('6X'); return ''; });
  const small = /YRS?|AGE/.test(s);
  for (const m of s.matchAll(/(\d+)(?:\s*-\s*(\d+))?\s*(T?)/g)) {
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    for (let n = a; n <= b && n - a < 20; n++) { if (!m[3]) out.add(String(n)); if (m[3] || (small && n <= 6)) out.add(n + 'T'); }
  }
  return [...out];
}
const LETTER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', '5XL'];
const sizeAt = (z) => (z === 'Newborn' ? 0 : /M$/.test(z) && /^\d/.test(z) ? 1 + parseInt(z, 10) : /T$/.test(z) ? 100 + parseInt(z, 10) : LETTER.includes(z) ? 300 + LETTER.indexOf(z) : /^\dX$/.test(z) && z !== '6X' ? 400 + parseInt(z, 10) : z === '6X' ? 206.5 : /^\d+$/.test(z) ? 200 + Number(z) : 900);

// The address of a photo that shows only the garment, or ''.
function photo(d) {
  const v = String(d.imgv || '');
  if (!/garment[\s-]*only/i.test(v) || /cropped|model photo|not garment|hidden/i.test(v) || (d.imgk && d.imgk !== 'edited')) return '';
  if (typeof d.img !== 'string' || d.img.length > 300) return '';
  try { const u = new URL(d.img); return u.protocol === 'https:' && !u.port && !u.username && !u.password && PHOTO_HOSTS.includes(u.hostname) ? u.href : ''; } catch { return ''; }
}

function clean(id, d, stores, min) {
  if (!/^[A-Za-z0-9-]{3,60}$/.test(id) || !d || typeof d !== 'object') return null;
  if (!Object.hasOwn(WHO, d.w) || !Object.hasOwn(KIND, d.c)) return null;
  const n = words(d.n, 90), p = cents(d.p), st = words(d.st, 40), shop = stores.get(st.toLowerCase()) || {};
  if (!n || !p || shop.on === false) return null;
  if (!/garment[\s-]*only|cropped model photo|edited presentation/i.test(String(d.imgv || ''))) return null; // no photo it approved: that website does not show it either
  const i = { id, n, w: d.w, c: d.c, p, st, col: Object.hasOwn(COLOR, d.col) ? d.col : '', cn: words(d.cn, 40), sl: step(d.sl, 5), ln: step(d.ln, 5), nk: step(d.nk, 4), sz: list(d.sz, 24, 24), out: list(d.szo, 24, 24), fab: words(d.fab, 160), tg: list(d.tg, 9, 12).map((x) => x.replace('yom tov', 'yomtov')).filter((x) => Object.hasOwn(FOR, x)), about: words(d.desc || d.en, 300), promo: words(d.promo, 160), rf: words(d.rf || shop.rf || shop.returns, 320), under: d.cov === 'layer', grp: words(d.grp, 60), add: /^\d{4}-\d\d-\d\d/.test(String(d.added)) ? String(d.added).slice(0, 10) : '', rt: Number(d.rt) > 0 && Number(d.rt) <= 5 ? Math.round(d.rt * 10) / 10 : 0, rc: Math.max(0, Math.floor(Number(d.rc)) || 0), chk: Date.parse(d.pchk || d.seen) || 0 };
  // A store's own color code (LTBLUOXFRD) is not a word: say the plain color.
  if (/^[A-Z0-9 /&.'-]+$/.test(i.cn)) i.cn = i.cn.split(/[ /]+/).some((w) => w.length > 9 || (w.length > 3 && !/[AEIOU]/.test(w))) ? i.col.replace(/^./, (c) => c.toUpperCase()) : i.cn.toLowerCase().replace(/(^|[ /-])[a-z]/g, (c) => c.toUpperCase());
  const pic = photo(d); i.img = pic && seen(pic) ? pic : ''; if (pic && !i.img) i.unseen = pic;
  const was = cents(d.pw); i.was = was && was > p ? was : 0;
  i.sh = cents(d.sh); i.fs = cents(d.fs); i.member = shop.fsNoMember !== true;
  try { const u = new URL(d.url), own = [shop.site, shop.url].map((x) => { try { return new URL(x).hostname.replace(/^www2?\./, ''); } catch { return ''; } }).filter(Boolean); if (u.protocol === 'https:' && own.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) i.url = u.origin + u.pathname + (/pid=|colorDisplayCode=|ID=/i.test(u.search) ? u.search : ''); } catch { /* no address to show */ }
  if (i.url && (i.url.length > 300 || decency.badHost(new URL(i.url).hostname))) i.url = '';
  if ((d.w === 'women' || d.w === 'girls') && d.c === 'pants') return null;
  if (check(i, min).no.length) return null;
  const all = [n, i.cn, i.fab, i.about, i.promo, st].join('. ');
  if (NOT.test(`${n} ${i.about}`) || decency.badText(all) || require('./shop/plan').blocked(n)) return null;
  i.fit = [...new Set(i.sz.filter((z) => !i.out.includes(z)).flatMap(sizesOf))];
  i.find = `${n} ${i.about} ${i.cn} ${i.col} ${i.fab} ${st} ${WHO[i.w]} ${KIND[i.c]} ${i.tg.map((x) => FOR[x]).join(' ')}`.toLowerCase();
  return i;
}

const MADE = new WeakMap(); // one copy for each way of reaching the internet
// { items, stores, min, at, old } or null when that website does not answer.
async function load({ fetchImpl, now = Date.now }) {
  const had = MADE.get(fetchImpl);
  if (had && had.data && now() - had.data.at < FRESH) return had.data;
  if (had && had.busy) return had.busy;
  const get = async (c) => {
    const r = await fetchImpl(`${HOST}/api/list?c=${c}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
    if (!r.ok) throw new Error('status ' + r.status);
    const j = await r.json();
    if (!j || !Array.isArray(j.rows)) throw new Error('no rows');
    return j.rows.filter((x) => x && typeof x.id === 'string' && x.d && typeof x.d === 'object');
  };
  const busy = (async () => {
    try {
      const [rows, st, cf] = await Promise.all([get('products'), get('stores'), get('config')]);
      const floor = ((cf.find((x) => x.id === 'site') || {}).d || {}).floor || {};
      const at = (k, n) => (Number.isInteger(floor[k]) && floor[k] >= 1 && floor[k] < n ? floor[k] : 1);
      const min = { sl: at('sl', 5), ln: at('ln', 5), nk: at('nk', 4) };
      const stores = new Map(st.map((x) => [words(x.d.name, 40).toLowerCase(), x.d]));
      const items = rows.map((x) => { try { return clean(x.id, x.d, stores, min); } catch { return null; } }).filter(Boolean);
      if (!items.length) throw new Error('nothing to show');
      const data = { items, min, at: now(), by: new Map(items.map((i) => [i.id, i])) };
      MADE.set(fetchImpl, { data });
      return data;
    } catch { // the last good copy, if there is one, said to be older
      if (had && had.data) { MADE.set(fetchImpl, { data: had.data }); return { ...had.data, old: true }; }
      MADE.delete(fetchImpl);
      return null;
    }
  })();
  MADE.set(fetchImpl, { ...(had || {}), busy });
  return busy;
}
module.exports = { PHOTO_HOSTS, photo, load, clean, check, covers, sizesOf, sizeAt, WHO, KIND, COLOR, SLEEVE, HEM, NECK, FOR };
