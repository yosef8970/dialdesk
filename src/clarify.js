'use strict';
// What the caller meant, when he did not say it cleanly (owner, Dec 30).
//   tidy(text)     pause words and a phrase said twice come out, and when he
//                  corrects himself ("in Monsey, no, I mean Lakewood") the
//                  LAST thing he said counts, in English and in Yiddish.
//   missing(text)  a sentence that stops before the end: the one short
//                  question to ask. A missing detail is never guessed.
// Plain word rules, no AI. Never used on words being dictated into a letter,
// an email or a chat.

const DAY = '(?:today|tonight|tomorrow(?: night| morning)?|the day after tomorrow|(?:this |next )?(?:sunday|monday|tuesday|wednesday|thursday|friday|week|month)|(?:erev |motzei |motzoei |this |next )?(?:shabbos|shabbes|shabbat|yom tov)'
  + '|haynt(?: baynacht)?|haant(?: banacht)?|morgn|ibermorgn|baynacht|banacht|zintig|zuntog|zuntik|montig|montog|dinstig|dinstog|mitvoch|donershtig|donershtog|fraatig|fraytog|erev shabbes|(?:motsei|moytse|meytsei) shabbes|di voch|nekste voch'
  + '|היינט(?: ביינאכט)?|מארגן|איבערמארגן|זונטאג|מאנטאג|דינסטאג|מיטוואך|דאנערשטאג|פרייטאג|ערב שבת|מוצאי שבת|שבת|די וואך|נעקסטע וואך)';
const H = '(?:eyns|ayns|tsvey|tsvay|dray|draa|fir|finf|finef|zeks|zibn|acht|nayn|naan|tsen|tson|elf|elef|tsvelf|איינס|צוויי|דריי|פיר|פינף|זעקס|זיבן|אכט|ניין|צען|עלף|צוועלף)';
const HE = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d{1,2})';
const TIME = `(?:(?:at |around |by )?(?:\\d{1,2}:\\d{2}|\\d{1,2}(?= ?(?:am|pm|a\\.m|p\\.m|o'?clock))|${HE} (?:thirty|fifteen|forty five|o'?clock)|(?:half past|quarter (?:to|after|past)) ${HE})(?: ?(?:am|pm|a\\.m\\.?|p\\.m\\.?|o'?clock|in the (?:morning|evening|afternoon)))?|(?:a )?fertl (?:tsi|tsu|nuch|noch) ${H}|halb ?${H}|${H} a ?z[ea][a-z]*ger|(?:א )?פערטל (?:צו|נאך) ${H}|האלב ${H}|${H} אזייגער)`;
const PRAY = '(?:shacharis|shachris|shacharit|mincha|minche|minchah|maariv|mayrev|mairev|arvit|שחרית|מנחה|מעריב)';
const B = '(?<![\\p{L}\\d])', Z = '(?![\\p{L}\\d])';
const at = (re, where) => new RegExp(where === 'end' ? `${B}(?:${re})\\s*$` : `^(?:${re})${Z}`, 'iu');
const TYPES = [TIME, DAY, PRAY].map((x) => [at(x, 'end'), at(x, 'start')]);

