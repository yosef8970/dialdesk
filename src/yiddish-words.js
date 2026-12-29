'use strict';
// Yiddish said in any accent (Chasidish "vus iz der veter haant", Litvish
// "vos iz der veter haynt", older Litvish "keyfn", and Yiddish in Hebrew
// letters), turned word by word into the English the rules understand.
// Used only when a sentence clearly is Yiddish (owner, Dec 28, file 4).

// Hebrew letters to the sounds the word list below uses.
const HEB = [
  [/וו/g, 'v'], [/וי/g, 'oy'], [/יי/g, 'ey'], [/ײַ|ייַ/g, 'ay'], [/ײ/g, 'ey'], [/װ/g, 'v'], [/ױ/g, 'oy'],
  [/אַ/g, 'a'], [/אָ/g, 'o'], [/פּ/g, 'p'], [/פֿ/g, 'f'], [/כּ/g, 'k'], [/תּ/g, 't'], [/שׂ/g, 's'],
  [/זש/g, 'zh'], [/טש/g, 'ch'], [/דזש/g, 'j'], [/צ|ץ/g, 'ts'], [/ש/g, 'sh'], [/ח|כ|ך/g, 'ch'],
  [/א(?=[יוע])/g, ''], [/א/g, 'a'], [/ב/g, 'b'], [/ג/g, 'g'], [/ד/g, 'd'], [/ה/g, 'h'], [/ו/g, 'u'], [/ז/g, 'z'], [/ט/g, 't'],
  [/י/g, 'i'], [/ל/g, 'l'], [/מ|ם/g, 'm'], [/נ|ן/g, 'n'], [/ס/g, 's'], [/ע/g, 'e'], [/פ|ף/g, 'f'],
  [/ק/g, 'k'], [/ר/g, 'r'], [/ת/g, 's'], [/[\u0591-\u05C7]/g, ''],
];
// Words written the Hebrew way in Yiddish, by their letters.
const HEB_WORDS = {
  'שבת': 'shabbos', 'מנחה': 'mincha', 'מעריב': 'maariv', 'שחרית': 'shacharis', 'ערב': 'erev', 'מוצאי': 'motzei',
  'שיעור': 'shiur', 'חתונה': 'chasene', 'גמ"ח': 'gemach', 'גמח': 'gemach', 'שקיעה': 'shkia', 'עלות': 'alos',
  'יום': 'yom', 'טוב': 'tov', 'ספרים': 'sforim', 'חלה': 'challah', 'חלות': 'challos', 'טלית': 'talis',
  'פסח': 'pesach', 'סוכות': 'sukkos', 'שבועות': 'shavuos', 'חנוכה': 'chanuka', 'פורים': 'purim', 'ראש': 'rosh',
  'חודש': 'chodesh', 'השנה': 'hashana', 'כיפור': 'kippur', 'זמן': 'zman', 'קריאת': 'krias', 'שמע': 'shma',
  'תפילה': 'tefila', 'פלג': 'plag', 'המנחה': 'haminche', 'צאת': 'tzeis', 'הכוכבים': 'hakochavim', 'רב': 'rav',
  'ירושלים': 'yerushalayim', 'צפת': 'tsfas', 'בית': 'beis', 'שמש': 'shemesh', 'בני': 'bnei', 'ברק': 'brak',
  'וואו': 'vu', 'וווּ': 'vu', 'ווען': 'ven', 'וויפיל': 'vifl', 'וויפל': 'vifl', 'וואס': 'vos', 'ווער': 'ver', 'וועלכע': 'velche', 'איז': 'iz', 'דא': 'do',
  'מיר': 'mir', 'מיך': 'mich', 'מיין': 'mayn', 'איך': 'ich', 'אין': 'in', 'פון': 'fun', 'צו': 'tsu', 'נאך': 'noch', 'פאר': 'far', 'מיט': 'mit', 'און': 'un',
  'אויף': 'oyf', 'אז': 'az', 'א': 'a', 'אן': 'an', 'די': 'di', 'דער': 'der', 'דאס': 'dos', 'עס': 'es', 'מען': 'men', 'קען': 'ken', 'קענסטו': 'kenst',
  'קויפן': 'koyfn', 'קויף': 'koyf', 'באשטעל': 'bashtel', 'רופן': 'rufn', 'רוף': 'ruf', 'שיק': 'shik', 'דערמאן': 'dermon', 'ליסטע': 'list', 'לייג': 'leyg',
  'פארלוירן': 'farloyrn', 'דארף': 'darf', 'וויל': 'vil', 'היינט': 'haynt', 'מארגן': 'morgn', 'איבערמארגן': 'ibermorgn', 'ביינאכט': 'baynacht',
  'זונטאג': 'zuntog', 'מאנטאג': 'montog', 'דינסטאג': 'dinstog', 'מיטוואך': 'mitvoch', 'דאנערשטאג': 'donershtog', 'פרייטאג': 'fraytog',
  'אזייגער': 'azeyger', 'האלב': 'halb', 'פערטל': 'fertl', 'איינס': 'eyns', 'צוויי': 'tsvey', 'דריי': 'dray', 'פיר': 'fir', 'פינף': 'finf', 'זעקס': 'zeks',
  'זיבן': 'zibn', 'אכט': 'acht', 'ניין': 'nayn', 'צען': 'tsen', 'עלף': 'elf', 'צוועלף': 'tsvelf', 'זוך': 'zuch', 'זוכט': 'zucht', 'באקומט': 'bakumt',
  'ביטע': 'bite', 'מנין': 'minyan', 'וועטער': 'veter', 'געשעפט': 'gesheft', 'אימעיל': 'imayl', 'מעסעדזש': 'mesedzh', 'נומער': 'numer', 'טעלעפאן': 'telefon',
  'דאקטער': 'doktor', 'דאקטאר': 'doktor', 'אפוינטמענט': 'apoyntment', 'חתונה': 'chasene', 'קאר': 'kar', 'סערוויס': 'servis', 'באס': 'bos', 'גייט': 'geyt',
  'פארט': 'fort', 'עפנט': 'efnt', 'אפן': 'ofn', 'קאלט': 'kalt', 'רעגן': 'regn', 'שניי': 'shney', 'טרעפיק': 'traffic', 'קינדער': 'kinder', 'פארן': 'forn',
  'ווי': 'vi', 'וואוינט': 'voynt', 'זאג': 'zog', 'וועק': 'vek', 'אויף.': 'oyf', 'שרייב': 'shrayb', 'לאז': 'loz', 'איבער': 'iber', 'ביליגע': 'bilige',
  'דירה': 'dirah', 'ארבעט': 'arbet', 'שטעלע': 'shtele', 'ראווין': 'rav', 'רבי': 'rebbe', 'געמ"ח': 'gemach', 'בארגן': 'borgn', 'לייען': 'leyen',
  'ניו': 'new', 'יארק': 'york', 'לייקוואוד': 'lakewood', 'מאנסי': 'monsey', 'וויליאמסבורג': 'williamsburg', 'בארא': 'boro', 'פארק': 'park',
  'פלעטבוש': 'flatbush', 'קראון': 'crown', 'הייטס': 'heights', 'מאנרא': 'monroe', 'פאסעיק': 'passaic', 'לאנדאן': 'london', 'דעטרויט': 'detroit',
  'מאנטריאל': 'montreal', 'טאראנטא': 'toronto', 'שיקאגא': 'chicago', 'באלטימאר': 'baltimore', 'קליוולאנד': 'cleveland', 'דזשעקסאן': 'jackson',
  'סטריט': 'street', 'עוועניו': 'avenue', 'טאמס': 'toms', 'ריווער': 'river', 'סטעטן': 'staten', 'איילאנד': 'island', 'קווינס': 'queens',
  'קרית': 'kiryas', 'יואל': 'yoel', 'מירון': 'miron', 'אשדוד': 'ashdod', 'חרוסת': 'charoses', 'מצות': 'matzos',
};
function heb(t) {
  if (!/[\u05D0-\u05EA]/.test(t)) return t;
  return t.split(/(\s+)/).map((w) => {
    const bare = w.replace(/[?,.!"״׳]/g, '');
    if (HEB_WORDS[bare]) return HEB_WORDS[bare];
    let o = w; for (const [re, to] of HEB) o = o.replace(re, to);
    return o;
  }).join('');
}

// Every spelling of a word, to one English word. Longest phrases first.
const PHRASES = [
  [/\bvi (?:azoy|azoi|asoy) (?:kum|kim|kumt|fur|for) (?:ich|men) (?:tsu|tsi|keyn|kein)\b/g, 'how can i get to'], [/\bvi (?:shpet|shpeyt|shpat)\b/g, 'what time'],
  [/\b(?:lein|leyn|lain) mir (?:di|mayne|maane) (?:imaylen|imayls|emails|imeylen)\b/g, 'read my emails'], [/\b(?:hob|hub) ich\b/g, 'is there'],
  [/\bich (?:zuch|zich|zuech)\b/g, 'i am looking for'], [/\b(?:leyg|layg|leig) arayn\b/g, 'add'], [/\bvu iz (?:du|do|doo) (?:a|an)\b/g, 'where is there a'],
  [/\bvu ken men\b/g, 'where can i'], [/\b(?:di|der) (?:tsayt|tsait|tseit) fun\b/g, 'the time of'],
  [/\b(?:rif|ruf|rof) (?:tsirik|tsurik|tsirick)\b/g, 'call back'], [/\bfarbind mich mit\b/g, 'call'], [/\bfarbind mich\b/g, 'call'],
  [/\bvek mich (?:oyf|uf|af)\b/g, 'wake me up'], [/\b(?:dermon|dermun|dermayn) mich\b/g, 'remind me'],
  [/\b(?:shrayb|shraab|shreib) (?:oyf|uf|af)\b/g, 'write down'], [/\b(?:nem|nemt) (?:arop|arup) fun der list\b/g, 'remove from my list'],
  [/\b(?:vos|vus) iz der veter\b/g, 'what is the weather'], [/\bvet (?:zayn|zaan|zan) kalt\b/g, 'weather cold'], [/\bvet (?:regenen|regnen)\b/g, 'weather rain'],
  [/\bvet (?:shnayen|shneyen)\b/g, 'weather snow'], [/\bvifl (?:shnay|shney|regn) vet faln\b/g, 'weather snow'], [/\b(?:darf|darft) men a mantl\b/g, 'weather coat'],
  [/\bbiz ven\b/g, 'until when'], [/\b(?:ven|van) (?:davnt|davent) men\b/g, 'when is'], [/\b(?:vu|vi) (?:davnt|davent) men\b/g, 'where is a minyan for'],
  [/\b(?:iz|is) (?:shoyn|shoin|shayn) (?:geveyn|geven|gevezn|givein)\b/g, 'did already pass'],
  [/\b(?:erev|ehrev) (?:shabbes|shabes|shabbos|shabos)\b/g, 'erev shabbos'], [/\b(?:moytse|motsei|meytsei|motse|moytsei) (?:shabbes|shabes|shabbos|shabos)\b/g, 'motzei shabbos'],
  [/\bdi voch\b/g, 'this week'], [/\bdi vuch\b/g, 'this week'], [/\b(?:nekste|kumendike) (?:voch|vuch)\b/g, 'next week'],
  [/\b(?:in der fri|inderfri)\b/g, 'in the morning'], [/\b(?:telefon|telefoun) (?:numer|nimer)\b/g, 'phone number'],
  [/\b(?:kar|car) (?:servis|service)\b/g, 'car service'], [/\bkroun heits\b/g, 'crown heights'], [/\bbor[eo] park\b/g, 'boro park'],
  [/\b(?:ken|kenst) (?:ich|du|men)\b/g, 'can i'], [/\b(?:ich|ikh) (?:vil|vel)\b/g, 'i want to'], [/\b(?:ich|ikh) darf\b/g, 'i need'],
  [/\b(?:velche|velkhe|vos far a) (?:gesheft|gesheftn)\b/g, 'which store'], [/\b(?:vu|vi) ken (?:ich|men)\b/g, 'where can i'],
  [/\bver voynt\b/g, 'where does'], [/\bvu voynt\b/g, 'where does'], [/\b(?:iz|is) (?:ofn|offen|uffen|efn)\b/g, 'is open'],
];
const NUM = { eyns: 1, ayns: 1, eyn: 1, tsvey: 2, tsvay: 2, tsvei: 2, dray: 3, draa: 3, drei: 3, fir: 4, finf: 5, finef: 5, zeks: 6, zibn: 7, zibm: 7, acht: 8, nayn: 9, naan: 9, nan: 9, tsen: 10, tson: 10, elf: 11, elef: 11, tsvelf: 12, tsvilf: 12 };
const NUMW = Object.keys(NUM).join('|');
const WORDS = {
  pekl: 'package', peklach: 'packages', imaylen: 'emails', davenen: 'daven', davnen: 'daven', tsayt: 'time', kum: 'get', arayn: '',
  // question words
  vu: 'where', ven: 'when', van: 'when', vifl: 'how much', vos: 'what', vus: 'what', ver: 'who', velche: 'which', velkhe: 'which', farvos: 'why',
  // verbs
  koyfn: 'buy', keyfn: 'buy', kayfn: 'buy', kafn: 'buy', koyf: 'buy', keyf: 'buy', bashtel: 'order', bashtelt: 'order', bashtelen: 'order',
  rif: 'call', ruf: 'call', rof: 'call', rifn: 'call', rufn: 'call', shik: 'send', shikn: 'send', gefinen: 'find', gefin: 'find',
  borgn: 'borrow', leyen: 'borrow', darf: 'need', darft: 'need', vil: 'want', voynt: 'lives', geyt: 'goes', fort: 'goes', furt: 'goes', efnt: 'opens',
  zog: 'tell', zug: 'tell', brengen: 'bring', breng: 'bring', mach: 'make', loz: 'let', kum: 'come', kim: 'come', dermon: 'remind', dermun: 'remind',
  farloyrn: 'lost', farloren: 'lost', farlorn: 'lost', leyg: 'add', layg: 'add', zuch: 'looking for', zich: 'looking for', zucht: 'looking for',
  bakumt: 'get', bakimt: 'get', bite: '', her: '', oys: '', liste: 'list', forn: 'go', furn: 'go', bilige: 'cheap', traffic: 'traffic',
  // time
  haynt: 'today', haant: 'today', heint: 'today', hant: 'today', morgn: 'tomorrow', morgen: 'tomorrow', ibermorgn: 'the day after tomorrow',
  baynacht: 'tonight', banacht: 'tonight', bynacht: 'tonight', nechtn: 'yesterday',
  zuntog: 'sunday', zintig: 'sunday', zuntig: 'sunday', zintog: 'sunday', montog: 'monday', montig: 'monday', mantig: 'monday', muntig: 'monday',
  dinstog: 'tuesday', dinstig: 'tuesday', mitvoch: 'wednesday', mitvuch: 'wednesday', donershtog: 'thursday', donershtig: 'thursday', dunershtig: 'thursday',
  fraytog: 'friday', fraatig: 'friday', fraytig: 'friday', fratig: 'friday', shabbes: 'shabbos', shabes: 'shabbos', shabos: 'shabbos',
  // prayers and learning
  minche: 'mincha', minkhe: 'mincha', mairev: 'maariv', mayriv: 'maariv', mairiv: 'maariv', maariv: 'maariv', shachris: 'shacharis', shakhris: 'shacharis',
  shil: 'shul', shul: 'shul', shier: 'shiur', shiur: 'shiur', minyen: 'minyan', minyonim: 'minyanim',
  // things
  imayl: 'email', imeyl: 'email', meyl: 'email', mesedzh: 'message', mesedj: 'message', numer: 'number', nimer: 'number', gesheft: 'store', gesheftn: 'stores',
  doktor: 'doctor', dokter: 'doctor', apoyntment: 'appointment', apointment: 'appointment', chasene: 'wedding', chasuneh: 'wedding', khasene: 'wedding',
  bos: 'bus', kar: 'car service', veter: 'weather', regn: 'rain', shnay: 'snow', shney: 'snow', kalt: 'cold', heys: 'hot', hays: 'hot',
  list: 'list', gelt: 'money', kinder: 'children', dirah: 'apartment', dire: 'apartment', arbet: 'job', arbeyt: 'job', shtele: 'job',
  // small words
  fun: 'from', fin: 'from', tsu: 'to', tsi: 'to', nebn: 'near', neibn: 'near', lebn: 'near', ofn: 'on the', oyf: 'on', af: 'on', mit: 'with',
  mir: 'me', mich: 'me', ich: 'i', ikh: 'i', mayn: 'my', maan: 'my', mein: 'my', meyn: 'my', der: 'the', dos: 'the', iz: 'is', un: 'and',
  azeyger: "o'clock", azayger: "o'clock", azeiger: "o'clock", do: 'here', keyn: 'to', kayn: 'to', ken: 'to',
  // places
  villiamsburg: 'williamsburg', vilyamsburg: 'williamsburg', fletbush: 'flatbush', monro: 'monroe', passeik: 'passaic', paseik: 'passaic',
  blumingburg: 'bloomingburg', rokavey: 'far rockaway', skver: 'new square', kvins: 'queens', filadelfie: 'philadelphia', baltimor: 'baltimore',
  montrial: 'montreal', clivland: 'cleveland', klivland: 'cleveland', lundn: 'london', tsirich: 'zurich', vin: 'vienna', antverpn: 'antwerp',
  maiami: 'miami', bostn: 'boston', shikago: 'chicago', shikage: 'chicago', tsfas: 'tzfas', yerushulayim: 'yerushalayim', evenyu: 'avenue',
  strit: 'street', roud: 'road', parkvey: 'parkway', matses: 'matzos',
};
// Strong signs a sentence is Yiddish (short English words left out).
const STRONG = new Set(['vu', 'ven', 'vifl', 'vos', 'vus', 'velche', 'koyfn', 'keyfn', 'kayfn', 'bashtel', 'rif', 'ruf', 'rifn', 'rufn', 'shik', 'gefinen',
  'borgn', 'darf', 'vil', 'voynt', 'haynt', 'haant', 'heint', 'morgn', 'ibermorgn', 'baynacht', 'banacht', 'zuntog', 'zintig', 'montog', 'montig', 'dinstog',
  'dinstig', 'mitvoch', 'donershtog', 'donershtig', 'fraytog', 'fraatig', 'shabbes', 'minche', 'mairev', 'shachris', 'shil', 'imayl', 'mesedzh', 'numer',
  'nimer', 'gesheft', 'apoyntment', 'chasene', 'veter', 'fun', 'fin', 'tsu', 'tsi', 'mir', 'mich', 'ich', 'mayn', 'maan', 'azeyger', 'azayger', 'oyf',
  'dermon', 'dermun', 'iz', 'nebn', 'neibn', 'tsirik', 'tsurik', 'farbind', 'vek', 'shrayb', 'shraab', 'fertl', 'halb', 'noch', 'nuch', 'kenst', 'velche', 'zaan', 'zayn', 'vet', 'regenen', 'regnen', 'shnay', 'davnt', 'davent', 'koyf', 'keyfn', 'keyf', 'voch', 'vuch', 'haynt', 'farloyrn', 'layg', 'leyg', 'zuch', 'zich', 'bakimt', 'bakumt']);

function looksYiddish(t) {
  const s = String(t || '');
  if (/[\u05D0-\u05EA]{2}/.test(s)) return true;
  const w = s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean);
  let n = 0; for (const x of w) if (STRONG.has(x)) n++;
  if (/^(?:rif|ruf|rof) (?!me\b|him\b|her\b|them\b)|\bfarbind mich\b|\b(?:lein|leyn) mir\b|\b(?:leyg|layg) arayn\b|\bvi (?:shpet|azoy)\b|\bvu (?:iz|ken|is)\b|\bven iz\b|\bvos iz\b|\bvus iz\b|\bich (?:zuch|darf|vil)\b|\bhob ich\b/.test(w.join(' '))) return true;
  return n >= 2 && n / w.length >= 0.25;
}

// "a fertl noch finf" 5:15, "halb zeks" 5:30, "a fertl tsu acht" 7:45, "finf azeyger" 5:00.
function times(t) {
  const N = (w) => NUM[w];
  return t
    .replace(new RegExp(`\\ba fertl (?:noch|nuch|nach) (${NUMW})\\b`, 'g'), (m, a) => `${N(a)}:15`)
    .replace(new RegExp(`\\ba fertl (?:tsu|tsi) (${NUMW})\\b`, 'g'), (m, a) => `${(N(a) + 10) % 12 + 1}:45`)
    .replace(new RegExp(`\\bhalb (${NUMW})\\b`, 'g'), (m, a) => `${(N(a) + 10) % 12 + 1}:30`)
    .replace(new RegExp(`\\b(${NUMW}) (?:azeyger|azayger|azeiger)\\b`, 'g'), (m, a) => `${N(a)} o'clock`)
    .replace(new RegExp(`\\b(?:tsu|tsi|um) (${NUMW})\\b`, 'g'), (m, a) => `at ${N(a)}`);
}

function translate(text) {
  let t = heb(String(text || '')).toLowerCase().replace(/[’]/g, "'").replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim();
  t = times(t);
  for (const [re, to] of PHRASES) t = t.replace(re, to);
  t = t.split(' ').map((w) => (Object.prototype.hasOwnProperty.call(WORDS, w) ? WORDS[w] : w)).join(' ');
  return t.replace(/\b(\w+) \1\b/g, '$1').replace(/\s+/g, ' ').trim();
}

module.exports = { translate, looksYiddish, heb };
