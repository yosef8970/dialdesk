'use strict';
// The owner's own phone directory ("411"), from his own files (owner, N2 and
// 3D). The files themselves are private: scripts/load-directory.js reads them
// on the owner's computer and puts them only into his own storage (Twilio
// Sync). Nothing from them is ever in this code, a commit, a log or the
// public site. Every owner can load his own files the same way (setup guide).
//
// Rules (owner, N2): find a person or a business only by its name (never a
// reverse lookup by number); read the name, town, where it came from and the
// number, up to 3 matches; never call it and never save it; numbers marked
// "check" are not read until the owner has checked them on his website.
//
// Stored as small parts: "dir" (the index: sources, shard sizes) and
// "dir-<shard>-<n>", where a shard is the first two sounds of a name word.
const { sound, soundsLike } = require('./heard');

const KEY = 'dir';
const PART_CHARS = 12000;
// Flags on an entry.
const F = { check: 1, rav: 2, old: 4, noArea: 8, ad: 16, sure: 32, person: 64 };
// Kinds of business, from the name and the file's category ("a plumber in
// Lakewood"). Rabbonim, gemachim and the owner's personal listings are never
// found by kind: only by name (owner, 4a, D4).
const KINDS = [
  ['plumber', 'plumbers', /\bplumb(er|ers|ing)\b/],
  ['electrician', 'electricians', /\belectric(ian|ians|al contractor)?\b(?! (supply|supplies|bike))/],
  ['pharmacy', 'pharmacies', /\b(pharmacy|pharmacies|drugs?(store)?|chemist|apothecary)\b/],
  ['dentist', 'dentists', /\b(dentist|dentists|dental|orthodont\w*|dds)\b/],
  ['doctor', 'doctors', /\b(doctors?|physicians?|pediatric\w*|md|internal medicine|family medicine|medical (group|associates|care|office))\b/],
  ['optician', 'eyeglass stores', /\b(optical|optician|optometrist|eyeglass\w*|eye care|vision center)\b/],
  ['car service', 'car services', /\b(car service|taxi|cab|limo\w*|car (and|&) van|ride ?share)\b/],
  ['auto repair', 'auto repair shops', /\b(auto (repair|body|service)|automobile repair|collision|mechanic|tires?|service station)\b/],
  ['locksmith', 'locksmiths', /\blocksmiths?\b/],
  ['exterminator', 'exterminators', /\b(exterminat\w*|pest control)\b/],
  ['hvac', 'heating and air conditioning', /\b(hvac|heating|air condition\w*|boiler\w*)\b/],
  ['appliance', 'appliance stores and repair', /\bappliances?\b/],
  ['contractor', 'contractors', /\b(contractors?|construction|renovation\w*|remodel\w*|handyman|repairs)\b/],
  ['moving', 'movers', /\b(movers?|moving)\b/],
  ['cleaning', 'cleaning services', /\b(cleaning|cleaners|maid|carpet clean\w*)\b(?! store)/],
  ['caterer', 'caterers', /\b(caterer|caterers|catering)\b/],
  ['bakery', 'bakeries', /\b(bakery|bakeries|bake shop)\b/],
  ['pizza', 'pizza shops', /\bpizz(a|eria)\b/],
  ['restaurant', 'restaurants', /\b(restaurants?|grill|steakhouse|take ?out|sushi|cafe|bistro|deli)\b/],
  ['butcher', 'butchers', /\b(butchers?|meat market|meats)\b/],
  ['grocery', 'grocery stores', /\b(grocery|groceries|supermarket|food market|market place)\b/],
  ['fish', 'fish stores', /\b(fish (store|market)|seafood)\b/],
  ['seforim', 'seforim and Judaica stores', /\b(seforim|sefarim|judaica|bookstore|book store)\b/],
  ['sofer', 'sofrim', /\b(sofer|sofrim|stam|mezuzah? ?check\w*)\b/],
  ['shatnez', 'shatnez labs', /\bshatnez\b/],
  ['mikvah', 'mikvahs', /\bmikv(ah|aos|eh|ehs|ahs)\b/],
  ['wedding hall', 'halls', /\b(wedding|simcha|catering|banquet|party) halls?\b|\bhall\b/],
  ['jeweler', 'jewelers', /\bjewel(er|ers|ry|lery)\b/],
  ['clothing', 'clothing stores', /\b(clothing|boutique|apparel|shoes?|outfitters?|menswear|childrens wear|kids wear)\b/],
  ['wig', 'sheitel stores', /\b(sheitels?|wigs?)\b/],
  ['insurance', 'insurance agents', /\binsurance\b/],
  ['accountant', 'accountants', /\b(accountants?|accounting|cpa|tax prep\w*|bookkeep\w*)\b/],
  ['lawyer', 'lawyers', /\b(lawyers?|attorneys?|law (firm|office|group)|esq)\b/],
  ['real estate', 'real estate agents', /\b(real estate|realty|realtors?)\b/],
  ['printing', 'printers', /\b(printing|printers?|print shop)\b/],
  ['photographer', 'photographers', /\b(photograph\w*|photo studio|videograph\w*)\b/],
  ['florist', 'florists', /\b(florist|florists|flowers?)\b/],
  ['hardware', 'hardware stores', /\bhardware\b/],
  ['furniture', 'furniture stores', /\bfurniture\b/],
  ['travel', 'travel agents', /\b(travel agen\w*|travel|tours)\b/],
  ['therapist', 'therapists', /\b(therap\w*|counsel\w*|psycholog\w*|social worker)\b/],
  ['hospital', 'hospitals', /\b(hospital|medical center)\b/],
  ['school', 'schools', /\b(yeshiv\w*|school|cheder|talmud torah|bais yaakov|beis yaakov|mesivta|seminary)\b/],
  ['camp', 'summer camps', /\bcamps?\b/],
];
const KIND_BY = new Map(KINDS.map(([k, l]) => [k, l]));
// What kind of business a name (and its category) is, or ''.
function kindOf(name, cat = '') {
  const t = norm(`${name} ${cat}`);
  // Emergency numbers come only from the checked emergency list (owner, T32).
  if (/\b(gemach|gmach|gemachim|rabbon\w*|rebbes?|horaah|dayan\w*|beis din|bais din|hatz[oa]l\w*|chaverim|shomrim|emergency|hotline)\b/.test(t)) return '';
  // A piece of an ad, not a business name ("Sign up today:", "call now").
  const nm = String(name || '').trim();
  if (/[:©®]|^(sign up|call|book|order|visit|www|http|for |to |get |free )/i.test(nm) || norm(nm).replace(/[^a-z]/g, '').length < 4) return '';
  for (const [k, , re] of KINDS) if (re.test(t)) return k;
  return '';
}
// The kind said ("a plumber", "the pharmacies"), or ''.
function kindSaid(said) {
  const t = norm(said).replace(/\b(a|an|the|any|some|good|cheap|kosher|jewish|frum|heimish|near|nearby|closest|in|me|my|find|number|numbers|phone|of|for|please|is|there|who|what|whats)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > 4) return '';
  // Only the kind itself ("plumber"), not a name with it ("Greenbaum Pharmacy").
  for (const [k, , re] of KINDS) if (re.test(t) && !t.replace(new RegExp(re.source, 'g'), ' ').replace(/\b(store|stores|shop|shops|service|services|company|companies|place|places|s)\b/g, ' ').trim()) return k;
  return '';
}
const STOP = new Set('the a an of and or in at on for to by inc llc corp co ltd rabbi rav reb harav mr mrs ms dr r cong congregation khal kahal bais beis beth bet bes the office ofc main fax cell home tel phone number numbers ny nj usa new york jersey'.split(' '));

