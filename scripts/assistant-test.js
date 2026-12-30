#!/usr/bin/env node
'use strict';
// Five million practice questions for the Assistant (owner, Dec 30). Every
// question is a different sentence, and every answer is checked against the
// right one, worked out apart from the assistant: the number that was saved,
// the exact shkia of that day and place, the day and hour of a reminder, the
// town of a minyan, the filters of a trip. Questions that are not for the
// phone's own things must be left alone (they go to the ready answers or AI).
// All names, numbers and plans here are made up.
//
//   node scripts/assistant-test.js            5,000,000 questions (4 workers)
//   node scripts/assistant-test.js 20000      a smaller set
//   node scripts/assistant-test.js 20000 7    the same, from another start
// Not part of npm test; test/phoneown.test.js runs a fixed sample.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path');
const A = require('../src/localask');
const Z = require('../src/zmanim');
const T = require('../src/trips');
const { lookupZip } = require('../src/zips');
const { createMemoryStore } = require('../src/shop/store');
const F = require('../src/families');

const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (s) => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return 4294967296 * (2097151 & b) + (a >>> 0); };
const plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const DAYN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const PRE = ['', '', '', 'please ', 'hi ', 'can you tell me ', 'do you know ', 'tell me ', 'um ', 'quickly ', 'hey ', 'i want to know ', 'okay '];
const CMD = ['', '', '', 'please ', 'can you ', 'could you ', 'hey ', 'um ', 'okay ', 'can you please '];
const POST = ['', '', '', '?', ' please', ' please?', ' thanks', ' thank you', '.'];
const TOWN = [['Lakewood', '08701'], ['Monsey', '10952'], ['Boro Park', '11219'], ['Flatbush', '11230'], ['Williamsburg', '11211'], ['Teaneck', '07666'], ['Passaic', '07055'], ['Crown Heights', '11213'], ['Cedarhurst', '11516'], ['Far Rockaway', '11691'], ['Spring Valley', '10977'], ['Kiryas Joel', '10950'], ['Monroe', '10950'], ['Baltimore', '21201'], ['Bergenfield', '07621'], ['Fair Lawn', '07410'], ['Marine Park', '11234'], ['Toms River', '08753'], ['Jackson', '08527'], ['New Square', '10977'], ['Kew Gardens Hills', '11367'], ['Edison', '08817'], ['Howell', '07731'], ['Suffern', '10901'], ['Five Towns', '11559'], ['Lawrence', '11559'], ['Linden', '07036'], ['Clifton', '07012'], ['Englewood', '07631'], ['08701', '08701'], ['10952', '10952'], ['11219', '11219'], ['Staten Island', '10314'], ['Midwood', '11230']];
const FIRST = ['Moshe', 'Dovid', 'Yanky', 'Shloimy', 'Chaim', 'Yossi', 'Eli', 'Shmuel', 'Baruch', 'Aron', 'Zevi', 'Nachum', 'Pinchas', 'Yehuda', 'Binyamin', 'Ari', 'Yitzy', 'Mendy', 'Avi', 'Heshy'];
const LAST = ['Klein', 'Friedman', 'Weiss', 'Schwartz', 'Gross', 'Berger', 'Katz', 'Rosen', 'Adler', 'Stein', 'Levy', 'Green', 'Braun', 'Roth', 'Kaplan', 'Goldberg', 'Feldman', 'Horowitz', 'Lefkowitz', 'Teitelbaum', 'Grunwald', 'Fischer', 'Neuman', 'Landau', 'Pollak'];
const VERB = ['call', 'pay', 'email', 'visit', 'thank', 'meet', 'send a letter to', 'pick up the package from', 'return the book to', 'ask', 'bring the papers to', 'drop off the keys by', 'check in with', 'give the form to', 'order from'];
const WHO = ['the school', 'the bank', 'the landlord', 'the plumber', 'the office', 'my mother', 'my father', 'the electrician', 'the dentist', 'the tailor', 'the bakery', 'the yeshiva', 'my brother', 'the principal', 'the accountant', 'the cleaners', 'my neighbor', 'the driver', 'the mechanic', 'the grocery', ...FIRST.flatMap((f) => LAST.map((l) => `${f} ${l}`))];
const EVENT = ['dentist', 'haircut', 'parent teacher meeting', 'siyum', 'chavrusa', 'car inspection', 'plumber visit', 'eye doctor', 'staff meeting', 'vort', 'piano lesson', 'swimming lesson', 'interview', 'closing on the house', 'shiur', 'delivery of the couch', 'school play', 'siddur party', 'bank appointment', 'passport office'];
const ITEM = ['milk', 'eggs', 'bread', 'apples', 'sugar', 'flour', 'paper towels', 'batteries', 'potatoes', 'onions', 'rice', 'soap', 'garbage bags', 'grape juice', 'candles', 'tomatoes', 'cucumbers', 'light bulbs', 'napkins', 'cereal', 'chicken', 'fish', 'cheese', 'yogurt', 'oranges', 'bananas', 'carrots', 'tea', 'coffee', 'crackers'];
const OTHER = ['why is the {adj} {thing} {col}', 'how do I fix a {adj} {thing}', 'what is the best way to clean a {adj} {thing}', 'how do I write a letter about a {adj} {thing}', 'explain how a {adj} {thing} works', 'what should I say to a store that sent a {adj} {thing}', 'how much does a {adj} {thing} usually weigh', 'what is the difference between a {adj} {thing} and a {col} one', 'write a thank you letter for a {adj} {thing}', 'who invented the {adj} {thing}', 'how long does a {adj} {thing} last', 'translate {adj} {thing} to spanish', 'what does {col} {thing} mean', 'how do I store a {adj} {thing}', 'help me sell a {adj} {col} {thing}', 'is a {adj} {thing} worth it', 'what is {n} times {m}', 'how many {thing}s fit in {n} boxes of {m}', 'what is the capital of the country with a {col} flag', 'how do I spell {adj}', 'am I allowed to use a {adj} {thing} on shabbos', 'can I move a {col} {thing} on yom tov'];
const ADJ = ['broken', 'small', 'large', 'heavy', 'wooden', 'plastic', 'old', 'new', 'loud', 'wet', 'dirty', 'folding', 'electric', 'glass', 'metal', 'cheap', 'expensive', 'soft', 'rusty', 'round', 'portable', 'used', 'narrow', 'wide'];
const THING = ['chair', 'table', 'fridge', 'oven', 'washing machine', 'window', 'door', 'lamp', 'clock', 'fan', 'heater', 'printer', 'couch', 'shelf', 'mirror', 'faucet', 'sink', 'dryer', 'blender', 'toaster', 'radio', 'suitcase', 'umbrella', 'ladder', 'drill', 'hammer', 'pump', 'pipe', 'carpet', 'desk'];
const COL = ['blue', 'red', 'green', 'white', 'black', 'gray', 'yellow', 'brown', 'orange', 'silver'];
const TRIP = [['zoos', 'zoo'], ['farms', 'farm'], ['boat rides', 'boat'], ['museums', 'museum'], ['playgrounds', 'play'], ['trips', ''], ['outings', ''], ['places to go', ''], ['hikes', 'hike'], ['things to do', '']];
const FACT = [['shkia', 'shkia'], ['sunset', 'shkia'], ['plag', 'plag'], ['plag hamincha', 'plag'], ['chatzos', 'chatzos'], ['sunrise', 'neitz'], ['netz', 'neitz'], ['nightfall', 'tzeis'], ['tzeis', 'tzeis'], ['candle lighting', 'candles'], ['mincha gedola', 'mg'], ['alos', 'alos'], ['sof zman krias shema', 'shma']];

