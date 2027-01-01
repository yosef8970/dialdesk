'use strict';
// What Dialjet's own lists know about a question, for the assistant (on the
// phone and in My phone). Before the AI answers, this looks in the owner's
// private storage and in the lists built into Dialjet:
//   - the community papers (news, events, simchas, yahrzeits, shiurim, ads),
//   - store prices from the papers,
//   - the owner's own phone directory (a number, when one is asked for),
//   - the gemach list (by item or gemach name only, one number),
//   - Dialjet's shul lists (a shul by name, with its listed times),
//   - Dialjet's local store list (name, kind and area; never a number).
// Every fact keeps where it came from and its date. The rules travel with the
// facts, so the AI says them too. Nothing here is logged.
const papers = require('./papers');
const prices = require('./commprices');
const directory = require('./directory');
const gemach = require('./gemach');
const L = require('./localdata');

const NUMBER = /\b(number|phone|telephone|call|contact|reach|dial)\b/i;
const PRICE = /\b(price|prices|cost|costs|cheap|cheaper|cheapest|how much|sale|on sale|deal|deals|going for)\b/i;
const GEMACH = /\b(gemach|gemachs|gmach|borrow|lend|lends|loan)\b/i;
const SHUL = /\b(shul|minyan|minyanim|daven|davening|shacharis|mincha|maariv|beis medrash|bais medrash|kloiz|shtiebel)\b/i;
const FILL = /^(?:what is|what's|whats|do you have|can you give me|give me|i need|tell me|find|get me|look up|the|a|an)\s+/i;

function target(q) {
  let t = String(q || '').toLowerCase().replace(/[?.!,]/g, ' ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i++) t = t.replace(FILL, '');
  return t.replace(/^(?:the )?(?:phone )?number (?:of|for) /, '').replace(/\b(?:phone )?number\b/g, ' ')
    .replace(/'s\b/g, '').replace(/\s+/g, ' ').trim();
}
const withTimeout = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateSay = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : ''; };
// A private person's phone number in a paper (lost and found, a simcha) is
// never handed on: numbers in passages are taken out.
const noPhones = (t) => String(t).replace(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, '[number]');

async function lookup(store, question, { home = '', lat, lng, ms = 2500 } = {}) {
  const q = String(question || '').slice(0, 300);
  if (!q.trim()) return '';
  const tasks = [];
  tasks.push(withTimeout(papers.find(store, q, 3).then((hits) => (hits || []).length
    ? `From the community papers (printed text; the assistant must judge if it really answers; details change):\n${hits.map((h) => `- ${h.paper}, ${dateSay(h.date)}, page ${h.page}: ${noPhones(h.text)}`).join('\n')}` : ''), ms));
  if (PRICE.test(q)) {
    const item = q.replace(/.*\b(?:price|prices|cost)\s+(?:of|for)\s+/i, '').replace(/\b(?:where|is|are|the|cheapest|cheaper|cheap|how much|does|do|cost|costs|price|on sale|deal|deals|going for|what|at|in|which|store|has)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (item) tasks.push(withTimeout(prices.find(store, item, 3).then((h) => (h || []).length ? `Store prices advertised in the community papers: ${prices.speak(h)}` : ''), ms));
  }
  if (NUMBER.test(q) && !GEMACH.test(q)) {
    const who = target(q).replace(/\b(?:call|contact|reach|dial|telephone|for|of|to)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const town = (who.match(/\b(?:in|at) ([a-z ]{3,30})$/) || [])[1] || '';
    const name = town ? who.replace(/\s+(?:in|at) [a-z ]{3,30}$/, '') : who;
    if (name.length >= 3) tasks.push(withTimeout(directory.find(store, name, town, 3).then((h) => (h || []).length ? `From the owner's own phone directory (up to three matches; read the name, town, source and number; say numbers can change; never a home address): ${directory.speak(h, name)}` : ''), ms));
  }
  if (GEMACH.test(q)) {
    tasks.push(withTimeout(gemach.load(store).then(({ items }) => {
      const hits = gemach.find(items || [], q, { home });
      if (!hits.length) return '';
      const g = hits[0];
      // A number printed without its area code is not guessed here.
      const ph = gemach.phones(g.p, g.a)[0];
      const num = ph && !ph.alt ? ph.n : '';
      return `From the owner's gemach list (give only this one gemach and one number; found by item, never by a person's name): ${g.n}${g.a ? `, ${g.a}` : ''}${g.w ? `, lends ${g.w}` : ''}${num ? `, number ${gemach.sayNumber(num)}` : ''}.`;
    }), ms));
  }
  if (SHUL.test(q)) {
    const said = q.replace(SHUL, ' ').replace(/\b(?:when|what|time|times|is|are|the|in|at|next|today|tomorrow|for|of)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (said.length >= 3) {
      // A town said at the end ("of Lakewood") narrows it; else the nearest to home.
      const w = said.split(' ');
      let town = '';
      for (let n = Math.min(3, w.length - 1); n >= 1 && !town; n--) { const t = w.slice(-n).join(' '); if (L.hasTown(t)) town = t; }
      const far = (x) => (Number.isFinite(lat) && Number.isFinite(lng) && x.lat != null ? Math.hypot(x.lat - lat, (x.lng - lng) * 0.77) : 9);
      // Near home first: every name word said must be in the shul's name.
      const nw = L.norm(town ? said.slice(0, said.length - town.length) : said).split(' ').filter((x) => x.length >= 3 && !/^(?:shul|congregation|cong|the|beis|bais|bet|medrash)$/.test(x));
      const fits = (x) => nw.length && nw.every((t) => L.norm(x.name).split(' ').some((y) => y.startsWith(t.slice(0, 5))));
      const inTown0 = (x) => !town || L.norm(`${x.city} ${x.community} ${x.area || ''} ${x.address || ''}`).includes(L.norm(town));
      const near = Number.isFinite(lat) ? L.listShulsNear(lat, lng, 25, 2000).filter((x) => fits(x) && inTown0(x)).sort((a, b) => a.km - b.km) : [];
      const inTown = (x) => !town || L.norm(`${x.city} ${x.community} ${x.area || ''}`).includes(L.norm(town));
      const pool = near.length ? near : L.shulsNamed(nw.join(' ') || said, { max: 60, town }).filter((x) => inTown(x) && fits(x)).sort((a, b) => far(a) - far(b));
      const named = pool.slice(0, 2);
      const lines = named.map((x) => {
        const t = Number.isFinite(lat) && Number.isFinite(lng) ? L.listTimes(x.name, lat, lng) : null;
        return `${x.name}${x.address ? `, ${x.address}` : ''}${x.city ? `, ${x.city}` : ''}${t ? `; listed times (${t.date}${t.from ? `, ${t.from}` : ''}): ${t.times}` : ''}`;
      });
      if (lines.length) tasks.push(Promise.resolve(`From Dialjet's shul lists (times change; say to confirm with the shul): ${lines.join(' | ')}`));
    }
  }
  // The coming minyanim, and family trips (src/shultimes.js, src/trips.js).
  if (/\b(minyan|minyanim|shacharis|mincha|maariv)\b/i.test(q) && Number.isFinite(lat) && Number.isFinite(lng)) {
    try {
      const T = require('./shultimes'), w = require('./localask').where(q, { lat, lng }), p = /shacharis/i.test(q) ? 's' : /mincha/i.test(q) ? 'm' : /maariv/i.test(q) ? 'a' : '', r = T.next(w.lat, w.lng, { p, km: 8 });
      if (r.list.length && !r.info.shabbos && !r.info.yomTov) tasks.push(Promise.resolve(`Coming minyanim ${w.name ? 'in ' + w.name : 'near home'} from Dialjet's printed lists (weekday times; say to confirm): ${r.list.slice(0, 6).map((x) => `${new Date(x.ms).toLocaleTimeString('en-US', { timeZone: r.info.tz, hour: 'numeric', minute: '2-digit' })} ${T.P[x.p]}, ${x.shul.name}${x.shul.address ? ', ' + x.shul.address : ''}${x.shul.date ? ` (list of ${x.shul.date})` : ''}`).join(' | ')}`));
    } catch { /* the rest still answers */ }
  }
  if (/\b(trips?|outings?|chol hamoed|zoo|museum|farm|boat ride|playground|hike|places? to go)\b/i.test(q)) {
    try {
      const T = require('./trips'), w = require('./localask').where(q, { lat, lng }), k = T.KINDS.find((x) => x[4] && !['old', 'park'].includes(x[0]) && x[4].test(q)), l = T.find({ lat: w.lat, lng: w.lng, kind: k ? k[0] : '', cost: /\bfree\b/i.test(q) ? 'free' : '', place: /indoor|rain/i.test(q) ? 'indoor' : '' }).slice(0, 5);
      if (l.length) tasks.push(Promise.resolve(`Family trips from Dialjet's trip guides, closest first (say to call first): ${l.map((x) => `${x.name}, ${[x.town, x.st].filter(Boolean).join(' ')}${x.mins != null ? ', ' + T.drive(x.km) : ''}${x.price ? ', ' + String(x.price).slice(0, 60) : ''} (${x.src}${x.year ? ', ' + x.year : ''})`).join(' | ')}`));
    } catch { /* the rest still answers */ }
  }
  const st = L.storeIn(q);
  // A town's name is not a store ("Boro Park").
  if (st && !L.hasTown(st.name) && !/shul|synagog/i.test(st.type || '')) tasks.push(Promise.resolve(`From Dialjet's local store list: ${st.name}, ${st.type || 'store'}${st.area ? `, in ${st.area}` : ''}.`));
  const parts = (await Promise.all(tasks)).filter(Boolean);
  return parts.join('\n\n').slice(0, 4500);
}

// What the AI is told about these facts.
const RULES = `Facts from Dialjet's own community lists may come with the question, inside <dialjet_lists>. Use them first when they answer the question, and just give the answer: do not name the list, paper or website it came from, unless the caller asks. For a time, price or event that may be old, say its date. They may not fit the question: use only what really answers it, and if none does, answer as usual. Say that details can change. Never read out a private person's home address or a number marked [number]. From the gemach list give one gemach and one number only. Never say a food or store is kosher because it is listed; never name a hechsher unless the source says it.`;

module.exports = { lookup, target, RULES, noPhones };
