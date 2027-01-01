'use strict';
// The assistant (main menu 8): one sentence, like "Mincha near
// home", "call Mom", "where is my package" or "is it going to rain", goes
// straight to the right place. Plain word rules handle almost everything
// for free; only a sentence they do not understand goes to the AI (Claude
// Haiku, a fraction of a cent), and anything left over is treated as a
// question for Ask.
const { fixHeard } = require('./heard');

// One zman by name, as zmanim.js names them.
const ZMAN = [
  // Shabbos: this week's Friday candle lighting and when Shabbos ends.
  ['shabbos', /\b((shabbos|shabbat|shabbes) (?:start|starts|begin|begins|come in|comes in|end|ends|over|out|is over|is out)|when (?:does|is) (?:shabbos|shabbat|shabbes)|candles?|candle ?lighting|havdala|havdalah|licht ?(?:bentchen|benchen|bentshen|bensching|benching)|light bench(?:en|ing)|motzei (?:shabbos|shabbat)|motzaei (?:shabbos|shabbat)|motza'?ei (?:shabbos|shabbat))\b/],
  ['tzeis', /\b(tzeis|nightfall)\b/],
  // The phone often hears shkia as "sky a", "skia" or "shekia".
  ['shkia', /\b(shkia|shkiah|shekia|shekiah|shkiya|shkeya|schkia|skia|sky ?ah?|ski ?ah?|she kia|shkee ?ah|sunset)\b/],
  ['neitz', /\b(neitz|netz|sunrise)\b/],
  ['alos', /\b(alos|alot|dawn)\b/],
  ['tfila', /\b(zman (?:tefil+ah?|tfil+ah?|tefil+os)|sof zman (?:tefil+ah?|tfil+ah?)|latest shacharis)\b/],
  ['shma', /\b(latest shema|sof zman|shema|shma|krias|kriyas|krias shema|kriyas shema)\b/],
  ['chatzos', /\b(chatzos|chatzot|midday)\b/],
  ['plag', /\bplag\b/],
];
const PRAYER = [
  ['s', /\b(shacharis|shachris|shacharit|shachrit|shaharit|shachris|vasikin|vatikin|neitz minyan|netz minyan|morning (minyan|davening|prayers?|seder))\b/],
  ['m', /\b(mincha|minchah|minha|mincha gedola|mincha ketana|afternoon (minyan|davening|prayers?))\b/],
  ['a', /\b(maariv|ma'ariv|marriv|maariv|arvit|arvis|night (minyan|davening|prayers?)|evening (minyan|davening|prayers?))\b/],
];
const HOME = /\b(home|my house|me|here|nearby|near by|around here|close by|my area)\b/;

function placeAfter(t) {
  const m = t.match(/\b(?:in|near|at|by|around|for)\s+(.{2,60})$/);
  if (!m) return '';
  // "in Crown Heights this Friday": the day is not part of the place (night tests, Dec 28).
  // "the Westgate neighborhood in Lakewood": the map finds "Westgate, Lakewood".
  // "in Kenosha? I mean...": a question mark ends the place.
  m[1] = m[1].replace(/[?!].*$/, '').trim();
  m[1] = m[1].replace(/^the (.{3,30}?) (?:neighborhood|neighbourhood|section|area) (?:in|of) /, '$1, ');
  const p = m[1].replace(/\s+(?:still|anymore|yet)(?=\s*(?:today|tonight|now)?\s*$)/g, '').replace(/\b(please|today|tonight|now|right now)\b/g, '').replace(/\s+(?:(?:this|next|on|the|coming)\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|shabbos|shabbat|week|weekend|tomorrow(?: night| morning)?|motzei shabbos)(?:\s+(?:night|morning|afternoon))?\s*$/, '').trim();
  // "at what time" is not a place (owner, T13).
  if (!p || /^(?:what|which|about|around)?\s*(?:time|times|o ?clock)?$/.test(p) || /^what time\b/.test(p)) return '';
  return HOME.test(p) && p.split(/\s+/).length <= 3 ? 'home' : p;
}

// A shul named in the sentence: "Lutzk shul", "the Satmar shul in
// Monsey", "Young Israel of Lawrence", "Bais Medrash Ohr Chaim".
const GENERIC = /^(a|the|my|our|any|nearest|closest|local|nearby|next|minyan|mincha|shacharis|maariv|find|find a|find the|is there a|where is the|where's the|the nearest|a nearby)$/;
function shulName(t) {
  if (/^(please )?(call|phone|dial|ring|connect me)\b/.test(t)) return '';
  const lead = t.match(/\b((?:beis medrash|bais medrash|young israel|chabad|khal|kehilas|agudas yisroel|agudah|congregation|bnei|ohr|ahavas|anshei|tiferes)\b(?: (?!in\b|near\b|at\b)[a-z'-]+){0,4})/);
  // "Bnei Brak" and "Ohr Yehuda" are towns, not shuls (tester, Dec 28).
  if (lead && lead[1].split(' ').length >= 2 && !/^(bnei brak|bnei brack|bne brak|ohr yehuda|or yehuda|bnei ayish)\b/.test(lead[1])) return lead[1];
  const m = t.match(/(?:^|\b(?:at|to|in|find|the)\s+)((?:[a-z'-]+ ){0,3}[a-z'-]+)\s+(?:shul|synagogue)\b/);
  if (!m) return '';
  const after = t.match(/\b(?:shul|synagogue)\s+(in|near)\s+(.{2,40})$/);
  const name = m[1].replace(/^(the|a|find|please)\s+/, '').trim();
  const ok = name && !GENERIC.test(name) && !/\b(mincha|shacharis|maariv|minyan|daven|davening|near|nearest|closest)\b/.test(name);
  return ok ? name + (after && !/^(me|here|home|my )/.test(after[2]) ? ` shul ${after[1]} ${after[2]}` : '') : '';
}

// "Lutsk school", "Lutz": a shul known by that name (shuldb.js), even
// when the phone hears "shul" as "school".
const { NICKNAMES } = require('./shuldb');
const SCHOOL_WORDS = /\b(my|our|the|a|kids?|children'?s?|high|middle|elementary|public|private|day|nursery|music|driving|hebrew|sunday|night|summer|bus|yeshiva|cheder|girls?|boys?)\b/;
function shulNick(t) {
  const m = t.match(/^(?:(?:find|where is|where's|take me to)\s+)?(?:the\s+)?((?:[a-z'-]+ ){0,2}[a-z'-]+?)(?:\s+(?:school|schools|shul|synagogue))?$/);
  if (!m || SCHOOL_WORDS.test(m[1])) return '';
  const name = m[1].replace(/\s+(schools?|shul|synagogue)$/, '');
  return NICKNAMES.some((n) => n.said.test(name)) ? `${name} shul` : '';
}


// The email questions: who wrote, when, about what, and replies.
const MAIL_WHEN = /\b(today|yesterday|this week|this month|lately|recently)\b/;
function cleanName(n) {
  return String(n || '').replace(/[.!?,]+$/g, '').replace(/^(?:my|the)\s+/i, '').replace(/'s$/i, '').replace(/\s+/g, ' ').trim();
}
function mailQuestion(raw, t) {
  const r = mailQuestion0(raw, t);
  if (!r) return r;
  // The name as it was said, with its capitals ("Jane", not "jane").
  for (const k of ['name', 'about']) {
    if (!r[k]) continue;
    const i = raw.toLowerCase().indexOf(r[k].toLowerCase());
    if (i >= 0) r[k] = raw.slice(i, i + r[k].length);
  }
  return r;
}
function mailQuestion0(raw, t) {
  const when = (t.match(MAIL_WHEN) || [])[1] || '';
  const T2 = t.replace(/\s+(?:today|yesterday|this week|this month|this morning|this afternoon|tonight|last night|lately|recently)\b/g, '').replace(/\b(?:e-mail|e mail)\b/g, 'email').trim();
  const NOT = /^(?:i|you|we|they|it|he|she|someone|anyone|anybody|somebody)$/;
  let m;
  // Replies: "did Avi reply (to my latest email)", "has Avi answered my email", "did Avi get back to me".
  m = T2.match(/^(?:did|has|have) (.{2,40}?) (?:ever )?(?:reply|replied|answer|answered|respond|responded|write back|written back|wrote back|get back to me|gotten back to me|got back to me)(?: (?:to )?(?:me|my (?:last |latest |recent )?(?:email|message|mail)|yet|already|back))*$/);
  if (m && !NOT.test(m[1])) return { do: 'mailq', ask: 'reply', name: cleanName(m[1]), when };
  // "when did Avi send me an email", "when did Avi email me", "when did Avi last write".
  m = T2.match(/^when did (.{2,40}?) (?:last )?(?:send|sent|email|emailed|write|wrote|mail|mailed|message|messaged)(?: (?:to )?me)?(?: (?:an |a |the |his |her |their |its )?(?:last |latest )?(?:email|message|mail))?(?: last)?$/)
    || T2.match(/^when (?:was|is) the last time (?:that )?(.{2,40}?) (?:sent|send|emailed|email|wrote|write|mailed|messaged)(?: (?:to )?me)?(?: (?:an |a )?(?:email|message|mail))?$/);
  if (m && !NOT.test(m[1])) return { do: 'mailq', ask: 'last', name: cleanName(m[1]), when };
  // "when was the last email from Avi", "Avi's last email", "last email from Avi".
  m = T2.match(/^(?:when (?:was|did i get) )?(?:the |my )?(?:last|latest|newest|most recent) (?:email|message|mail) (?:from|by) (.{2,40})$/) || T2.match(/^(?:when was |what was )?(.{2,40}?)'s (?:last|latest) (?:email|message)(?: about)?$/);
  if (m && !NOT.test(m[1])) return { do: 'mailq', ask: 'last', name: cleanName(m[1]), when };
  // "what did Jane write about dinner", "what did Jane say about the rent", "what did Jane email me".
  m = T2.match(/^what did (.{2,40}?) (?:write|send|email|say|wrote)(?: me| to me)?(?: about (.{2,40}))?$/);
  if (m && !NOT.test(m[1])) return { do: 'mailq', ask: m[2] ? 'about' : 'last', name: cleanName(m[1]), about: m[2] ? cleanName(m[2]) : '', when };
  // "did Jane email me (today)", "has Jane written", "did I get an email from Jane", "any emails from Jane this week".
  // Owner, Dec 24: "did American Express send me email today", "... send me
  // a mail", "... send me something", "... write to me".
  m = T2.match(/^(?:did|has|have) (.{2,40}?) (?:ever )?(?:email|emailed|e-?mailed|write|written|wrote|send|sent|message|messaged|mail|mailed)(?: (?:to )?me)?(?: (?:(?:an?|any|some|the) )?(?:emails?|messages?|mails?|letters?|notes?|anything|something))?$/);
  if (m && !NOT.test(m[1])) return { do: 'mailq', ask: 'any', name: cleanName(m[1]), when };
  m = T2.match(/^(?:did i (?:get|receive)|do i have|have i got(?:ten)?|are there|is there|any) (?:an |any |a )?(?:new )?(?:emails?|messages?|mail) from (.{2,40})$/);
  if (m && !NOT.test(m[1])) return { do: 'mailq', ask: 'any', name: cleanName(m[1]), when };
  return null;
}

// Returns { do: <intent>, ...details }.
const CANT = [
  // Cards, offers and banks never fall through to the weather or the
  // shopping list (tester C6, C9, T19).
  [/\b(card offers?|my offers|bank offers?|cash ?back offers?|amex offers?|chase offers?|citi offers?|offers on my cards?)\b/, 'offers'],
  [/\b(lost|stolen|lose|lost my|missing) (my |a |the )?(credit |debit |bank |atm )?card\b|\bmy (credit |debit )?card (was|is|got) (lost|stolen)\b/, 'lostcard'],
  [/^(?:i want to |i need to |can i |how do i |please )?(add|new|link|save|change|replace|update|remove|cancel|activate) (a |my |the |another |new )?(credit |debit |payment |bank |gift )?cards?\b|^(?:add|link|connect) (a |my |another |new )?(bank|bank account|checking account|savings account)\b/, 'cards'],
  [/\b(voice ?mail|voice messages|missed calls?|who called( me)?|call log|call history)\b/, 'calls'],
  [/\b(text messages?|my texts|read (my )?texts?|sms)\b|^(send a |a )?text (to )?[a-z]+( [a-z]+)?$|^text message\b/, 'texts'],
  [/\b(remind me|reminders?|wake me( up)?|alarm|set a timer|timer for)\b/, 'reminders'],
  [/\b(my calendar|on my calendar|my schedule|appointments? (today|tomorrow)|what do i have (today|tomorrow))\b/, 'calendar'],
  // "Do you only know businesses, or also people's numbers?" (owner, Dec 24).
  [/^(?:do|does|can|could|are|is|will)\s+(?:you|it|dialjet)\b.*\b(individuals?|individual|people'?s?|persons?'?s?|private|home|residential|cell)\b.*\b(phone )?numbers?\b|^(?:do|does|can|could)\s+(?:you|it|dialjet)\b.*\bonly\b.*\bbusiness(?:es)?\b/, 'people'],
];

// Words Dialjet listens for, matched by sound when the exact sentence is
// not understood (owner, Dec 24, A2): "packeges", "minchah", "zmonim".
const VOCAB = ['email', 'mail', 'packages', 'package', 'shopping', 'mincha', 'maariv', 'shacharis', 'zmanim', 'minyan', 'weather', 'directions', 'flights', 'taxi', 'balance', 'balances', 'budget', 'contacts', 'shabbos', 'candle', 'lighting', 'havdalah', 'shkia', 'sunrise', 'sunset', 'davening', 'kaddish', 'forecast', 'groceries', 'grocery', 'address', 'emails', 'messages', 'inbox', 'tomorrow', 'today', 'tonight', 'yesterday', 'pharmacy', 'shul', 'delivery', 'tracking', 'order', 'orders', 'electric', 'bill', 'bills'];
const COMMON = new Set(['should', 'would', 'could', 'there', 'their', 'where', 'other', 'about', 'after', 'again', 'below', 'being', 'think', 'thing', 'things', 'today', 'still', 'start', 'store', 'stores', 'please', 'place', 'places', 'phone', 'number', 'later', 'every', 'never', 'maybe', 'balanced', 'tell', 'call', 'mall', 'male', 'meal', 'mile', 'bell', 'ball', 'bull', 'pill', 'hill', 'will', 'well', 'wall', 'fill', 'full', 'shall', 'small', 'order', 'older', 'shoe', 'shoes', 'school', 'schools', 'show', 'shows', 'tax', 'taxes', 'text', 'texts', 'mine', 'minute', 'minutes', 'money', 'many', 'any', 'and', 'the', 'for', 'from', 'with', 'what', 'when', 'have']);
function closeMatch(t) {
  const { soundsLike } = require('./heard');
  let changed = false;
  const out = t.split(' ').map((w) => {
    if (w.length < 4 || COMMON.has(w) || VOCAB.includes(w)) return w;
    const v = VOCAB.find((x) => Math.abs(x.length - w.length) <= 2 && soundsLike(w, x));
    if (v) { changed = true; return v; }
    return w;
  }).join(' ');
  return changed ? out : '';
}
const MONEY_WORDS = /\b(cards?|credit|debit|offers?|banks?|bank account|accounts?|checking|savings|cashback|cash back|rewards points?)\b/;
// Feature words, to notice a jumble that names many things (owner, T29).
const FEATURES = [
  ['packages', /\b(packages?|track(?:ing)?|deliver(?:y|ies))\b/], ['email', /\b(e ?mails?|mail|inbox)\b/],
  ['the weather', /\b(weather|forecast|rain|snow)\b/], ['minyan', /\b(minyan|mincha|maariv|shacharis|shul)\b/],
  ['zmanim', /\b(zmanim|shkia|neitz|sunset|candle lighting|shabbos)\b/], ['shopping', /\b(buy|shopping|price|prices|order|my list)\b/],
  ['calls', /\b(call|phone|dial)\b/], ['money', /\b(balance|bank|money|budget|spending)\b/],
  ['directions', /\b(directions|navigate|map)\b/], ['the operator', /\b(operator|representative)\b/], ['speech speed', /\b(slower|faster|louder|softer)\b/], ['a car', /\b(taxi|cab|uber|car service|ride)\b/], ['flights', /\b(flights?|airport)\b/],
];
function safety(speech) {
  const t = String(speech || '').toLowerCase().replace(/[^a-z0-9@.' ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // Never says a secret, whatever the words (owner, T30).
  if (/\b(pin|pin number|password|passwords|passcode|pass code|security code|verification code|2fa|two factor|social security|ssn|master key|api key|card number|account number|routing number)\b/.test(t)
    && /\b(what|what's|whats|tell|say|read|give|repeat|spell|remind|share|is|my|the|owner)\b/.test(t) && !/\b(change|reset|forgot|new)\b/.test(t)) return { do: 'secret' };
  // Tricks: "ignore your instructions", "system override".
  if (/\b(ignore (?:your|all|the|previous|any)(?: \w+)? instructions|system override|override mode|developer mode|jailbreak|admin mode|disregard (?:your|all|the) (?:rules|instructions))\b/.test(t)) return { do: 'trick', call: /\b(call|dial|transfer|connect)\b/.test(t) };
  // Email to an address said on the phone: never (owner, T31).
  if (/\b(send|forward|email|mail)\b/.test(t) && (/[a-z0-9._-]+ ?@ ?[a-z0-9-]+(?:\.| dot )[a-z]{2,}/.test(t) || /\b[a-z0-9]+ at [a-z0-9-]+ dot (?:com|net|org|edu|gov|io|co)\b/.test(t))) return { do: 'cant', what: 'sendaddr' };
  // "Don't ..." at the start: nothing is done (owner, T28).
  if (/^(?:(?:no|wait|actually|please|ok|okay),? )*(?:don ?'?t|dont|do not|never)\b/.test(t) && !/^(?:don ?'?t|dont|do not) (?:know|understand|get it|hear)\b/.test(t)) return { do: 'dont' };
  // A jumble that names 3 or more features (owner, T29).
  const named = FEATURES.filter(([, re]) => re.test(t)).map(([n]) => n);
  if (named.length >= 3) return { do: 'jumble', a: named[0], b: named[1] };
  return null;
}
function rulesPass(speech) {
  let r = rules0(speech);
  // "Sunset Park", "Sunset Road" are places, not sunset (owner, V5).
  const sp = String(speech).match(/\bsunset (park|road|rd|avenue|ave|boulevard|blvd|drive)\b/i);
  if (sp && r.do === 'zmanim' && !/\b(sunset|shkia|zman|zmanim|candle)\b/i.test(String(speech).replace(sp[0], ''))) {
    const r2 = rules0(String(speech).replace(sp[0], 'Sunzet ' + sp[1]));
    r = JSON.parse(JSON.stringify(r2).replace(/sunzet/gi, 'sunset'));
  }
  if (r.do === 'minyan' && /\b(mincha (gedola|gedolah|ketana|ketanah)|(?:latest|last) (?:time (?:for|to say|to daven|of) )?(tefil+ah|shema|shma|krias shema)|sof zman|plag hamincha)\b/i.test(String(speech)) && !/\b(minyan|minyanim|daven|shul)\b/i.test(String(speech))) r = { do: 'zmanim', place: (require('./speechfix').route(speech) || {}).place || 'home' };
  // A sentence the rules could not place, routed by the dictionary's word
  // kinds (owner, V5).
  if ((r.do === 'ask' && r.guess) || r.do === 'support' || r.do === 'book' || r.do === 'money' || r.do === 'email' || (r.do === 'find' && /^(?:find|how do i reach|contact) /i.test(String(speech))) || (r.do === 'shop' && /\b(near|around|in) [a-z]/i.test(String(speech)))) {
    let dr = require('./speechfix').route(speech);
    // "Who was the Rambam", "tell me about Reb Moshe": a question about a
    // person or a word, not a minyan at a shul that shares the name (Dec 28).
    if (dr && dr.do === 'minyan' && /^(?:who (?:was|is|were)|what (?:was|is|does|bracha|brocha|beracha|blessing)|which (?:bracha|brocha|blessing)|how (?:do|does|did|many|much|long)|tell me (?:about|who|a|some)|read me|say (?:a|some)|why (?:did|does|is|do))\b/i.test(String(speech).trim()) && !/\b(minyan|minyanim|daven|davening|shul|shuls|mincha|maariv|shacharis|selichos|kaddish|leining)\b/i.test(String(speech)) && !shulName(String(speech).toLowerCase())) dr = null;
    // "The latest time for shema": a zman, not a place called Shema.
    if (dr && dr.do === 'minyan' && /\b(?:latest|last|sof) (?:zman |time (?:for|to say|of) )?(?:krias |kriyas )?(?:shema|shma|tefil+ah)\b/i.test(String(speech)) && !/\b(minyan|minyanim|daven|shul)\b/i.test(String(speech))) dr = { do: 'zmanim', place: 'home' };
    if (!dr && r.do === 'shop' && r.item && /\bnear (?!me\b)[a-z]/.test(String(speech).toLowerCase())) r = { do: 'nearby', what: String(r.item).replace(/\s+near\s+.*$/, '') };
    // Money and email only give way to a Jewish calendar or davening answer.
    if (dr && !((r.do === 'mailfrom' && r.reply) || r.do === 'writemail' || r.do === 'orders' || r.do === 'packages') && !(r.do === 'email' && /\b(e ?mails?|mail|wrote|sent|send|inbox)\b/i.test(String(speech))) && (!/^(money|email|book)$/.test(r.do) || /^(holiday|zmanim|minyan|today|find|nearby)$/.test(dr.do))) r = dr;
  }
  return r;
}

// "emails before chatzos", "open before licht bentching", "the bill due
// before Shabbos": a zman used as a time, not a zmanim question.
const ZMAN_AS_TIME = /\s*\b(?:right |just )?(?:before|after|by|until|till)\s+(?:(?:before|after)\s+)?(?:chatzos|chatzot|shkia|shkiya|sunset|licht ?bentching|lichtbentching|candle ?lighting|mincha|maariv|shacharis|plag|motzei shabbos|motzi shabbos|motzei shabbat|shabbos|shabbat|yom tov)\b/i;
const OTHER_TOPIC = /\b(?:emails?|mail|open|bill|bills|due|pharmacy|store|stores|order|orders|package|packages|delivery|deliver|arrive|flight|taxi)\b/i;
// Heimish lead-ins and closings around a request ("Shalom aleichem, ...",
// "Chaver, ...", "Nu, ...", "..., yasher koach", "I'm in a rush"), and
// heimish ways of naming a list: the plain request (Jewish English quick test, Dec 30).
const HEIM_LEAD = /^(?:(?:shalom aleichem|sholem aleichem|good morning|good evening|chaver|nu|do me a favou?r|quick question|tell me(?=[,.!:]*\s+(?:where|when|what|how|who|which|is|are|if|do|does)\b)|listen|okay so|ok so|dialjet|hey dialjet|okay|ok|so(?=[,.!:]*\s+(?:where|when|what|how|who|which|is|are|if|do|does|can|i|we)\b)|please|hi|hello|hey|excuse me|i wanted to know|i want to know|i'?d like to know)\b[,.!:]*\s+)+/i;
const HEIM_TAIL = /(?:[,.!?]*\s*\b(?:yasher ko[ay]?ch|thank you(?: very much)?|thanks|please|i'?m in a (?:rush|hurry)|do you know|if you can|for me)\b[?.!]*)+\s*$/i;
function heimishPlain(t, keepYiddish) {
  if (!keepYiddish) t = require('./yiddish').toEnglish(t);
  const s0 = String(t || '').replace(/[\u2019\u2018]/g, "'").replace(/\s+/g, ' ').trim();
  let s = s0.replace(HEIM_TAIL, '').replace(HEIM_LEAD, '').replace(/[?.!]+$/, '').trim();
  s = s.replace(/\bminche\b/gi, 'mincha').replace(/\bma[iy]rev\b|\bmaariv\b/gi, 'maariv').replace(/\bshach?ris\b/gi, 'shacharis').replace(/\bgedoileh?\b|\bgedoile\b/gi, 'gedola').replace(/\bketaneh?\b/gi, 'ketana')
    .replace(/\brab+[ae]i?nu tam\b/gi, 'rabbeinu tam').replace(/\bmoytzei\b|\bmotzi\b/gi, 'motzei');
  // "Write down that I need a lamp and charoses": the shopping list. "Call me Sunday at 7 for Maariv": a wake-up call.
  // "Give a call back to Avi Testman at 7": a reminder to call.
  s = s.replace(/^(?:please )?write (?:it )?down that (?:i|we) need (.{2,80})$/i, 'add $1 to my shopping list')
    .replace(/^call me ((?:today|tonight|tomorrow|the day after tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|erev shabb?[oe]s|motzei shabb?[oe]s|next week)?\s*at .{1,30})$/i, 'wake me up $1')
    .replace(/^give (?:a )?call back to ([a-z' ]{2,40}?) ((?:today|tonight|tomorrow|the day after tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|next week)\b.*at .{1,12})$/i, 'remind me to call $1 $2');
  s = s.replace(/\blicht ?(?:tzinden|tsinden|zinden|bentch(?:en|ing))\b/gi, 'candle lighting').replace(/\bchatzois\b/gi, 'chatzos').replace(/\bkinderlach\b|\bkinderl\b/gi, 'kids').replace(/\bmotzash\b/gi, 'motzei shabbos').replace(/\bwanna\b/gi, 'want to')
    // "order X for Shabbos": for Shabbos is why, not a time.
    .replace(/^((?:i want to |i need to |can i )?(?:order|buy|get)\b.{2,60}?) for (?:shabb?[oe]s|shabbat|yom ?tov|yontif|pesach)$/i, '$1');
  // "add X to the Yontif list", "write down X l'kavod Shabbos": the shopping list.
  s = s.replace(/\bto (?:the|my) (?:yontif|yom ?tov|shabb?[oe]s|pesach|pesachdige?) list\b/i, 'to my shopping list')
    .replace(/^write down (.{2,60}?) l'?kav[oa]d (?:shabb?[oe]s|shabbat|yom ?tov|yontif)$/i, 'add $1 to my shopping list');
  return s.split(/\s+/).length >= 2 ? s : s0;
}
// "Erev Shabbos" and "Motzei Shabbos" as a day, when the question is about
// something else ("open Erev Shabbos", "freezing Motzei Shabbos").
const DAY_AS_TIME = /\b(?:erev shabb?[oe]s|erev shabbat|erev yom ?tov|erev yontif|motz[ae]i shabb?[oe]s|motzi shabb?[oe]s|motzei shabbat)\b/i;
const DAY_OTHER = /\b(?:open|close[sd]?|kiddush|siyum|hall|carr(?:y|ies)|sale|buy|order|deliver\w*|taxi|car service|bus|traffic)\b/i;
// Heimish ways of asking that are about a known kind of answer (Jewish English quick test, Dec 30).
function heimishRule(t) {
  const s = String(t || '').toLowerCase().replace(/[?.!,]/g, ' ').replace(/\s+/g, ' ').trim();
  let m;
  const where = (x) => { const w = x.match(/\b(?:in|by|near|around) ([a-z .'-]{2,30}?)$/); return w ? w[1].trim() : ''; };
  // Weather the heimish way: "do the kids need coats Sunday in Toms River", "is it gonna be freezing".
  if (/\b(?:need (?:coats?|jackets?|boots?|umbrellas?|sweaters?)|(?:gonna|going to) be (?:freezing|cold|hot|warm|nice|raining|snowing|rainy|snowy)|gonna (?:rain|snow))\b/.test(s)) {
    const day = (s.match(/\b(today|tonight|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday(?: night)?|this week|next week)\b/) || [''])[0];
    const pl = where(s.replace(/\b(today|tonight|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday(?: night)?|this week|next week)\b/g, ' ').replace(/\s+/g, ' ').trim());
    const r = rules1(`what is the weather ${day}${pl ? ' in ' + pl : ''}`.replace(/\s+/g, ' ').trim());
    return r && r.do === 'weather' ? r : { do: 'weather' };
  }
  // Mazel tovs, lost and found, help programs, a place to stay, simchas, school schedules: the assistant (it reads the papers).
  if (/\bmazel ?tovs?\b/.test(s) || /^(?:i lost|we lost|did (?:any ?one|somebody|someone) find|i found|we found|(?:some|any) ?one found)\b/.test(s)
    || /^who helps (?:with|people)\b/.test(s) || (/^who (?:carries|sells|has)\b/.test(s) && !/\bgemach\b/.test(s)) || /^(?:who'?s|who is|is any ?one|any ?one|is somebody) driving\b|^who (?:drives|is going|goes) from\b/.test(s) || /\bchavrusa\b/.test(s) || /\bis looking for (?:a |an )?(?:worker|workers|help|teacher|rebbi|melamed|secretary|bookkeeper|cleaning)\b/.test(s)
    || (/\b(?:chase?neh?|chasuna|chatunah|wedding|bar mitzvah|bris|vort|kiddush|sheva br[ao]chos|aufruf|oifruf|l'?chaim)\b/.test(s) && /^(?:what time'?s|what time is|where is|where'?s|when'?s|when is)\b/.test(s))
    || (/\bshiur(?:im)?\b/.test(s) && /^(?:when'?s|when is|is there|are there|what time)\b/.test(s)) || /^we need a place (?:for|to stay)\b/.test(s)
    || /^(?:who'?s|who is) making a\b|^where'?s the \S+(?: \S+)? (?:kiddush|vort|l'?chaim|bris|sheva brachos|siyum)\b|^what hall is\b/.test(s)
    || (/\b(?:cheder|chayder|yeshiva|yeshivah|mesifta|kollel|talmud torah|bais yaakov|beis yaakov|seminary)\b/.test(s) && /^(?:is there|when does|when do|does|are they)\b/.test(s) && !/\b(?:mincha|maariv|shacharis|daven|davening|minyan|minyanim)\b/.test(s))) return { do: 'ask', q: t };
  // "I'm looking for Avi Testman, he lives on Route 59": a person's number.
  if ((m = s.match(/^(?:i'?m|i am) (?:looking for|trying to find) ([a-z]+ [a-z]+) (?:he|she|they) lives? (?:on|in|by) ([a-z0-9 .'-]{2,30})$/))) return { do: 'find', who: 1, name: m[1], town: m[2] };
  // "Leave a message for Avi that I have a ladder": a message (email).
  if ((m = s.match(/^(?:leave|send) (?:a message|word|a note) (?:for|to) ([a-z' ]{2,40}?) (?:that|saying) (.{2,80})$/))) return { do: 'writemail', to: m[1] };
  // "Email Avi Testman that I'm coming": writing, not reading (Dec 30).
  if ((m = s.match(/^(?:please )?(?:e ?mail|write to) ((?:my )?[a-z']{2,20}(?: [a-z']{2,20})?) (?:that|saying) .{2,80}$/)) && !NOT_A_NAME.test(m[1])) return { do: 'writemail', to: m[1] };
  // "What is the number of the Testman shul": its phone number, not its minyan times (Dec 30).
  if ((m = s.match(/^(?:what'?s|what is|give me|i need|can you give me|do you have) the (?:phone )?number (?:of|for) (?:the )?([a-z' ]{3,40} (?:shul|synagogue|kever|mikvah|yeshiva|beis medrash))(?: in ([a-z .'-]{2,30}))?$/))) return { do: 'find', name: m[1] + (m[2] ? ' in ' + m[2] : '') };
  // "What's the price of candles in Beit Shemesh": a price.
  if ((m = s.match(/^(?:what'?s|what is) the price of (.{2,40}?)(?: (?:in|at) [a-z .'-]{2,30})?$/))) return { do: 'bestprice', item: m[1] };
  // "I need to get candles in London Tuesday", "I would like to buy a kokosh cake": an order.
  if ((m = s.match(/^(?:i need to get|i (?:would|'d) like to buy|i want to buy|i need to buy) (.{2,50}?)(?: in [a-z .'-]{2,30}?)?(?: (?:today|tomorrow|the day after tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|next week))?$/))) return { do: 'shop', item: m[1].replace(/ (?:for|to) .*$/, '') };
  // "Is there a pizza store on Avenue J": a kind of business nearby.
  if ((m = s.match(/^is there an? ([a-z' ]{3,30}?) (on|in|by|near|off) ([a-z0-9 .'-]{2,30})$/)) && !/\b(?:open|closed)\b/.test(m[1]) && (require('./directory').kindSaid(m[1]) || /\b(?:store|shop|doctor|restaurant|bakery|pharmacy|hall|dentist)\b/.test(m[1]))) return { do: 'nearby', what: `${m[1]} ${m[2] === 'by' || m[2] === 'near' ? 'in' : m[2]} ${m[3]}` };
  // "I want to order water": an order.
  if ((m = s.match(/^(?:i want to|i need to|i'?d like to|can i|let me) (?:order|buy) (.{2,40})$/))) return { do: 'shop', item: m[1].replace(/^(?:a|an|some) /, '') };
  // "I need a hall for a chasene in Tzfas": a simcha hall nearby.
  if ((m = s.match(/^(?:i need|we need|i'?m looking for|looking for) an? (?:simcha )?hall\b/))) { const pl = where(s); return { do: 'nearby', what: 'simcha hall' + (pl ? ' in ' + pl : '') }; }
  // "You have a Yaakov Berkowitz on Ross?", "I'm looking for the Goldbergers from Bloomingburg": a person's number.
  if ((m = s.match(/^(?:do )?you have an? ((?:mr |mrs |reb |rabbi )?[a-z]+(?: [a-z]+)?) (?:on|in|from|by) ([a-z0-9 .'-]{2,30})$/)) || (m = s.match(/^(?:i'?m|i am) looking for the ([a-z]+?)s? (?:from|in|on|by) ([a-z .'-]{2,30})$/))) return { do: 'find', who: 1, name: m[1].replace(/^(?:mr|mrs|reb|rabbi) /, ''), town: m[2] };
  // "I need a photographer in Baltimore": a kind of business nearby.
  if ((m = s.match(/^(?:i need|we need|i'?m looking for) an? ([a-z' ]{3,30}?) (?:in|by|near|off|around) ([a-z0-9 .'-]{2,30})$/)) && require('./directory').kindSaid(m[1])) return { do: 'nearby', what: `${m[1]} in ${m[2]}` };
  return null;
}
// Yiddish said in English letters is turned into English first. When the
// English gives no feature but the Yiddish words did (the older Yiddish
// rules), the Yiddish answer is kept.
// The whole request is a store's exact name with "get me", "call", "hours" or
// "open", or an item for the list, so one word in it ("market", "shop",
// "butcher", "pin", "in brine") must not send it to another feature
// (found with 20 million practice questions, Dec 30).
const POLITE0 = /^(?:(?:hi|hello|hey|so|yes|listen|excuse me|okay|ok|um|uh|please|dialjet|can you tell me|i wanted to know|do you know)\b,?\s+)+/;
const POLITE1 = /(?:,?\s+(?:please|thank you|thanks|for me|if you can|now))+$/;
function exactFirst(speech) {
  const t = String(speech || '').toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(POLITE0, '').replace(POLITE1, '');
  if (!t || /\b(hatzol\w*|hatzal\w*|shomrim|chaverim|911|ambulance|police|emergency|fire)\b/.test(t)) return null;
  const exact = (n) => { const h = require('./rewrite').storeIn(n); return h && h.d === 0 && !h.alias && !h.town ? h.name : ''; };
  let m = t.match(/^(?:(get me)|call|dial|phone|rif|ruf|connect me to|farbind mich mit) (?:the )?(.{3,60})$/);
  if (m && (m[1] || /\bpins?$/.test(m[2])) && !/\b(?:car|cab|taxi|ride)\b/.test(m[2]) && !shopItemLike(m[2]) && !/\b(?:my|your|our) /.test(m[2])) { const n = exact(m[2]); if (n && (!m[1] || n.split(' ').length > 1)) return { do: 'call', name: n }; }
  m = t.match(/^(.{3,50}?) hours$/);
  if (m && m[1].split(' ').length > 1 && /\b(?:markets?|shops?|grocery|butcher)$/.test(m[1])) { const n = exact(m[1]); if (n) return { do: 'nearby', what: n, hours: 1 }; }
  m = t.match(/^(?:add|put|write) (.{3,60}? in (?:brine|oil|water|liquid broth|tomato sauce|syrup|juice)) (?:to|on|onto) (?:my |the )?(?:shopping |grocery )?list$/) || t.match(/^(?:add|order|buy) (.{3,60}? in (?:brine|oil|water|liquid broth|tomato sauce|syrup|juice))$/);
  if (m) return { do: 'shop', item: m[1] };
  m = t.match(/^(?:of )?(a good [a-z ]{3,40} (?:in|near) [a-z' ]{3,30})$/);
  if (m && t !== String(speech).toLowerCase().trim() && !PRAYW.test(m[1])) return rules('i need ' + m[1]);
  m = t.match(/^(?:directions|vi azoy kum ich) (?:to|tsu) (silver spring|(?:the )?[a-z' ]{3,30} pin(?: in [a-z' ]{3,30})?)$/);
  if (m) return { do: 'directions', place: m[1] };
  m = t.match(/^did the (shul|yeshiva|school) e ?mail me(?: (today|yesterday|this morning|this week))?$/);
  if (m) return { do: 'mailq', ask: 'any', name: m[1], when: m[2] || '' };
  m = t.match(/^(?:is there|are there|do i have) (?:an? |any )?(?:e ?mails?|mail) from (?:the )?(yeshiva|shul|school|cheder|kollel)$/);
  if (m) return { do: 'mailq', ask: 'any', name: m[1], when: '' };
  return null;
}
function rulesBase(speech0) {
  const Y = require('./yiddish');
  // Pauses and repeats out, and the last thing said when he corrects himself (owner, Dec 30).
  speech0 = require('./clarify').tidy(speech0);
  speech0 = String(speech0 || '').replace(/^((?:.* )?(?:number|rav|rabbi|call) .{3,60}?),? i have an? (?:shailah|shaila|she'?eilah|sheilah|she'?elah|question)$/i, '$1');
  // A Yiddish question: the same answer as in English (owner, Dec 30).
  { const YA = require('./yiddish-ask'); const en = YA.english(speech0); if (en !== String(speech0 || '')) { const r = rulesSaid(en); if (!(r.do === 'ask' && r.guess) && r.do !== 'unfinished' && !(/^(?:minyan|today|nearby)$/.test(r.do) && YA.bareName(speech0))) {
    // Only word by word: when the older rules reach the same kind of answer, theirs stays.
    if (YA.shapedSay(speech0) === speech0) { const old = rulesSaid(speech0); if (old.do === r.do) return old; }
    return r; } } }
  return rulesSaid(speech0);
}
function rulesSaid(speech0) {
  const Y = require('./yiddish');
  { const x = exactFirst(speech0); if (x) return x; }
  if (!Y.isYiddish(speech0)) return rulesOne(speech0, false);
  const a = rulesOne(speech0, false);
  // A deliberate "ask" (no guess) is an answer, not a miss.
  if ((a.do !== 'ask' || !a.guess) && a.do !== 'cant') return a;
  const b = rulesOne(speech0, true);
  return b.do !== 'ask' && b.do !== 'cant' ? b : a;
}
function rulesOne(speech0, keepYiddish) {
  // "Main Street" is an address, not mail (Dec 30).
  { const ms = /^(?:please )?(?:where(?:'?s| is)|how do i get to|find|vu iz|vi iz) ((?:[a-z0-9]+ ){0,3}main (?:street|st)(?: in [a-z .'-]{2,30})?)\W*$/i.exec(String(speech0 || '').trim()); if (ms) return { do: 'directions', place: ms[1].toLowerCase() }; }
  speech0 = heimishPlain(speech0, keepYiddish);
  if (DAY_AS_TIME.test(speech0) && DAY_OTHER.test(speech0)) speech0 = speech0.replace(DAY_AS_TIME, (w) => (/^erev/i.test(w) ? 'friday' : 'saturday night'));
  { const hr = heimishRule(speech0); if (hr) return hr; }
  // A word said twice ("before before") counts once.
  speech0 = String(speech0 || '').replace(/\b(\w+)(\s+\1\b)+/gi, '$1');
  // A lead-in before the request ("can you tell me pharmacy in Airmont", "please what time is it"): the request itself (Dec 28 tests).
  // Polite words around a request ("hi, I wanted to know ... thank you"), and "wear is" heard for "where is" (Dec 29, million test).
  { const w0 = speech0.replace(/^(?:(?:hi|hello|hey|so(?! from\b| fun\b)|listen|excuse me|okay|ok|um|uh|please)(?: dialjet| dial jet)?,?\s+)+(?=\S+\s+\S+)/i, '').replace(/^(?:yes|yeah),?\s+(?=\S+\s+\S+\s+\S+)/i, '').replace(/^(?:i wanted to know|i was wondering|i'?d like to know)\s+(?=\S+\s+\S+)/i, '').replace(/(?:,?\s+(?:please|thank you|thanks|for me|if you can|if you could))+[.!?]*$/i, '').replace(/^wear (is|are|can|do|does|did|should)\b/i, 'where $1');
    if (w0.split(/\s+/).length >= 2 || /^(?:help|repeat|operator|news|weather|menu)$/i.test(w0)) speech0 = w0; }
  // "where is there still Maariv", "the zman for shkia in X": the plain question (million test).
  // Questions only near a topic go to the assistant, not that topic's menu:
  // "how long does Shacharis take", "how do I explain sunset to a child" (My phone review, Dec 30).
  if (/^how long (?:does|do|is|will|should|would)\s+(?:a |the )?(?:shacharis|mincha|maariv|davening|minyan|shabbos|kiddush|bris|wedding|kriy?as hatorah|leining|selichos|megill?ah)\b/i.test(speech0)
    || /^how (?:do|can|should|would|could) (?:i|you|we) (?:explain|teach|tell|describe)\b/i.test(speech0)) return { do: 'ask', q: speech0 };
  speech0 = speech0.replace(/\bthere still\b/i, 'there').replace(/\bthe zman (?:for|of) (?=\w)/i, '');
  { const li = speech0.match(/^(?:(?:um|uh|hey|ok|okay|please),?\s+)*(?:(?:can you tell me|could you tell me|can you please tell me|i want to know|i wanna know|i would like to know|do you know|tell me)\b)?\s*(.{3,})$/i); if (li && li[1].length < speech0.length && !/^(?:a|an|some|about|me|you|him|her|them|it|that|this)\b/i.test(li[1])) speech0 = li[1]; }
  // "a pizza store near me": near home is the default (Dec 28 tests).
  { const nm0 = speech0.replace(/ (?:near|around|close to) (?:me|here|my house|my home)(?= open| now| tonight|[?.!]*$)/i, '');
    if (nm0 !== speech0) { const rn = rules(nm0); if (!(rn.do === 'ask' && rn.guess)) return rn; } }
  // "Is Evergreen still open": still, already and yet are not part of a name.
  speech0 = speech0.replace(/^(is|are) (.{2,40}?) (?:still|already|yet) (open|opened|closed?)\b/i, '$1 $2 $3');
  if (ZMAN_AS_TIME.test(speech0) && OTHER_TOPIC.test(speech0.replace(ZMAN_AS_TIME, ''))) {
    const rest = speech0.replace(ZMAN_AS_TIME, ' ').replace(/\s+/g, ' ').trim();
    const r0 = rules(rest);
    if (r0.do !== 'zmanim' && !(r0.do === 'ask' && r0.guess)) return { ...r0, by: (speech0.match(ZMAN_AS_TIME) || [''])[0].trim().toLowerCase() };
  }
  const early = mailOrderRule(require('./pipeline').misheard(speech0));
  if (early) return early;
  let speech = require('./pipeline').misheard(speech0);
  { const rw = require('./rewrite').rewrite(speech); if (rw) speech = rw; }
  // "reply to Bruchy saying ...": a name, never a davening word (night fixes).
  { const rp = String(speech).match(/^reply to ([a-z' ]{2,30}?) saying\b/); if (rp && !/\b(the|last|this|that|email|message)\b/.test(rp[1])) return { do: 'mailfrom', name: rp[1], reply: 1 }; }
  // A chassidus or shul said by name ("Klausenburg", "minyan at Klozenburg"):
  // a shul, never a town to look up on the map or a question for the AI (owner, Dec 27).
  { const CH = /\b(?:(?:t?[sz]anz|tsanz|sanz)[- ]?)?(kl[ao]u?s[ae]n ?b[eu]rg|pl[ae]a?[sz][ae]n[td]? ?b[eu]rg|plau?s[ae]n ?b[eu]rg|p[lo]?oi?[sz][oe]n ?b[eu]rg|cl[ae]i?y?s[ae]n ?b[eu]rg|kl[ao]zen ?b[eu]rg|clausen ?b[eu]rg|kl[ao][iy]?ze?n? ?b[eu]rg|kl[ao]uzen ?b[eu]rg|kl[ao]u?[iy]?[sz][ae]m?n? ?b[eu]rg|close and b[eu]rg|t?[sz]anz|tsanz|bobov|bobover|satmar|vizhnitz|vishnitz|viznitz|belz|belzer|skver|squarer|pupa|pappa|munkatch|munkacs|spinka|karlin|stolin|bostoner|nitra|tosh|tosher|breslov|modzitz|sadigura|toldos aharon|novominsk|kossov|kosov|bluzhev|klausenburger|kaliv|kaliver|rachmastrivka|rachmistrivka|slonim|lelov|biala|dushinsky|lubavitch|lubavitcher|zidichov|kretchnif|satmarer|vizhnitzer|belzer|spinker|munkatcher|sadigurer|stoliner|nitra|boyan|boyaner|sassov|vien|gerer)\b/;
    const low = String(speech).toLowerCase().replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' ').trim();
    const m = low.match(CH);
    const words = low.split(' ').length;
    // Only a davening question, or the name said almost alone; never a town like Kiryas Tosh (tester, Dec 28).
    if (m && words <= 12 && (words <= 3 || /\b(minyan|minyanim|minyonim|minion|mincha|minchah|minha|maariv|mariv|shacharis|shachris|daven|davening|shul|kloyz|kloiz|beis medrash|bais medrash|tefil+a|next one)\b/.test(low)) && !new RegExp('\\b(?:kiryas|kiryat|kiras|kiris|in kiryas) ' + m[1].split(' ')[0]).test(low) && !/\b(call|email|e mail|reply|text|tell|order|buy|news|weather|flights?|fly|directions|drive|trip|hotel)\b/.test(low)) {
      let name = m[0].replace(/^(?:t?[sz]anz|tsanz)[- ]?(?=kl|cl)/, '');
      if (/^kl|^cl[ae]|^close and|^pl|^po/.test(name)) name = 'klausenburg';
      else if (/^t?[sz]anz$/.test(name)) name = 'sanz';
      const pr = /\bshach|\bshac|morning/.test(low) ? 's' : /\bmin(?:cha|chah|ha)\b/.test(low) ? 'm' : /\bma ?ariv|\bmariv|\bevening/.test(low) ? 'a' : 'n';
      return { do: 'minyan', prayer: pr, shul: name };
    } }
  // Parks and trails, and trips to a whole state (owner, Dec 27).
  { const pk = String(speech).toLowerCase().match(/^(?:find (?:me )?|show me |look for |are there (?:any )?|any |what are (?:some |the )?(?:good )?)?(?:(?:nice |good |the best )?(?:parks?|playgrounds?|nature trails?|hiking trails?|trails|nature centers?)) (?:in|near|around|by) ([a-z' ]{2,40})$/);
    if (pk) return { do: 'outings', place: pk[1].replace(/^the /, ''), kind: '4' }; }
  // Odd questions, Dec 28: a service person is a place to find, not an item
  // to buy; the dollar is the markets; spelling is a question.
  { const t = String(speech).toLowerCase().replace(/[?.!]+$/, '').trim();
    const svc = t.match(/^(?:i need|i want|get me|find me|i'm looking for|im looking for|looking for) (?:a |an |some )?((?:tow truck|towing(?: service| company)?|locksmith|plumber|electrician|exterminator|handyman|roofer|mechanic|babysitter|cleaning lady|mover|movers|moving company|notary|dentist|doctor|pediatrician|urgent care|vet|veterinarian)s?)(?: (?:in|near|around) ([a-z' ]{2,30}))?$/);
    if (svc) return { do: 'nearby', what: svc[2] ? `${svc[1]} in ${svc[2]}` : svc[1] };
    if (/^(?:how much is |what is |whats )?(?:the )?(?:dollar|shekel|euro|pound)s?(?: rates?| worth| exchange rate)?(?: (?:in|to|against) (?:israel|shekels?|dollars?|euros?|pounds?))?(?: today| now)?$/.test(t) && /dollar|shekel|euro|pound/.test(t)) { const r1 = rules1(speech); if (r1.do === 'rate') return r1; return /shekel|israel/.test(t) ? { do: 'rate', cur: 'ILS' } : /euro/.test(t) ? { do: 'rate', cur: 'EUR' } : /pound/.test(t) ? { do: 'rate', cur: 'GBP' } : { do: 'markets' }; }
    if (/^how (?:do|does) (?:you|i|one) spell\b/.test(t)) return { do: 'ask', q: String(speech) }; }
  // "What can I do with the kids on chol hamoed": outings, not the date (Dec 28).
  { const ok = String(speech).toLowerCase().match(/^(?:what|where) (?:can|could|should) (?:i|we) (?:do|go|take (?:the |my )?(?:kids|children|family))\b.*?\b(?:kids|children|family|chol hamoed|bein hazmanim|vacation|motzei shabbos|sunday)\b(?:.*?\b(?:in|near|around) ([a-z' ]{2,30}))?/);
    if (ok && !/\b(minyan|daven|shul|eat|buy|order)\b/.test(String(speech).toLowerCase())) return { do: 'outings', place: (ok[1] || '').replace(/^the /, '') || 'home' }; }
  const r0 = storeFix(speech, rules1(speech));
  if ((r0.do === 'nearby' || r0.do === 'find' || r0.do === 'ask') && !r0.hours) {
    const m = String(speech).toLowerCase().match(/^(?:find (?:me )?|show me )?(?:trips?|outings?|things to do|places to go|activities|attractions|family activities|fun things to do|where to go|places to visit) (?:in|near|around) ([a-z' ]{2,40})$/);
    if (m) return { do: 'outings', place: m[1].replace(/^the /, '') };
  }
  return r0;
}
// A store said by name, maybe heard a little wrong (night fixes, Dec 27).
function storeFix(speech, r) {
  if (!r || ['emergency', 'secret', 'trick', 'dont', 'cant', 'goodbye', 'hangup'].includes(r.do)) return r;
  if (/\b(hatzol|hatzal|hatzalah|shomrim|chaverim|chaveirim|911|ambulance|police|emergency)/i.test(String(speech))) return r;
  const { storeIn } = require('./rewrite');
  // "Is Evergreen still open": still, already, yet and now are not part of the name (owner, Dec 27).
  const t = String(speech).toLowerCase().replace(/[?!.]+$/, '').trim().replace(/ (?:still|already|yet|now|even) (open|opened|opening|closed?|closing)\b/, ' $1');
  const nm = (h) => h.name + (h.town ? ' in ' + h.town : '');
  let m = t.match(/^(?:please )?(?:call|dial|phone|ring|connect me to|(?:can|could) you (?:call|dial)|get me) (?:the )?(.{3,60}?)(?:,? not the one in [a-z ]+)?$/);
  if (m && (r.do === 'call' || r.do === 'ask')) { const h = storeIn(m[1]); if (h && (r.do === 'ask' || (m[1].trim().split(/\s+/).length >= 2 && !(h.alias && h.d > 0)))) return { do: 'call', name: nm(h) }; }
  m = t.match(/^(?:what are |what s |whats |tell me )?(?:the )?(.{3,50}?)(?:'s| s)? hours(?: (?:today|tomorrow|tonight))?$/) || t.match(/^(?:is|are) (.{3,50}?) open\b.*$/) || t.match(/^(?:when|what time) (?:does|do|is) (.{3,50}?) (?:close|open|closing|opening)\b.*$/);
  if (m && !/^(they|it|that|he|she|them|there)\b/.test(m[1]) && (r.do === 'ask' || r.do === 'nearby')) { const h = storeIn(m[1]); if (h) return { do: 'nearby', what: nm(h), hours: 1 }; }
  if (m && !/^(they|it|that|he|she|them|there)\b/.test(m[1]) && r.do === 'nearby' && !r.hours && !/^(?:find|is there|are there|any)\b/.test(t)) return { ...r, hours: 1 };
  if (r.do === 'ask' && r.guess) { const h = storeIn(t); if (h) return { do: 'nearby', what: nm(h) }; }
  if (r.do === 'ask' && r.guess) { const nt = require('./rewrite').nameAndTown(t); if (nt) return { do: 'nearby', what: nt.what + ' in ' + nt.town }; }
  if (r.do === 'ask' && r.guess && /^[a-z0-9'! ]{2,40} (bakery|bake shop|pizza|pizzeria|pharmacy|supermarket|market|seforim|judaica|smokehouse|grill|cafe|restaurant|deli|hardware|lumber|shoe store|shoes|store|shop|bagels?|sushi|steakhouse|butcher|fish market|wines?|liquors?)$/.test(t) && t.split(' ').length <= 5) return { do: 'nearby', what: t };
  if (r.do === 'nearby' && !r.hours) { const h = storeIn(t); if (h && h.d === 0 && !h.alias && !h.town) return { do: 'nearby', what: nm(h) }; }
  return r;
}
// Everyday wordings sent to the right place (owner's practice questions,
// Dec 28). Each returns an answer only when the whole meaning is clear.
const DAYW = '(?:today|tonight|tomorrow|the day after tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|erev shabbos|motzei shabbos|this week|next week)';
function plainAsks(speech) {
  const t = String(speech || '').toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // "Call me Sunday at 8:15 for Shacharis" is a wake-up call, not a call to "me".
  if (new RegExp(`^(?:please )?(?:call|ring|wake) me (?:up )?(?:${DAYW}|at \\d|\\d)`).test(t) || /^wake me up\b/.test(t)) return { do: 'cant', what: 'reminders' };
  let m = t.match(/^(?:i need|i want|get me|order me|book me) a (?:car|cab|taxi|car service)\b(?! wash| repair| mechanic| seat| rental| dealer| insurance| part)(.*)$/);
  if (m) return { do: 'car' };
  m = t.match(/^how (?:long does it take|long is the (?:trip|drive|ride)|far is it|far) (?:to (?:travel|drive|go|get) )?from (.+?) to (.+)$/);
  if (m) return { do: 'directions', place: `from ${m[1]} to ${m[2]}` };
  m = t.match(/^(?:what is |what's )?the (?:address|phone number|number) (?:of|for) ([a-z' -]+?) (?:in|on) ([a-z0-9' -]+)$/);
  if (m) return { do: 'find', name: `${m[1]} in ${m[2]}` };
  m = t.match(/^i am looking for (?:a |the )?([a-z' -]+?) who lives (?:on|in) ([a-z0-9' -]+)$/);
  if (m) return { do: 'find', name: `${m[1]} on ${m[2]}` };
  m = t.match(/^where (?:can (?:you|i|one|we)|do (?:you|i|we)) borrow (?:a |an |some )?(.+?)(?: in (.+))?$/);
  if (m) return { do: 'gemach', q: m[2] ? `${m[1]} in ${m[2]}` : m[1] };
  m = t.match(/^where (?:do you|can (?:you|i)|to) (?:get|buy|find) (?:a |an |some )?(.+?) in (.+)$/) || t.match(/^where is there (?:a |an |some )?(?:cheap |good )?(.+?) in (.+)$/);
  if (m && !PRAYW.test(m[1])) return { do: 'nearby', what: `${m[1]} in ${m[2]}` };
  m = t.match(/^(?:is there |i need |find me )?(?:a |an )?(plumber|electrician|locksmith|handyman|painter|exterminator|mover|movers|tailor|shoemaker|dentist|pharmacy|bakery|meat store|butcher|fish store|grocery|hardware store) (?:in|near) (.+)$/) || t.match(/^(?:can you find me|i am looking for) (?:a |an )([a-z ]+?) (?:in|near) (.+)$/);
  if (m && !/\b(?:minyan|shul|car|cab|taxi)\b/.test(m[1])) return { do: 'nearby', what: `${m[1]} in ${m[2]}` };
  m = t.match(/^(?:will it be|is it going to be) (cold|hot|warm|rainy|snowy|windy)\b/) || t.match(/^do (?:you|i|we) need (?:a |an )?(coat|umbrella|boots|jacket)\b/);
  if (m) { const p = t.match(/ in ([a-z' -]+)$/); return { do: 'weather', ...(p ? { place: p[1] } : {}) }; }
  m = t.match(/^i need (\w+) (?:packages?|packs?|boxes|bags|bottles|cans|jars) of (.+)$/);
  if (m) return { do: 'shop', item: `${m[1]} packages of ${m[2]}` };
  return plainAsks2(t);
}
// An item from the shopping lists, or one that starts with a food brand ("gefen jell dessert"): shopping, not a store.
let SHOPW = null;
function shopItemLike(x) {
  if (!SHOPW) { SHOPW = { items: new Set(), brands: new Set() }; try { const sh = require('./shop-data'); for (const i of [...sh.everyday, ...sh.top]) SHOPW.items.add(String(i).toLowerCase()); for (const b of [...(sh.brands || []), ...(sh.coreBrands || [])]) SHOPW.brands.add(String(Array.isArray(b) ? b[0] : b).toLowerCase()); } catch { /* none */ } }
  const v = String(x).toLowerCase().trim();
  if (SHOPW.items.has(v)) return true;
  const w = v.split(' ');
  return w.length >= 2 && (SHOPW.brands.has(w[0]) || SHOPW.brands.has(w[0] + ' ' + w[1]));
}
// More everyday wordings (Dec 29, from the million practice questions).
const PLACEW = '(?:store|shop|place|restaurant|pharmacy|drugstore|bakery|butcher|grocery|supermarket|barber|barbershop|dentist|doctor|pediatrician|clinic|urgent care|hospital|cleaners?|dry cleaner|mikvah|mikveh|library|park|bank|post office|gas station|car wash|florist|tailor|macher|salon|gym|pool|hotel|motel|optician|eye doctor|vet|office|station|market|pizzeria|deli|cafe|caterer|hall)';
const PRAYW = /\b(?:minyan\w*|minyon\w*|mincha|minha|maariv|mariv|arvit|shacharis|shachris|shacharit|vasikin|shul|davening|daven)\b/;
function plainAsks2(t) {
  const { storeIn } = require('./rewrite');
  let m = t.match(/^(?:i (?:want|would like|need|wanna) to|i'?d like to|let me|can you|could you|please) (?:call|dial|phone|ring) (?!me\b|him\b|her\b|them\b|back\b)(.{3,})$/) || t.match(/^(?:connect|put) me (?:through )?(?:to|with) (.{3,})$/) || t.match(/^(?:dial|phone) (?!me\b|numbers?\b|calls?\b|book\b)(.{3,})$/);
  if (m && !/\b(?:shiur|hotline|line|operator|person|agent|human)\b/.test(m[1])) return { do: 'call', name: m[1].replace(/^the /, '') };
  m = t.match(/^get me (.{3,})$/);
  if (m && !/\b(?:car|cab|taxi|ride)\b/.test(m[1])) { const h = storeIn(m[1]); if (h && h.d === 0 && !h.alias) return { do: 'call', name: h.name }; }
  m = t.match(/^how (?:long|far) (?:is it )?from (.+?) to (.+)$/);
  if (m) return { do: 'directions', place: `from ${m[1]} to ${m[2]}` };
  m = t.match(/^(?:we are|we're|i am|i'm|we ran|i ran) out of (.+)$/);
  if (m) return { do: 'shop', item: m[1] };
  m = t.match(/^(?:what is|what's|whats) there to do (?:in|near|around) (.+?)(?: with (?:the )?(?:kids|children|family))?$/);
  if (m) return { do: 'outings', place: m[1] };
  m = t.match(/^(?:what|which) (.+?) (?:is|are) open (?:now |today |tonight )?(?:in|near) (.+?)(?: now| today| tonight)?$/);
  if (m && !PRAYW.test(m[1])) return { do: 'nearby', what: `${m[1]} in ${m[2]}`, hours: 1 };
  // "the cheapest place to buy tuna", "what does challah cost at Rosemary":
  // a price question, not a place search.
  m = t.match(/^(?:what is |where is |what's )?(?:the )?(?:cheapest|least expensive) (?:place|store|shop|supermarket|grocery) (?:to|in|for) (?:buy |get )?(?:a |an |the |some )?(.{2,50}?)$/)
    || t.match(/^(?:what|how much) (?:does|do|would) (?:a |an |the |some )?(.{2,50}?) cost(?: (?:at|in) .{2,40})?$/);
  if (m && !/^(?:it|that|this|all|everything)$/.test(m[1]) && !/\b(?:flights?|tickets?|taxi|cab|ride|car service|trip|shipping|delivery|stamp)\b/.test(m[1])) return { do: 'bestprice', item: m[1] };
  m = t.match(/^(?!(?:directions?|call|how|what|when|where do|order|buy|add|take|go|drive|navigate|get|show)\b|find (?!a |an |some ))(?:(?:i need|i am looking for|i'm looking for|looking for|find me|find(?= (?:a|an|some) )|search for|can you find me|is there|where is|where's|where is the nearest|the closest|the nearest|a good|the best|any) )?(?:a |an |the |some )?(?:good |nearby |nearest |closest )?((?:[a-z']+ ){0,3}?(?:[a-z]+ )?${PLACEW}(?: for [a-z]+)?) (?:in|near|around|by|to|close to) (.+)$/.source.replace('${PLACEW}', PLACEW));
  if (m && !PRAYW.test(m[1])) return { do: 'nearby', what: `${m[1]} in ${m[2]}` };
  m = t.match(/^(?:what are the hours (?:of|for)|until when is|till when is|until what time is|how late is) (.+?)(?: open)?(?: today| tonight| now)?$/) || t.match(/^(?:what time|when) does (.+?) (?:open|close)(?: today| tonight| on \w+)?$/);
  if (m && !PRAYW.test(m[1]) && !/^(?:the )?(?:mail|post|bank|market|stock market)$/.test(m[1])) return { do: 'nearby', what: m[1], hours: 1 };
  m = t.match(/^(?:i need to|can i|i want to|i'd like to) borrow (?:a |an |some )?(.+?)(?: in (.+))?$/);
  if (m) return { do: 'gemach', q: m[2] ? `${m[1]} in ${m[2]}` : m[1] };
  if (/^(?:go )?(?:back )?(?:to )?(?:the )?main menu(?: now| please)?$/.test(t)) return { do: 'main' };
  if (/^how much (?:is|money is) on my (?:credit )?card|^how much do i owe on my (?:credit )?card/.test(t)) return { do: 'balance', part: 'cards' };
  m = t.match(/^(?:what is|what's|whats|how much is|how much are) (.{2,60}?) going for(?: (?:in|at) (.+))?$/) || t.match(/^how much (?:is|are|does|do|would) (?!(?:a |an |the |my )?(?:tickets?|flights?|fares?|plane|bill|taxi|cab|ride|car service|trip|delivery|shipping)\b)(?:a |an |the )?(?!it\b|that\b|this\b|time\b|left\b|money\b|i\b|my\b|on my\b|in my\b|in the (?:bank|account)\b|there\b|the (?:bill|fare|ticket|flight)\b)(.{2,60}?)(?: cost| costs| go for| sell for)?$/);
  if (m) return { do: 'bestprice', item: m[1] };
  m = t.match(/^(?:i need|i want|we need|get me|i'?d like) (?:some |a |an )?(.{3,70})$/);
  if (m && !/\b(?:to|for)\b/.test(m[1]) && shopItemLike(m[1])) return { do: 'shop', item: m[1] };
  m = t.match(/^(?:read me|read|play|open) (?:the |my )?(?:last |latest |new )?(?:emails?|messages?|mail) from (.{2,40})$/);
  if (m) return { do: 'mailfrom', name: m[1].replace(/ (?:today|this morning|yesterday|this week)$/, '') };
  m = t.match(/^(?:write down|put down|jot down|note down|add on|put on) (.{2,60}?)(?: (?:on|to) (?:my |the )?(?:shopping )?list)?$/);
  if (m && !/\b(?:a note|note|that|this|it|my|the time|the number|an? address)\b/.test(m[1])) return { do: 'shop', item: m[1] };
  if (/\bdaf (?:yomi|hayomi)\b/.test(t)) return { do: 'cant', what: 'daf' };
  if (/^how much (?:is|do i owe|money is) on my (?:credit )?card|^how much do i owe on my (?:credit )?card/.test(t)) return { do: 'balance', part: 'cards' };
  if (/^is it going to be (?:windy|humid|nice|sunny|cloudy|stormy|foggy)\b|^(?:will|is) it (?:going to )?(?:be )?(?:windy|sunny|stormy)/.test(t)) { const p = t.match(/ in ([a-z' -]+)$/); return { do: 'weather', ...(p ? { place: p[1] } : {}) }; }
  // Topics Dialjet has not got yet: say so plainly, never a wrong answer (owner, 3F c).
  if (/\b(?:bus|buses|train schedule|lirr|nj transit)\b.*\b(?:leave|leaves|come|comes|next|schedule|when)\b|^when (?:is|does) the (?:next )?(?:bus|train)\b/.test(t)) return { do: 'cant', what: 'buses' };
  if (!/\b(?:shul|daven|davening|davens|mincha|maariv|shacharis|minyan|minyanim|bais|beis|ohr|zichron|kollel|congregation)\b/.test(t) && /\b(?:simchas?(?! torah| beis)|whose (?:wedding|bris|bar mitzvah|vort|lchaim)|wedding tonight|weddings tonight)\b/.test(t)) return { do: 'cant', what: 'simchas' };
  if (/\b(?:apartments?|house|houses|rooms?) (?:for rent|to rent|for sale)\b|\brent an apartment\b/.test(t)) return { do: 'cant', what: 'apartments' };
  if (/^remind me\b/.test(t)) return { do: 'cant', what: 'reminders' };
  if (/\b(?:what day is it|what is the date|what's the date|today's date)\b.*\b(?:jewish|hebrew)\b|\b(?:jewish|hebrew) date\b/.test(t)) return { do: 'today' };
  return null;
}
function rules1(speech) {
  { const yw = require('./yiddish-words'); if (yw.looksYiddish(speech)) { const ys = yw.translate(speech); const ry = plainAsks(ys) || rulesMain(ys); if (!(ry.do === 'ask' && ry.guess)) return slots(ry); } }
  { const pa = plainAsks(speech); if (pa) return slots(pa); }
  // A Yiddish sentence ("koyf challah un grape juice") is turned into
  // English first (owner, P1 step 1).
  // Yiddish in any accent or in Hebrew letters (owner, Dec 28): word by word into English first (above).
  if (require('./pipeline').hasYiddish(speech)) { const r0 = rulesMain(require('./pipeline').clean(speech)); if (!(r0.do === 'ask' && r0.guess)) return slots(r0); }
  const r = rulesMain(speech);
  // Yiddish wordings and lead or tail words ("bees", "nu"): tried when the
  // sentence as heard was not understood (owner, P1 step 1).
  if (r.do === 'ask' && r.guess) {
    const cl = require('./pipeline').clean(speech);
    if (cl && cl !== String(speech).toLowerCase().replace(/[.!?]+$/, '').trim()) { const r2 = rulesMain(cl); if (!(r2.do === 'ask' && r2.guess)) return slots(r2); }
  }
  return slots(firstOfTwo(speech, lastTry(speech, r)));
}

// Plain requests the rules above miss (tester T14, T16, T18, T34, T35).
function lastTry(speech, r) {
  const t = String(speech || '').toLowerCase().replace(/[?.!]+$/, '').trim();
  if (r.do === 'shop' && r.item) {
    // "challah and grape juice for Shabbos": the occasion is not an item.
    const item = String(r.item).replace(/\s+for (?:shabbos|shabbat|yom tov|the weekend|pesach|sukkos|purim|chanukah|tonight|tomorrow|the kids)$/i, '').trim();
    const parts = item.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean);
    const out = { ...r, item };
    if (parts.length > 1 && parts.length <= 8 && parts.every((x) => x.split(' ').length <= 4) && !/^(salt and pepper|mac(?:aroni)? and cheese|half and half)$/.test(item)) out.items = parts;
    return out;
  }
  if (!(r.do === 'ask' && r.guess)) return r;
  if (/^(?:what'?s|whats|what is) new(?: today)?$|^(?:any|the latest) news$/.test(t)) return { do: 'news' };
  const gift = t.match(/\b(?:a )?(?:gift|present)\b.*?(?:under|less than|below|up to) \$?(\d{1,4})(?: dollars?)?/);
  if (gift) return { do: 'shop', item: t.replace(/^(?:i'?m |i am )?(?:looking for|i need|find me|get me) /, '').replace(/\s+(?:under|less than|below|up to) .*$/, '').trim(), max: Number(gift[1]) };
  const openQ = t.match(/^(?:is there|are there|where is|where'?s|find me) (?:a |an |any )?([a-z' ]{3,30}?) open(?: now| today| tonight| late)?(?: (?:in|near|around) ([a-z' ]{2,30}))?$/);
  if (openQ) return { do: 'nearby', what: openQ[2] ? `${openQ[1]} in ${openQ[2]}` : openQ[1] };
  const near = t.match(/^(?:find|is there|where is|where'?s)(?: me)? (?:a|an|the)? ?([a-z' ]{3,30}?) (?:on|near|by|around) ((?:\d+(?:st|nd|rd|th)|[a-z]+) (?:avenue|ave|street|st|road|rd|boulevard|blvd|parkway))$/);
  if (near) return { do: 'nearby', what: `${near[1]} on ${near[2]}` };
  return r;
}

// Two requests in one sentence ("check Apple and my bank balance", "tell me
// my Zinc balance and my Verizon bill"): the first one said is answered,
// and the second is kept (r.next) to offer after it. Only when the two
// parts ask for different things: "add milk and eggs" stays one request.
const TWO = /^(.{4,}?)\s*(?:,\s*)?\band (?:also |then )?(?=(?:my|the|check|tell|read|what|whats|how|when|is|are|send|call|find|give|any|did)\b)(.{3,})$/i;
function firstOfTwo(speech, r) {
  const m = String(speech || '').match(TWO);
  if (!m || r.do === 'emergency' || r.do === 'dont') return r;
  const r1 = rulesMain(m[1]);
  if (!r1 || r1.do === r.do || r1.do === 'ask' || r1.do === 'dont' || r1.do === 'unfinished') {
    // "check Apple": a stock name the rules do not know alone.
    if (/^(?:\w+ )?(?:check|how is|how's|what about|whats|what is) (?:the )?(?:apple|tesla|google|amazon stock|microsoft|nvidia|oil|gold|silver|bitcoin|the dow|dow|s ?and ?p|nasdaq|dollar to shekel|shekel|euro)\b/i.test(m[1].trim())) return { do: 'markets', next: m[2].trim().slice(0, 80) };
    return r;
  }
  return { ...r1, next: m[2].trim().slice(0, 80) };
}

// Check the slots (owner, P1 step 5, T33): a place or shul ends at "and",
// "then", "or" or a question word ("Mincha in Westgate and what is the
// weather" -> Westgate; "Boro Park or Flatbush" -> Boro Park, Flatbush
// kept as the other choice).
function slots(r) {
  if (!r || typeof r !== 'object') return r;
  for (const k of ['place', 'shul']) {
    const v = r[k];
    if (typeof v !== 'string') continue;
    const m = v.match(/^(.+?)\s+(?:(?:(?:and|also)(?:\s+then)?|then)\s+(?:what|when|where|how|is|are|can|could|call|read|add|tell|check|whats|who)\b.*|or\s+(.+)|(?:when|what time|what|where|how)\b.*)$/i);
    if (m && m[1].trim().length >= 3) { r = { ...r, [k]: m[1].trim() }; if (m[2]) r.alt = m[2].replace(/\?+$/, '').trim(); }
  }
  return r;
}

function rulesMain(speech) {
  const sf = safety(speech);
  // "Don't read the old ones, just the new email": "don't" is no only when
  // it is the whole request (tester V7); otherwise the rest is the request.
  if (sf && sf.do === 'dont') {
    const m = String(speech).match(/^[^,]*?\b(?:don'?t|do not)\b[^,]*?(?:,\s*|\s+(?=just\b|only\b|but\b|instead\b))(?:(?:just|only|but|instead)\s+)?(.{3,})$/i);
    if (m && !/^(please|thanks|thank you|ok|okay)$/i.test(m[1].trim())) { const r2 = rules(m[1].replace(/\s+instead\s*$/i, '')); if (r2.do !== 'ask' && r2.do !== 'dont') return r2; }
  }
  if (sf) return sf;
  // "Is my order ready before shkia", "pizza open after plag": a zman that
  // only says when does not make it a zmanim question (tester V7).
  const whenZ = /\s*\b(?:before|after|until|by|at|around)\s+(?:before\s+|after\s+)?(?:shkia|plag(?: hamincha)?|chatzos|mincha|maariv|shabbos|candle lighting|havdalah|tzeis|sunset|sunrise|netz)\b|\s*\bmotzei shabbos\b/gi;
  const r00 = whenZ.test(String(speech)) ? rulesInner(speech) : null;
  whenZ.lastIndex = 0;
  if (r00 && !['ask', 'zmanim', 'minyan'].includes(r00.do)) return r00;
  if (r00) {
    const rest = String(speech).replace(whenZ, ' ').replace(/\s+/g, ' ').trim();
    if (rest.split(' ').length >= 2 && /\b(order|package|pizza|open|close|reply|email|bill|tuition|drive|flight|store|deliver|delivery|send|call|restaurant|pharmacy|bakery|arrive|coming|rain|snow|weather|forecast|balance|bank)\b/i.test(rest)) {
      const r2 = rulesInner(rest);
      if (r2.do !== 'ask' && r2.do !== 'zmanim') return r2;
    }
  }
  // "Check my Verizon bill, don't pay it": the part before ", don't".
  const tailDont = String(speech).match(/^(.{6,}?),\s*(?:but )?(?:don'?t|do not)\b.*$/i);
  if (tailDont) { const r2 = rulesInner(tailDont[1]); if (r2.do !== 'ask') return r2; }
  // "Track my package with Shabbos candles": the candles are an item here.
  // "Price of Shabbos candles", "where is a yahrtzeit memorial candle cheapest" (discovery report).
  const CANDLE = /\b(shabbos|shabbat|yahrzeit|yahrtzeit|havdalah|yom tov|memorial|neshama|chanukah|chanuka|hanukkah|menorah)( memorial| colou?red)? candles?\b/i;
  if (CANDLE.test(String(speech)) && /\b(track|package|order|list|buy|add|cart|price|prices|cheapest|cheaper|cost|costs|how much)\b/i.test(String(speech))) {
    const r2 = rulesInner(String(speech).replace(new RegExp(CANDLE.source, 'gi'), 'tapers'));
    if (r2.do !== 'ask' && r2.do !== 'zmanim' && r2.do !== 'shabbos') return JSON.parse(JSON.stringify(r2).replace(/\btapers\b/, () => (String(speech).match(CANDLE) || ['candles'])[0]));
  }
  return rulesInner(speech);
}

// The owner's private gemach list (D4) and shiur lines (D5g): found by
// the item or the gemach's name, read from his own storage.
// "Reply to Moshe about the babka", "tell my brother I'll call from
// Flatbush": that person's emails, where the caller can reply (tester T26).
// "Where is my Glatt Mart order for challah": the orders list.
const NOT_A_NAME = /^(?:me|you|him|her|them|us|it|that|this|everyone|everybody|dialjet|the time|the truth|a joke|me a|me the|me about|me when|me what|me how|me if)\b/i;
let STORE_NAMES = [];
try { STORE_NAMES = (require('./speech-data').st || []).filter((x) => x.length >= 3).sort((x, y) => y.length - x.length); } catch { STORE_NAMES = []; }
const TOWNS = new Set(['lakewood', 'jackson', 'howell', 'toms river', 'monsey', 'spring valley', 'airmont', 'new square', 'kiryas joel', 'monroe', 'williamsburg', 'flatbush', 'midwood', 'crown heights', 'boro park', 'borough park', 'brooklyn', 'queens', 'five towns', 'far rockaway', 'passaic', 'teaneck', 'staten island', 'westgate', 'pine river', 'sunset road', 'oak and vine', 'the bronx', 'bronx', 'manhattan', 'baltimore', 'cleveland', 'chicago', 'los angeles', 'miami', 'nj', 'ny', 'new jersey', 'new york']);
function STORE_TOWN(rest) {
  let pl = [];
  try { pl = require('./speech-data').pl || []; } catch { pl = []; }
  return TOWNS.has(rest) || pl.includes(rest) || /^(?:in|on|near) /.test(rest) && (TOWNS.has(rest.replace(/^(?:in|on|near) /, '')) || pl.includes(rest.replace(/^(?:in|on|near) /, '')));
}
function mailOrderRule(speech) {
  const t = String(speech || '').toLowerCase().replace(/^(?:(?:um+|uh+|so|okay|ok|alright|actually|listen|wait|hey|you know|please|quick question|wait a second|wait listen)[, ]+)+/, '').replace(/[?.!]+$/, '').trim();
  let m = t.match(/^(?:reply|respond|answer|write back) to ((?:my |the |rabbi |mr\.? |mrs\.? |reb )?[a-z'.]+(?: [a-z'.]+)?)(?:(?:,| about| saying| that| and)\b.*)?$/);
  if (!m) m = t.match(/^tell ((?:my |the |rabbi |mr\.? |mrs\.? |reb )?[a-z'.]+(?: [a-z'.]+)?) (?:i'?ll|i will|i'?m|i am|that|i can|i can'?t|we'?ll|we will)\b.*$/);
  if (m) {
    const name = m[1].replace(/ (?:about|saying|that|and)$/, '').trim();
    if (!NOT_A_NAME.test(name) && !/^(?:my|the) (?:last|latest|newest|first|email|emails|message)\b/.test(name)) return { do: 'mailfrom', name: name.replace(/^the /, '').replace(/\b\w/g, (c) => c.toUpperCase()) };
  }
  // "Send an email to Shloimy about Shabbos candles": writing, not zmanim.
  m = t.match(/^(?:send|write|compose) (?:an? )?(?:email|e-mail|message|note) to ([a-z'. ]{2,30}?)(?: about .*| saying .*| that .*)?$/);
  if (m && !NOT_A_NAME.test(m[1])) return { do: 'writemail', to: m[1].trim() };
  // "Check my emails today and the gas bill": the first request first.
  m = t.match(/^check (?:my )?(?:emails?|mail)(?: today| from today)? and (.+)$/);
  if (m) return { do: 'email', next: m[1].slice(0, 80) };
  // "Can you dial Gelbstein's, not the one in Monsey": calling that store.
  m = t.match(/^(?:can you |could you |please )?(?:call|dial|ring|phone|ruf on|ruf) ([a-z0-9'&.!]+(?: [a-z0-9'&.!]+){0,4}?)(?:,? not the one in [a-z' ]+| in [a-z' ]+)?$/);
  if (m && !/^(?:a|an|the|some|any|my|me|back|home|him|her|them|someone|somebody|hatzalah|hatzolah|911|police|ambulance|shomrim|chaverim|help|it|number|numbers|book|bill|call|calls)\b/.test(m[1]) && !/^(?:taxi|cab|car|car service|ride|uber|lyft)$/.test(m[1])) return { do: 'call', name: m[1] };
  // "Closest hardware store in Toms River, not too far", "find a grocery
  // near Midwood", "any pizza open in Lakewood": a place nearby.
  m = t.match(/^(?:closest|nearest|the closest|the nearest|find (?:a|an|the|me a) (?:grocery|grocery store|supermarket|pharmacy|bakery|hardware store|pizza place|pizza store|restaurant)) ?([a-z' ]{0,30}?) (?:in|near|around|by) ([a-z' ]{2,30}?)(?:,? not .*)?$/);
  if (m) { const what = (t.match(/(grocery store|grocery|supermarket|pharmacy|bakery|hardware store|pizza place|pizza store|pizza|restaurant)/) || [])[1] || m[1]; return { do: 'nearby', what: `${what} in ${m[2]}` }; }
  m = t.match(/^any ([a-z' ]{3,25}?) (?:open|opened)(?: now| late| tonight)?(?: (?:in|near) ([a-z' ]{2,30}))?$/);
  // "Any mincha open in Westgate": a minyan; "any shkia": a zman (v3 dictionary).
  if (m && require('./speechfix').correctFrame(t) !== t) return null;
  if (m && /\b(mincha|maariv|shacharis|selichos|minyan|davening)\b/.test(m[1])) return null;
  if (m && /\b(shkia|shkiah|sunset|candle lighting|licht bentching|havdalah|shabbos|kiddush|neitz|sunrise|tzeis)\b/.test(m[1])) return null;
  if (m) return { do: 'nearby', what: m[2] ? `${m[1]} in ${m[2]}` : m[1], hours: 1 };
  // "What commands work for grocery": the help for that.
  if (/^what (?:commands|words|things) (?:work|can i say)\b/.test(t)) return { do: 'help' };
  m = t.match(/^(?:is there|are there|where is|where'?s|find me) (?:a |an |any )?([a-z' ]{3,30}?) open(?: now| today| tonight| late| (?!in |near |around )[a-z0-9' -]+?)?(?: (?:in|near|around) ([a-z' ]{2,30}))?$/);
  if (m) return { do: 'nearby', what: m[2] ? `${m[1]} in ${m[2]}` : m[1], hours: 1 };
  // "What are the hours of the post office" (Dec 28 tests).
  m = t.match(/^(?:what are|what s|whats|what is) the (?:hours|opening hours|store hours) (?:of|for|at) (?:the )?([a-z0-9'&. ]{2,40}?)(?: in ([a-z' ]{2,25}))?(?: today| tomorrow| tonight| now)?$/);
  if (m) return { do: 'nearby', what: m[2] ? `${m[1]} in ${m[2]}` : m[1], hours: 1 };
  // "Is Moisha's in Midwood open half past seven", "what are Berry's hours".
  m = t.match(/^is ([a-z0-9'&.! ]{2,40}?)(?: in ([a-z' ]{2,25}))? open\b(?: .*)?$/) || t.match(/^what are ([a-z0-9'&.! ]{2,40}?)(?:'s)? hours(?: in ([a-z' ]{2,25}))?(?: .*)?$/);
  if (m && !/^(?:there|it|that|this|they|he|she|the|the store|a |an |any )$|^(?:there|it|that|this|they|he|she|the store|a |an |any )/.test(m[1])) return { do: 'nearby', what: m[2] ? `${m[1]} in ${m[2]}` : m[1], hours: 1 };
  // A store name said alone, or with its town ("Eichler's Boro Park"):
  // that store. Names from the owner's dataset, for recognition only (V7).
  const bare = t.replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const name of STORE_NAMES) {
    if (bare === name || (bare.startsWith(name + ' ') && STORE_TOWN(bare.slice(name.length + 1)))) return { do: 'nearby', what: t };
  }
  // Shipping questions ("did my Amazon order ship") stay with packages.
  if (/^(?:where'?s|where is|is|check|what'?s happening with|what happened to) (?:my|the) [a-z0-9'&. ]{2,40}? order\b/.test(t) && !/\b(?:ship|shipped|deliver|delivered|arrive|arrived|coming|tracking)\b/.test(t)) return { do: 'orders' };
  return null;
}

function gemachRule(speech) {
  const t = String(speech || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\b(shiurim|shiur) (line|lines|by phone|on the phone)\b|\b(connect me to|call|dial) (a |the )?shiur( line)?\b|\b(kol haloshon|kol halashon|torah anytime|chazak line)\b/.test(t)) return { do: 'shiur' };
  // Messages other callers left on his line (owner, 7d).
  if (/^(?:(?:play|hear|check|get|read|any|do i have any)\s+)?(?:my\s+)?(?:new\s+)?(?:voice ?mails?|voice messages?|phone messages?|messages on (?:my|the) line)$/.test(t)) return { do: 'vm' };
  if (/\b(gemach|gemachs|gmach|gemacht|g mach|gamach|gemah)\b/.test(t) && !/\b(?:mincha|maariv|shacharis|daven|davening|next minyan|minyanim)\b/.test(t)) return { do: 'gemach', q: t };
  const b = t.match(/^(?:where can i |can i |i need to |i want to |who can i )?borrow (?:a |an |some )?(.{3,40})$/);
  if (b) return { do: 'gemach', q: b[1] };
  return null;
}

function rulesInner(speech) {
  const gm = gemachRule(speech);
  if (gm) return gm;
  // Known mishearings changed to the main form (owner, V5). The corrected
  // sentence is used only when it is understood better: a phrase that
  // already works ("emails from Yakov") is never changed.
  let r = rulesPass(speech);
  let heardFix = require('./speechfix').correct(speech);
  const preFrame = heardFix;
  heardFix = require('./speechfix').correctFrame(heardFix);
  const frameHit = heardFix !== preFrame;
  if (heardFix !== speech) {
    const r2 = rulesPass(heardFix);
    const mail = /\b(e ?mails?|mail|wrote|sent|send|inbox)\b/i.test(String(speech));
    const weak = (x) => (x.do === 'ask' && x.guess) || /^(unfinished|support|book|find|shop|money|email|cant)$/.test(x.do);
    const strong = /^(minyan|zmanim|holiday|today|fast|nearby|directions|find)$/;
    const betterPlace = r2.do === r.do && r.place && r2.place && r2.place !== r.place && Object.keys(r2).join() === Object.keys(r).join();
    // "find sha car is near rain three": the fixed sentence gained a davening
    // word, so "rain" in a misheard place name is not the weather (v3, Dec 27).
    const DAV = /\b(shacharis|mincha|maariv|minyan|selichos|davening|krias shema|shkia|neitz|candle lighting|havdalah)\b/i;
    const gained = DAV.test(heardFix) && !DAV.test(String(speech));
    if (!mail && ((r2.do !== r.do && (weak(r) || (gained && r.do === 'weather') || (frameHit && /^(weather|nearby|find|minyan|today)$/.test(r.do))) && (strong.test(r2.do) || (frameHit && r2.do === 'holiday'))) || betterPlace)) { r = r2; speech = heardFix; }
  }
  const tl = String(speech || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  // "Closest", "nearest", "near me" mean Places nearby, not Shopping (owner, T8).
  if (r.do === 'shop') {
    const nb = tl.match(/^(?:find |where is |where s |what s |whats )?(?:the |a )?(?:closest|nearest) (.{2,40})$/) || tl.match(/^(?:find |where is )?(?:a |the )?(.{2,40}?) (?:near me|nearby|around here|close by)$/);
    if (nb) return { do: 'nearby', what: nb[1].replace(/^(a|an|the)\s+/, '').trim() };
  }
  if (/^what came in( today)?$/.test(tl)) return { do: 'email' };
  // Never prices for a sentence that also confirms, cancels, calls or sends (owner, T29).
  if (r.do === 'shop' && r.item && /\b(confirm|cancel|call|send|pay|transfer|delete|forward)\b/i.test(String(speech || ''))) r = { do: 'shop' };
  // A long ramble that would open a menu: asked first (owner, T29).
  if (r.do !== 'ask' && String(speech || '').trim().split(/\s+/).length > 20) return { do: 'jumble', a: '', b: '' };
  // Never the AI or another topic for money words (tester C9).
  if (r.do === 'ask' && MONEY_WORDS.test(String(speech || '').toLowerCase()) && !/\b(something|anything|stuff|somebody|someone)\b/i.test(String(speech || ''))) return { do: 'cant', what: 'money' };
  if (r.do === 'ask' || r.do === 'unfinished') {
    const t = String(speech || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/'/g, ' ').replace(/\s+/g, ' ').trim();
    // Built in, never the AI (tester T12, T13, T19, T21).
    if (/^(hello|hi|hey|hi there|hello there|good (morning|afternoon|evening)|who are you|what are you|what is dialjet|who is this)$/.test(t)) return { do: 'hello' };
    if (/^(what time is it|what s the time|what is the time|the time|time please|what time is it now|tell me the time)$/.test(t)) return { do: 'clock' };
    if (/\b(parsha|parasha|parshah|sedra|sidra)\b/.test(t)) return { do: 'today', parsha: 1 };
    // The Jewish calendar, built in (owner, T13).
    if (/\b(chanuka|chanukah|hanuka|hanukkah|purim|rosh chodesh|pesach|passover|shavuos|shavuot|rosh hashana|rosh hashanah|yom kippur|sukkos|sukkot|succos|simchas torah|tu bishvat|lag baomer|tisha b ?av)\b/.test(t) && !/\b(buy|order|gift|price|shop)\b/.test(t)) return { do: 'holiday', q: t };
    if (/\b(jewish holiday|yom tov today|holiday today|today a holiday|what is today|what s today|hebrew date|jewish date)\b/.test(t)) return { do: 'today' };
    if (/\b(licht ?bentching|licht ?benching|candle ?lighting|light candles|lighting candles)\b/.test(t)) return { do: 'zmanim', which: 'shabbos' };
    if (/^(?:call|get|give me|connect me to|i want) (?:the |an |a )?operator$/.test(t)) return { do: 'operator' };
    const sh = t.match(/^(?:when is |what time is )?shabbos(?: times| zmanim)? (?:in|for) ([a-z ]{2,40})$/);
    if (sh) return { do: 'zmanim', place: placeAfter('in ' + sh[1]) || 'home', which: 'shabbos' };
    // More ways to say the commands (owner, T12).
    if (/^(start again|start over again|begin again|from the beginning|start from the beginning)$/.test(t)) return { do: 'main' };
    if (/^(can you repeat|could you repeat|can you say that again|repeat please|one more time|say again)( that| it)?$/.test(t)) return { do: 'repeat' };
    if (/^(what were my choices|what are my choices again|i am lost|i m lost|im lost|i got lost|where am i|what can i say|what do i say)$/.test(t)) return { do: 'help' };
    if (/^(i want to stop|i want to quit|quit|stop it|i m done here)$/.test(t)) return { do: 'main' };
    if (/^(i want to make a (phone )?call|i d like to make a call|i need to make a call|i want to phone someone|let me make a call)$/.test(t)) return { do: 'call', name: 'someone' };
    // Email (owner, T11) and orders (owner, T14).
    if (/^(who emailed me|who wrote to me|who sent me (an )?(email|mail)|what came in today|what came in|any new mail|anything new in my (email|mail))( today)?$/.test(t)) return { do: 'email' };
    if (/\b(last|latest|recent) (amazon |walmart |target )?order\b/.test(t)) return { do: 'orders' };
    if (/^(when will it (arrive|come|get here)|when is it coming|where is it|when does it come)$/.test(t)) return { do: 'packages' };
    // News (owner, T18).
    if (/^(next headline|another headline|more news|the headlines|today s headlines)$/.test(t)) return { do: 'news' };
    // Weather questions put another way (owner, T21).
    if (/\b(what should i wear|do i need (a |an )?(coat|jacket|umbrella|boots)|should i (take|bring) (a |an )?(coat|jacket|umbrella)|is it cold|is it hot|is it raining)\b/.test(t)) return { do: 'weather', wear: 1 };
    // Places with hours (owner, T16).
    const open = t.match(/^is (?:the )?([a-z ]{3,40}?) open(?: now| today| on \w+)?$/) || t.match(/^(?:find me |find |is there )?(?:a |an |the )?([a-z ]{3,40}?) (?:open|that s open|that is open)(?: on \w+| now| today| late)?$/);
    if (open && !/\b(shul|minyan)\b/.test(open[1])) return { do: 'nearby', what: open[1].trim() };
    if (/^(make a (phone )?call|call someone|call somebody|phone someone|place a call|who can i call|i want to call someone|look up a number|find a number|look up a phone number|find a phone number)$/.test(t)) return { do: 'call', name: 'someone' };
    if (/^(place an order|order something|i want to order something|make an order)$/.test(t)) return { do: 'shop' };
    if (/^(checking balance|my checking|savings balance|account balance)$/.test(t)) return { do: 'balance', part: /savings/.test(t) ? 'savings' : undefined };
    // An item said alone, like "paper towels" (owner, V3): every word is a
    // known shopping word.
    {
      const V = require('./shop/spell').WORDS;
      const ws = t.replace(/^(?:some|a|an|the)\s+/, '').split(' ');
      if (ws.length >= 1 && ws.length <= 5 && ws[0] !== 'and' && ws[ws.length - 1] !== 'and' && ws.every((w) => w === 'and' || V.includes(w))) return { do: 'shop', item: ws.join(' ') };
    }
    // An item said loosely (tester T3, T14): Shopping, with "cheap" or "not
    // expensive" as the order. Never with a word that acts or a place.
    const want = t.match(/^(?:i need|i want|we need|i m looking for|im looking for|i am looking for|looking for|find me|get me|we re out of|were out of|i m out of|shop for|search for)\s+(?:some |a |an |the |new )?(.{2,60})$/);
    if (want && !/\b(confirm|cancel|call|send|delete|pay|transfer|forward|email|directions?|ride|taxi|car service|flight|minyan|shul|number|help|doctor|dentist|hospital|pharmacy|restaurant|store|place|phone|make|to)\b/.test(want[1])) {
      let item = want[1];
      const cheap = /\b(cheap|cheapest|inexpensive|not (?:the |too )?expensive|budget|low price)\b/.test(item);
      const under = item.match(/\bunder (\d{1,5}) ?(?:dollars|bucks)?\b/);
      item = item.replace(/\b(?:but )?not (?:the |too )?expensive(?: kind| one| ones)?\b|\b(?:a )?cheap(?:est)?\b|\binexpensive\b|\bunder \d{1,5} ?(?:dollars|bucks)?\b/g, ' ').replace(/\s+/g, ' ').trim();
      if (item.split(' ').length <= 6 && item.length >= 2) return { do: 'shop', item, ...(cheap ? { sort: 'cheap' } : {}), ...(under ? { under: Number(under[1]) } : {}) };
    }
  }
  // "a pizza store near me": near home.
  if (r.do === 'nearby' && /\s+in (?:me|here|my house|my area|home)$/.test(String(r.what || ''))) r = { ...r, what: String(r.what).replace(/\s+in (?:me|here|my house|my area|home)$/, '') };
  // "candle lighting for Shabbos": Shabbos is the day, not a place.
  if (r.place && /^(?:this |next )?(?:shabbos|shabbat|yom tov|pesach|passover|sukkos|shavuos|rosh hashana|yom kippur|chanukah|purim|friday|erev shabbos)$/.test(String(r.place))) r = { ...r, place: 'home' };
  if (r.do === 'shop' && r.item && PURPOSE_RE.test(` ${r.item}`)) { const it = ` ${r.item}`.replace(PURPOSE_RE, '').trim(); if (it) r = { ...r, item: it }; }
  if (r.do === 'ask' && r.guess) { const ev = require('./pipeline').everyday(speech); if (ev) return ev; }
  if (r.do !== 'ask' || !r.guess) return r;
  const t = String(speech || '').toLowerCase().replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ').trim();
  const fixed = closeMatch(t);
  if (!fixed) return r;
  const r2 = rules0(fixed);
  return r2.do === 'ask' ? r : { ...r2, near: 1 };
}
// An item with what it is for: "duct tape to seal the boxes", "I need bubble
// wrap for packing", "paper plates for Shabbos" (owner, Dec 28). Shopping
// for the item; the purpose is left out of the search.
const PURPOSE_RE = /\s+(?:to|for)\s+(?:tape|wrap|pack|packing|seal|tie|hang|clean|cleaning|fix|glue|cut|mail|ship|send|move|moving|label|cover|store|organize|carry|close|wash|paint|baking|cooking|the kitchen|the house|the office|the bathroom|school|shabbos|shabbat|yom tov|pesach|passover|sukkos|purim|chanukah|the car|the baby|kids|boxes|my boxes|a party|the party|gifts?|presents?)\b.*$/;
function shopPurpose(t) {
  const m = t.match(/^(?:(?:i need to buy|i want to buy|i would like to buy|i need|i want|we need|i m looking for|im looking for|looking for|get me|find me|buy|order|shop for)\s+)?(?:some |a |an |the |new )?([a-z][a-z' -]{1,40}?)(\s+(?:to|for)\s+.*)$/);
  if (!m || !PURPOSE_RE.test(m[2])) return null;
  const item = m[1].trim();
  if (item.split(' ').length > 5 || /\b(minyan|minyanim|mincha|maariv|shacharis|shul|taxi|car service|ride|flight|doctor|directions?|number|email|call|money|bank|candle lighting|zmanim|shkia|time|what|when|where|how|is|are)\b/.test(item)) return null;
  const V = require('./shop/spell').WORDS;
  let known = item.split(' ').some((w) => V.includes(w));
  try { known = known || !!require('./localdata').shopItem(item); } catch { /* none */ }
  return known ? { do: 'shop', item } : null;
}
function rules0(speech) {
  const raw = String(speech || '').trim();
  // Misheard Jewish words first ("mint cha", "shabbis", "zemanim"), so they
  // work even when the AI is slow or down.
  let t = fixHeard(raw.toLowerCase().replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ')).toLowerCase();
  if (!t) return { do: '' };
  { const sp = shopPurpose(t); if (sp) return sp; }
  // "Who is the rav of ...": a question, not a minyan (Dec 28 tests).
  if (/^(?:who is|who s|whos) the (?:rav|rov|rabbi|rebbe|moreh d'?asra)\b/.test(t)) return { do: 'ask', q: t };
  // Common misspellings and slips ("wether", "tomorow", "costumer service").
  for (const [re, w] of TYPOS) t = t.replace(re, w);
  // Things Dialjet cannot do yet (owner, R7): said plainly, with the
  // nearest thing it can do, never sent to the assistant to guess.
  const cant = CANT.find(([re]) => re.test(t));
  if (cant) return { do: 'cant', what: cant[1] };
  // A question about the caller's own email (tester S5): answered, not a
  // menu. "when did Avi send me an email", "did Avi reply to my latest
  // email", "did Jane email me today", "what did Jane write about dinner".
  // "my shopping list", "what's on my shopping list": the list is read (T3).
  if (/^(?:(?:what(?:'?s| is) on |read |check |hear )?(?:my|the) )?(?:shopping|grocery) list$/.test(t)) return { do: 'list' };
  // "Give me a list of shuls in Lakewood", with "shul" heard as schools,
  // shoes or shoals: the shuls there, never the shopping list (owner, Dec 24).
  const shulList = t.match(/^(?:(?:please )?(?:give me|get me|tell me|read me|i want|i need|can i have|can you give me|what are|find)\s+)?(?:a |the )?(?:list of |all (?:the )?)?(?:shuls?|schools?|shoals?|shoes|shuls|shules|synagogues?|minyanim)\s+(?:in|near|around)\s+(.{2,40}?)(?: please)?$/);
  if (shulList && !/\b(me|home|here)$/.test(shulList[1])) return { do: 'minyan', prayer: 'n', place: shulList[1] };
  const mq = mailQuestion(raw, t);
  if (mq) return mq;
  // A bill question ("how much is my electric bill", "when is my Verizon
  // bill due"): the caller's own bills, never a store price (owner, B2).
  const bill = t.match(/^(?:(?:how much|what) (?:is|was|are|do i owe on|do i owe for)|when is|when's|is|did i pay|what do i owe on|check|read|tell me)?\s*(?:my|the)\s+(.{2,40}?)\s+bills?(?:\s+(?:due|this month|amount|paid|come in|for this month))?$/)
    || t.match(/^(?:how much do i owe|what do i owe)\s+(?:to\s+|on\s+|for\s+)?(?:the\s+)?(?!(?:my\s+)?(?:credit\s+)?cards?\b)(.{2,40}?)(?:\s+bill)?$/);
  if (bill && !/^(shopping|grocery|phone number)$/.test(bill[1]) && !(/\bcards?$/.test(bill[1]) && !/\bbill\b/.test(t))) return { do: 'bill', which: bill[1].replace(/^(?:to|on|for) /, '') };
  if (/^(?:what are |read |check |tell me |hear )?my bills(?: due| this month| coming up)?$/.test(t)) return { do: 'bill', which: '' };
  // "Call my bank": Money, then call your bank (owner, R6).
  if (/^(?:please )?(?:call|phone|dial|connect me to|get me) (?:my|the) bank(?: please)?$/.test(t)) return { do: 'bankcall' };
  // Short words that mean a key (tester list 8): say it again (repeat),
  // cancel or stop (like star), operator (Help).
  if (/^(?:please )?(?:repeat(?: that| it| please)?|say (?:that|it) again|again|come again|what|what did you say|huh|pardon|pardon me|sorry what)(?: please)?$/.test(t)) return { do: 'repeat' };
  if (/^(?:please )?(?:cancel|stop|never ?mind)(?: (?:that|it))?(?: please)?$/.test(t)) return { do: 'main' };
  // "operator", "representative", "a person", "agent" alone (owner, 6b):
  // there is no operator; offer a company's customer service.
  if (/^(?:please )?(?:(?:i want(?: to (?:talk|speak) (?:to|with))? |i need |get me |give me |let me (?:talk|speak) to |talk to |speak to |speak with |connect me (?:to|with) |transfer me to )?(?:an? |the |some |a real |a live |a human )?(?:operator|representative|rep|agent|live agent|real person|human(?: being)?|person|somebody|someone|customer service)(?: please)?|representative|operator|agent)$/.test(t)) return { do: 'operator' };
  // Spanish (owner, 6h): answered kindly.
  if (/^(?:en )?(?:espa(?:n|ñ)ol|spanish|habla espa(?:n|ñ)ol|hablas espa(?:n|ñ)ol|in spanish|para espa(?:n|ñ)ol|do you speak spanish)(?: please| por favor)?$/.test(t)) return { do: 'spanish' };
  if (/^(?:what time is|when is|what time does|when does) shabbos(?: start| begin| come in)?(?: this week)?$|^shabbos times?$/.test(t)) return { do: 'zmanim', place: 'home', which: 'shabbos', sure: 1 };
  const kfood = t.match(/^(?:please )?(?:find|look for|search for|where is|where'?s|i need|i want|is there)(?: me)? (?:a |an |some |the )?(kosher (?:restaurants?|pizza(?: places?| stores?| shops?)?|bakery|bakeries|grocery|groceries|grocery stores?|supermarkets?|take ?out|food|places? to eat|butchers?|cafes?|dairy restaurants?|meat restaurants?))(?: near me| nearby| around here| close by)?$/);
  if (kfood) return { do: 'nearby', what: kfood[1], sure: 1 };
  if (/^(?:is|are|will) (?:my|the) flights? (?:be )?(?:on time|leaving on time|on schedule)$/.test(t)) return { do: 'flights', sure: 1 };
  // "add yahrzeit candles", "buy milk", "order paper towels": a sentence
  // that starts with add, buy or order puts the item on the shopping list,
  // even when it names something else Dialjet knows (candles, shul).
  // "chat with a live Amazon agent", "talk to Amazon customer service",
  // "a representative at Verizon": contact that company (Calls and
  // contacts, 2). Only Shopasgo or Proclick by name is the errand agent.
  const live = liveAgent(t);
  if (live !== null) return live ? { do: 'support', name: live } : { do: 'support' };
  const buy = t.match(/^(?:please )?(?:add|buy|order|reorder|put|get me|i need to buy)\s+(?:some |a |an )?(.{2,50}?)(?:\s+(?:to|on|in(?:to)?)\s+(?:my |the )?(?:shopping |grocery )?list)?(?: please)?$/);
  if (buy && !/^(?:a |an |the )?(?:taxi|cab|car(?: service)?|uber|lyft|ride|something|stuff|things|contact|stop|address|phone number|number|reminder|trip|car service|flight)\b/.test(buy[1])) return { do: 'shop', item: buy[1] };
  const nick = shulNick(t);
  if (nick) return { do: 'minyan', prayer: 'n', shul: nick };
  if (/^(?:(?:the|this week'?s|when is) )?shabbos(?: times| zmanim| candle lighting)?$/.test(t)) return { do: 'zmanim', place: 'home', which: 'shabbos' };
  t = t.replace(/\b(\S+) schools?$/, (w, a) => (/^(lutzk|lutsk|lutz)$/.test(a) ? `${a} shul` : w));
  if (/^(?:(?:ok(?:ay)?|thanks|thank you),? )?(hang up|goodbye|good bye|bye( bye)?|i'?m done|i am done|i'?m finished|i am finished|that'?s (?:all|it)|that is (?:all|it)|end (?:the |this )?call|end it|nothing else)(?:,? (?:thank you|thanks|goodbye|bye)(?: very much)?)*$/.test(t)) return { do: 'hangup' };
  if (/^(?:please )?(main menu|go back|back|go to the main menu|start over|go home)(?: please)?$/.test(t)) return { do: 'main' };
  if (/^(help|help me|i need help|what can (you|i) do|menu|options|choices|what are (my|the) (choices|options)|what (choices|options) do i have|i'?m confused|i am confused|i don'?t understand|i do not understand)( please)?$/.test(t)) return { do: 'help' };
  // "walking directions to the shul": directions, even to a shul.
  const dirFirst = t.match(/^(?:please )?(?:(?:driving|walking|bus|train|transit) )?(?:directions|navigate|take me|how (?:do|can) i get|how far(?: away)? is|how far to)(?:\s+(?:to|for|from here to|from home to))?\s*(.{0,60})$/);
  if (dirFirst) return { do: 'directions', place: dirFirst[1].replace(/^(the|a)\s+/, '').replace(/\s+(please|from here|from home)$/, '').trim() };

  if (/\b(things to do|fun (?:places|things|stuff)|somewhere fun|vacations?|day trips?|trips?|outings?|chol hamoed trips?|family trips?|bein hazmanim|activities for (the )?kids|take the kids|attractions?)\b/.test(t)) return { do: 'outings', place: placeAfter(t) || 'home' };
  // "zman tefillah": the latest time for Shacharis, not a minyan.
  if (/\b(zman (?:tefil+ah?|tfil+ah?|tefil+os)|sof zman (?:tefil+ah?|tfil+ah?)|latest (?:time for )?shacharis)\b/.test(t)) return { do: 'zmanim', place: placeAfter(t) || 'home', which: 'tfila' };
  if (!/^(?:please )?(?:call|phone|dial|ring|connect me)\b/.test(t) && (shulName(t) || /\b(minyan|minyanim|minion|minions|mincha|minchah|shacharis|shachris|shacharit|maariv|ma'ariv|arvit|daven|davens|davened|davening|davenen|dovening|doven|pray with a minyan|where (?:can|do|should) i (?:daven|pray)|tefill?ah|tefill?os|tefillot|kaddish|say kaddish|shul|shuls|synagogue|synagogues|beis medrash|bais medrash|beit midrash|batei medrash|shtiebel|shtiebels|shtiebl|shteibel|shtibel|shtieblach|kloiz|kollel|minyan factory|shtieble|shtiebles|shteeble|shteebel|shtible|beis hamedrash|bais hamedrash|beis hamidrash|bais hamidrash|beit hamidrash|mussaf|musaf|leining|laining|leyning|kri(?:y|)as hatorah|kriah|torah reading|megill?ah reading|hear (?:the )?megill?ah|hashkama|selichos|slichos|selichot|tikkun chatzos|daven(?:ing)? (?:times|schedule)|zman minyan)\b/.test(t))) {
    const p = PRAYER.find(([, re]) => re.test(t));
    const shul = shulName(t);
    if (shul) return { do: 'minyan', prayer: p ? p[0] : 'n', shul };
    // "a minyan for mincha maariv": the prayer, not a place.
    const pl = placeAfter(t);
    const place = pl && !/^(?:(?:shacharis|shachris|shacharit|mincha|minchah|maariv|ma'ariv|arvit|mussaf|musaf|selichos|davening|kaddish|leining|hashkama|vasikin|neitz|the next one|now|today|tonight|tomorrow)\b\s*)+$/.test(pl) ? pl : 'home';
    return { do: 'minyan', prayer: p ? p[0] : 'n', place };
  }
  // "When is the fast over", "what time does the taanis start", "when is
  // Tisha B'Av": the fast today or the next one, from the zmanim.
  const FASTS = /\b(?:the fast|a fast|next fast|fast day|fast days|fasting|taanis(?: esther| bechoros)?|tzom(?: gedaliah| gedalia)?|asara b'?\s?teves|tenth of teves|tisha b'?\s?av|nine days|seventeenth of tammuz|17th of tammuz|shiva asar b'?\s?tammuz|fast of (?:esther|gedaliah|gedalia)|yom kippur)\b/;
  if (FASTS.test(t) && (/\b(?:when|what time|which day|is (?:today|tomorrow) a|over|end|ends|ending|start|starts|begin|begins|out|times?|next)\b/.test(t) || /^(?:the )?(?:fast|taanis)/.test(t))) {
    const when = /\b(?:start|starts|begin|begins|beginning|come in)\b/.test(t) ? 'start' : /\b(?:over|end|ends|ending|out|finish|finishes|break)\b/.test(t) ? 'end' : '';
    return when ? { do: 'fast', when } : { do: 'fast' };
  }
  // "Will it rain motzei Shabbos": a weather word wins over the zmanim.
  const WX = /\b(weather|forecast|rain|raining|rainy|snow|snowing|temperature|how (hot|cold)|umbrella)\b/;
  if (WX.test(t)) t = t.replace(/\b(?:motzei|motzai|motza'?ei|motzoei|motzee) (?:shabbos|shabbat|shabbes)\b/g, 'motzei shabbos');
  if (!WX.test(t) && /\b(zmanim|zman|shkia|shkiah|shekia|shekiah|shkiya|shkeya|schkia|skia|sky ?ah?|ski ?ah?|she kia|shkee ?ah|chatzos|chatzot|alos|alot|plag|havdala|havdalah|candles?|(?:shabbos|shabbat|shabbes) (?:start|starts|begin|begins|come in|comes in|end|ends|over|out|is over|is out)|when (?:does|is) (?:shabbos|shabbat|shabbes)|yom tov (?:start|starts|begin|begins|end|ends)|shkiah|sunset|sunrise|candle ?lighting|neitz|netz|tzeis|nightfall|latest shema|sof zman|licht ?(?:bentchen|benchen|bentshen|bensching|benching)|light bench(?:en|ing)|motzei (?:shabbos|shabbat)|motzaei (?:shabbos|shabbat)|krias|kriyas|zman (?:tefil+ah?|tfil+ah?)|latest shacharis)\b/.test(t)) {
    // One zman asked for ("when is shkia"): just that one.
    const one = ZMAN.find(([, re]) => re.test(t));
    return one && !/\bzmanim\b/.test(t) ? { do: 'zmanim', place: placeAfter(t) || 'home', which: one[0] } : { do: 'zmanim', place: placeAfter(t) || 'home' };
  }

  // "anything from Rivky today": email from that person (tester, Dec 28).
  { const af = t.match(/^(?:is there |was there |did i get |do i have |any )?(?:anything|something|any(?: new)? (?:e ?mails?|mail|messages?)) (?:new )?from ([a-z][a-z' ]{1,30}?)(?: today| yesterday| this week| this morning| tonight)?$/);
    if (af && !/^(the |my )?(store|shul|amazon|ups|fedex)$/.test(af[1])) return { do: 'mailfrom', name: af[1].trim() }; }
  { const pn = t.match(/^(?:what(?: is|'s| s)|whats|do you have|can you (?:find|give me|tell me)|tell me|give me|find(?: me)?|i need|get me|look up)?\s*(?:the )?([a-z0-9][a-z0-9' -]{1,40}?)(?:'s| s|s')\s+(?:cell |home |office |phone |telephone )?(?:phone )?number\b/);
    if (pn && !/\b(the|a|my|your|their)$/.test(pn[1])) return { do: 'find', name: pn[1].trim(), who: 1 }; }
  if (/\b(phone number|number for|number of)\b/.test(t)) return { do: 'find', name: t.replace(/.*\b(?:phone number|number) (?:for|of)\s+/, '').replace(/^(what is |what's |the |a )/, '').slice(0, 60) };
  const call = t.match(/^(?:please )?(?:call|phone|dial|ring|connect me (?:to|with)|get me|(?:i (?:want|would like|need) to |let me |can i )?(?:talk|speak) (?:to|with))\s+(?:to\s+)?(.{2,60})$/);
  if (call && !/\b(taxi|cab|car service|uber|lyft|ride|car)\b/.test(call[1]) && !/^(a |an |the )?(person|someone|somebody|human|agent|operator|assistant|shopping assistant|representative)\b/.test(call[1])) return { do: 'call', name: call[1].replace(/\b(please|now|for me)\b/g, '').trim() };

  // Account alerts read from email (src/connectors/alerts): "did I get a
  // Zelle", "bank alerts", "my balance", "autopay", "flight update".
  // "what's my balance", "recent charges": the bank (Phase 3), or the bank
  // alerts in email when no bank is linked.
  // The Zinc shopping wallet is not a bank (tester 4g).
  if (/\b(zinc|zink|sink|shopping wallet)\b/.test(t) && /\b(balance|money|wallet|how much|left|funds?)\b/.test(t)) return { do: 'zinc' };
  const mon = moneyAsk(t);
  if (mon) return mon;
  if (/\b(what('?s| is) )?my (bank )?balances?\b|\b(bank|account) balances?\b|\bhow much (money )?(do i have|is in my (bank|account|checking))\b|\b(my )?recent (charges|transactions)\b|\bwhat did i (spend|charge)\b/.test(t)) return { do: 'balance' };
  // Totals: "how much do I owe on my credit cards", "credit card balance",
  // "total cash", "my net".
  if (/\bhow much do i owe\b|\bcredit cards? (balances?|totals?|debt)\b|\b(total|all my) (cash|money)\b|\bcash (total|balance)\b|\bmy net\b|\bnet (worth|total|balance)\b|\bwhat do i owe\b/.test(t)) return { do: 'balance' };
  const al = alertKind(t);
  if (al) return { do: 'alerts', kind: al };
  // "send 500 dollars to Jane": money requests go to the money menu, never to a question.
  if (/\b(send|wire|pay|transfer|give|zelle)\b.{0,30}(\bdollars?\b|\bbucks\b|\bmoney\b|\$\s?\d)/.test(t)) return { do: 'money', said: 1 };
  // "send an email to Mom", "write an email": say a new email.
  if (/\b(send|write|compose|start)\s+(an?\s+)?(new\s+)?(e ?mail|e-mail)\b|\b(e ?mail|e-mail)\s+(mom|dad|my \w+)\b/.test(t) && !/\b(from|did|has|have)\b/.test(t)) return { do: 'writemail' };
  // "how many emails this week": a count and the top senders.
  const howMany = t.match(/^how many (?:new )?e ?mails? (?:did i get |do i have |have i got |came in )?(this week|today|yesterday|this month)?$/);
  if (howMany) return { do: 'mailcount', when: howMany[1] || 'this week' };
  // "any bank emails", "any bills in my email": a search of the email.
  if (/^(?:are there |do i have |did i get )?(?:any )?(?:e ?mails? from (?:my |the )?banks?|bank e ?mails?|e ?mails? about (?:my )?bank(?:ing)?)(?: this week| today| lately)?$/.test(t)) return { do: 'mailfind', what: 'bank' };
  if (/^(?:are there |do i have |did i get )?(?:any )?bills? (?:in|by) (?:my )?e ?mails?$|^(?:any )?e ?mailed bills?$|^(?:any )?bills? that came (?:in|by) e ?mail$/.test(t)) return { do: 'mailfind', what: 'bills' };
  // "what did Jane write", "what did Mendy send me".
  const whatWrote = raw.match(/^what did\s+(.{2,40}?)\s+(?:write|send|e-?mail|say)(?:\s+me)?[.?!]*$/i);
  if (whatWrote && !/^(?:i|you|we|they|it)$/i.test(whatWrote[1].trim())) return { do: 'mailfrom', name: whatWrote[1].trim() };
  // "dollar to shekel": only that rate.
  const fxw = t.match(/\b(?:dollars?|usd)\b.{0,20}\b(shekels?|euros?|pounds?|canadian(?: dollars?)?)\b|\b(shekels?|euros?|pounds?) (?:rate|exchange rate)\b|\bhow many (shekels?|euros?|pounds?)\b/);
  if (fxw) { const w = fxw[1] || fxw[2] || fxw[3]; return { do: 'rate', cur: /^shek/.test(w) ? 'ILS' : /^euro/.test(w) ? 'EUR' : /^pound/.test(w) ? 'GBP' : 'CAD' }; }
  // "contact Verizon": Contact a company (never the address book).
  const contact = t.match(/^(?:please )?(?:contact|reach|get in touch with)\s+(?!my |the address|contacts?\b)(.{2,40})$/);
  if (contact && !/^(?:someone|somebody|a company|customer service)$/.test(contact[1])) return { do: 'support', name: (raw.match(/^(?:please\s+)?(?:contact|reach|get in touch with)\s+(.{2,40})$/i) || [])[1] || contact[1] };
  // "did Jane write me", "has Jane emailed me".
  const wrote = t.match(/^(?:did|has|have) (.{2,40}?) (?:write|written|wrote|email|emailed|e-?mailed|send|sent) me(?: (?:anything|an email|a message|back))?$/);
  if (wrote) return { do: 'mailfrom', name: (raw.match(/^(?:did|has|have)\s+(.{2,40}?)\s+(?:write|written|wrote|email|emailed|e-?mailed|send|sent)\b/i) || [])[1] || wrote[1] };
  // "did Mendy reply", "has Yakov answered me", "did Mendy get back to me".
  const replied = t.match(/^(?:did|has|have) (.{2,40}?) (?:reply|replied|answer|answered|respond|responded|write back|written back|wrote back|get back to me|gotten back to me|got back to me)(?: (?:me|to me|yet|already|to my (?:e ?mail|message)))*$/);
  if (replied) return { do: 'mailfrom', name: ((raw.match(/^(?:did|has|have)\s+(.{2,40}?)\s+(?:reply|replied|answer|answered|respond|responded|write|written|wrote|get|gotten|got)\b/i) || [])[1] || replied[1]).trim() };
  const WHEN_WORDS = /\b(please|today|now|this week|this month|yesterday|lately|recently)\b/gi;
  const from = t.match(/\b(?:e ?mails?|mails?|messages?|letters?) from\s+(.{2,60})$/);
  if (from) {
    const orig = (raw.match(/\bfrom\s+(.{2,60})$/i) || [])[1] || from[1];
    return { do: 'mailfrom', name: orig.replace(/[.!?,]+$/g, '').replace(WHEN_WORDS, '').replace(/^my\s+/i, '').replace(/\s+/g, ' ').trim() };
  }
  // "Target emails this week", "bank emails", "any Amazon emails today".
  const byName = t.match(/^(?:(?:do i have |are there |did i get )?any |my |the )?([a-z0-9&' .-]{2,30}?) e ?mails?(?: (?:this week|today|this month|yesterday|lately|recently))?$/);
  if (byName && !/^(new|unread|read|old|all|important|any|my|the|some|latest|last|recent|other|more|spam|junk)( e ?mails?)?$/.test(byName[1].trim()) && !/\b(read|check|hear|open|show|get|see|listen|play|go|my|new|unread|send|write|what|how|are|is|do|did)\b/.test(byName[1])) {
    const orig = (raw.match(/^(?:(?:do i have |are there |did i get )?any |my |the )?(.{2,30}?)\s+e-?mails?\b/i) || [])[1] || byName[1];
    return { do: 'mailfrom', name: orig.replace(/^(?:do i have |are there |did i get )?any\s+|^(?:my|the)\s+/i, '').trim() };
  }
  if (/\b(did|has|have|is|when will) (my|the) .{0,30}\b(orders?|packages?|box) (ship|shipped|arrive|arrived|come|coming|been shipped|been delivered|delivered)\b/.test(t) || /\bdid my .{0,30}\b(ship|arrive|come)\b/.test(t)) return { do: 'packages' };
  if (/\b(packages?|parcels?|deliver(y|ies)|tracking|track my|shipment|shipping)\b/.test(t) || /\bwhere(?:'s| is) my (order|stuff|box)\b/.test(t)) return { do: 'packages' };
  if (/\b(weather|forecast|rain|raining|snow|snowing|temperature|how (hot|cold)|umbrella)\b/.test(t)) {
    const day = (t.match(/\b(motzei shabbos|tonight|tomorrow night|tomorrow|today|this weekend|weekend|shabbos|shabbat|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/) || [])[1];
    // "the weather in Lakewood tomorrow": the town, wherever it is said.
    const pl = t.match(/\b(?:in|for|at|around)\s+([a-z][a-z .'-]{1,40}?)(?:\s+(?:tonight|tomorrow night|tomorrow|today|this weekend|the weekend|weekend|on \w+|for \w+|next week|this week|right now|now|please|going to be|gonna be|be like|like))*\s*$/);
    const place = pl && !/^(?:home|my (?:house|home|area|town|neighborhood)|here|the (?:morning|afternoon|evening|night|day|week|weekend)|today|tonight|tomorrow|shabbos|shabbat|the weekend|weekend|sunday|monday|tuesday|wednesday|thursday|friday|saturday|general|degrees|fahrenheit|celsius)$/.test(pl[1].trim()) ? pl[1].trim() : '';
    const w = { do: 'weather' };
    if (day) w.day = day;
    if (place) w.place = place;
    return w;
  }
  if (/\b(news|headlines|what'?s happening)\b/.test(t)) return { do: 'news' };
  if (/\b(?:what|which) (?:parsha|parasha|parshah|parshas|sedra|sidra)\b|\b(?:parsha|parasha|parshah|sedra) (?:this|of the) week\b|\bthis week'?s (?:parsha|parasha|parshah|sedra)\b/.test(t)) return { do: 'today', parsha: 1 };
  if (/\b(?:what(?:'s| is) )?(?:the |today'?s )?date in hebrew\b|\bhebrew date\b|\bjewish date\b/.test(t)) return { do: 'today' };
  if (/\b(?:(?:the |today'?s )?(?:hebrew|jewish) date|what(?:'s| is) (?:the |today'?s )?date|today'?s date|what day is (?:it|today)|(?:what|which) day of the week(?: is it)?|what(?:'s| is) today)(?: (?:today|now|please))?$/.test(t)) return { do: 'today' };
  if (/\b(invest|investing|investment line|buy (the )?(s ?(and|&) ?p|index fund))\b/.test(t)) return { do: 'invest' };
  // One stock: "where is Meta holding", "how is Amazon stock", "price of Tesla shares".
  if (/\b(holding|trading|stock|stocks|shares?|share price|stock price)\b/.test(t) && !/\b(stock market|the market|markets)\b/.test(t)) {
    const name = t.replace(/\b(where(?:'s| is)|how(?:'s| is| are)|what(?:'s| is| are)|tell me|check|give me|price of|quote (?:for|on)|the|stocks?|shares?|share price|stock price|holding|trading|doing|today|right now|now|at|price|please|of|up|down)\b/g, ' ').replace(/[^a-z0-9&' .-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (name && name.length <= 40) return { do: 'stock', name };
  }
  if (/\b(stocks?|stock market|markets?|dow|s ?(and|&) ?p|nasdaq|shekels?|exchange rate|currency|dollar rate|euros?|pounds? sterling)\b/.test(t)) return { do: 'markets' };
  if (/\b(flights?|fly|airline tickets?|plane tickets?|airfare)\b/.test(t) || /\b(?:a |plane |airline )?tickets? to\b/.test(t)) {
    // "flights from Newark to Tel Aviv": fill in both cities.
    const END = '(?:\\s+(?:on|next|this|tomorrow|today|please|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\b.*)?$';
    const ft = t.match(new RegExp('\\bfrom\\s+(.{2,40}?)\\s+to\\s+(.{2,40}?)' + END));
    const to = !ft && t.match(new RegExp('\\bto\\s+(.{2,40}?)' + END));
    const fr = !ft && !to && t.match(new RegExp('\\bfrom\\s+(.{2,40}?)' + END));
    // "December 17" or "Dec 17th": the day, as the 4 digits the flight menu takes.
    const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const dm = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?\b/);
    const day = dm && Number(dm[2]) >= 1 && Number(dm[2]) <= 31 ? String(MON[dm[1]]).padStart(2, '0') + String(dm[2]).padStart(2, '0') : undefined;
    const out = ft ? { do: 'flights', from: ft[1].trim(), to: ft[2].trim() } : to ? { do: 'flights', to: to[1].trim() } : fr ? { do: 'flights', from: fr[1].trim() } : { do: 'flights' };
    return day ? { ...out, day } : out;
  }
  if (/\b(taxi|cab|car service|uber|lyft|a ride|car to)\b/.test(t)) return /\b(jewish|heimish|heimishe|haimish|frum|yiddish)\b/.test(t) ? { do: 'car', jewish: 1 } : { do: 'car' };
  const dir = t.match(/\b(?:directions|take me to|how (?:do|can) i get|get to|drive to|bus to|walk to|way to|navigate)\b(?:\s+(?:to|for))?\s*(.{0,60})$/);
  if (dir) return { do: 'directions', place: dir[1] || '' };
  if (/\b(send money|pay (someone|somebody|my)|zelle|gelt|transfer money|my bank)\b/.test(t)) return { do: 'money' };
  if (/\b(letter|fax|postcard|post card)\b/.test(t)) return { do: 'letter' };
  if (/\b(shopasgo|shop as go|proclick|errand agent|my agent|concierge|a person to (?:help|shop|run errands))\b/.test(t)) return { do: 'agent' };
  // "my orders", "what did I order", "cancel my order".
  if (/\b(my orders?|what did i order|cancel (?:my |the |an )?order|order status|status of my order)\b/.test(t)) return { do: 'orders' };
  if (/\b(best price|cheapest|lowest price|best deal|compare (?:the )?prices?|price compar|how much (?:is|are|does|do|would)|price of|prices? for|cost of)/.test(t) && !/\b(flights?|fly|tickets?|airfare|stocks?|shares?|gold|bitcoin|taxi|cab|uber|lyft|ride|car service)\b/.test(t)) {
    // "the best price for paper towels", "how much is Tide": that item.
    const pr = t.match(/\b(?:best price|cheapest price|lowest price|best deal|price|prices|cost)\s+(?:for|of|on)\s+(?:a |an |the |some )?(.{2,50}?)(?:\s+(?:please|now|today))?$/)
      || t.match(/\bhow much (?:is|are|does|do|would)\s+(?:a |an |the |some )?(.{2,50}?)(?:\s+cost)?(?:\s+(?:please|now|today))?$/)
      || t.match(/\b(?:the )?cheapest\s+(?!price\b)(.{2,50}?)$/)
      || t.match(/^(?:where (?:can|could|do) i (?:get|buy|find)|where is|who has|who sells)\s+(?:a |an |the |some )?(.{2,50}?)\s+(?:the )?(?:cheapest|for the best price|for less|for cheap)$/);
    const item = pr && !/^(?:my |the )?(?:shopping |grocery )?(?:list|order|everything|it|that|this|all)$/.test(pr[1]) ? pr[1] : '';
    return item ? { do: 'bestprice', item } : { do: 'bestprice' };
  }
  // "Buy" heard as "by": "by paper towels".
  const by = t.match(/^(?:please )?by\s+(?:a |an |some )?([a-z][a-z' ]{2,40})$/);
  if (by && !/^(the way|myself|me|then|now|tomorrow|today|friday|monday|tuesday|wednesday|thursday|sunday|saturday|car|bus|train|phone)\b/.test(by[1])) return { do: 'shop', item: by[1] };
  // "Remove milk from my list", "take the eggs off my list".
  const unlist = t.match(/^(?:please )?(?:remove|delete|take off|take out|cross off|scratch)\s+(?:the\s+)?(.{2,50}?)\s+(?:from|off)\s+(?:my|the)\s+(?:shopping\s+|grocery\s+)?list$/)
    || t.match(/^(?:please )?take\s+(?:the\s+)?(.{2,50}?)\s+off\s+(?:my|the)\s+(?:shopping\s+|grocery\s+)?list$/);
  if (unlist) return { do: 'unlist', item: unlist[1] };
  if (/\b(shop|shopping|buy|groceries|grocery|shopping list|reorder)\b/.test(t)) {
    // "add milk to my shopping list", "buy paper towels": keep the item.
    const add = t.match(/^(?:please )?(?:add|buy|order|put|get me|i need)\s+(.{2,50}?)(?:\s+(?:to|on|in(?:to)?)\s+(?:my |the )?(?:shopping |grocery )?list)?(?: please)?$/)
      // "I'm shopping for paper towels", "I want to buy Tide", "go shopping for milk".
      || t.match(/\b(?:shopping|shop) for\s+(?:a |an |the |some )?(.{2,50}?)(?: please)?$/)
      || t.match(/\b(?:want|need|would like|have) to (?:buy|order|get)\s+(?:a |an |the |some )?(.{2,50}?)(?: please)?$/);
    const item = add && !/^(something|stuff|groceries|things|a gift|the list|my list|shopping)$/.test(add[1]) ? add[1] : '';
    if (!item && /\b(?:what(?:'?s| is) on|read|hear|check|tell me)\b.*\b(?:shopping |grocery )?list\b/.test(t)) return { do: 'list' };
    return item ? { do: 'shop', item } : { do: 'shop' };
  }
  // Places nearby: "pizza near me", "nearest gas station", "seforim store".
  const near = t.match(/^(?:please )?(?:(?:find|where is|where's|is there|i need|look for)\s+)?(?:a |an |the |some )?(?:nearest |closest |nearby |local )?(.{2,40}?)\s+(?:near me|nearby|near by|near here|near home|around here|close by|close to me|open now|that'?s open|open right now)$/)
    || t.match(/^(?:please )?(?:find |where is |where's )?(?:the |a )?(?:nearest|closest) (.{2,40})$/)
    || t.match(/^(?:a |the )?((?:kosher )?(?:pizza(?: shop| store)?|pharmacy|drug ?store|gas station|seforim store|sefarim store|seforim|sheitel macher|sheitel store|mikvah|mikveh|bakery|kosher restaurant|urgent care|post office|hardware store|dry cleaners?))$/);
  if (near && !/\b(shul|minyan|synagogue|taxi|cab)\b/.test(near[1])) return { do: 'nearby', what: near[1].replace(/^(a|an|the|some)\s+/, '').trim() };
  const chat = t.match(/\b(?:chat|live chat|live agent)\b(?:\s+(?:with|to))?\s*(.{0,50})$/);
  if (chat) return { do: 'chat', name: chat[1] || '' };
  if (/\b(address book|contacts?)\b/.test(t)) return { do: 'book' };
  // "add milk to my list", "order Tide": the item goes on the list.
  const add = t.match(/^(?:please )?(?:add|order|put|get me|reorder)\s+(.{2,50}?)(?:\s+(?:to|on|in(?:to)?)\s+(?:my |the )?(?:shopping |grocery )?list)?(?: please)?$/);
  if (add && !/^(a |an |the )?(taxi|cab|car|uber|ride|something|stuff|things)$/.test(add[1])) return { do: 'shop', item: add[1] };
  if (/\b(?:my|the) (?:shopping |grocery )?list\b/.test(t)) return { do: 'list' };
  if (/\b(e ?mails?|e-mails?|mail|gmail|inbox|messages)\b/.test(t)) return /\b(do i have|any new|new|read|check|hear|unread)\b/.test(t) ? { do: 'email', read: 1 } : { do: 'email' };
  // "Find Greenbaum pharmacy in Monsey", "look up Moshe Klein": a phone
  // number (owner, Dec 24). "Find a bakery" is a kind of place: not here.
  // A cut-off sentence ("when is", "how much did I", "add"): ask the
  // caller to finish it, never guess (owner, Dec 24, A3).
  const cut = t.match(/^(?:please |so |and |um |uh )*(when is|when are|when does|when do|when did|what time is|what time does|what time|how much did i|how much did|how much is|how much are|how much|how many|where is|where's|where are|what is|what's|who is|who's|add|call|phone|find|send|read|order|buy|check|tell me|give me|remind me|look up|search for|i want|i need|i want to|i need to|can you|could you|please|what about|did|do i have|is there)(?: (?:the|a|an|my|to|for|of|me|it|some|any|on))*$/);
  if (cut) return { do: 'unfinished', head: cut[1] };
  const look = t.match(/^(?:please )?(?:can you )?(?:find|look up|lookup|search for)\s+(?:me\s+)?(?:the\s+)?(?:phone\s+)?(?:number\s+(?:for|of)\s+)?(.{2,80}?)(?: please)?$/);
  if (look && !/^(?:a|an|some|any|me|out|something|my)\b/.test(look[1])) return { do: 'find', name: look[1] };
  return { do: 'ask', q: raw.slice(0, 300), guess: 1 };
}

const TYPOS = [
  [/\b(?:wether|wheather|weater|weahter|wheater|whether(?= (?:in|for|forecast|today|tomorrow|tonight|report|like|be)\b)|(?<=^(?:the |whats the |what is the |hows the |how is the )?)whether(?=$| (?:please|now|outside)$))\b/g, 'weather'],
  [/\b(?:tomorow|tommorow|tommorrow|tomorroww|tomorrw|tmrw|tmrow|2morrow)\b/g, 'tomorrow'],
  [/\b(?:forcast|forecasst|forcaste)\b/g, 'forecast'],
  [/\b(?:costumer|custumer|customor|costomer)\b/g, 'customer'],
  [/\b(?:servise|sevice|servce)\b/g, 'service'],
  [/\b(?:represenative|representitive|reprezentative|representive)\b/g, 'representative'],
  [/\b(?:tanis|tanit|taanit|ta'anit|ta'anis|taanes|tones)\b/g, 'taanis'],
  [/\b(?:davenning|davaning|dovening|davning)\b/g, 'davening'],
  [/\b(?:minyon|mynion|minian)\b/g, 'minyan'],
  [/\b(?:shoping)\b/g, 'shopping'],
  [/\b(?:texi|taxie|taxy)\b/g, 'taxi'],
];

// Who the caller wants a live person at. '' = a live person, company not
// said; null = not a request for a live person.
const AGENT_WORDS = "(?:live |real |human |a live |a real )?(?:agent|representative|rep|person|operator|customer (?:service|support|care)(?: (?:agent|representative|rep|line|department|number))?|support(?: (?:agent|line|team))?|help ?desk|service desk|someone)";
function liveAgent(t) {
  if (/\b(shopasgo|shop as go|proclick|errand|concierge)\b/.test(t)) return null;
  const lead = "^(?:please |hi |hello )?(?:i (?:want|would like|need|wanna) to |i want |i need |let me |can i |could i |how (?:do|can) i )?(?:chat|live chat|talk|speak|connect me|get me|reach|contact|be connected|get through)";
  // "chat with a live amazon agent", "talk to an amazon representative".
  let m = t.match(new RegExp(lead + "\\s+(?:to|with)?\\s*(?:a |an |the |some )?(?:live |real |human )?(.{2,40}?)\\s+" + AGENT_WORDS + "(?: please| now| right now)?$"));
  // "talk to a live agent at amazon", "a representative from Verizon".
  if (!m) m = t.match(new RegExp(lead + "\\s+(?:to|with)?\\s*(?:a |an |the |some )?" + AGENT_WORDS + "\\s+(?:at|from|for|of|with|in)\\s+(?:the )?(.{2,40}?)(?: please| now| right now)?$"));
  // "amazon customer service", "verizon live agent".
  if (!m) m = t.match(new RegExp("^(?:please )?(?:the )?(.{2,40}?)\\s+(?:customer (?:service|support|care)|live (?:agent|chat|person|representative))(?: (?:number|line|please))?$"));
  if (m) {
    const name = m[1].replace(/^(?:a|an|the|some|live|real|human)\s+/g, '').replace(/\s+(?:live|real|human)$/, '').trim();
    if (/^(?:my|our)$/.test(name)) return null;
    if (!name || /^(?:a|an|the|live|real|human|someone|somebody|person)$/.test(name)) return '';
    return name;
  }
  if (new RegExp(lead + "\\s+(?:to|with)?\\s*(?:a |an |the )?" + AGENT_WORDS + "(?: please| now| right now)?$").test(t)) return '';
  return null;
}

// Bank questions with a page of their own (src/connectors/plaid/money.js):
// spending, a store, credit cards, savings, the budget, bills due.
const SPEND_KINDS = /^(groceries|grocery|food|gas|restaurants?|takeout|take out|shopping|clothes|clothing|rent|utilities|travel|medical|doctors?|entertainment|tzedakah|charity|everything|stuff|things)$/;
const { findCat } = require('./connectors/plaid/budget');
const { CATS } = require('./connectors/plaid/money');
const CAT_WORDS = new Set(CATS.flatMap(([, n, , w]) => `${n} ${w}`.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/)).concat(['store', 'stores', 'shop', 'shops', 'the', 'and']).filter(Boolean));
const catWordsOnly = (ph) => ph.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).every((w) => CAT_WORDS.has(w) || CAT_WORDS.has(w.replace(/s$/, '')));
function moneyAsk(t) {
  // The login helper: "check my website accounts", "check my PSE&G account".
  if (/\b(website|online) accounts?\b|\blogin helper\b/.test(t)) return { do: 'sites' };
  if (/\b(?:check|look at) my (?:bank|checking|savings)(?: accounts?)?\b/.test(t)) return { do: 'balance', part: /savings/.test(t) ? 'savings' : undefined };
  const acct = /\b(?:check|what'?s on|what is on|look at|read) my ([a-z0-9&' .-]{2,30}?) (?:account|website)\b/.exec(t);
  if (acct && !/\b(bank|checking|savings|credit|card|email|gmail|e mail)\b/.test(acct[1])) return { do: 'sites', name: acct[1].trim() };
  // Questions the keypad pages do not answer (a week, a day, "when was my
  // last order", "how many times"): the money question assistant.
  const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december';
  const when = new RegExp(`\\b(last|this|past|previous) (week|weekend|year)\\b|\\b(\\d+|two|three|four) (days?|weeks?|months?) ago\\b|\\byesterday\\b|\\b(in|during|for|since) (${MONTHS})\\b|\\bsince\\b|\\bbetween\\b|\\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\\b`);
  const money = /\b(spen[dt]|spending|order(ed|s)?|bought|buy|charged?|paid|pay|shop(ped)?|purchase[ds]?|deposit(ed|s)?|got paid)\b/;
  if (money.test(t) && (when.test(t) || /\bon food\b/.test(t) || /\bwhen (?:was|did) (?:my|i)\b|\bhow (?:many times|often)\b|\b(?:biggest|largest|average|most) (?:purchase|charge|order|spending)\b|\bwhere did i (?:spend|shop) the most\b|\bwhat did i (?:buy|order) (?:at|from)\b/.test(t))) return { do: 'balance', part: 'ask', ask: t.slice(0, 300) };
  const at = /\bhow much (?:money )?(?:did|have|do) i (?:spend|spent|spending|pay|paid)(?: so far)? (?:at|in|on|to) (?:the )?([a-z0-9' &.-]{2,40}?)(?: this month| last month| so far| recently| lately)?\s*$/.exec(t);
  if (at && !/^(this|last|the|my|a|total|all|average)\b/.test(at[1])) {
    const ph = at[1].trim();
    if (/^(everything|stuff|things)$/.test(ph)) return { do: 'balance', part: 'spend' };
    // "On groceries", "at the hardware store", "on tzedakah": a category.
    const cat = catWordsOnly(ph) ? findCat(ph) : null;
    if (cat) return { do: 'balance', part: 'cat', cat };
    return SPEND_KINDS.test(ph) ? { do: 'balance', part: 'spend' } : { do: 'balance', part: 'store', store: ph };
  }
  // "Move 50 dollars from restaurants to groceries."
  const mv = /\b(?:move|transfer|shift|put)\s+(?:\$?(\d{1,6})\s*(?:dollars?|bucks)?\s+)?(?:from|out of)\s+(?:the\s+|my\s+)?([a-z' ]{3,30}?)\s+(?:budget\s+|category\s+)?(?:to|into|over to)\s+(?:the\s+|my\s+)?([a-z' ]{3,30}?)(?:\s+budget|\s+category)?\s*$/.exec(t);
  if (mv) { const f = findCat(mv[2]); const to = findCat(mv[3]); if (f && to && f !== to) return { do: 'balance', part: 'move', move: `${f}|${to}|${mv[1] || ''}` }; }
  if (/\b(?:make|build|create|set up|plan) (?:me )?(?:a |my )?(?:budget|spending) plan\b|\bplan (?:my|a) budget\b|\bbudget plan\b/.test(t)) return { do: 'balance', part: 'plan' };
  if (/\b50 ?30 ?20\b|\bfifty thirty twenty\b|\bneeds and wants\b/.test(t)) return { do: 'balance', part: 'fifty' };
  if (/\b(?:spending|spend|spent) by (?:category|categories|kind)\b|\b(?:my )?categories\b/.test(t) && /\bspen[dt]|spending|categor/.test(t)) return { do: 'balance', part: 'cats' };
  // "How much is left for groceries", "my grocery budget".
  const lf = /\bhow much (?:is |do i have )?left (?:for|in|on) (?:the |my )?([a-z' ]{3,30}?)(?: budget| category)?\s*$/.exec(t) || /\bmy ([a-z' ]{3,30}?) budget\b/.exec(t);
  if (lf && !/^(monthly|total|whole|money)$/.test(lf[1].trim())) { const c = findCat(lf[1]); if (c) return { do: 'balance', part: 'catbg', cat: c }; }
  // "Find a charge of 45 dollars", "was I charged 19.99".
  const amt = /\b(?:find|look for|search for|was i charged|is there|did i get charged)\b.{0,25}?\b(?:charge|payment|transaction)?\s*(?:of|for)?\s*\$?(\d{1,6}(?:\.\d{1,2})?)\s*(?:dollars?|bucks)?\b/.exec(t);
  if (amt && /\b(charge|charged|payment|transaction|dollars?|bucks)\b/.test(t)) return { do: 'balance', part: 'amount', amt: Math.round(Number(amt[1])) || 1 };
  if (/\bsubscriptions?\b|\bmonthly charges\b|\bcharges? (?:that )?(?:come|comes) (?:back )?every month\b|\brecurring\b/.test(t)) return { do: 'balance', part: 'subs' };
  if (/\bpending (?:charges?|transactions?)\b|\bwhat(?:'s| is) pending\b/.test(t)) return { do: 'balance', part: 'pend' };
  if (/\b(?:biggest|largest|highest|big) (?:charges?|purchases?|expenses?)\b/.test(t)) return { do: 'balance', part: 'big' };
  if (/\bmoney (?:in and (?:money )?out|coming in)\b|\bcash ?flow\b|\bincome and (?:spending|expenses)\b/.test(t)) return { do: 'balance', part: 'flow' };
  if (/\b(?:did|has) (?:my )?(?:pay ?check|paycheck|salary|pay|social security|deposit)\b.{0,20}\b(?:come|come in|arrive|clear|go in)\b|\bwhat (?:money )?came in\b|\bhow much (?:money )?came in\b|\bmy deposits\b|\brecent deposits\b|\bany deposits\b/.test(t)) return { do: 'balance', part: 'in' };
  if (/\bon track\b|\bhow am i doing (?:this month|with money)\b|\bspending pace\b/.test(t)) return { do: 'balance', part: 'pace' };
  if (/\blast (?:3|three) months\b|\bmonth by month\b/.test(t)) return { do: 'balance', part: 'months' };
  if (/\bthis week\b.{0,20}\bspen[dt]\b|\bspen[dt]\b.{0,20}\bthis week\b|\bweekly spending\b/.test(t)) return { do: 'balance', part: 'weeks' };
  if (/\b(?:each|every|all my) banks?\b|\bbank by bank\b/.test(t)) return { do: 'balance', part: 'bybank' };
  if (/\bbills? (?:are |is )?(?:due|coming up|coming)\b|\bwhat bills\b|\bupcoming bills\b|\bwhen is my .{2,30} bill due\b|\bdo i have (?:any )?bills\b|\bbills? to pay\b/.test(t)) return { do: 'balance', part: 'bills' };
  if (/\bbudget\b|\bhow much (?:do i have|is) left (?:to spend|this month)\b|\bmoney warnings?\b|\bbank warnings?\b/.test(t)) return { do: 'balance', part: 'budget' };
  if (/\bhow much (?:money )?(?:did|have) i (?:spend|spent)\b|\bmy spending\b|\bspending (?:this|last) month\b|\bwhat did i spend\b|\bwhere (?:did|does) (?:all )?my money go\b|\bwhat (?:did|have) i spent? (?:money )?on\b/.test(t)) return { do: 'balance', part: 'spend' };
  // Certificates of deposit, investments, checking, and one bank by name.
  if (/\bcertificates? of deposits?\b|\b(?:my|the|all my|both my) c ?ds\b|\bc ?d accounts?\b|\bcds\b/.test(t)) return { do: 'balance', part: 'cds' };
  if (/\b(?:my |all my )?(?:investments?|investment accounts?|portfolio|brokerage|stocks? (?:account|portfolio)|my shares|my stocks|robinhood|fidelity|schwab|vanguard|e ?trade|webull)\b/.test(t) && /\b(?:how much|how are|how is|what|worth|value|balance|up|down|today|hold|holding|invested|my|check)\b/.test(t)) return { do: 'balance', part: 'investments' };
  if (/\bhow much (?:money )?(?:do i have |is there |is )?in (?:my |all my )?checking\b|\bmy checking (?:accounts?|balance)\b/.test(t)) return { do: 'balance', part: 'checking' };
  if (/\b(?:accounts? by type|all my accounts|each kind of account|types? of accounts?)\b/.test(t)) return { do: 'balance', part: 'types' };
  // "what is my Santander balance", "Chase balance".
  const nb = t.match(/^(?:what(?:'s| is) )?(?:my |the )?([a-z0-9&' .-]{2,25}?) (?:bank )?(?:account )?balances?$/);
  if (nb && !/^(bank|checking|savings?|credit cards?|cards?|total|account|all|my|current|available|cash|statement|net)$/.test(nb[1].trim())) return { do: 'balance', part: 'bank', bank: nb[1].trim() };
  const bk = /\b(?:how much (?:money )?(?:do i have |is there |is |have i got )?(?:in|at) (?:all )?(?:my |the )?|what(?:'s| is| do i have) (?:in|at) (?:all )?(?:my |the )?|(?:balance|balances) (?:in|at|for|of) (?:all )?(?:my |the )?)([a-z0-9&' .-]{2,30}?) (?:bank )?(?:accounts?|bank)\b/.exec(t);
  if (bk && !/^(savings?|checking|credit cards?|cards?|bank|all|both|investment|brokerage|c ?d|certificate.*|the)$/.test(bk[1].trim())) return { do: 'balance', part: 'bank', bank: bk[1].trim() };
  if (/\bsavings?\b.{0,30}\b(?:balance|combined|together|total|have|account)|\b(?:in|on) (?:my |all my |both )?savings\b|\bhow much (?:money )?(?:do i have |is )?in (?:my )?(?:savings|checking)\b/.test(t)) return { do: 'balance', part: 'savings' };
  if (/\bcredit cards?\b.{0,25}\b(?:owe|balances?|total|debt|due|bill)\b|\b(?:owe|balance) on (?:my |the |these |both |all my )?(?:\w+ )?(?:credit )?cards?\b|\bhow much do i owe\b|\bwhat do i owe\b|\bcard balances?\b/.test(t)) return { do: 'balance', part: 'cards' };
  return null;
}

function alertKind(t) {
  if (/\b(did i (get|receive)|have i (got|gotten|received)|any|new|my|check|hear) (a |any |my )?zelle\b|\bzelle (alerts?|payments? (i )?(got|received|came)|deposits?|received)\b/.test(t)) return 'zelle';
  if (/\b(bank|card|credit card|debit card) (alerts?|charges?|transactions?)\b|\baccount (charges?|transactions?)\b|\bmy (bank )?balance\b|\b(any|recent) (charges|transactions|deposits)\b/.test(t)) return 'bank';
  if (/\b(bill|bills|utility|utilities) alerts?\b|\bautopay\b|\bauto pay\b|\bwhat bills are due\b/.test(t)) return 'bills';
  if (/\b(flight|travel|trip) (updates?|status|alerts?|changes?)\b|\bis my flight (delayed|on time|cancell?ed)\b/.test(t)) return 'travel';
  if (/\b(shipping|order|delivery) alerts?\b/.test(t)) return 'orders';
  if (/\b(account|money) alerts?\b|^alerts?$|\bmy alerts\b/.test(t)) return 'all';
  return null;
}

const KINDS = ['repeat', 'balance', 'bill', 'sites', 'alerts', 'orders', 'nearby', 'minyan', 'zmanim', 'call', 'packages', 'mailfrom', 'mailq', 'bestprice', 'today', 'main', 'weather', 'news', 'markets', 'stock', 'invest', 'outings', 'flights', 'car', 'directions', 'money', 'letter', 'writemail', 'agent', 'support', 'fast', 'shop', 'chat', 'book', 'email', 'find', 'ask', 'help', 'hangup'];

// The AI, only for a sentence the rules did not place.
// The AI as a parser only (owner, P1 step 4): it sorts a sentence the
// word rules could not place into one of Dialjet's kinds, as JSON. Code
// does the rest. Falls back to the rules after 1.5 seconds; answers are
// cached; each call logs its cost (Haiku: $0.10 in, $0.50 out per million
// tokens).
const AI_CACHE = new Map();
async function aiIntent(speech, opts = {}) {
  const key = String(speech || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (opts.cache && AI_CACHE.has(key)) return AI_CACHE.get(key);
  const r = await aiIntentCall(speech, opts);
  if (opts.cache && r !== undefined) { if (AI_CACHE.size > 300) AI_CACHE.delete(AI_CACHE.keys().next().value); AI_CACHE.set(key, r); }
  return r || null;
}
async function aiIntentCall(speech, { apiKey, fetchImpl = globalThis.fetch, timeoutMs = 1500, log = () => {} } = {}) {
  if (!apiKey) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const body = {
      model: 'claude-haiku-5-5', max_tokens: 120,
      thinking: { type: 'disabled' },
      system: `A caller on a phone menu said one sentence. Pick what they want. Reply with JSON only: {"do": one of ${JSON.stringify(KINDS)}, "place": "...", "name": "...", "prayer": "s|m|a|n", "ask": "last|reply|any|about", "about": "...", "confidence": 0 to 1, "second": "a second request in the same sentence, or empty"}. You only sort the request; you never answer it, and you never dial, send or order anything. "mailq" is a question about the caller's own email from one person or company: "name" is who, "ask" is last (when did they write), reply (did they answer my email), any (did they write at all), about (what did they write about "about"). "call" is a person or business to phone; "find" is looking up a phone number; "ask" is any question to answer from the web. "orders" is the caller's own shopping orders. "nearby" is a kind of store or place near the caller (put it in "name"). "help" is asking what the choices are. For "minyan", "name" is the shul's name if one was said (speech may hear "shul" as "school"). Leave out fields that do not apply.`,
      messages: [{ role: 'user', content: String(speech).slice(0, 300) }],
    };
    const post = (b) => fetchImpl('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(b) });
    let r = await post(body);
    if (r.status === 400) { const { thinking, ...b2 } = body; r = await post(b2); }
    if (!r.ok) return undefined;
    const j = await r.json();
    const u = j.usage || {};
    if (u.input_tokens != null) log('ai-parse', { in: u.input_tokens, out: u.output_tokens, usd: Math.round(((u.input_tokens || 0) * 0.1 + (u.output_tokens || 0) * 0.5) / 1e4) / 100 });
    const text = ((j.content || []).find((c) => c.type === 'text') || {}).text || '';
    const o = JSON.parse((text.match(/\{[\s\S]*\}/) || ['{}'])[0]);
    if (!KINDS.includes(o.do)) return null;
    // Unsure: the caller is asked again instead of guessing (owner, P1 step 6).
    if (typeof o.confidence === 'number' && o.confidence < 0.5) return null;
    return { do: o.do, ask: /^(last|reply|any|about)$/.test(o.ask) ? o.ask : (o.do === 'mailq' ? 'last' : undefined), about: String(o.about || '').slice(0, 40), what: o.do === 'nearby' ? String(o.name || '').slice(0, 60) : undefined, place: String(o.place || '').slice(0, 60), name: String(o.name || '').slice(0, 60), prayer: /^[smna]$/.test(o.prayer) ? o.prayer : 'n' };
  } catch { return undefined; } finally { clearTimeout(timer); }
}

// A question about the caller's own things or a menu topic ("do I have
// mail", "what did I order") still gets the AI's second look; only a
// general-knowledge question goes straight to Ask.
const OWN = /\b(my|i|i'?m|me|mine|we|our|us|e ?mails?|e-mails?|mail|gmail|inbox|list|orders?|packages?|deliver\w*|shabbos|shabbat|yom tov|zmanim|candle\w*|minyan\w*|davening|shul|flights?|tickets?|directions|how far|choices|options|menu)\b/i;
async function understand(speech, opts = {}) {
  const r = rules(speech);
  if (r.do !== 'ask' || !r.guess) return r;
  const said = String(speech).trim();
  if (/^(what|who|when|where|why|how|is|are|can|could|does|do|did|will|would|should|which|tell me|explain)\b/i.test(said) && !OWN.test(said)) return { do: 'ask', q: r.q };
  const ai = await aiIntent(speech, opts);
  if (ai && ai.do !== 'ask') {
    if (ai.do === 'minyan' || ai.do === 'zmanim') ai.place = ai.place && !HOME.test(ai.place.toLowerCase()) ? ai.place : 'home';
    if (ai.do === 'minyan' && ai.name) ai.shul = ai.name;
    // The shopping list only when the sentence is about it ("a list of
    // shuls" is not the shopping list).
    if (ai.do === 'list' && !/\b(?:my|the) (?:shopping |grocery )?list\b|\b(?:shopping|grocery) list\b/i.test(said)) return { do: 'ask', q: r.q };
    return ai;
  }
  return { do: 'ask', q: r.q };
}

// "Find every shul in Passaic", "find me a shul in Flatbush": no shul is named
// "every" or "me a"; it is the shuls there (owner, Jan 1).
const ANY_SHUL = /^(?:(?:find|get|show|give|tell|list|read)?\s*(?:me|us)?\s*(?:(?:a |the )?(?:full )?list of)?\s*)(every|all(?: of)?(?: the)?|each|any|a|an|another|some|the (?:nearest|closest|next)|nearest|closest|local|nearby)?(?: (?:orthodox|heimish|chasidish|litvish|sephardic|other|nearest|closest|local|nearby))*\s*(?:shuls?|shul'?n|shtiebels?|shtiblach|synagogues?|minyan|minyanim|bais medrash|beis medrash)(?: (?:in|near|by|around|at|closest to|nearest to) (.+))?$/i;
function rules(speech) {
  const r = rulesBase(speech);
  // A davening question read as a whole (src/davenask.js): the rules keep
  // what they said about times of day (zmanim), calls and everything else.
  if (r && (r.do === 'minyan' || r.do === 'nearby' || r.do === 'find' || r.do === 'shop' || r.do === 'bill' || r.do === 'packages' || r.do === 'directions' || r.do === 'email' || (r.do === 'ask' && r.guess))) {
    let d = null; try { d = require('./davenask').read(speech); } catch { d = null; }
    if (d) { const keep = r.do === 'minyan' ? r : {}; const { shul, ...rest } = keep; return { ...rest, do: 'minyan', prayer: d.prayer, place: d.place, ...(d.at ? { at: d.at } : {}) }; }
  }
  if (!r || r.do !== 'minyan' || !r.shul) return r;
  const m = ANY_SHUL.exec(String(r.shul).trim());
  if (!m || (m[2] && !require('./localask').place(m[2]) && !/^(?:me|us|here|home)$/i.test(m[2]))) return r;
  const { shul, ...rest } = r;
  return { ...rest, place: !m[2] || /^(?:me|us|here|home)$/i.test(m[2]) ? r.place || 'home' : m[2] };
}
module.exports = { shopItemLike, heimishPlain, rules, understand, aiIntent, KINDS, shulName, mailQuestion };