// A made up owner: people, families, plans.
async function world() {
  const store = createMemoryStore(), r = rng(99), ppl = [], fam = [], cal = [], today = '2027-01-04';
  let n = 0; const id = () => (++n).toString(16).padStart(12, '0'), num = () => `${['732', '845', '718', '201'][Math.floor(r() * 4)]}555${String(Math.floor(r() * 9000) + 1000)}`;
  LAST.forEach((l, i) => { FIRST.forEach((f, j) => { if ((i + j) % 3 === 0) ppl.push({ id: id(), n: `${f} ${l}`, ph: num() }); else if ((i + j) % 3 === 1) fam.push({ l, h: f, w: '', p: [['Home', num()]], a: `${10 + i} Main Street`, t: TOWN[(i + j) % 29][0] }); }); });
  for (let i = 0; i < 60; i++) cal.push({ id: id(), t: `${EVENT[i % EVENT.length]} ${i}`, d: plus(today, i % 14), h: i % 4 ? `${String(9 + (i % 9)).padStart(2, '0')}:${i % 2 ? '30' : '00'}` : '' });
  await store.set('ph-people', ppl); await F.save(store, fam, id); await store.set('ph-cal', cal);
  await store.set('ph-lists', [{ id: 'aaaaaaaaaaaa', n: 'Shopping', items: [] }]);
  return { c: { store, now: Date.parse('2027-01-04T15:00:00Z'), today, tz: 'America/New_York', lat: 41.116, lng: -74.074, home: 'Monsey' }, ppl, fam, cal, today };
}
const clean = (s) => s.replace(/\s+/g, ' ').trim(), low = (s) => String(s || '').toLowerCase();
const tel = (d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;

// Said the way people say it: no apostrophes, small letters, no question mark.
const rough = (s, r) => { let t = s; if (r() < 0.5) t = t.toLowerCase(); if (r() < 0.4) t = t.replace(/'/g, ''); if (r() < 0.15) t = t.toUpperCase(); if (r() < 0.2) t = t.replace(/ /g, () => (r() < 0.2 ? '  ' : ' ')); return t; };
const NUMW = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
// Questions with the same words that are about something else: never answered
// from the lists, and nothing is saved.
const TRICK = ['how long does {ks} take on a {day}', 'why do we say {ks} so {adj}ly', 'how do I teach my son {ks} with a {adj} {thing}', 'how much is a {adj} {thing} for a trip', 'how do I pack a {adj} {thing} for a trip', 'what is the price of a {adj} {thing} at the zoo', 'how do I set a reminder on my {adj} {thing}', 'what does a farm use a {adj} {thing} for', 'why does my {adj} {thing} show a number', 'what is the serial number of a {adj} {thing}', 'how do I write a note to {who} about the {thing}', 'what should I bring to {who} for a {day}', 'how do I cancel an appointment with {who} on {day}', 'how do I ask {who} for the {adj} {thing}', 'what is a good birthday gift for {who}', 'how many calories are in {item} and {item2}', 'how do I keep {item} fresh with a {thing}', 'recipe with {item} and {item2}', 'can I cook {item} together with {item2}', 'how do I add {item} to a cake without {item2}', 'what time does {who} close on {day}', 'what is the weather on {day} near a {adj} {thing}', 'how do I build a {adj} {thing} for a playground', 'how do I explain sunset to a child with a {adj} {thing}'];

// make(w, r) -> [group, sentence, check(answer) -> '' or what was wrong]
function make(w, r) {
  const pick = (a) => a[Math.floor(r() * a.length)], n = Math.floor(r() * 100), q = (s) => rough(clean(pick(PRE) + s + pick(POST)), r), cmd = (s) => rough(clean(pick(CMD) + s + pick(POST)), r);
  const dayOf = (k) => { const x = Math.floor(r() * (k || 9)); if (x === 0) return ['today', w.today]; if (x === 1 || x === 2) return ['tomorrow', plus(w.today, 1)]; const d = Math.floor(r() * 6); return [`${pick(['on ', '', 'this '])}${DAYN[d]}`, plus(w.today, (d - 1 + 7) % 7 || 7)]; };
  const hour = () => { const h = Math.floor(r() * 12) + 1, ty = r(); if (ty < 0.12) { const H = h >= 7 && h < 12 ? h : (h % 12) + 12; return [`at ${NUMW[h - 1]}${r() < 0.5 ? ' oclock' : ''}`, `${String(H).padStart(2, '0')}:00`]; } if (ty < 0.24) { const H = h >= 7 && h < 12 ? h : (h % 12) + 12, y = pick([['thirty', '30'], ['fifteen', '15']]); return [`at ${NUMW[h - 1]} ${y[0]}`, `${String(H).padStart(2, '0')}:${y[1]}`]; } if (ty < 0.3) { const e = pick(['in the morning', 'in the evening']), pm = /even/.test(e); return [`at ${h} ${e}`, `${String((h % 12) + (pm ? 12 : 0)).padStart(2, '0')}:00`]; } const m = pick([0, 0, 15, 30, 45, 5, 10, 20, 25, 35, 40, 50, 55]), pm = r() < 0.5; return [`at ${h}${m ? ':' + String(m).padStart(2, '0') : ''} ${pm ? 'pm' : 'am'}`, `${String((h % 12) + (pm ? 12 : 0)).padStart(2, '0')}:${String(m).padStart(2, '0')}`]; };
  if (n < 30) {
    const t = `${pick(VERB)} ${pick(WHO)}`, [ds, d] = dayOf(), [hs, h] = hour(), past = h <= '10:00', isToday = ds === 'today', monday = /monday/.test(ds);
    const s = pick([`remind me to ${t} ${ds} ${hs}`, `remind me ${ds} ${hs} to ${t}`, `set a reminder to ${t} ${ds} ${hs}`, `remind me to ${t} ${hs} ${ds}`]);
    return ['Reminders', cmd(s), (x) => { if (isToday && past) return x && !x.act && /already passed/.test(x.say) ? '' : 'a time that passed'; if (!x || !x.act || x.act.a !== 'phrem') return 'no reminder'; const f = x.act.f; if (!low(f.t).includes(low(t))) return `words "${f.t}"`; if (f.h !== h) return `hour ${f.h} not ${h}`; /* Monday, said on a Monday, is today if the hour is still ahead */ return f.d === (monday && !past ? w.today : d) ? '' : `day ${f.d} not ${d}`; }];
  }
  if (n < 40) {
    const e = `${pick(EVENT)} ${pick(['', 'with ' + pick(WHO), 'for ' + pick(FIRST)])}`.trim(), [ds, d] = dayOf(), [hs, h] = hour();
    return ['Calendar, adding', cmd(pick([`add ${e} to my calendar ${ds} ${hs}`, `put ${e} on my calendar ${ds} ${hs}`, `add ${e} ${ds} ${hs} to my calendar`])), (x) => (!x || !x.act || x.act.a !== 'phevent' ? 'no plan' : !low(x.act.f.t).includes(low(e)) ? `words "${x.act.f.t}"` : x.act.f.d !== d ? `day ${x.act.f.d} not ${d}` : x.act.f.h !== h ? `hour ${x.act.f.h} not ${h}` : '')];
  }
  if (n < 48) {
    const it = `${pick(ITEM)}${r() < 0.7 ? ' and ' + pick(ITEM) : ''}`, t = r() < 0.5 ? it : `${pick(VERB)} ${pick(WHO)}`, todo = t !== it || r() < 0.5;
    if (todo) return ['To do', cmd(pick([`add ${t} to my to do list`, `put ${t} on my to do list`, `add to my to do list ${t}`])), (x) => (!x || !x.act || x.act.a !== 'phtodo' ? 'no to do' : low(x.act.f.t).includes(low(t)) ? '' : `words "${x.act.f.t}"`)];
    return ['Lists', cmd(pick([`add ${it} to ${pick(['my', 'the'])} shopping list`, `put ${it} on ${pick(['my', 'the'])} shopping list`, `add to my shopping list ${it}`])), (x) => (!x || !x.act || x.act.a !== 'phlist' ? 'no list' : low(x.act.what) === it ? '' : `words "${x.act.what}"`)];
  }
  if (n < 53) { const t = `${pick(['the', 'my'])} ${pick(THING)} ${pick(['is in the', 'goes to the', 'came from the'])} ${pick(ADJ)} ${pick(['box', 'closet', 'store', 'room', 'garage', 'basement'])} ${pick(['', 'near ' + pick(WHO)])}`.trim(); return ['Notes', cmd(pick([`take a note that ${t}`, `make a note ${t}`, `write down that ${t}`, `add a note ${t}`])), (x) => (!x || !x.act || x.act.a !== 'phnote' ? 'no note' : low(x.act.f.text).includes(low(t)) ? '' : `words "${x.act.f.text}"`)]; }
  if (n < 63) {
    const own = r() < 0.5, x0 = own ? pick(w.ppl) : pick(w.fam), nm = own ? x0.n : `${x0.h} ${x0.l}`, ph = tel(own ? x0.ph : x0.p[0][1]), k = pick(['number', 'phone number', 'cell number', 'telephone number', 'home number']);
    return ['Numbers', q(pick([`what is ${nm}'s ${k}`, `what's ${nm}'s ${k}`, `what is the ${k} of ${nm}`, `${nm} ${k}`, `find the ${k} for ${nm}`, `i need ${nm}'s ${k}`, `give me the ${k} of ${nm}`, `look up ${nm}'s ${k}`, `do you have ${nm}'s ${k}`, `whats the ${k} for ${nm}`, `${nm}'s ${k}`, `can i have ${nm}'s ${k}`, `i'm looking for ${nm}'s ${k}`, `whats ${nm}'s ${k}`])), (a) => (!a ? 'no answer' : (a.rows || []).some((y) => y.s.includes(ph)) ? '' : 'another number')];
  }
  if (n < 68) {
    const [ds, d1] = dayOf(), d = /monday/.test(ds) ? w.today : d1, want = w.cal.filter((e) => e.d === d).map((e) => e.t);
    return ['Calendar, asking', q(pick([`what do i have ${ds}`, `what's on my calendar ${ds}`, `what is on my calendar ${ds}`, `what are my plans ${ds}`, `do i have anything ${ds}`, `what appointments do i have ${ds}`, `read my calendar for ${ds.replace('on ', '')}`])), (a) => (!a || !a.app || a.app[0] !== 'cal' ? 'no answer' : want.every((t) => (a.rows || []).some((y) => y.t === t)) && (a.rows || []).filter((y) => y.mi === 'calendar_month').length === want.length ? '' : 'other plans')];
  }
  if (n < 76) {
    const [ks, k] = pick([['shacharis', 's'], ['mincha', 'm'], ['maariv', 'a'], ['minyan', '']]), t = r() < 0.75 ? pick(TOWN) : null, wh = t ? `${pick(['in', 'near', 'around'])} ${t[0]}` : pick(['near me', 'near my home', '']), day = r() < 0.4 ? ' tomorrow' : '';
    const z = t && lookupZip(t[1]), s = pick([`when is the next ${ks} ${wh}${day}`, `next ${ks} ${wh}${day}`, `${ks} ${wh}${day}`, `what time is ${ks} ${wh}${day}`, `where can i daven ${ks} ${wh}${day}`, `find me a ${ks} ${wh}${day}`, `is there a ${ks} ${wh}${day}`, `list every ${ks} ${wh}${day}`, `${ks} times ${wh}${day}`, `what time's ${ks} ${wh}${day}`, `where is there a ${ks} ${wh}${day}`, `i need a ${ks} ${wh}${day}`, `minyan for ${ks} ${wh}${day}`, `what are the ${ks} times ${wh}${day}`, `${ks} ${t ? t[0] : ''}${day}`]);
    return ['Minyanim', q(s), (a) => { if (!a || !a.app || a.app[0] !== 'shul') return 'no answer'; if (t && !a.say.toLowerCase().includes((/^\d/.test(t[0]) ? z.city : t[0]).toLowerCase())) return `place: ${a.say.slice(0, 60)}`; if (k && !low(a.say).includes(ks)) return 'another tefilla'; if (day && !/tomorrow/.test(a.say)) return 'not tomorrow'; return (a.rows || []).every((y) => /^\d{1,2}:\d\d [AP]M, /.test(y.t)) ? '' : 'no times'; }];
  }
  if (n < 84) {
    const [ks, k] = pick(FACT), t = r() < 0.75 ? pick(TOWN) : null, z = t ? lookupZip(t[1]) : null, la = z ? z.lat : w.c.lat, lo = z ? z.lon : w.c.lng, day = r() < 0.4 ? ' tomorrow' : '';
    return ['Zmanim', q(pick([`when is ${ks}${t ? ' in ' + t[0] : ''}${day}`, `what time is ${ks}${t ? ' in ' + t[0] : ''}${day}`, `${ks} time${t ? ' in ' + t[0] : ''}${day}`, `what time is ${ks}${day}${t ? ' in ' + t[0] : ''}`, `whats the time of ${ks}${t ? ' in ' + t[0] : ''}${day}`, `what's ${ks}${t ? ' in ' + t[0] : ''}${day}`, `${ks}${t ? ' in ' + t[0] : ''}${day}`, `${ks}${t ? ' ' + t[0] : ''}${day}`])), (a) => {
      if (!a || !a.app || a.app[0] !== 'zmanim') return 'no answer'; let ms; const d0 = day ? 1 : 0;
      if (k === 'candles') { for (let i = d0; i < 9 && !Number.isFinite(ms); i++) ms = Z.dayInfo(la, lo, Date.parse(plus(w.today, i) + 'T17:00:00Z')).candles; } else ms = Z.dayInfo(la, lo, Date.parse(plus(w.today, d0) + 'T17:00:00Z')).t[k];
      const say = new Date(ms).toLocaleTimeString('en-US', { timeZone: w.c.tz, hour: 'numeric', minute: '2-digit' }); return a.say.includes(` ${say}.`) ? '' : `${a.say} not ${say}`;
    }];
  }
  if (n < 92) {
    const [ts, g] = pick(TRIP), t = r() < 0.5 ? pick(TOWN) : null, free = r() < 0.4, inn = r() < 0.4 ? pick(['indoor', 'outdoor']) : '', hr = r() < 0.5 ? pick([['an hour', 60], ['30 minutes', 30], ['2 hours', 120], ['90 minutes', 90], ['45 minutes', 45], ['3 hours', 180], ['one hour', 60]]) : null;
    const s = `${pick(['', 'find ', 'show me ', 'are there any ', 'list ', 'what are some ', 'looking for '])}${free ? 'free ' : ''}${inn ? inn + ' ' : ''}${ts}${hr ? ' within ' + hr[0] : ''}${t ? ` ${pick(['near', 'around'])} ${t[0]}` : pick(['', ' near me', ''])}`;
    return ['Trips', q(s), (a) => {
      if (!a || !a.app || a.app[0] !== 'trips') return 'no answer'; const z = t ? lookupZip(t[1]) : null, l = T.find({ lat: z ? z.lat : w.c.lat, lng: z ? z.lon : w.c.lng, ...(g ? { kind: g } : {}), ...(free ? { cost: 'free' } : {}), ...(inn ? { place: inn } : {}), ...(hr ? { max: hr[1] } : {}) });
      if (!l.length) return a.rows && a.rows.length ? 'should be none' : ''; return (a.rows || []).length === Math.min(6, l.length) && a.rows.every((y, i) => y.t === l[i].name) ? '' : `other trips (${l.length})`;
    }];
  }
  if (n < 96) {
    const [ks] = pick([['shacharis'], ['mincha'], ['maariv']]), s = pick(TRICK).replace('{ks}', ks).replace('{day}', pick(DAYN)).replace('{adj}', pick(ADJ)).replace('{thing}', pick(THING)).replace('{who}', pick(WHO)).replace('{item}', pick(ITEM)).replace('{item2}', pick(ITEM));
    return ['Trick questions, to be left alone', q(s), (a) => (a ? `answered by ${a.app ? a.app[0] : 'a list'}: ${a.say.slice(0, 40)}` : '')];
  }
  const s = pick(OTHER).replace(/\{adj\}/g, () => pick(ADJ)).replace(/\{thing\}/g, () => pick(THING)).replace(/\{col\}/g, () => pick(COL)).replace(/\{n\}/g, () => 2 + Math.floor(r() * 900)).replace(/\{m\}/g, () => 2 + Math.floor(r() * 900));
  return ['For the ready answers or the AI', q(s), (a) => (a ? `answered by ${a.app ? a.app[0] : 'a list'}` : '')];
}

async function part({ total, seed, i, n }) {
  const w = await world(), by = {}, seen = new Set(), bad = []; let done = 0, stale = 0; const want = Math.floor(total / n) + (i < total % n ? 1 : 0), r = rng(seed);
  // Each worker makes the same sentences and takes only its own share, so no sentence is counted twice.
  while (done < want && stale < 4e7) {
    const [g, s, check] = make(w, r), h = hash(low(s)); if (h % n !== i || seen.has(h)) { stale++; continue; } stale = 0; seen.add(h); done++;
    const x = by[g] = by[g] || { all: 0, right: 0, none: 0, wrong: 0, crash: 0 }; x.all++;
    let e; try { const a = await A.answer(s, w.c); e = check(a); if (!e) x.right++; else if (!a) x.none++; else x.wrong++; } catch (err) { x.crash++; e = 'CRASH ' + err.message; }
    if (e && bad.length < 4000) bad.push([g, s, e]);
    if (done % 100000 === 0) parentPort && parentPort.postMessage({ step: done });
  }
  return { by, bad, done };
}
module.exports = { part, world, make, rng };
if (!isMainThread && workerData && workerData.assistant) part(workerData).then((x) => parentPort.postMessage(x));
else if (require.main === module) {
  const total = Number(process.argv[2]) || 5000000, seed = Number(process.argv[3]) || 20261230, n = Math.min(4, Math.ceil(total / 2000)), t0 = Date.now(), steps = Array(n).fill(0);
  Promise.all(Array.from({ length: n }, (_, i) => new Promise((ok, no) => { const w = new Worker(__filename, { workerData: { assistant: 1, total, seed, i, n } }); w.on('message', (m) => { if (m.step) { steps[i] = m.step; if (i === 0) process.stderr.write(`${steps.reduce((a, b) => a + b, 0)} in ${Math.round((Date.now() - t0) / 1000)} s\n`); } else ok(m); }); w.on('error', no); }))).then((ps) => {
    const by = {}; for (const p of ps) for (const [g, x] of Object.entries(p.by)) { const y = by[g] = by[g] || { all: 0, right: 0, none: 0, wrong: 0, crash: 0 }; for (const k of Object.keys(x)) y[k] += x[k]; }
    const f = (v) => v.toLocaleString('en-US'), sum = Object.values(by).reduce((a, x) => { for (const k of Object.keys(x)) a[k] = (a[k] || 0) + x[k]; return a; }, {});
    const L = ['| What was asked | Questions | Right | No answer (goes on to the AI) | Wrong | Crash |', '|---|---|---|---|---|---|', ...Object.entries(by).sort((a, b) => b[1].all - a[1].all).map(([g, x]) => `| ${g} | ${f(x.all)} | ${f(x.right)} (${(100 * x.right / x.all).toFixed(3)}%) | ${f(x.none)} | ${f(x.wrong)} | ${x.crash} |`), `| **All** | **${f(sum.all)}** | **${f(sum.right)} (${(100 * sum.right / sum.all).toFixed(3)}%)** | ${f(sum.none)} | ${f(sum.wrong)} | ${sum.crash} |`];
    console.log(L.join('\n')); console.log(`\n${Math.round((Date.now() - t0) / 1000)} seconds, every sentence different.`);
    const bad = ps.flatMap((p) => p.bad), out = path.join(__dirname, '..', 'build', 'assistant-misses.tsv');
    try { require('fs').mkdirSync(path.dirname(out), { recursive: true }); require('fs').writeFileSync(out, bad.map((x) => x.join('\t')).join('\n')); } catch { /* only for reading */ }
    const kind = {}; for (const [g, s, e] of bad) { const k = `${g}: ${e.replace(/[\d:]+/g, '#').slice(0, 40)}`; (kind[k] = kind[k] || []).push(s); }
    for (const [k, l] of Object.entries(kind).sort((a, b) => b[1].length - a[1].length).slice(0, 25)) console.log(`${l.length}  ${k}\n     ${l.slice(0, 5).join('\n     ')}`);
  });
}
