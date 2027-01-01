'use strict';
// Fixing one word of what was heard (owner, Jan 1). "How much are members":
// the caller then says "pampers", "no, pampers", "not members, pampers" or
// "I said pampers". The word he means is found by its sound, the sentence is
// mended, and when it is not clear which word he means, he is asked. Nothing
// here guesses: a fix is made only when one word stands out.

const norm = (t) => String(t || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9'&. ]/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
const split = (t) => norm(t).split(' ').filter(Boolean);

// ---- How a word sounds ----
const CACHE = new Map();
function sound(w) {
  const k = String(w).toLowerCase();
  if (CACHE.has(k)) return CACHE.get(k);
  let s = k.replace(/[^a-z0-9]/g, '');
  const NUM = ['ziro', 'wan', 'tu', 'tri', 'for', 'fayv', 'siks', 'sevn', 'eyt', 'nayn'];
  s = s.replace(/\d/g, (d) => NUM[d]);
  s = s.replace(/tch/g, 'C').replace(/sch/g, 'S').replace(/ch/g, 'C').replace(/sh/g, 'S').replace(/th/g, 'T').replace(/ph/g, 'f').replace(/wh/g, 'w').replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/mb$/, 'm')
    .replace(/ough|augh/g, 'o').replace(/igh/g, 'ay').replace(/tion|sion/g, 'Sn').replace(/ck/g, 'k').replace(/dg(?=[eiy])/g, 'j').replace(/qu/g, 'kw').replace(/x/g, 'ks').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/q/g, 'k')
    .replace(/(.)\1+/g, '$1');
  if (s.length > 3) s = s.replace(/([^aeiou])e(s?)$/, '$1$2').replace(/([^aeiou])ed$/, '$1d');
  s = s.replace(/ou|ow|au|aw/g, 'o').replace(/ee|ea|ie|ey|ei|y(?=$|[^aeiou])/g, 'i').replace(/ai|ay/g, 'e').replace(/oo|ue|ew|ui/g, 'u').replace(/oa/g, 'o');
  if (CACHE.size > 60000) CACHE.clear();
  CACHE.set(k, s);
  return s;
}
const VOW = new Set(['a', 'e', 'i', 'o', 'u']);
const NEAR = {};
for (const [g, c] of [['pb', 0.3], ['bm', 0.45], ['pm', 0.45], ['td', 0.3], ['kg', 0.3], ['sz', 0.2], ['sS', 0.35], ['SC', 0.35], ['Cj', 0.35], ['fv', 0.3], ['fT', 0.35], ['vb', 0.45], ['sT', 0.45], ['mn', 0.35], ['lr', 0.5], ['kC', 0.5], ['hC', 0.5], ['hk', 0.5], ['dT', 0.4], ['tT', 0.4], ['wv', 0.4], ['wr', 0.6], ['lw', 0.6], ['zj', 0.5], ['tC', 0.5], ['tk', 0.6], ['pt', 0.65], ['pk', 0.65], ['bg', 0.65], ['bd', 0.65], ['dg', 0.65], ['nl', 0.65], ['nd', 0.6], ['pf', 0.55], ['yi', 0.2], ['yj', 0.5]]) { NEAR[g[0] + g[1]] = c; NEAR[g[1] + g[0]] = c; }
const swap = (a, b) => (a === b ? 0 : VOW.has(a) && VOW.has(b) ? 0.3 : NEAR[a + b] || 1);
const drop = (a) => (VOW.has(a) ? 0.4 : a === 'h' || a === 'w' || a === 'y' ? 0.5 : 0.8);
// The same costs as tables of letter numbers: a big list is compared fast.
const SWAP = new Float64Array(128 * 128), DROP = new Float64Array(128);
for (let i = 0; i < 128; i++) { const a = String.fromCharCode(i); DROP[i] = drop(a); for (let j = 0; j < 128; j++) SWAP[i * 128 + j] = swap(a, String.fromCharCode(j)); }
let P = new Float64Array(80), C = new Float64Array(80);
// 0 = the same sound, 1 = nothing in common. Past `most` it stops counting (1).
function apart(a, b, most = 1) { return soundApart(sound(a), sound(b), most); }
function soundApart(x, y, most = 1) {
  if (!x || !y) return 1;
  if (x === y) return 0;
  const n = x.length, m = y.length, big = n > m ? n : m;
  if (Math.abs(n - m) > big * 0.6) return 1;
  if (m >= P.length) { P = new Float64Array(m + 20); C = new Float64Array(m + 20); }
  const stop = most * big + 1e-9;
  let p = P, c = C; p[0] = 0;
  for (let j = 1; j <= m; j++) p[j] = p[j - 1] + DROP[y.charCodeAt(j - 1) & 127];
  for (let i = 1; i <= n; i++) {
    const xi = x.charCodeAt(i - 1) & 127, dx = DROP[xi], row = xi * 128;
    let low = c[0] = p[0] + dx;
    for (let j = 1; j <= m; j++) {
      const yj = y.charCodeAt(j - 1) & 127;
      let v = p[j - 1] + SWAP[row + yj]; const u = p[j] + dx, l = c[j - 1] + DROP[yj];
      if (u < v) v = u; if (l < v) v = l;
      c[j] = v; if (v < low) low = v;
    }
    if (low > stop) return 1;
    const t = p; p = c; c = t;
  }
  const d = p[m] / big; return d < 1 ? d : 1;
}

