'use strict';
// Night fixes (owner's tester, Dec 27): small rewrites before the word rules,
// each one tested on the owner's caller dataset and dictionary.
//   1. A zman or davening word used only as a time ("is my order ready
//      before plag", "any pizza open after shkia") is dropped when the
//      sentence is about something else.
//   2. "ruf on X" heard as "roof on X" means call X.
//   3. "tell Esty I'll call at eight" and "reply yes ..." are email replies.
//   4. A store name heard a little wrong ("gourmet glad south", "bravo pizza
//      lake wood", "world class bake ree") is matched to the store list.

const ZW = "(?:plag(?: hamincha)?|shkia|she kia|sunset|chatzos|licht (?:bentching|benching|bentchen)|lick benching|candle ?lighting|shabbos candles|mincha|minha|maariv|my rib|shacharis|havdalah?|tzeis|motzei (?:shabbos|sha ?bus)|neitz|sunrise)";
const TIMEW = "(?:half past [a-z]+|(?:a )?quarter (?:after|to|past) [a-z]+|(?:one|two|three|four|five|ten|twenty) (?:after|to|past|of) [a-z]+|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: (?:thirty|fifteen|forty five|o clock))?(?: tonight| this evening| am| pm)?|ten (?:after|to|past) [a-z]+|noon|midnight|\\d{1,2}(?::\\d\\d)?(?: ?[ap]\\.? ?m\\.?)?)";
const TOPIC = /\b(flight|flights|fly|drive|driving|leaving|directions|rain|raining|snow|snowing|weather|whether|forecast|temperature|cold|hot|e ?mails?|emails?|inbox|order|odor|delivery|deliver|arrive|package|track|bill|bills|due|reply|tell|send|pizza|pharmacy|farm a see|store|shop|open|hours|spend|spent|list|bakery|restaurant|supermarket|grocery|bank|car service|taxi|zinc)\b/;
const DAVEN = /\b(minyan|minyanim|daven|davening|shul|zmanim|zman)\b/;

function dropZmanTime(t) {
  if (!TOPIC.test(t) || DAVEN.test(t)) return t;
  let o = t.replace(new RegExp(`\\s*,?\\s*\\b(?:right |just |only )?(?:before|after|around|by|until|till|from) (?:(?:before|after) )?${ZW}\\b(?: (?:today|tonight|tomorrow))?`, 'g'), '');
  if (/\b(open|close|closing|opening|hours)\b/.test(o)) o = o.replace(new RegExp(`\\s+(?:at |around |by |until |till |before |after )?${TIMEW}\\b`, 'g'), ' ');
  if (/\b(flight|flights|fly)\b/.test(o)) o = o.replace(new RegExp(`\\s+(?:before|after|around|by|at|leaving at) (?:(?:before|after) )?${TIMEW}\\b`, 'g'), ' ');
  o = o.replace(/\s+leaving at\s*$/, '');
  return o.replace(/\s+/g, ' ').trim() || t;
}

