'use strict';
// A question about davening, read as a whole (owner, Jan 1: "I asked about a
// minyan and it didn't understand anything I was saying"). When every word of
// the sentence is an asking word, a prayer, a shul, a day or a place, there is
// only one thing it can mean. Before, "I am looking for a minyan" looked for a
// place called "a minyan", and "find me a shul" for a shul called "me a".
//   read("um i need a minyan for mayriv near flatbush tonight")
//     -> { prayer: 'a', place: 'flatbush' }       null: not (only) that.
const A = require('./localask');
// "After nine", "at 8:30", "before seven thirty": { af } or { bf }, minutes of
// the day; which half of the day comes from the prayer.
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const TIME = new RegExp(`\\b(?:(at or after|after|past|later than|before|by|at|around|about|for) )?(?:like |about )?(${Object.keys(NUM).join('|')}|1[0-2]|[1-9])(?:[: ]?([0-5]\\d)| (thirty|fifteen|forty five|o'?clock))?(?: ?(a ?m|p ?m|in the morning|in the evening|at night|in the afternoon))?(?= |$)(?! towns?)`, 'g');
function timeIn(t, p) {
  // "The next one" is no time: a clock word has "at", "after", minutes or PM.
  const m = [...t.matchAll(TIME)].find((x) => x[1] || x[3] || x[4] || x[5]);
  if (!m) return null;
  const h0 = (NUM[m[2]] || Number(m[2])) % 12, mi = m[3] ? Number(m[3]) : { thirty: 30, fifteen: 15, 'forty five': 45 }[m[4]] || 0;
  const am = m[5] ? /^a|morning/.test(m[5]) : p === 's' ? h0 >= 4 && h0 < 12 : p === 'a' && h0 < 4 && h0 > 0 ? true : false;
  const min = (h0 + (am ? 0 : 12)) * 60 + mi + (am && p === 'a' ? 1440 : 0);
  return { text: m[0], amb: p === 'n' && !m[5] ? 1 : undefined, ...(m[1] === 'before' || m[1] === 'by' ? { bf: min } : /after|past|later/.test(m[1] || '') ? { af: min } : { af: min - 15, bf: min + 60 }), say: `${m[1] === 'before' || m[1] === 'by' ? 'before' : /after|past|later/.test(m[1] || '') ? 'after' : 'around'} ${h0 || 12}${mi ? `:${String(mi).padStart(2, '0')}` : ''} ${am ? 'A M' : 'P M'}` };
}
const SAID = [
  ['s', /\b(?:sh?a[ck]h?a?r[iy]s|sh?a[ck]h?a?r[iy][st]|shachar[ie]?[st]h?|shaharis|shaharit|shachrith|schacharis|schachris)\b/g],
  ['m', /\b(?:min[ck]h?ah?|mincheh|minche|minkha|min ?hah?|min cha|mint cha|minn? ?chah?|mean ?chah?|men ?chah?)\b/g],
  ['a', /\b(?:ma'?[ay]?ri[vb]|mar+iv|may ?riv|my ?riv|ma'?ariv|ma a?riv|arvit|arvis|a?ra?vis|maarev|mayrev|mairiv)\b/g],
];
const MINYAN = /\b(?:min ?y[aeiu]n(?:im|s)?|minions?|minyon(?:im|s)?|minyanim|min ?yonim|minyonim)\b/g;
const FILL = /\b(?:um+|uh+|er|hmm+|like|hi|hello|hey|please|thank you|thanks?|okay|ok|yes|yeah|so|well|listen|just|actually|maybe|sorry|sir|excuse me|you know|(?:can|could|would) you|tell me|let me know|i (?:would like|want|need) to know|do you know(?: of)?|i was wondering|help me)\b/g;
const DAY = /\b(?:for )?(?:today|tonight|tomorrow|right now|now|this (?:morning|afternoon|evening)|later|soon|right away)\b/g;
const HOME = /\b(?:(?:some(?:where|place) )?(?:(?:the )?(?:closest|nearest|close|near|next|by|around|in|at|near by|nearby)(?: to)?) (?:me|us|here|home|my (?:house|home|place|area|neighborhood|block)|our house|the (?:area|house|neighborhood)|where i am)|around here|near ?by|in the area|at home|over here|here)\b/g;
const WORDS = new Set(("minyan i we i'm i'll i've we're am is are was be there a an the any some another other one ones me us my to for of at in on by near and with what when when's what's where's where which who how about do does did can could will would want wants wanted need needs needed wanna gonna gotta got get getting find finding look looking search searching show give list have has had catch make missed miss go going time times o'clock start starts starting next last latest late coming closest nearest close every all each full shul shuls shul'n shtiebel shtiebels shteibel shteibels synagogue synagogues bais beis medrash daven davens davened davening daavening davenen pray praying prayer it still hear know name names available happening left possible that which's").split(' '));
const CORE = /\b(?:minyan|PRAYER|shuls?|shtiebels?|shteibels?|synagogues?|daven\w*|daaven\w*|(?:bais|beis) medrash)\b/;
const twice = (w) => w.filter((x, i) => x !== w[i - 1]);
function read(speech) {
  let t = ` ${String(speech || '').toLowerCase().replace(/[’`]/g, "'").replace(/([ap])\.\s?m\b\.?/g, '$1m').replace(/[^a-z0-9':]/g, ' ')} `.replace(/\s+/g, ' ');
  if (t.length > 160 || /\d{3}/.test(t.replace(/\b\d{1,2} ?[0-5]\d\b/g, ' '))) return null;
  t = ` ${twice(t.trim().split(' ')).join(' ')} `;
  for (let i = 0; i < 2; i++) t = t.replace(FILL, ' ').replace(/\s+/g, ' ');
  const found = new Set();
  for (const [p, re] of SAID) t = t.replace(re, () => { found.add(p); return 'PRAYER'; });
  if (found.size > 1) return null;
  const at = timeIn(t.trim(), [...found][0] || 'n');
  if (at) t = t.replace(at.text, ' ').replace(/\s+/g, ' ');
  if (/\d/.test(t)) return null;
  // "For my son", "my father": who it is for changes nothing.
  t = t.replace(/\b(?:for )?(?:my|our|the) (?:son|sons|father|father in law|brother|husband|boys?|kids|guests?|zaidy|tatty|uncle)\b/g, ' ');
  t = t.replace(MINYAN, 'minyan').replace(DAY, ' ').replace(/\s+/g, ' ');
  let home = false;
  t = t.replace(HOME, () => { home = true; return ' '; }).replace(/\s+/g, ' ').trim();
  t = twice(t.split(' ')).join(' ');
  let place = '';
  const m = /^(.*?)\s*\b(?:in|near|by|around|at|from|close to|next to|closest to|nearest to)\s+(?:the\s+)?([a-z' ]{2,40})$/.exec(t);
  if (m && !CORE.test(m[2])) { const w = A.place(m[2].trim()); if (w) { place = m[2].trim(); t = m[1]; } }
  // "Lakewood mincha", "Mincha Boro Park": the town first or last, with no "in".
  if (!place && !home) { const ws = t.split(' '); for (let n = 3; n >= 1 && !place; n--) { if (ws.length <= n) continue; for (const [a, b] of [[ws.slice(-n), ws.slice(0, -n)], [ws.slice(0, n), ws.slice(n)]]) { const p = a.join(' '); if (a.every((x) => !WORDS.has(x)) && CORE.test(b.join(' ')) && A.isHere(p)) { place = p; t = b.join(' '); break; } } } }
  if (!CORE.test(t)) return null;
  if (!t.split(' ').filter(Boolean).every((x) => x === 'PRAYER' || WORDS.has(x))) return null;
  // "Who", "how", "what is mincha", "how to daven": about davening, not where.
  if (/\b(?:who|how|about)\b/.test(t) || (/^(?:what|what's|what is|what's the)(?: is| are| does)?(?: a| the)? (?:PRAYER|minyan|shul|daven\w*)$/.test(t) && !home && !place)) return null;
  if (/\bname\b/.test(t)) return null;
  return { ...(at ? { at: { af: at.af, bf: at.bf, say: at.say, amb: at.amb } } : {}), prayer: [...found][0] || 'n', place: place || 'home', list: /\b(?:every|all|list|which|what|names) (?:of )?(?:the )?(?:shuls?|synagogues?|shtiebels?|minyan)\b/.test(t) };
}
module.exports = { read };
