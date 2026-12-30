'use strict';
// What the phone's speech recognizer often hears wrong, for Jewish words,
// and a "sounds like" test for names (Lutzk, Lutsk and Lutz are one name
// to the ear). Used wherever a caller says a shul, a prayer or a name.
const { distance } = require('./shop/spell');

// Always safe to fix: these misheard forms are not real requests.
const FIXES = [
  [/\b(minions?|mignons?|min yawn|min yan|minyon|minyans)\b/gi, 'minyan'],
  [/\b(shool|shule|schul|schule)\b/gi, 'shul'],
  [/\b(mink a|minka|minchah|minha|minchas)\b/gi, 'mincha'],
  [/\b(my reeve|ma reeve|mariv|marriv|maarive|ma'ariv)\b/gi, 'maariv'],
  [/\b(shacharit|shachris|shah harris|shaharit|shacharith)\b/gi, 'shacharis'],
  [/\b(dovening|davining|davenning|the vening|da vening|dav ning|doven ing|davenen)\b/gi, 'davening'],
  [/\b(shteeble|shtiebl|shtibel|shteibel|stiebel|steeble|shtee bel)\b/gi, 'shtiebel'],
  [/\b(caddish|kadish|cottish)\b/gi, 'kaddish'],
  [/\b(tefila|tfila|tefilla|the filla)\b/gi, 'tefillah'],
  [/\b(vatikin|vasiken|vah seekin)\b/gi, 'vasikin'],
  [/\b(base|bays|bayis|bes|beit|beth) (medrash|midrash|medresh|med rash|mid rash)\b/gi, 'beis medrash'],
  [/\b(habad|cha bad|chabbad|ha bad)\b/gi, 'Chabad'],
  [/\b(collel|co lel|kolel)\b/gi, 'kollel'],
  [/\b(z manim|zemanim|zmonim|the manim|the monim|the moneem|zmaneem|z maneem|zmanem|zmanin|zmanum)\b/gi, 'zmanim'],
  // Heard in "say what you want" tests: davening and zmanim words.
  [/\b(mint cha|meen cha|mean cha|min cha|minch a|mean ha|meen ha|mint ha|min ha|minn ha)\b/gi, 'mincha'],
  [/\b(next many on|next mini on|next minny on)\b/gi, 'next minyan'],
  // "mana near home": only with a place or time after it, so "manna" alone stays.
  [/\b(mana|manna|mancha|mencha)(?= (near|in|at|today|tonight|tomorrow|now|times?|minyan)\b)/gi, 'mincha'],
  [/\b(mini on|minny on|min yan|minyon)\b/gi, 'minyan'],
  [/\b(maarev|ma arev|ma rev|marev|ma'arev|ma ariv|mah reeve|maa reeve|ma reev|my reef|my reeve|ma reef)\b/gi, 'maariv'],
  [/\b(shakaris|shakharis|shacharees|shachrees|sha ha ris|shah ha ris|sha harris|shah harris|shaha ris|shaka ris)\b/gi, 'shacharis'],
  [/\b(shkiya|shkeeya|shkee ya|shkee ah|sh key ah|sh kee ah|shkiyah|shkeya)\b/gi, 'shkia'],
  [/\b(so from shema|sof from shema|sof zman shema|soff zman shema|so zman shema|sof zman krias shema)\b/gi, 'latest shema'],
  [/\b(shabbis|shabbas|shabes|shabis|shah bis|sha bos|shab bos)\b/gi, 'shabbos'],
  // Owner, Dec 24 (A2): "male" for mail, "chopping" for shopping, "men
  // cha" for mincha, "the man him" for zmanim.
  [/\b(?:e[ -]?male|e[ -]?males)\b/gi, 'email'],
  [/^(?:(?:check|read|hear|get|open)(?: my)?|my|any|new|any new|do i have(?: any)?(?: new)?) males?$/gi, (m) => m.replace(/males?$/i, 'mail')],
  [/^males?$/gi, 'mail'],
  [/\b(?:male|males) (?:from|today|box|please)\b/gi, (m) => m.replace(/^males?/i, 'mail')],
  [/\b(?:chopping|shoping|shopping's|chopin|choppin|shop in) (list|lists)\b/gi, 'shopping $1'],
  [/\b(?:men cha|men ha|men chah|men kah|mench a|mensch a)\b/gi, 'mincha'],
  [/\b(?:the man him|the man in|the mon him|z man him|zman him|the mon eem|the man eem|the man im|zman im|z man im|semanim|ze manim)\b/gi, 'zmanim'],
  [/\bmy packets\b/gi, 'my packages'],
  [/\bpack ages\b/gi, 'packages'],
  [/\bpack age\b/gi, 'package'],
];
// "school" for "shul": only where a shul is what is being asked for.
function fixHeard(text, { shulContext = false } = {}) {
  let t = String(text || '');
  for (const [re, w] of FIXES) t = t.replace(re, w);
  if (shulContext) t = t.replace(/\bschools?\b/gi, 'shul')
    // "Klausenburg" as the phone hears it (owner's calls, Dec 28-29).
    .replace(/\b(?:pl[ae]a?[sz][ae]n[td]?|plau?s[ae]n|p[lo]?oi?[sz][oe]n|cl[ae]i?y?s[ae]n|kl[ao]i?y?z[ae]n|kl?[ao]u?[iy]?[sz][ae]?m?n?|cl[ao]u?[iy]?[sz][ae]?m?n?|close and|clause?s?) ?b[eu]rg[h]?\b/gi, 'klausenburg');
  return t.replace(/\s+/g, ' ').trim();
}

// A word as it sounds: spellings that sound the same become the same.
function sound(w) {
  return String(w || '').toLowerCase().replace(/[^a-z]/g, '')
    .replace(/sch/g, 'sh').replace(/ph/g, 'f').replace(/(tz|ts|z)/g, 's')
    .replace(/ck|q/g, 'k').replace(/c(?=[aou]|$)/g, 'k').replace(/kh|ch/g, 'h').replace(/w/g, 'v')
    .replace(/(ee|ea|ie)/g, 'i').replace(/y/g, 'i').replace(/(oo|ou)/g, 'u')
    .replace(/(.)\1+/g, '$1').replace(/h$/, '');
}
// Do two words sound alike? Same sound, or one sound off in a longer word.
function soundsLike(a, b) {
  const x = sound(a); const y = sound(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const short = Math.min(x.length, y.length);
  if (short < 3) return false;
  return distance(x, y) <= (short >= 7 ? 2 : 1);
}

// Each section's own words. In that section only, a word the phone often
// mishears becomes the word that belongs there. [what was heard, meant].
// The first time, the section's word is used. If the caller says the same
// thing again, they are asked which one they meant.
const SECTION_WORDS = {
  minyan: [
    [/\bschools?\b/gi, 'shul'], [/\b(shool|shule|schul|schule)\b/gi, 'shul'],
    [/\b(minions?|mignons?|minyon)\b/gi, 'minyan'], [/\b(mink a|minka|minha|mana|manna|mancha|mencha|menka|min ha|mean ha)\b/gi, 'mincha'],
    [/\b(my reeve|ma reeve|mariv|marriv)\b/gi, 'maariv'], [/\b(shah harris|shacharit|shachris)\b/gi, 'shacharis'],
    [/\b(base|bays|beit|beth) (medrash|midrash)\b/gi, 'beis medrash'], [/\b(habad|cha bad)\b/gi, 'Chabad'],
    [/\b(collel|kolel)\b/gi, 'kollel'],
  ],
  flights: [
    [/\bnew work\b/gi, 'Newark'], [/\b(j f k|jay eff kay|jay f k)\b/gi, 'JFK'],
    [/\b(la guard ya|la gordia|la guardia)\b/gi, 'LaGuardia'], [/\b(tell of eve|tel of eve|tel avi|tel a weave|tel a viv|tell a viv)\b/gi, 'Tel Aviv'],
    [/\b(ben gorion|ben gurian)\b/gi, 'Ben Gurion'], [/\b(oh hair|o hair)\b/gi, "O'Hare"],
  ],
  places: [
    [/\b(say for him|sfarim|sforim)\b/gi, 'seforim'], [/\b(shy tell|shay tell|shaytel|sheitl)\b/gi, 'sheitel'],
    [/\b(mick va|mikva|mick vah)\b/gi, 'mikvah'], [/\b(cosher|kosha)\b/gi, 'kosher'],
    [/\b(ge mach|gamach|g mock|gemock)\b/gi, 'gemach'], [/\b(judy ca|judaic a)\b/gi, 'Judaica'],
    [/\b(habad|cha bad)\b/gi, 'Chabad'], [/\b(shool|shule|schul)\b/gi, 'shul'],
  ],
};
function sectionOf(state) {
  const st = String(state || '');
  if (/^mn(say|city|nc)$/.test(st)) return 'minyan';
  if (/^fl(from|to)$/.test(st)) return 'flights';
  if (/^(pfsay|dir)$/.test(st)) return 'places';
  return '';
}
// { text: with the section's words, pairs: [[heard, meant], ...] }
function sectionFix(section, text) {
  let t = String(text || '');
  const pairs = [];
  for (const [re, w] of SECTION_WORDS[section] || []) {
    t = t.replace(re, (m) => { if (m.toLowerCase() !== w.toLowerCase()) pairs.push([m, w]); return w; });
  }
  return { text: t.replace(/\s+/g, ' ').trim(), pairs };
}
// The same words again (as they sound)?
function sameSaid(a, b) {
  const x = String(a || '').toLowerCase().split(/\s+/).filter(Boolean);
  const y = String(b || '').toLowerCase().split(/\s+/).filter(Boolean);
  return x.length > 0 && x.length === y.length && x.every((w, i) => soundsLike(w, y[i]) || w === y[i]);
}

// A spelled word ("S N A P F I S H", "ess en a pee fish") said letter by
// letter: the letters are joined into one word (owner, Dec 23: spelling
// was not understood). Runs of 4 or more letters only, so "U P S" and
// "P S E and G" stay as they are said.
const LETTER_NAMES = { ay: 'a', aye: 'a', bee: 'b', be: 'b', see: 'c', sea: 'c', cee: 'c', dee: 'd', ee: 'e', eff: 'f', ef: 'f', gee: 'g', aitch: 'h', eye: 'i', jay: 'j', kay: 'k', el: 'l', ell: 'l', em: 'm', en: 'n', oh: 'o', pee: 'p', pea: 'p', cue: 'q', queue: 'q', are: 'r', ar: 'r', ess: 's', es: 's', tee: 't', tea: 't', you: 'u', vee: 'v', ex: 'x', why: 'y', zee: 'z', zed: 'z' };
function joinSpelled(text) {
  const raw = String(text || '').replace(/double (u|you)\b/gi, 'w').split(/[\s.,;:!?-]+/).filter(Boolean);
  const letterOf = (w) => (/^[a-z]$/i.test(w) ? w.toLowerCase() : null);
  // Letter names count only when most of the words are letters already.
  const plain = raw.filter((w) => letterOf(w)).length;
  const useNames = plain >= 2 && (plain + raw.filter((w) => LETTER_NAMES[w.toLowerCase()]).length) >= raw.length * 0.6;
  const toks = raw.map((w) => letterOf(w) || (useNames && LETTER_NAMES[w.toLowerCase()]) || null);
  const out = [];
  let joined = false;
  for (let i = 0; i < raw.length;) {
    if (toks[i]) {
      let j = i; while (j < raw.length && toks[j]) j++;
      if (j - i >= 4) { joined = true; out.push(toks.slice(i, j).join('')); i = j; continue; }
      // A short run of letters joined to the word after it ("a p fish").
      if (j - i >= 2 && j < raw.length && /^[a-z]{2,}$/i.test(raw[j]) && (j - i) + raw[j].length >= 5 && !/^(and|or|the|in|on|at|of)$/i.test(raw[j])) { joined = true; out.push(toks.slice(i, j).join('') + raw[j].toLowerCase()); i = j + 1; continue; }
      for (let k = i; k < j; k++) out.push(raw[k]); i = j; continue;
    }
    out.push(raw[i]); i++;
  }
  return joined ? out.join(' ') : String(text || '');
}

// A name said in pieces or a little off ("shop rite", "jayne") matched to
// one the caller saved or a store chain (tester 2c). Compares the name with
// its spaces taken out, then by sound. Returns the matching entry, or null.
const compact = (t) => String(t || '').toLowerCase().replace(/&/g, 'and').replace(/'s\b/g, 's').replace(/[^a-z0-9]/g, '');
function matchName(said, names, get = (x) => x) {
  const w = compact(String(said).replace(/^(?:the|my|to)\s+/i, ''));
  if (w.length < 3) return null;
  const rows = names.map((x) => ({ x, c: compact(get(x)) })).filter((r) => r.c.length >= 3);
  return (rows.find((r) => r.c === w) || rows.find((r) => soundsLike(r.c, w)) || {}).x || null;
}
// Store chains, as they are spelled (so "shop rite" searches "ShopRite").
const CHAINS = ['ShopRite', 'Walmart', 'Target', 'Costco', "BJ's", 'Home Depot', "Lowe's", 'Staples', 'CVS', 'Walgreens', 'Rite Aid', 'Stop & Shop', 'Best Buy', 'Bed Bath & Beyond', 'Gourmet Glatt', 'Seasons', 'Evergreen', 'Aldi', 'Kohl\'s', 'Macy\'s', 'Marshalls', 'TJ Maxx', 'Burlington', 'Dollar Tree', 'Five Below', 'PetSmart', 'Petco', 'Wegmans', 'Acme', 'Trader Joe\'s', 'Whole Foods', 'Kosher Experience', 'NewYorkFirst'];
function chainName(said) {
  const t = String(said || '').trim();
  const words = t.split(/\s+/);
  // The whole phrase, or its first 1 to 3 words ("shop rite in lakewood").
  for (let n = Math.min(3, words.length); n >= 1; n--) {
    const hit = CHAINS.find((c) => compact(c) === compact(words.slice(0, n).join(' ')));
    if (hit) return [hit, ...words.slice(n)].join(' ');
  }
  return t;
}


// Everyday filler at the start and end of a request (tester T1, T24, T25):
// "um goodbye", "okay so call Jayne", "hey Dialjet Spanish", "call an AI
// real quick", "please help thanks". Taken off before anything is matched,
// so the block list, goodbye and operator work with any filler around them.
// A word alone ("yes", "now") stays.
const LEAD = /^(?:(?:um+|uh+|uhm+|er+|erm+|hmm+|mm+|ah+|oh|so|well|okay|ok|yeah|yea|hey|hi|hello there|dial ?jet|please|excuse me|listen|look|now|actually|wait a (?:second|sec|minute|moment)|wait listen|hold on|one (?:second|sec|moment)|wait|also|and|alright|all right|one more thing|real quick|quick question|if you can|if you could|(?:can|could|would|will) you(?: please)? tell me|i (?:wanna|want to|would like to|d like to|need to) know|i (?:wanna|want to|would like to|d like to)|i wanna|let me|let s|lets)[\s,.!?]+)+/i;
const TAIL = /(?:[\s,.!?]+(?:please|thanks|thank you|thanks a lot|thank you very much|thanks so much|for me|real quick|quickly|if you can|if you could|right now|now|ok|okay|haha|lol|i guess|already|dial ?jet))+[\s.!?]*$/i;
function stripFillers(text) {
  let t = String(text || '').trim();
  if (!t) return t;
  for (let i = 0; i < 3; i++) {
    const a = t.replace(LEAD, '');
    const b = a.replace(TAIL, '').trim();
    if (!b || b === t) break;
    t = b;
  }
  return t;
}

module.exports = { stripFillers, matchName, chainName, compact, joinSpelled, fixHeard, sound, soundsLike, sectionOf, sectionFix, sameSaid, SECTION_WORDS };