function replies(t) {
  let m = t.replace(/\bdr\. /, 'dr ').match(/^(?:please )?tell ([a-z]+(?: [a-z]+)?) (?:that )?((?:i'?ll|i ll|i will|i'?m|i m|i am|we'?ll|we will|yes|no|ok|okay|sure|thanks|thank you)\b.{0,120})$/);
  if (m && !/^(me|us|you|him|her|them|my)$/.test(m[1])) return `reply to ${m[1]} saying ${m[2]}`;
  m = t.match(/^reply (?:back )?(?:with )?((?:yes|no|ok|okay|sure|thanks|thank you|i'?ll|i ll|i will)\b.{0,120})$/);
  if (m) return `reply to the last email saying ${m[1]}`;
  m = t.match(/^reply to ([a-z]+(?: (?!saying|that|say)[a-z]+)?) ((?:i'?ll|i ll|i will|i'?m|i m|yes|no|ok|okay|sure)\b.{0,120})$/);
  if (m) return `reply to ${m[1]} saying ${m[2]}`;
  return t;
}

// Store names: the dictionary's (speech-data st) and the community list.
let STORES = null, TOWNS = null, TOWNMAP = null;
const squash = (x) => String(x).toLowerCase().replace(/\b(kosher|inc|llc|the|of)\b/g, ' ').replace(/[^a-z0-9]/g, '');
function load() {
  if (STORES) return;
  const sd = require('./speech-data');
  let cs = [], full = new Set();
  try { const all = require('./community-data').stores.filter((s) => !/organization|emergency|gemach/i.test(s[1] || '')); cs = all.filter((s) => !(s[3] && !/\s/.test(s[0].trim()))).map((s) => s[0]); full = new Set(all.filter((s) => s[3]).map((s) => s[0])); } catch { cs = []; }
  const seen = new Set(); STORES = [];
  for (const n of [...sd.st, ...cs]) { const q = squash(n); if (q.length >= 5 && !seen.has(q)) { seen.add(q); STORES.push([n, q]); } }
  const BASE = ['lakewood', 'jackson', 'toms river', 'howell', 'brick', 'monsey', 'spring valley', 'suffern', 'pomona', 'new city', 'nanuet', 'airmont', 'new square', 'monroe', 'kiryas joel', 'borough park', 'boro park', 'flatbush', 'midwood', 'williamsburg', 'crown heights', 'brooklyn', 'queens', 'five towns', 'cedarhurst', 'lawrence', 'woodmere', 'hewlett', 'inwood', 'far rockaway', 'passaic', 'teaneck', 'bergenfield', 'englewood', 'baltimore', 'staten island', 'westgate', 'pine river', 'sunset road', 'oak and vine', 'route 9', 'the 9', 'river avenue', 'clifton avenue', 'county line'];
  TOWNMAP = new Map(); for (const n of [...BASE, ...sd.pl]) { const q = squash(n); if (q.length >= 3 && !TOWNMAP.has(q)) TOWNMAP.set(q, n); }
  TOWNS = new Set(TOWNMAP.keys());
  // A store also by its first, distinctive word(s): "gelbsteins", "moishas".
  const GEN = /^(kosher|gourmet|pizza|bagel|bagels|best|new|city|the|glatt|fresh|super|royal|famous|grand|central|kings|park|crown|ocean|quality|golden|village|family|pita|sushi|coffee|cafe|deli|fish|meat|meats|food|foods|market|home|one|all|my|eat|holy|simply|great|new|old|top|prime|green|healthy|bais|beis|kol|mr|ms|j|k)$/;
  const extra = [];
  // Not a first word that is an everyday English word ("purple" for Purple Petals, Dec 27):
  // the words in the shopping item names stand in for a dictionary.
  let EN = new Set(); try { for (const it of require('./shop-data').all) for (const x of String(it).split(' ')) EN.add(x); } catch { EN = new Set(); }
  for (const [n] of STORES) { if (full.has(n)) continue; const w = n.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9 ]/g, '').trim().split(' '); if (w[0] && w[0].length >= 5 && !GEN.test(w[0]) && !EN.has(w[0]) && w.length > 1) extra.push([n, w[0]]); if (w.length > 2 && !GEN.test(w[0]) && (w[0] + w[1]).length >= 7) extra.push([n, squash(w[0] + ' ' + w[1])]); }
  for (const [n] of [...STORES]) { if (full.has(n)) continue; const b = n.toLowerCase().replace(/\s+(north|south|east|west|express|uptown|downtown|\d+)$/, ''); if (b !== n.toLowerCase()) extra.push([n, squash(b)]); }
  // Our own store list wins a shared shortcut over the newer community names, then the shorter name.
  const own = new Set(sd.st);
  extra.sort((x, y) => (own.has(y[0]) - own.has(x[0])) || x[0].length - y[0].length);
  for (const [n, a] of extra) if (!seen.has(a)) { seen.add(a); STORES.push([n, a, 1]); }
}
const TCACHE = new Map();
function townLike(r) {
  if (TOWNS.has(r)) return TOWNMAP.get(r);
  if (TCACHE.has(r)) return TCACHE.get(r);
  const max = r.length >= 9 ? 2 : r.length >= 6 ? 1 : 0;
  let ok = '';
  if (max) for (const tw of TOWNS) if (Math.abs(tw.length - r.length) <= max && dist(r, tw, max) <= max) { ok = TOWNMAP.get(tw); break; }
  TCACHE.set(r, ok);
  return ok;
}
// "taam eden borough park" -> { what: 'taam eden', town: 'borough park' }: a name and a town, even off the list.
function nameAndTown(text) {
  load();
  const w = String(text).toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  for (let k = Math.min(3, w.length - 1); k >= 1; k--) {
    const town = townLike(squash(w.slice(-k).join(' ')));
    const name = w.slice(0, -k).join(' ').replace(/\s+(in|near|on|at|by)$/, '');
    if (town && name && name.split(' ').length <= 4 && !/\b(what|when|where|how|is|are|my|the weather|weather|mincha|maariv|shacharis|minyan|shkia|zmanim|candle|shabbos|time|call|directions?|news|email|list|flights?)\b/.test(name)) return { what: name, town };
  }
  return null;
}
function dist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < best) best = cur[j]; }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
// "gourmet glad south in lake wood" -> { name: 'gourmet glatt south', town: 'lakewood' }
// "Aisle nine market" is Aisle 9 Market (owner, Dec 28): when the words as
// heard find no store, number words are tried as digits ("Capital One" stays).
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
let SHUL_TOWNS = null;
function townSet() {
  if (SHUL_TOWNS) return SHUL_TOWNS;
  SHUL_TOWNS = new Set();
  try { const d = require('./shuls-data'); const ci = d.cols.indexOf('city'), co = d.cols.indexOf('community'); for (const r of d.rows) for (const x of [r[ci], r[co]]) if (x && !/[\/\d]/.test(x)) SHUL_TOWNS.add(String(x).toLowerCase().trim()); } catch { /* none */ }
  return SHUL_TOWNS;
}
function storeIn(text) {
  const r = storeIn0(text);
  if (r || String(text).trim().split(/\s+/).length > 4 || !/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(String(text))) return r;
  return storeIn0(String(text).replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/gi, (w) => String(NUMW[w.toLowerCase()])));
}
// Where to look first (owner, Dec 29: "know where to look right away"): the store
// names are indexed by their two-letter pieces, so a sentence is compared only
// with the few stores that share enough pieces with its start, not all 9,500.
// Each spelling mistake can break at most 2 pieces, so no near match is missed.
let BIG = null;
function storeIndex() {
  if (BIG) return BIG;
  load();
  const map = new Map(), need = [], always = [];
  STORES.forEach(([, s], i) => {
    if (/hatzol|hatzal|shomrim|chaverim|chaveirim|ambulance|police|fire/.test(s)) { need.push(Infinity); return; }
    const max = s.length >= 10 ? 2 : s.length >= 7 ? 1 : 0;
    const set = new Set(); for (let k = 0; k + 2 <= s.length; k++) set.add(s.slice(k, k + 2));
    const n = set.size - 2 * max; need.push(n);
    if (n <= 0) { always.push(i); return; }
    for (const g of set) { let a = map.get(g); if (!a) map.set(g, a = []); a.push(i); }
  });
  BIG = { map, need, always };
  return BIG;
}
function storeCands(q) {
  const { map, need, always } = storeIndex();
  const first = new Map(); for (let k = 0; k + 2 <= q.length; k++) { const g = q.slice(k, k + 2); if (!first.has(g)) first.set(g, k); }
  const cnt = new Map();
  for (const [g, k] of first) { const a = map.get(g); if (!a) continue; for (const i of a) { const s = STORES[i][1]; if (k + 2 <= s.length + 2) cnt.set(i, (cnt.get(i) || 0) + 1); } }
  const out = [...always];
  for (const [i, c] of cnt) if (c >= need[i]) out.push(i);
  return out.sort((a, b) => a - b);
}
function storeIn0(text) {
  load();
  const q = squash(String(text).toLowerCase().replace(/\bjude a ca\b|\bjew deca\b|\bjudy ca\b/g, 'judaica').replace(/\bike lers\b|\beye clers\b/g, 'eichlers').replace(/\bslow me'?s\b/g, 'shloimys').replace(/\bcrown kites\b/g, 'crown heights').replace(/\bave\b/g, 'avenue').replace(/\bda\b/g, 'the').replace(/\bbake ree\b/g, 'bakery'));
  if (q.length < 5) return null;
  let best = null;
  for (const i of storeCands(q)) {
    const [n, s, alias] = STORES[i];
    const max = s.length >= 10 ? 2 : s.length >= 7 ? 1 : 0;
    for (let L = s.length - max; L <= s.length + max; L++) {
      if (L < 4 || L > q.length) continue;
      const d = dist(q.slice(0, L), s, max);
      if (d > max) continue;
      const rest = q.slice(L).replace(/^(in|near|on|at|by)/, '');
      if (rest && !townLike(rest)) continue;
      if (!best || d < best.d || (d === best.d && s.length > best.s.length)) best = { name: n, s, d, town: rest ? townLike(rest) : '', alias: !!alias };
    }
  }
  return best ? { name: best.name, town: best.town, d: best.d, alias: best.alias } : null;
}

function rewrite(text) {
  const orig = String(text || '').replace(/[’]/g, "'").replace(/[?!.]+$/g, '').replace(/\s+/g, ' ').trim();
  let t = orig.toLowerCase();
  if (!t) return text;
  t = t.replace(/^(?:(?:so,? um+|so,? uh+|um+|uh+|okay|ok|alright|hey|wait a second|wait a 2nd|wait|a second|a 2nd|a sec|a minute|hold on|actually|you know|listen|quick question)[ ,]+)*/, '');
  // Names keep their capitals when nothing else changes ("Jane", "Electric Co").
  const kept = orig.slice(orig.length - t.length), base = t;
  t = t.replace(/\b(?:[b-hj-z] ){2,}[a-z]\b/g, m => m.replace(/ /g, '')); // spelled letters: n p g s -> npgs
  t = t.replace(/^(?:say|repeat|read) (?:that|it|this)(?: again)? (?:lower|slower|more slowly|slowly|slow)$/, 'slower');
  t = t.replace(/^(?:check|see) if ((?:rabbi |dr |mr |mrs )?[a-z]+(?: [a-z]+)?) (?:emailed|e mailed|wrote|sent (?:me )?(?:an )?email)(?: me)?(?:,? and read it(?: to me)?)?$/, 'read my email from $1');
  { const dn = t.match(/^(?:don'?t|do not) [a-z' ]{2,30},\s*(?:just )?((?:how much|how many|what|where|when|find|call|read my|check my|is there|are there|show me|tell me)\b.{4,80})$/); if (dn) t = dn[1]; }
  // "is Evergreen still open", "is it already open", "what time is X opening tonight" (owner, Dec 27).
  t = t.replace(/^(is|are) (.{2,40}?) (?:still|already|alrady|all ready|yet|even|now|currently|open yet) (open|closed)\b/, '$1 $2 $3');
  t = t.replace(/^(is|are) (.{2,40}?) (open|closed) (?:still|already|yet|now|right now|tonight|today)$/, '$1 $2 $3');
  t = t.replace(/^(?:what time|when) (?:is|does|will) (.{2,40}?) (?:opening|open|reopen|reopening|opens)(?: (?:tonight|today|after shabbos|motzei shabbos|motzi shabbos|motzoei shabbos|tomorrow))?$/, 'when does $1 open');
  t = t.replace(/^(?:where|how) is ([a-z.&' ]{2,30}?)'?s? stock (?:holding|trading|doing|at)$/, 'how is $1 stock doing');
  // "How do I X?" asked about something Dialjet can just do: do it (night tests).
  t = t.replace(/^(?:i'?m lost,? )/, '');
  t = t.replace(/^how (?:do|can) i (?:add|put) ([a-z0-9' ]{2,40}?) (?:to|on) (?:the|my|da|de) (?:shopping )?list$/, 'add $1 to my list');
  t = t.replace(/^how (?:do|can) i (read|check|hear) my (e ?mails?|female|messages)$/, '$1 my email');
  t = t.replace(/^how (?:do|can) i ask about ([a-z0-9' ]{2,40})$/, '$1 hours');
  t = t.replace(/^so,\s*/, '').replace(/,?\s+(?:asap|a s a p|right now|right away|quickly|please hurry|hurry|urgently|its urgent|it s urgent)$/, '');
  t = t.replace(/^(?:roof|ruf|rough|ruff) on\b/, 'call');
  t = t.replace(/^(?:can|could|would|will) you (?:please )?(call|dial|phone|ring)\b/, 'call').replace(/,? not the one (?:in|on|at) [a-z ]+$/, '');
  t = t.replace(/\bshop ?right\b|\bshop rite\b/g, 'shoprite').replace(/\bon da\b/g, 'on the').replace(/,? not too far$|, close by$|, nearby$/, '').replace(/^(find .{3,60}?),? not (?:a |an |the )?(?:big |large |huge )?[a-z ]{2,30}$/, '$1');
  t = t.replace(/\bhard ?wear\b/g, 'hardware').replace(/\bfarm a see\b|\bfar ma see\b/g, 'pharmacy').replace(/\bbake ree\b/g, 'bakery').replace(/\bsuper market\b/g, 'supermarket');
  t = t.replace(/\b(?:hat salad|hot salad|hot sala|hats ola|hot solo)\b/g, 'hatzolah').replace(/\b(?:show rim|show rims|sho rim)\b/g, 'shomrim').replace(/\b(?:have a rim|have rim)\b/g, 'chaverim').replace(/\bchavy rim\b/g, 'chaverim');
  t = t.replace(/\b([a-z']+(?: [a-z']+){0,3}) ours\b(?= in | on |$)/, '$1 hours');
  t = t.replace(/^(?:don'?t read (?:the )?old ones,? )?(?:check|read|open) my (newest|latest|last|new|most recent) (?:email|e mail|message) (?:about|from|regarding) .{2,60}$/, 'read my $1 email');
  // Yiddish heard as English words (owner's caller dataset).
  // "can you tell me what time ...", "do you know where ...": the question itself (tester, Dec 28).
  t = t.replace(/^(?:(?:so|um|uh|okay|ok) )?(?:can you tell me|could you tell me|can you please tell me|do you know|do you happen to know|i want to know|i wanna know|i would like to know|please tell me|tell me)\s+(?=(?:what|when|where|is|are|how|which|until|till)\b)/, '');
  // "what time ShopRite closes": the question "what time does ShopRite close" (Dec 28 tests).
  t = t.replace(/^(what time|when) ((?:[a-z0-9'&]+ ){0,3}[a-z0-9'&]+) (closes|opens)\b/, (m, w, n, v) => (/^(does|do|is|will) /.test(n) ? m : `${w} does ${n} ${v.slice(0, -1)}`));
  // "minyonim", "minyans", "are there still being any" (owner's real call, Dec 28).
  // Common mishearings: "minorama", "mignonan" and "my room in" are minyanim / mincha;
  // "liquid" is Lakewood; "St. Clisbury" is Klausenburg.
  t = t.replace(/\bminorama\b|\bmignon[ae]n\b|\bminyonan\b|\bminionim\b/g, 'minyanim').replace(/\bwhat time is my room in\b/g, 'what time is mincha in')
    .replace(/\b(minyanim|minyan|mincha) liquid\b/g, '$1 lakewood').replace(/\b(?:if |in |at )?(?:st\.? |saint )?clis?bury\b/g, ' in klausenburg').replace(/\s+/g, ' ').trim();
  // "a list of minyanim Lakewood": a town from the shul list right after the word gets its "in".
  t = t.replace(/\b(minyanim|minyan|mincha|maariv|shacharis) ([a-z]+(?: [a-z]+)?)\b/g, (all, w, rest) => {
    const T = townSet(); const two = rest; const one = rest.split(' ')[0];
    if (T.has(two)) return `${w} in ${two}`; if (T.has(one)) return `${w} in ${rest}`; return all;
  });
  t = t.replace(/\bminy[ao]n(?:im|em|om|s)\b|\bminyonim\b|\bminions\b/g, 'minyanim').replace(/\bstill being any\b/g, 'still any').replace(/\bthere still being\b/g, 'there still');
  // Yiddish in every accent: Litvish, Chassidish (Hungarian, Polish, Galitzianer), and
  // as the phone hears them ("voss is dare vetter", "vus iz di veter") (owner, Dec 28).
  { const VOS = '(?:vos|vus|voss|vuss|wus|wos|woss|vas|was|vuz)', IZ = '(?:iz|is|es|ist|izz)', DER = '(?:der|dare|dear|di|de|dee|die|das|the|da)';
    const DAY = (x) => (/^(?:haynt|heint|hint|haint|hynt|today)$/.test(x || '') ? ' today' : /^(?:morgn|morgen|morgin|morgan|tomorrow)$/.test(x || '') ? ' tomorrow' : '');
    t = t.replace(new RegExp(`\\b${VOS} ${IZ} ${DER} (?:veter|vetter|wetter|better|fetter|weather|vedder|weter|vetteh)(?: (haynt|heint|hint|haint|hynt|morgn|morgen|morgin|morgan))?\\b`), (m, d) => `what is the weather${DAY(d)}`);
    t = t.replace(/\b(?:vi|vee|vie|wie|vy) (?:shpet|shpeet|shpayt|shpait|spate|spat|shpeit|shpit) (?:iz|is|es|ist) (?:es|is|it|s)\b/, 'what time is it');
    t = t.replace(new RegExp(`\\b${VOS} ${IZ} ${DER} (?:parshe|parsha|parshah|porshe|parsheh|sedra|sedre)\\b`), 'what is the parsha');
    t = t.replace(/\b(?:ven|vehn|vehen|vin|wen) (?:iz|is|es|ist) /, 'when is ');
    t = t.replace(/\b(?:lecht|likht|lekht|lichd) ?(bentchen|benchen|bentshen|bentchn|bentching|benching|bentsching)\b/, 'licht $1');
    t = t.replace(/\b(?:rif|ruf|roof|reef) (?:un|on|own|in) /, 'call ');
    t = t.replace(/\b(?:shik|shick|shic) (?:an?|en) (?:e ?mail|imeyl|email)(?: (?:tsu|tzu|tsi|tzi|to) ([a-z][a-z ]{1,30}))?$/, (m, w) => (w ? `send an email to ${w}` : 'write an email'));
    t = t.replace(/\b(?:vu|voo|vi|wo) (?:iz|is|es) (?:mein|main|mine|my) (?:pekl|pekel|package|peckel)\b/, 'where is my package');
  }
  // "plug a minha", "plug ha mincha": plag hamincha, the zman (night tests, Dec 28).
  t = t.replace(/\bplug (?:a |ha |huh )?(?:minha|mincha|min ha|mean ha|mint ha)\b/g, 'plag hamincha').replace(/\bplug time\b/g, 'plag time');
  t = t.replace(/\bguilt\b/g, 'gelt').replace(/\bsink gelt\b/g, 'zinc gelt').replace(/\bgive a cook (?:off|of|on)\b/g, 'gib a kuk oyf').replace(/\bshribe\b|\bshrive\b/g, 'shreib').replace(/\b(?:is|es) (?:off|of) der list\b/g, 'es oyf der list').replace(/\boff der\b/g, 'oyf der').replace(/\bmine\b(?= (?:zinc|sink|gelt|email|list))/g, 'mein');
  if (/\bmein (?:zinc|sink) gelt\b|\bzinc gelt\b/.test(t)) t = 'my zinc balance';
  t = t.replace(/\bgrow sorry\b|\bgrow sir y\b|\bgrocer ee\b/g, 'grocery');
  t = t.replace(/\b(?:any |a |the )?(morning |evening |night |cheap |direct )?lights? (to|from)\b/g, (m, a, b) => `${a ? 'any ' + a : ''}flight ${b}`);
  t = t.replace(/\bflights? to ([a-z ]{2,30}?) from ([a-z ]{2,30}?)$/, 'flight from $2 to $1');
  if (/^(?:so )?(?:do|did) i (?:already )?have [a-z' ]{2,40} on (?:my|the) list$/.test(t)) t = "what's on my list";
  t = t.replace(/^(track|where is) my ([a-z' ]{2,30}?) (package|order|delivery) with [a-z' ]{2,40}$/, '$1 my $2 $3');
  t = t.replace(/^shreib es oyf der list$/, 'add it to my list');
  t = t.replace(/^(?:what'?s|what is|whats|read me what'?s|read) (?:on )?(?:my|the) (?:shopping )?list (?:for|at|from) [a-z0-9' ]{2,40}$/, "what's on my list");
  t = t.replace(/^find (?:a |an )?grocery(?: store)?( near| in| around)/, 'find a supermarket$1');
  t = t.replace(/^(?:uh |um )?how long (?:does it take |will it take |is it )?to (?:drive|get|walk|go) to ([a-z0-9' ]{2,40}?)(?: from [a-z0-9' ]{2,40})?$/, 'directions to $1');
  t = t.replace(/^don'?t read (?:yesterday'?s |the old |old )?(?:emails?|messages?|ones),? (?:just |only )?(?:today'?s?|new ones?|the new ones?)(?: emails?)?$/, 'what emails came today');
  t = t.replace(/^don'?t count ([a-z ]{2,30}?),? (?:just|only) ([a-z ]{2,30})$/, 'how much did i spend at $2');
  t = t.replace(/^don'?t show (?:me )?(?:red ?-?eye|late|night|connecting) flights$/, 'find flights');
  t = t.replace(/^don'?t read (?:me )?the delivered ones$/, 'where are my packages');
  t = replies(t).replace(/\b(i|we|you|he|she|they)'ll\b/g, '$1 will').replace(/\bi'm\b/g, 'i am');
  t = t.replace(/^(?:please )?(?:send|write) (?:an? )?(?:email|e mail|message|note|letter) to ([a-z' ]{2,30}?) (?:about|regarding|saying|that) .{2,80}$/, 'write an email to $1');
  t = t.replace(/^don'?t send (?:it|this|that|the email|the message) to ([a-z' ]{2,30}?) yet,? (?:just )?(?:save|keep) (?:it )?(?:as )?(?:a )?draft$/, 'write an email to $1');
  t = t.replace(/^(?:reply|answer) to (?:the )?([a-z' ]{2,30}?) about [a-z0-9' ]{2,40}?,? don'?t send(?: it)?(?: yet)?$/, 'reply to $1');
  t = t.replace(/^(?:reply|answer) to ([a-z' ]{2,40}?),? don'?t send(?: it)?(?: yet)?$/, 'reply to $1');
  { const rp = t.match(/^(?:reply|answer|write back) to ([a-z' ]{2,30})$/); if (rp && !/\b(the|this|that|my last|last|email|message)\b/.test(rp[1]) || (rp && /^my (?!last)/.test(rp[1]))) t = `reply to ${rp[1]} saying`; }
  t = dropZmanTime(t);
  t = t.replace(/\b(?:find |is there |any |looking for |i need )?(?:a |an )?minyan for (shacharis|mincha|minha|maariv|ma ariv)\b/, '$1 minyan');
  t = t.replace(new RegExp(`^(.*\\b(?:shacharis|mincha|maariv|minyan)\\b.*?) (in|near|by) ([a-z' ]{2,30}?) ((?:after|before|around|at) ${TIMEW})$`), '$1 $4 $2 $3');
  t = t.replace(/^(?:what s|whats|what is) on my (?:shopping )?list (?:for|at) [a-z0-9' ]{2,40}$/, "what's on my list");
  const KIND = '(?:pharmacy|drug ?store|hardware store|pizza(?: place| store| shop)?|bakery|grocery(?: store)?|supermarket|gas station|bank|hospital|urgent care|post office|cafe|coffee shop|dry cleaners?|shoe store|seforim store|judaica store|mikvah?|car wash|toy store|florist|butcher|fish store|barber(?:shop)?|restaurant|store)';
  t = t.replace(new RegExp(`^(?:is there|are there|any) (?:a |an |any |some )?(${KIND})(?: that s| thats| that is)? open(?: now| today| tonight| late)?( (?:in|near|around|by) [a-z0-9 ]{2,30})?$`), 'find a $1$2');
  t = t.replace(new RegExp(`^(?:a |an |the |any )?((?:kosher |good |cheap |open )?${KIND})( (?:in|near|around|by) [a-z0-9 ]{2,30})$`), "find a $1$2");
  t = t.replace(new RegExp(`^(?:the )?(?:closest|nearest) (${KIND})\\b`), 'find a $1');
  t = t.replace(new RegExp(`^(?:what|how) about (?:a |an |the )?(${KIND})( (?:in|near|around|by) [a-z0-9 ]{2,30})?$`), 'find a $1$2');
  if (/^(?:check|where s|wheres|where is|what about|status of) my ([a-z0-9' ]{2,30}) (?:order|odor)\b/.test(t) || /^is my ([a-z0-9' ]{2,30}) (?:order|odor) (?:ready|here|coming|done|shipped|out)\b/.test(t) || /^not (?:that|this) (?:order|one)\b.*\b(?:order|other one)\b/.test(t)) t = 'my orders';
  t = t.replace(/^(?:tell me|what'?s|what s|what is) (?:what'?s |what s |what is )?(?:due|coming due)( this week| this month| soon)?$/, 'what bills are due');
  t = t.replace(/^find (?:a |an )?grocery(?: store)?\b/, 'find a supermarket');
  t = t.replace(/^(?:what are|what s|whats|what is|tell me|give me) (?:the )?(?:hours|opening hours|store hours) (?:of|for|at) (.{2,50})$/, '$1 hours');
  // Listening to a shiur by phone (Part D shiur lines), not a minyan.
  if (/^(?:i want to |i d like to |can i |let me )?(?:hear|listen to|play)(?: me)? (?:a |the )?shiur\b|^(?:a |the )?shiur(?: please)?$|^daf yomi shiur$|^play a shiur for me$|^(?:call |connect me to |play )?(?:the )?(?:shmiras halashon|chazak|aneinu|wonder ?words|torah anytime|kol haloshon|kol halashon)(?: line| hotline| for kids| inspiration line| by phone)?$/.test(t)) t = 'connect me to a shiur line';
  if (/^what commands work\b|^(?:can|could) you help me\b|^help,? what (?:can|could) you do$/.test(t)) t = 'help';
  return t === base ? kept : t;
}

module.exports = { rewrite, townSet, storeIn, nameAndTown, dropZmanTime, replies };