let TOWNS = null;
function towns() {
  if (TOWNS) return TOWNS;
  TOWNS = new Set();
  try { for (const x of require('./speech-data').pl) if (!/street|avenue|road/.test(x)) TOWNS.add(String(x).toLowerCase()); } catch { /* none */ }
  for (const x of ['lakewood', 'monsey', 'boro park', 'flatbush', 'williamsburg', 'monroe', 'kiryas joel', 'new square', 'crown heights', 'far rockaway', 'five towns', 'queens', 'passaic', 'toms river', 'jackson', 'london', 'montreal', 'toronto', 'baltimore', 'chicago', 'miami', 'brooklyn', 'staten island', 'los angeles', 'cleveland', 'detroit']) TOWNS.add(x);
  return TOWNS;
}
const word1 = (t, n) => t.toLowerCase().replace(/[^\p{L}\d' ]/gu, ' ').trim().split(/\s+/).slice(0, n).join(' ');
const wordZ = (t, n) => t.toLowerCase().replace(/[^\p{L}\d' ]/gu, ' ').trim().split(/\s+/).slice(-n).join(' ');
const townAt = (t, end) => { for (const n of [3, 2, 1]) { const w = end ? wordZ(t, n) : word1(t, n); if (w && w.split(' ').length === n && towns().has(w)) return w; } return ''; };

// Said when he takes something back. The strong ones always do; the weak ones
// ("I mean", "wait", a bare "no") only when both sides are the same kind of
// thing (two towns, two times, two days), because people also just say them.
const NO = "(?:no+|nope|sorry|oops|wait|actually|excuse me|nayn|neyn|vart|antsh[iu]ldigt|ניין|ווארט|אנטשולדיגט)";
const STRONG = new RegExp(`[,;.\\s]+(?:${NO}[,\\s]+)*(?:${NO}[,\\s]+(?:i mean|i meant|ich mayn|ich meyn|איך מיין)|wait[,\\s]+no|no[,\\s]+wait|sorry[,\\s]+not that|no[,\\s]+not that|scratch that|(?:no[,\\s]+)?make (?:that|it)|(?:vart|neyn|nayn)[,\\s]+nisht dos|ווארט[,\\s]+נישט(?: דאס)?|no[,\\s]+no)[,;.\\s]+`, 'iu');
const WEAK = new RegExp(`[,;.\\s]+(?:${NO}|i mean|i meant|ich mayn|ich meyn|איך מיין)[,;.\\s]+`, 'iu');
// A new request after the correction stands alone.
const REQUEST = /^(?:call|order|buy|add|find|read|send|remind|wake|tell|check|connect|take|when|what|what's|when's|where|where's|who|who's|how|how's|is there|are there|do i|can i|i need|i want|i'm looking|give me|get me|directions|rif|ruf|ven|vus iz|vos iz|vu iz|vifl|velche|ich darf|ich vil|bashtel|farbind)(?![\p{L}])/iu;
// The words a detail follows: the detail said before the correction starts after the last of these.
const HEADS = new Set(("call order buy need get me us in to at from for on with of near by about around is are was does that and or add borrow find next last early when's what's where's who's how's a an my the who called named until after before off have want "
  + "in fin fun kayn keyn keiyn tsu tsi far oyf rif ruf mit iz darf un nebn neibn baa bay vil koyfn keyfn bashtel men mir hot ich mich di der dem dos a an maan mayn nekster letster friyer iber zug zog tsirik tsurik nem arup biz nuch noch hob gefalt "
  + 'אין פון קיין צו פאר אויף רוף מיט איז דארף און נעבן ביי וויל קויפן באשטעל מען מיר האט איך מיך די דער דעם א אן מיין נעקסטער לעצטער פריער איבער זאג צוריק אראפ ביז נאך האב געפאלט').split(' '));
const ART = /^(?:a|an|the|my|our|maan|mayn|di|der|א|אן|מיין|די|דער)$/iu;
const words = (t) => t.trim().split(/\s+/).filter(Boolean);
const bare = (w) => w.toLowerCase().replace(/[^\p{L}\d']/gu, '');

function firstName(w) { try { const N = require('./names-data'); return Boolean(N.b[w] || N.g[w]); } catch { return false; } }

// L: the sentence up to the correction. R: what he said instead, and the rest.
function putRight(L, R, strong) {
  const l = L.trim().replace(/[,;.\s]+$/, ''); const r = R.trim().replace(/^[,;.\s]+/, '');
  if (!l || !r) return null;
  for (const [end, start] of TYPES) if (end.test(l) && start.test(r)) {
    const pre = /^(?:at|around|by)\s/i.test((l.match(end) || [''])[0].trim()) && !/^(?:at|around|by)\s/i.test(r) ? 'at ' : '';
    return `${l.replace(end, '').trim()} ${pre}${r}`.trim();
  }
  { const a = townAt(l, true), b = townAt(r.replace(/^(?:in|to|from) /i, ''), false);
    if (a && b) return `${words(l).slice(0, -a.split(' ').length).join(' ')} ${/^(?:in|to|from) /i.test(r) && /\b(?:in|to|from)$/i.test(words(l).slice(0, -a.split(' ').length).join(' ')) ? r.replace(/^(?:in|to|from) /i, '') : r}`.trim(); }
  { const my = l.match(/^(.*\s)my [\p{L}' -]{2,20}$/iu); if (my && /^my\s/i.test(r)) return my[1] + r; }
  if (!strong) return null;
  if (REQUEST.test(r) && words(r).length > 1) return r;
  const w = words(l), rw = words(r).map(bare);
  // "not the menahel, the shviger": what he does not want is dropped.
  const r2 = r.replace(/^not (?:the |a |my )?[\p{L}' ]{2,30}?[,\s]+(?=(?:the|a|my)\s)/iu, '');
  const r0 = bare(words(r2)[0] || '');
  // The same small word on both sides ("a post office, wait no, a moving company").
  if (ART.test(r0) || HEADS.has(r0)) for (let i = w.length - 1; i > 0; i--) if (bare(w[i]) === r0 || (ART.test(r0) && ART.test(bare(w[i])))) return `${w.slice(0, i).join(' ')} ${r2}`;
  let cut = -1;
  for (let i = w.length - 2; i >= 0; i--) if (HEADS.has(bare(w[i]))) { cut = i; break; }
  if (cut < 0) return w.length <= 2 ? r2 : null;
  while (ART.test(bare(w[cut])) && cut > 0 && ART.test(r0)) cut--;
  let keep = w.slice(0, cut + 1);
  const tail = w.slice(cut + 1);
  // "Berish Glick, no, I mean Halberstam": only the family name changed.
  if (tail.length === 2 && firstName(bare(tail[0])) && !firstName(rw[0])) keep = [...keep, tail[0]];
  return `${keep.join(' ')} ${r2}`;
}

const PAUSE = /(?:^|[,\s]+)(?:(?:u+h*m+|u+h+|e+r+m*|hmm+)(?=,)|(?<=,\s*)(?:u+h*m+|u+h+|e+r+m*|hmm+)|what do you call (?:it|that)|how do (?:you|i) say(?: (?:it|that))?|vi (?:haast|heyst) es|(?:dus|dos) (?:haast|heyst)|ווי הייסט עס|דאס הייסט|(?<=[,\s])(?:you know|like|em|ni|nu|her|vart|wait|עם|נו|הער|ווארט)(?=,))(?:[,\s]+|$)/giu;
const AT_START = /^(?:(?:em|ni|nu|her|like|you know|wait|vart|ich mayn|ich meyn|עם|נו|הער|ווארט|איך מיין),\s*)+/iu;

function tidy(text) {
  const raw = String(text || '');
  if (!raw.trim() || raw.length > 400) return raw;
  let t = raw.replace(/\s+/g, ' ').trim();
  t = t.replace(AT_START, '').replace(PAUSE, ' ').replace(/\s+/g, ' ').trim() || t;
  for (let i = 0; i < 2; i++) {
    let m = STRONG.exec(t), strong = true;
    if (!m) { m = WEAK.exec(t); strong = false; }
    if (!m || !m.index) break;
    const L = t.slice(0, m.index), R = t.slice(m.index + m[0].length);
    // "what I mean", "there is no", "say no": not a correction.
    if (/\b(?:what|that|you know what|if|do|there is|there's|is there|are there|say|said|says|saying|has|have|with|or)$/i.test(L)) break;
    if (/\bsaying\b/i.test(L)) break;
    // "I meant the other one" does not say which: nothing is put in.
    if (/^(?:the other|another|something else|someone else|it|that|this|them|not)\b[^,]{0,12}$/i.test(R)) break;
    // "in Alexander, I mean Baltimore" takes it back; "I need, I mean, a car" is only a pause.
    const mean = /(?:i mean|i meant|ich mayn|ich meyn|איך מיין)/i.test(m[0]);
    if (!strong && mean && !/(?:mean|meant|mayn|meyn|מיין)\s*,/i.test(m[0]) && words(L).length > 1 && !HEADS.has(bare(words(L).pop()))) strong = true;
    const f = putRight(L, R, strong);
    if (!f) { if (strong || !mean) break; t = `${L} ${R}`; continue; }
    t = f.replace(/\s+/g, ' ').trim();
  }
  // A phrase said twice in a row ("in Monsey in Monsey"), and a last word twice.
  t = t.replace(/(?<![\p{L}\d])([\p{L}'][\p{L}\d']*(?: [\p{L}\d':]+){0,3})[,\s]+\1(?![\p{L}\d'])/giu, (x, a) => (/^(?:new york|bye|so|very|really|no)$/i.test(a) || /^\d+$/.test(a) ? x : a));
  return t.trim() || raw;
}

const VAGUE = [
  [/\b((?:in|to|from|near) )(?:by us|there|that place|dortn|baa indz|bay undz)$/, 'Which town?'],
  [/\b((?:on|near|to) )(?:that street|that block|yene gas)$/, 'Which street?'],
  [/\b((?:call|email|text|to|from|for|tell|number of|address of) )(?:what'?s his name|what'?s her name|that guy|yener)\b/, 'What is the name?'],
  [/\b((?:buy|get|order|add|need|borrow|sells?|price of|find|lost|take|have|much is|much are|me) )(?:the thing|that thing|yene zach)\b/, 'Which item?'],
  [/\b((?:is|does|call|of|to) )(?:that store|that place i go to|yene gesheft)\b(?! (?:called|on|in|near|by|that))/, 'Which store or place?'],
];

// "When is mincha in ...", "remind me at ...", "call ...": he stopped, or the
// phone lost the end. { ask } is the question; the answer is put after the head.
function missing(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9': ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length < 2 || t.length > 160) return null;
  // "That store", "by us", "what's his name", "the thing": which one? The
  // answer goes in the same place (marked ___).
  for (const [re, ask] of VAGUE) {
    const v = re.exec(t);
    if (v && t.split(' ').length > 2) return { head: t.replace(re, (x, a) => `${a || ''}___`), ask };
  }
  const end = (re) => new RegExp(`\\b(?:${re})(?: (?:the|a|an))?$`).test(t);
  const topic = /\b(?:mincha|minchah|minche|maariv|shacharis|minyan|shul|zman|zmanim|shkia|candle|shabbos|weather|rain|snow|gemach|store|bakery|pharmacy|doctor|shiur|apartment|job|open|buy|get|find|number|borrow|sells?|traffic|time|simcha|wedding|kosher|price|hotel|taxi|car|shkiah|netz|chatzos|plag|havdalah|rabbonim|kevarim)\b/.test(t);
  if (/^(?:please )?(?:remind me|wake me up|call me)\b.*\bat$/.test(t)) return { head: t, ask: 'At what time?' };
  if (/^(?:please )?(?:add|put|write down)(?: (?:to|on) (?:my|the) (?:shopping )?list)$/.test(t)) return { head: 'add', ask: 'Add what to your list?' };
  if (/^(?:what is|what s|what's|whats|give me|i need) the (?:phone )?(?:number|address) (?:of|for)(?: the| a)?$/.test(t)) return { head: t, ask: /address/.test(t) ? 'The address of what?' : 'The number of who, or of what?' };
  if (/^(?:directions|how do (?:i|you) get|take me|how far is(?: it)?)(?: from .+)? to(?: the)?$/.test(t)) return { head: t, ask: 'To where?' };
  if (/\bfrom .+ to$/.test(t) && !/\b(?:email|mail)\b/.test(t)) return { head: t, ask: 'To which town?' };
  if (/^(?:who sells|where (?:can i|do i|to) (?:buy|get)|i want to buy|i need to borrow|how much is|what is the price of)$/.test(t)) return { head: t, ask: 'Which item?' };
  if (/^(?:take|remove)$|^(?:take|remove) (?:the |a )?off (?:the|my) list$/.test(t)) return { head: 'take ___ off my list', ask: 'Take what off your list?' };
  if (topic && !/\beast in$/.test(t) && end('in|near|around') && !/\b(?:come|coming|go|going|check|log|sign|bring) in$/.test(t)) return { head: t.replace(/ (?:the|a|an)$/, ''), ask: 'In which town?' };
  return null;
}

// The answer to that question, joined to what was said first. A new request
// said instead stands alone.
function join(head, said) {
  const a = String(said || '').trim();
  if (!head || !a) return a;
  if (REQUEST.test(a) && words(a).length > 2) return a;
  if (String(head).includes('___')) return String(head).replace('___', a.replace(/^(?:it'?s |in |i said |on )/i, ''));
  const h = String(head).trim(); const last = bare(words(h).pop() || '');
  const a2 = a.replace(new RegExp(`^(?:it'?s |to be |i said )?(?:${last} )?`, 'i'), '');
  return `${h} ${a2 || a}`;
}

// "Gut Shabbos" is also how people say hello. True when that is all he said.
const GREET = /^(?:(?:a |and a )?(gut(?:n|en)?|good) (shabbos|shabbes|yom tov|yontif|voch|vokh|moed|morgn|morning|ovnt|evening|afternoon)|shabbat shalom|shalom aleichem|sholom aleichem|shulem aleichem|chag sameach|a gutn tog|a gut(?:n|en) (?:erev shabbos|tog|morgn))(?: (?:dialjet|dial jet|to you|everyone))?$/;
function greeting(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\b(?:um|uh|hi|hello|hey|yes|so)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(GREET);
  if (!m) return '';
  if (/shalom|sholom|shulem/.test(t) && /aleichem/.test(t)) return 'Aleichem shalom.';
  if (/shabbos|shabbes|shabbat/.test(t)) return 'Gut Shabbos.';
  if (/yom tov|yontif|chag/.test(t)) return 'Gut Yom Tov.';
  if (/voch|vokh/.test(t)) return 'A gut voch.';
  if (/moed/.test(t)) return 'A gutn moed.';
  if (/morg|morning/.test(t)) return 'Good morning.';
  if (/ovnt|evening/.test(t)) return 'Good evening.';
  return 'Hello.';
}

// A short question about the last answer in the same call ("until what time?",
// "what about Lakewood?", "and Maariv?", "and tomorrow?"): the whole question,
// made from what he asked before. '' when it is not one.
const PNAME = { s: 'shacharis', m: 'mincha', a: 'maariv', n: 'minyan' };
const DAYQ = /^(today|tonight|tomorrow|the day after tomorrow|(?:on |this )?(?:sunday|monday|tuesday|wednesday|thursday|friday|shabbos))$/;
function follow(text, last) {
  if (!last || !last.do) return '';
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  const place = last.place && last.place !== 'home' ? ` in ${last.place}` : '';
  const day = last.day && DAYQ.test(last.day) ? ` ${last.day}` : '';
  if (/^(?:and |so )?(?:until (?:what time|when)|till (?:what time|when)|how late|what(?:'?s| is) the (?:last|latest)(?: one)?|(?:and )?the (?:last|latest) one|when is the last one|biz ven|ביז ווען)$/.test(t)) {
    if (last.do === 'minyan') return `the latest ${PNAME[last.prayer] || 'minyan'}${place}${day}`;
    if (last.do === 'nearby' && last.what) return `what time does ${last.what} close`;
    return '';
  }
  const m = t.match(/^(?:and |so )?(?:what about|how about|and)\s+(?:in |for )?(.{3,40})$/);
  if (!m || !/^(?:minyan|zmanim|weather)$/.test(last.do)) return '';
  const x = m[1].replace(/ please$/, '').trim();
  const head = last.do === 'minyan' ? `when is ${PNAME[last.prayer] || 'minyan'}` : last.do === 'weather' ? 'what is the weather' : `when is ${ZNAME[last.which] || last.which || ''}`.trim();
  if (last.do === 'zmanim' && head === 'when is') return '';
  if (DAYQ.test(x)) return `${head}${place} ${x.replace(/^on /, '')}`;
  if (last.do === 'minyan' && /^(?:shacharis|shachris|mincha|minche|maariv|mairev)$/.test(x)) return `when is ${x}${place}${day}`;
  if (isTown(x)) return `${head} in ${x}${day}`;
  return '';
}
const ZNAME = { shkia: 'shkia', shma: 'sof zman krias shema', tfila: 'sof zman tefila', plag: 'plag hamincha', neitz: 'netz', chatzos: 'chatzos', shabbos: 'candle lighting', tzeis: 'tzeis', alos: 'alos hashachar' };
function isTown(w) { try { return towns().has(w) || Boolean(require('./zips').findTown(w, 'NJ') || require('./zips').findTown(w, 'NY')); } catch { return false; } }

// One name, two towns callers here use: asked once, never picked for him (owner, Dec 30).
const TWINS = { monroe: 'Monroe, New York, or Monroe, New Jersey?', manchester: 'Manchester in England, or Manchester, New Jersey?' };
function twin(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9': ]/g, ' ').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.*\b(?:in|to|from|near)) (monroe|manchester)(?= (?:today|tonight|tomorrow|this|on|at|next|open)\b|$)(.*)$/);
  if (!m || /\b(?:email|call|order|remind)\b/.test(m[1]) || /\bfrom .* to$/.test(m[1])) return null;
  return { head: `${m[1]} ${m[2]} ___${m[3]}`, ask: TWINS[m[2]] };
}
// "The New Jersey one" becomes "new jersey"; anything else said is kept.
function twinSaid(text, said = '') { { const n = /\b(?:the )?(first|second|other|last)(?: one)?\b/i.exec(String(text || '')); if (n && said) { const two = /manchester/i.test(said) ? ['england', 'new jersey'] : ['new york', 'new jersey']; return two[/first/i.test(n[1]) ? 0 : 1]; } } const m = /\b(new jersey|jersey|new york|york|england|english)\b/i.exec(String(text || '')); return m ? { jersey: 'new jersey', york: 'new york', english: 'england' }[m[1].toLowerCase()] || m[1].toLowerCase() : ''; }

// "That's wrong": the answer he just got was not what he asked for.
const WRONG = /^(?:no )?(?:that(?:'?s| is| was) (?:wrong|not (?:right|what i (?:asked|said|meant|wanted)(?: for)?))|(?:the )?wrong answer|you got (?:it|that) wrong|you (?:heard|understood) (?:me|it|that) wrong|not what i (?:asked|said|wanted)(?: for)?|you did(?:n'?t| not) understand me)$/;
function wrong(text) { return WRONG.test(String(text || '').toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim()); }

module.exports = { tidy, missing, join, greeting, follow, twin, twinSaid, wrong, isTown };