// Words that are never the one he means, unless he says so himself.
const SMALL = new Set('a an the is are am was were be do does did i me my we you he she it they to of for in on at by and or not no with from what when where who how which much many can could will would please say said mean meant that this these those there'.split(' '));

// Words that carry the question ("add", "price", "near", "tomorrow"). Never
// taken out together with the word beside them.
const FRAME = new Set('add buy order get find need want compare makes make price prices cost costs case box boxes bag bottle pack cheapest popular best most come comes sizes size list next near by until tomorrow today tonight now time directions far traffic number call email remind tell way will late open closed close weather store stores shop between versus one two three four five six seven eight nine ten first last new some any all who whose me my mine our your again then than also bill pay line lighting'.split(' '));
// Where in the sentence the word belongs, by sound. { i, n, d } or null.
// second is how close the next best place is.
const AFTER = /^(?:in|to|near|from|around)$/;
function place(ws, to, k0 = '') {
  const k = split(to).length;
  const seen = [];
  for (let n = Math.max(1, k - 1); n <= k + 1; n++) {
    for (let i = 0; i + n <= ws.length; i++) {
      const part = ws.slice(i, i + n);
      if (n === 1 ? SMALL.has(part[0]) : part.some((w) => SMALL.has(w) || FRAME.has(w))) continue;
      seen.push({ i, n, d: apart(part.join(''), split(to).join('')) + (n === k ? 0 : 0.03) + (FRAME.has(part[0]) ? 0.3 : 0) + (k0 !== 'town' && ws[i - 1] === 'at' ? 0.2 : 0) + (k0 === 'town' && !AFTER.test(ws[i - 1] || '') ? 0.2 : 0) });
    }
  }
  seen.sort((a, b) => a.d - b.d);
  const best = seen[0];
  if (!best) return null;
  const next = seen.find((x) => x.i + x.n <= best.i || best.i + best.n <= x.i);
  return { ...best, second: next ? next.d : 1 };
}
const SURE = 0.36;  // by sound, when he said he is correcting
const GAP = 0.1;
// Two words that both sound a little like it: he is asked.
const stands = (p) => p.second - p.d >= (p.d > 0.2 ? 0.17 : GAP);

// A word he names himself ("not members"): found exactly, or by sound.
function named(ws, from, k0 = '') {
  const f = split(from).filter((w, i, a) => !(a.length > 1 && /^(?:the|a|an)$/.test(w)));
  if (!f.length) return null;
  const hits = [];
  for (let i = 0; i + f.length <= ws.length; i++) if (f.every((w, j) => ws[i + j] === w)) hits.push(i);
  // Heard twice ("walmart at walmart"): the town is the one after "in".
  const free = hits.filter((i) => (k0 === 'town') === AFTER.test(ws[i - 1] || '') && !/^(?:my|the|your|at)$/.test(ws[i - 1] || ''));
  const twice = hits.find((i) => hits.includes(i + f.length)); // "buy for for Shabbos"
  if (twice !== undefined && k0 !== 'town') return { i: twice, n: f.length, d: 0, second: 1 };
  if (hits.length) return { i: (free.length ? free : hits).pop(), n: f.length, d: 0, second: 1 };
  const p = place(ws, f.join(' '));
  return p && p.d <= 0.25 && p.second - p.d >= GAP ? p : null;
}