const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const words = (s) => norm(s).split(' ').filter((w) => w.length >= 2 && !STOP.has(w) && !/^\d+$/.test(w));
const shardOf = (w) => { const k = sound(w); return k.length >= 2 ? k.slice(0, 2) : ''; };
const phoneOk = (p) => /^\d{3}-?\d{3}-?\d{4}$|^\d{3}-?\d{4}$/.test(String(p).replace(/[().\s]/g, ''));
const tidyPhone = (p) => { const d = String(p).replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };

// The town of an address: "9 Garfield Rd #112, Monroe, NY 10950" -> "monroe".
function townOf(...xs) {
  for (const x of xs) {
    const s = String(x || '').trim();
    if (!s) continue;
    const m = s.match(/,\s*([A-Za-z .'-]{3,30}?),?\s+(?:NY|NJ|MD|MI|CO|PA|CT|FL|CA|OH|IL|QC|ON)\b/);
    if (m) return norm(m[1]);
    if (!/\d/.test(s)) return norm(s.replace(/^eretz yisroel\s*-\s*/i, '').split(/,| and /)[0]);
  }
  return '';
}

// The street of an address, for "Klein on Forest Avenue": "forest ave".
function streetOf(a) {
  const m = String(a || '').match(/^\s*\d+[a-z]?\s+([A-Za-z0-9 .'-]{3,40}?)(?:\s*[,#]|$)/i);
  return m ? norm(m[1]).replace(/\b(avenue)\b/g, 'ave').replace(/\b(street)\b/g, 'st').replace(/\b(road)\b/g, 'rd').replace(/\b(boulevard)\b/g, 'blvd') : '';
}

// One owner file (already parsed JSON) to entries:
// { n: name, al: [other ways to say it], t: town, p: [numbers], s: source, f: flags }.
// Knows the shapes of the files the owner uses; anything else with a name and
// a phone also works.
// Files mark an unsure number in different ways: check, checkNumber, verify,
// "(check)" after the number, or a note. Any of them hides it.
const yes = (v) => !!v && !/^(false|no|0)$/i.test(String(v));
const marked = (x) => yes(x.check) || yes(x.checkNumber) || yes(x.checkNumbers && x.checkNumbers.length !== 0 && x.checkNumbers) || yes(x.verify) || yes(x.needsCheck)
  || /\b(check|verify|outdated|not sure|unsure)\b/i.test(typeof x.note === 'string' ? x.note : '');
const markedPhone = (p) => (typeof p === 'string' ? /\b(check|verify)\b/i.test(p) : !!p && (marked(p) || /\b(check|verify)\b/i.test(`${p.number || p.phone || ''} ${p.label || ''}`)));

function entriesOf(data, label = '') {
  const out = [];
  const put = (e) => { e.p = (e.p || []).map(tidyPhone).filter((p) => p.length === 10 || p.length === 7); if (e.n && e.p.length) out.push(e); };
  // One entry's numbers: an unsure one goes in its own hidden entry, so the
  // sure ones are still found.
  const add = (e, raw = e.p) => {
    const num = (p) => (typeof p === 'string' ? p : p && (p.number || p.phone)) || '';
    const bad = (raw || []).filter(markedPhone); const good = (raw || []).filter((p) => !markedPhone(p));
    if (good.length) put({ ...e, p: good.map(num) });
    if (bad.length) put({ ...e, p: bad.map(num), f: (e.f || 0) | F.check });
  };
  const list = Array.isArray(data) ? data : data && (data.listings || data.entries || data.items);
  if (data && !Array.isArray(data) && Array.isArray(data.pages)) {
    // Community pages: English pages are lines ("Name 718-555-0100 (check)"),
    // Yiddish pages are listings with Yiddish names (the "names" file gives English).
    const src = data.title || label;
    for (const pg of data.pages) {
      let last = '';
      for (const line of pg.lines || []) {
        const ph = line.match(/(\(?\d{3}\)?[-. ]?)?\d{3}-\d{4}/g);
        const text = line.replace(/(\(?\d{3}\)?[-. ]?)?\d{3}-\d{4}/g, '').replace(/\(check\)/gi, '').trim();
        if (!ph) { if (text.length >= 3) last = text; continue; }
        const name = text.length >= 3 ? text : last;
        let f = /\(check\)/i.test(line) ? F.check : 0;
        if (ph.some((p) => p.replace(/\D/g, '').length === 7)) f |= F.noArea;
        add({ n: name, t: 'brooklyn', p: ph, s: src, f, c: pg.title || '' });
      }
    }
    return out;
  }
  if (!Array.isArray(list)) return out;
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    if (x.listings && x.phone && !x.name) {
      // A paper's "all listings" file: one number with the ads it appeared in.
      const last = x.listings[x.listings.length - 1] || {};
      const t = String(last.t || '').replace(/\s+/g, ' ').trim();
      add({ n: t.slice(0, 90), t: townOf(t), p: [x.phone], s: `${(x.papers || [])[0] || label} ${String(last.date || '').slice(0, 7)}`.trim(), f: F.ad | (marked(x) ? F.check : 0) });
      continue;
    }
    if (x.name_english || x.name_yiddish) {
      // The Brooklyn names file: read an English name only when it is sure.
      const nums = [x.phone, ...(x.more_numbers || [])].filter(Boolean);
      // The year the file itself gives ("from the 2023 Yiddish pages").
      const year = (String(data.about || '').match(/\b20\d\d\b/) || ['2026'])[0];
      add({ n: x.name_english, al: x.also_said || [], t: townOf(x.address, x.area) || 'brooklyn', p: nums, s: `Brooklyn Jewish Business Directory ${year}`, f: (year < '2025' ? F.old : 0) | (marked(x) || !x.name_sure || /\[/.test(x.name_english) ? F.check : 0) | (x.name_sure ? F.sure : 0), c: x.kind || '' });
      continue;
    }
    const phones = Array.isArray(x.phones) ? x.phones.filter(Boolean) : [x.phone, x.phone2].filter(Boolean);
    let f = marked(x) ? F.check : 0;
    if (x.type === 'rav' || x.type === 'beis horaah' || x.type === 'beis din' || /rabbon|dayan|horaah/i.test((x.lists || []).join(' '))) f |= F.rav;
    const place = x.place || x.area || x.city || '';
    if (/montreal/i.test(place)) f |= F.check; // to be confirmed first (owner)
    if (/everywherek/i.test(x.source || '') || /^(england|eretz|other)/i.test(place)) f |= F.old;
    add({ n: x.name, al: x.also_said || [], t: townOf(x.address, place), a: streetOf(x.address), p: phones, s: x.source || label, f, c: x.category || x.title || '' });
  }
  return out;
}

// Entries to stored parts: { dir: index, 'dir-<shard>-<n>': {e: [...]}, ... }.
function build(entries) {
  const sources = []; const srcIx = new Map();
  const seen = new Set(); const shards = new Map();
  for (const e of entries) {
    const id = norm(e.n) + '|' + e.p.join(',');
    if (seen.has(id)) continue;
    seen.add(id);
    if (!srcIx.has(e.s)) { srcIx.set(e.s, sources.length); sources.push(e.s); }
    const row = [e.n, e.t || '', e.p, srcIx.get(e.s), e.f || 0];
    row.push(e.al && e.al.length ? e.al.slice(0, 6) : 0);
    // Personal listings and rabbonim are found by name only, never by kind.
    const kind = e.f & (F.person | F.rav | F.check | F.ad) ? '' : kindOf(e.n, e.c);
    if (e.a || kind) row.push(e.a || '');
    if (kind) row.push(kind);
    const keys = new Set();
    const ws = e.f & F.ad ? words(e.n).slice(0, 6) : words([e.n, ...(e.al || [])].join(' '));
    for (const w of ws) { const k = shardOf(w); if (k) keys.add(k); }
    if (kind) keys.add('k_' + kind.replace(/ /g, '_'));
    for (const k of keys) { if (!shards.has(k)) shards.set(k, []); shards.get(k).push(row); }
  }
  const out = {}; const sizes = {};
  for (const [k, rows] of shards) {
    let part = []; let len = 0; let n = 0;
    for (const r of rows) {
      const l = JSON.stringify(r).length + 1;
      if (len + l > PART_CHARS && part.length) { out[`${KEY}-${k}-${n++}`] = { e: part }; part = []; len = 0; }
      part.push(r); len += l;
    }
    if (part.length) out[`${KEY}-${k}-${n++}`] = { e: part };
    sizes[k] = n;
  }
  out[KEY] = { v: 2, sources, sizes, n: seen.size, t: Date.now() };
  return out;
}

// Does one said word match a word of the name?
function wordHit(q, ws) {
  return ws.some((w) => w === q || (q.length >= 4 && w.startsWith(q)) || (q.length >= 4 && soundsLike(q, w)));
}

// Look up a name (and maybe a town). Returns up to `max` matches:
// [{ name, town, phones, source, rav, old, noArea }], numbers marked check left out.
async function find(store, said0, town = '', max = 3) {
  if (!store) return [];
  // "Klein on Forest Avenue": the street narrows it down.
  const sm = String(said0 || '').match(/^(.*?)\s+on\s+([a-z0-9 .'-]{3,40})$/i);
  const said = sm ? sm[1] : said0;
  const street = sm ? streetOf('1 ' + sm[2]) : '';
  const idx = await store.get(KEY).catch(() => null);
  if (!idx || !idx.sizes) return [];
  const q = words(said).filter((w) => w.length >= 2);
  if (!q.length) return [];
  // Read the shard of the longest (rarest) said word.
  const pick = [...q].sort((a, b) => b.length - a.length)[0];
  const k = shardOf(pick); const n = idx.sizes[k] || 0;
  if (!n) return [];
  const parts = await Promise.all(Array.from({ length: Math.min(n, 40) }, (_, i) => store.get(`${KEY}-${k}-${i}`).catch(() => null)));
  const tn = norm(town);
  const hits = [];
  for (const p of parts) for (const r of (p && p.e) || []) {
    const [name, t, phones, s, f, al, a] = r;
    if (street && !(a && (a.startsWith(street) || street.startsWith(a)))) continue;
    if (f & F.check) continue;
    const ws = words([name, ...(al || [])].join(' '));
    const got = q.filter((w) => wordHit(w, ws)).length;
    if (got < (q.length <= 2 ? q.length : q.length - 1)) continue;
    if (tn && !(t && (t.includes(tn) || tn.includes(t)))) continue;
    const exact = q.every((w) => ws.includes(w));
    hits.push({ exact, score: got * 10 + (exact ? 5 : 0) - (f & F.ad ? 8 : 0) - Math.abs(ws.length - q.length), name, town: t, phones, source: idx.sources[s] || '', rav: !!(f & F.rav), old: !!(f & F.old), noArea: !!(f & F.noArea), ad: !!(f & F.ad) });
  }
  hits.sort((a, b) => b.score - a.score);
  // An exact name beats a sound-alike ("Masbia", not "Matbia").
  if (hits.some((h) => h.exact)) for (let i = hits.length - 1; i >= 0; i--) if (!hits[i].exact) hits.splice(i, 1);
  const out = []; const seen = new Set();
  for (const h of hits) { const id = h.phones[0]; if (seen.has(id)) continue; seen.add(id); out.push(h); if (out.length >= max) break; }
  return out;
}

// Businesses of one kind, in a town if one is said ("a plumber in Lakewood").
// Up to max, the ones in that town first; never a personal listing, a rav,
// an ad or a number marked check.
async function findKind(store, said, town = '', max = 3) {
  const kind = kindSaid(said);
  if (!store || !kind) return { kind: '', hits: [] };
  const idx = await store.get(KEY).catch(() => null);
  const k = 'k_' + kind.replace(/ /g, '_');
  const n = idx && idx.sizes ? idx.sizes[k] || 0 : 0;
  if (!n) return { kind, hits: [] };
  const parts = await Promise.all(Array.from({ length: Math.min(n, 30) }, (_, i) => store.get(`${KEY}-${k}-${i}`).catch(() => null)));
  const tn = norm(town);
  const hits = []; const seen = new Set();
  for (const p of parts) for (const r of (p && p.e) || []) {
    const [name, t, phones, s, f] = r;
    if (f & (F.check | F.person | F.rav | F.ad)) continue;
    if (tn && !(t && (t.includes(tn) || tn.includes(t)))) continue;
    if (seen.has(phones[0])) continue;
    seen.add(phones[0]);
    hits.push({ name, town: t, phones, source: idx.sources[s] || '', noArea: !!(f & F.noArea), old: !!(f & F.old), sure: !!(f & F.sure) });
  }
  // Newer, surer listings first; old lists last.
  hits.sort((a, b) => (a.old - b.old) || (b.sure - a.sure) || a.name.localeCompare(b.name));
  return { kind, label: KIND_BY.get(kind), total: hits.length, hits: hits.slice(0, max) };
}
function speakKind(r, town) {
  if (!r.hits.length) return '';
  const where = town ? ` in ${title(town)}` : '';
  const lines = r.hits.map((h, i) => {
    const num = digits(h.phones[0]);
    const from = h.source ? ` From ${h.source}${h.old ? ', which may be old' : ''}.` : '';
    const area = h.noArea ? ' It was printed with no area code.' : '';
    return `Number ${i + 1}: ${h.name.slice(0, 60)}${h.town && !town ? ', ' + title(h.town) : ''}.${from} The number is ${num}. Again, ${num}.${area}`;
  });
  return `Your own directory has ${r.total} ${r.label}${where}. Here ${r.hits.length === 1 ? 'is one' : `are ${r.hits.length}`}. ${lines.join(' ')}${r.total > r.hits.length ? ' To hear more, say the name of the one you want, or say the town.' : ''} Details can change, so check before you go.`;
}

const digits = (p) => (p.length === 10 ? `${p.slice(0, 3).split('').join(' ')}, ${p.slice(3, 6).split('').join(' ')}, ${p.slice(6).split('').join(' ')}` : `${p.slice(0, 3).split('').join(' ')}, ${p.slice(3).split('').join(' ')}`);
const title = (s) => String(s).replace(/\b[a-z]/g, (c) => c.toUpperCase());

// What the phone says for the matches: the number slowly and twice.
function speak(hits, said) {
  if (!hits.length) return '';
  const lines = hits.map((h, i) => {
    const num = digits(h.phones[0]);
    const where = h.town ? `, ${title(h.town)}` : '';
    const from = h.source ? ` From ${h.source}${h.old ? ', which may be old' : ''}.` : '';
    const area = h.noArea ? ' It was printed with no area code; it may need 7 1 8.' : '';
    const rav = h.rav ? ' Numbers can change.' : '';
    return `${hits.length > 1 ? `Number ${i + 1}: ` : ''}${h.ad ? 'An ad: ' : ''}${h.name.slice(0, 60)}${where}.${from} The number is ${num}. Again, ${num}.${area}${rav}`;
  });
  return `I found ${hits.length === 1 ? 'one match' : `${hits.length} matches`} for ${said} in your own directory. ${lines.join(' ')}`;
}

module.exports = { KEY, F, KINDS, kindOf, kindSaid, streetOf, entriesOf, build, find, findKind, speak, speakKind, townOf, words, shardOf, phoneOk };