// ---- What he said ----
const LEAD = /^(?:(?:no|nah|nope|sorry|wait|um|uh|oh|excuse me|actually|listen|nein|neyn|i'm sorry|that's not (?:it|right)|that's wrong|not that|wrong|the word is|the word was|it's the word|i'm talking about|i am talking about)\s+)+/;
const TAIL = /\s+(?:please|i said|i meant|is what i said|is what i meant|not that|instead|okay|ok)$/;
const W = "([a-z0-9'&. ]{1,40}?)";
const TWO = [
  [`^(?:it's |its |that's )?not ${W}(?: it's| its| i said| i meant| i mean| but| rather) ${W}$`, 0],
  [`^i (?:didn't|did not|don't|do not|never) (?:say|said|mean|meant) ${W}(?: i said| i meant| i mean| it's| but) ${W}$`, 0],
  [`^(?:change|switch|replace|fix|correct) ${W} (?:to|with|into|for) ${W}$`, 0],
  [`^instead of ${W} (?:i said|i meant|i mean|it's|it should be|put|say|write) ${W}$`, 0],
  [`^you (?:heard|wrote|said|put) ${W}(?: but)?(?: and)? i (?:said|meant|mean) ${W}$`, 0],
  [`^${W} (?:should be|should have been|is supposed to be|was supposed to be|is really) ${W}$`, 0],
  [`^(?:i said |i meant |i mean |it's |put |say )?${W} (?:and not|not|instead of) ${W}$`, 1],
].map(([re, flip]) => [new RegExp(re), flip]);
const ONE = /^(?:i (?:said|meant|mean|want to say|wanted to say|was saying)|it's|its|it is|it should (?:be|say)|it was|change it to|make it|make that|the word is|put|write)\s+(?:the word )?(.{2,40})$/;
const NOTONLY = /^(?:it's |its |that's |i (?:didn't|did not) (?:say|mean) )(?:not )?([a-z0-9'& ]{2,70})$|^not ([a-z0-9'& ]{2,70})$/;
const WHOLE = /^(?:what|when|where|who|how|why|which|is|are|can|could|do|does|did|will|call|send|read|check|find|get|give|tell|order|add|remove|buy|take|play|open|remind|go|show|look|search|i (?:need|want|have)|help|yes|yeah|no|okay|ok|stop|back|repeat|main|menu|more|next|again|goodbye|bye|thank|thanks)\b/;

// Answers and wishes that may follow a "no" or an "I said": never a word to put in.
const TALK = /^(?:thank|thanks|more|less|wait|never ?mind|forget|that|this|the (?:first|second|third|fourth|fifth|other|last|next|same|one)|one|ones|i|i'm|you|he|she|we|they|it|and|or|but|not|go|stop|what|repeat|say|again|yes|no|nothing|something|anything|everything|all|enough|done|later|now|please|maybe|really|exactly|hello|hi|cancel|skip|keep|leave|don't|too|very|a (?:little|bit)|problem|way|worries|need|answer|busy|reply|luck|idea|rush|number|key|call|calls|message|messages|email|emails)\b|\b(?:cheap|cheaper|cheapest|expensive|popular|quality|price|prices|rated|best|better|bigger|smaller|larger|biggest|smallest|one|ones|thank you|please)$/;
// A menu's name or a phone command said alone is a request, always.
const MENU = /^(?:e ?mails?|mail|shopping|shop|calls?|contacts|money|today|minyan(?:im)?|zmanim|weather|news|packages|orders?|louder|slower|faster|quieter|softer|hello|hi|operator|person|agent|assistant|traffic|directions|timer|clock|voicemail|messages|one|two|three|four|five|six|seven|eight|nine|zero|star|pound|[0-9*#])$/;

// Worth looking at all: a few words, or the shape of a correction.
function maybe(text) { const t = norm(text); const n = t.split(' ').length; return Boolean(t) && (n <= 3 || LEAD.test(t + ' ') || /\b(?:not|said|meant|mean|instead|change|switch|replace|should be|supposed to)\b/.test(t)) && n <= 14; }

// What a correction says: { from, to, strong } or null when it is not one.
function read(text) {
  let t = norm(text);
  if (!t) return null;
  let strong = false;
  const t1 = t.replace(LEAD, '');
  if (t1 !== t && t1) { strong = true; t = t1; }
  for (const [re, flip] of TWO) {
    const m = re.exec(t);
    if (m && !(flip && /\b(?:did|do|does|it's|its|is|was|i|that's)$/.test(m[1].trim()))) { const a = m[1].trim(), b = m[2].trim().replace(TAIL, ''); return flip ? { from: b, to: a, strong: true, two: 1, loose: 1 } : { from: a, to: b, strong: true, two: 1 }; }
  }
  const neg = NOTONLY.exec(t);
  if (neg && /\bnot\b|didn't/.test(t)) return { from: (neg[1] || neg[2]).trim(), to: '', strong: true };
  const t2 = t.replace(TAIL, '');
  if (t2 !== t) { strong = strong || /(?:said|meant|instead|not that)$/.test(t); t = t2; }
  const one = ONE.exec(t);
  if (one) return { from: '', to: one[1].trim(), strong: true };
  return { from: '', to: t, strong };
}

const same = (a, b) => norm(a) === norm(b);
// Mends the last sentence. Returns null (not a correction), or
//   { text, from, to }   the mended sentence
//   { ask: 'which', to } he is correcting, and it is not clear which word
//   { ask: 'what', from } he said which word is wrong, not the right one
// kind(words) may give a kind ("town", "item") so a town takes the place of
// the only town. bare: may a word said alone count as a correction here.
function fix(last, said, { bare = true, kind = null, busy = null, told = false } = {}) {
  const ws = split(last);
  if (ws.length < 2 || ws.length > 40) return null;
  const c = read(said);
  if (!c) return null;
  // "Not members pampers", with no stop heard between the two.
  if (c.from && !c.to) {
    const f = split(c.from);
    const has = (x) => (' ' + ws.join(' ') + ' ').includes(' ' + x.join(' ') + ' ');
    for (let k = f.length - 1; k >= 1 && !has(f); k--) { if (has(f.slice(0, k)) && !SMALL.has(f[k - 1])) { c.to = f.slice(k).join(' ').replace(/^(?:i said|i meant|it's|but) /, ''); c.from = f.slice(0, k).join(' '); break; } }
  }
  const put = (p) => {
    const text = [...ws.slice(0, p.i), ...split(c.to), ...ws.slice(p.i + p.n)].join(' ');
    const from = ws.slice(p.i, p.i + p.n).join(' ');
    return same(from, c.to) ? null : { text, from, to: c.to };
  };
  // "No, No Name": a brand that starts with the word "no".
  if (kind && c.to && !c.from) { const r = norm(said).split(' '); const i = r.lastIndexOf('no'); const full = i >= 0 ? r.slice(i).join(' ').replace(TAIL, '') : ''; if (i >= 0 && r.length - i <= 3 && full !== c.to && full.endsWith(' ' + c.to) && !kind(c.to) && kind(full)) c.to = full; }
  const k = (c.to && kind && kind(c.to)) || '';
  if (c.from) {
    const p = named(ws, c.from, k);
    if (!c.to && !(p && p.d === 0) && (TALK.test(c.from) || MENU.test(c.from) || /^(?:really|tonight|tomorrow|yet|here|there|sure|for me|for now|right now)$/.test(c.from))) return null;
    if (!c.to) return p ? { ask: 'what', from: ws.slice(p.i, p.i + p.n).join(' '), at: p.i, n: p.n } : null;
    if (c.loose && !(p && p.d === 0)) return null; // "good quality but not too expensive"
    if (p) return put(p);
    // He named a word that was not heard: by the sound of the right one.
    const q = place(ws, c.to, k);
    if (q && q.d <= SURE && stands(q)) return put(q);
    return c.two && split(c.to).length <= 4 ? { ask: 'which', to: c.to } : null;
  }
  const n = split(c.to).length;
  if (!n || n > 4) return null;
  if (/^(?:go (?:back|home|on|ahead|to|away|up|down)|good|great|fine|nice|perfect|wonderful)$/.test(c.to) || TALK.test(c.to) && !(k && /^(?:the |all\b|go\b|best\b|keep\b)/.test(c.to))) return null;
  if (ws.join(' ').includes(c.to) && named(ws, c.to)?.d === 0) return null; // already in it: nothing to fix
  let p = place(ws, c.to, k);
  // The very word he said before ("wal mart"): it was heard right.
  if (p && ws.slice(p.i, p.i + p.n).join('') === split(c.to).join('')) return c.strong ? { ask: 'which', to: c.to } : null;
  // A town never takes the place of a Mincha, however close they sound.
  if (p && kind && p.d > (k ? 0.08 : 0.2)) { const k2 = kind(ws.slice(p.i, p.i + p.n).join(' ')); if (k2 && k2 !== k) p = null; }
  // Only a little alike, and the word it would replace is a good one, with
  // another that may be the wrong one: he is asked.
  if (p && kind && p.d > 0.15 && !told && /\b(?:compare|between|versus)\b/.test(ws.join(' '))) return c.strong ? { ask: 'which', to: c.to } : null;
  if (p && kind && p.d > 0.15 && !told && kind(ws.slice(p.i, p.i + p.n).join(' ')) && ws.some((w, i) => (i < p.i || i >= p.i + p.n) && !SMALL.has(w) && !FRAME.has(w) && (!kind(w) || kind(w) === k))) return c.strong ? { ask: 'which', to: c.to } : p.d <= SURE && bare && !WHOLE.test(c.to) && !MENU.test(c.to) && !(busy && busy(c.to)) ? { ask: 'which', to: c.to } : null;
  // The whole of a new, short request ("call Moshe", "weather") is not a fix,
  // unless it sounds just like a word he said.
  if (n > 3 && !c.strong) return null;
  if (WHOLE.test(c.to) && !(c.strong && (n === 1 || k))) return null;
  const near = bare ? SURE : 0.2;
  if (!c.strong && !(p && p.d <= 0.05) && (MENU.test(c.to) || (busy && k !== 'daven' && k !== 'day' && busy(c.to) && !(p && p.d <= 0.1)))) return null;
  // (He was asked for only the right word: a looser match will do.)
  if (p && p.d <= (told ? 0.5 : c.strong ? SURE : near) && stands(p)) return put(p);
  if (!c.strong && !bare) return null;
  // Not by sound: the only town for a town, the only item for an item, when
  // every other word is one he would know. A word that fits nothing in the
  // sentence is likely the wrong one, so then he is asked.
  if (k) {
    const at = []; let odd = 0;
    const taken = new Set();
    for (let len = 3; len >= 1; len--) for (let i = 0; i + len <= ws.length; i++) {
      const part = ws.slice(i, i + len);
      if (part.some((w, j) => taken.has(i + j) || SMALL.has(w) || (len > 1 && FRAME.has(w)))) continue;
      const x = kind(part.join(' '));
      if (x) { part.forEach((w, j) => taken.add(i + j)); if (x === k) at.push({ i, n: len }); } else if (len === 1 && !FRAME.has(part[0])) odd++;
    }
    if (at.length === 1 && !odd && !/\b(?:compare|between|versus)\b/.test(ws.join(' '))) return put(at[0]);
    return at.length || odd || c.strong ? { ask: 'which', to: c.to } : null;
  }
  return c.strong ? { ask: 'which', to: c.to } : null;
}

// He was asked "which word?": his answer names the wrong word.
function put(last, from, to, { kind = null } = {}) {
  const ws = split(last);
  const f = norm(from).replace(/^(?:the word |it's |instead of |not |change )/, '').replace(/ (?:is wrong|was wrong|is the wrong word)$/, '');
  const p = named(ws, f, (kind && kind(to)) || '') || (() => { const q = place(ws, f); return q && q.d <= 0.4 && q.second - q.d >= 0.05 ? q : null; })();
  return p ? { text: [...ws.slice(0, p.i), ...split(to), ...ws.slice(p.i + p.n)].join(' '), from: ws.slice(p.i, p.i + p.n).join(' '), to } : null;
}

module.exports = { fix, put, maybe, read, apart, soundApart, sound, place, norm };
