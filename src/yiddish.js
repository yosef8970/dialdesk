'use strict';
// Yiddish said on the phone and written in English letters ("vu iz a minyen
// far minche in boro park", "vek mich oyf zintig halb draa"), turned into
// plain English words so it reaches the same answers as English. Word by
// word, with times ("halb draa" is 2:30, "a fertl tsi acht" is 7:45), days,
// and town names. A small hand-written list for phone questions: not a
// dictionary, and never used for halacha (those go to a rav).
// Only used when the sentence clearly is Yiddish (see isYiddish).

const NUM = { eyns: 1, ayns: 1, eyn: 1, tsvey: 2, tsvay: 2, tsvei: 2, dray: 3, draa: 3, drei: 3, fir: 4, finf: 5, finef: 5, fimf: 5, zeks: 6, zeksn: 6, zibn: 7, zibm: 7, acht: 8, akht: 8, nayn: 9, naan: 9, nein: 9, tsen: 10, tson: 10, tsehn: 10, elf: 11, elef: 11, tsvelf: 12, tsvelef: 12 };

// Whole phrases first (longest first).
const PHRASES = [
  ['vek mich oyf', 'wake me up'], ['vek mich uf', 'wake me up'], ['vek mich oyf', 'wake me up'],
  ['dermon mich', 'remind me'], ['dermun mich', 'remind me'], ['dermont mich', 'remind me'], ['dermon mir', 'remind me'], ['dermun mir', 'remind me'],
  ['vi lang nemt es', 'how long does it take'], ['vi lang nemt', 'how long does it take'], ['ver hot gefunen', 'did anyone find'], ['hot ver gefunen', 'did anyone find'], ['hot ver gefinen', 'did anyone find'],
  ['ich zuch', 'i am looking for'], ['ich zich', 'i am looking for'], ['ken du mir gefinen', 'find me'], ['kenst mir gefinen', 'find me'], ['kenst du mir gefinen', 'find me'],
  ['ich vil redn mit', 'call'], ['vil redn mit', 'call'], ['darf borgn', 'need to borrow'], ['vil borgn', 'need to borrow'], ['ich hob farloyrn', 'i lost'], ['ich hob farleyrn', 'i lost'],
  ['vos iz di nimer fun', 'what is the number of'], ['vos iz di numer fun', 'what is the number of'], ['vos iz di prayz fun', 'how much is'], ['vos iz di praaz fun', 'how much is'], ['vos kost', 'how much is'],
  ['darf men', 'do i need'], ['darf ich', 'do i need'], ['iz shoyn geven', 'did it pass'], ['iz shoyn', 'did it pass'],
  ['ich vil keyfn', 'i want to buy'], ['ich vil koyfn', 'i want to buy'], ['ich darf koyfn', 'i want to buy'], ['ich darf keyfn', 'i want to buy'],
  ['ver fort', 'who is driving'], ['ver furt', 'who is driving'], ['iz du a bos', 'is there a bus'], ['iz do a bos', 'is there a bus'],
  ['shrayb oyf', 'write down'], ['shraab oyf', 'write down'], ['shrayb uf', 'write down'],
  ['loz iber a mesedzh far', 'leave a message for'], ['loz iber a mesedzh', 'leave a message'], ['loz iber', 'leave'],
  ['rif tsirik', 'call back'], ['ruf tsurik', 'call back'], ['ruf tsirik', 'call back'], ['rif tsurik', 'call back'],
  ['di nimer fin', 'the number of'], ['di nimer fun', 'the number of'], ['di numer fun', 'the number of'], ['di numer fin', 'the number of'],
  ['vi iz du', 'where is there'], ['vi iz do', 'where is there'], ['vu iz du', 'where is there'], ['vu iz do', 'where is there'], ['vi azoy kimt men kayn', 'how do i get to'], ['vi azoy kumt men keyn', 'how do i get to'], ['vi azoy kim ich', 'how do i get'],
  ['vi ken men koyfn', 'where can i buy'], ['vi ken men keyfn', 'where can i buy'], ['vu ken men koyfn', 'where can i buy'], ['vu ken men keyfn', 'where can i buy'], ['zay azoy git', ''], ['zayt azoy gut', ''],
  ['un oych', 'and also'], ['in oych', 'and also'], ['un oykh', 'and also'], ['ruf mich', 'call me'], ['rif mich', 'call me'],
  ['rif un', 'call'], ['ruf un', 'call'], ['rif on', 'call'],
  ['hob ich a imayl fun', 'do i have an email from'], ['hob ich an imayl fun', 'do i have an email from'], ['hob ich', 'do i have'], ['vos iz di tsayt fun', 'what time is'], ['di tsayt fun', 'the time of'],
  ['farbind mich mit', 'call'], ['farbind mich tsu', 'call'], ['gib mir', 'give me'], ['zog mir', 'tell me'],
  ['vifl azeyger', 'what time'], ['vifl azayger', 'what time'], ['vi shpet', 'what time'], ['ven davnt men', 'when is'], ['biz ven davnt men', 'until when is'], ['biz ven iz', 'until when is'], ['biz ven', 'until when'],
  ['vifl kost', 'how much is'], ['vifl kostet', 'how much is'], ['vos kost', 'how much is'],
  ['iz du', 'is there'], ['iz do', 'is there'], ['zenen du', 'are there'], ['zenen do', 'are there'], ['ver hot', 'who has'], ['ver farkoyft', 'who sells'], ['ver farkeyft', 'who sells'],
  ['vu voynt', 'where does live'], ['vu vayt', 'how far'], ['vi vaat', 'how far'], ['vu vaat', 'how far'], ['in mach', 'and make'], ['un mach', 'and make'], ['vi vayt', 'how far'], ['vi lang', 'how long'],
  ['licht tsindn', 'candle lighting'], ['licht tsinden', 'candle lighting'], ['licht bentshn', 'candle lighting'],
  ['sof zman krias shma', 'sof zman krias shema'], ['krias shma', 'krias shema'],
  ['nekste voch', 'next week'], ['di voch', 'this week'], ['dem voch', 'this week'], ['hayntike voch', 'this week'],
  ['motsei shabbos', 'saturday night'], ['moytse shabbos', 'saturday night'], ['meytsei shabbos', 'saturday night'], ['motsei shabes', 'saturday night'], ['moytse shabes', 'saturday night'],
  ['erev shabbos', 'friday'], ['erev shabes', 'friday'],
  ['kar servis', 'car service'], ['post ofis', 'post office'], ['muving kompani', 'moving company'], ['moving kompani', 'moving company'],
  ['kroun heits', 'crown heights'], ['kraun heits', 'crown heights'], ['far rokavey', 'far rockaway'], ['far rokaway', 'far rockaway'], ['koni ayland', 'coney island'], ['nyu yutrecht', 'new utrecht'],
  ['boro park', 'boro park'], ['staten ayland', 'staten island'], ['bnei brak', 'bnei brak'], ['beis shemesh', 'beit shemesh'], ['los andzheles', 'los angeles'],
].sort((a, b) => b[0].length - a[0].length);

const WORDS = {
  // question words and small words
  vu: 'where', vi: 'how', vos: 'what', vus: 'what', ven: 'when', ver: 'who', velche: 'which', velchn: 'which', vifl: 'how much', farvos: 'why',
  iz: 'is', zenen: 'are', zaynen: 'are', ich: 'i', du: 'you', mir: 'me', mich: 'me', mayn: 'my', maan: 'my', mayne: 'my', er: 'he', zi: 'she', men: 'one', es: 'it',
  di: 'the', der: 'the', dos: 'the', dem: 'the', a: 'a', an: 'an', un: 'and', in: 'in', fun: 'from', fin: 'from', far: 'for', tsu: 'to', tsi: 'to', keyn: 'to', kayn: 'to', kin: 'to', mit: 'with', oyf: 'on', uf: 'on',
  nuch: 'after', noch: 'after', nukh: 'after', biz: 'until', farn: 'before', nebn: 'next to', neibn: 'next to', bay: 'by', baym: 'by the', az: 'that', vegn: 'about', oder: 'or', nit: 'not', nisht: 'not', keyn_: 'no',
  // verbs
  darf: 'need', darfn: 'need', vil: 'want', viln: 'want', hob: 'have', hot: 'has', hut: 'has', ken: 'can', kenst: 'can you', vet: 'will', zol: 'should', gib: 'give', zog: 'tell', vetter: 'weather', veter_: '', parshe: 'parsha', parsha: 'parsha', pekl: 'package', peklach: 'packages', mein: 'my', de: 'the', geshikt: 'sent', batsoln: 'pay', batsolt: 'paid', antshildigt: '', antshuldigt: '', bite: '', her_: '', kimt: 'comes', klayder: 'clothing', kleyder: 'clothing', sfurim: 'seforim', drikeray: 'print shop', rabeini: 'rabbeinu', rabeynu: 'rabbeinu', peires: 'fruit', peyres: 'fruit', flaysh: 'meat', fleysh: 'meat', milch: 'milk', hindl: 'chicken', pempers: 'diapers', zug: 'tell', kim: 'am coming', bos: 'bus', baa: 'at', bay_: '', me_: '', rut: 'route', hyuz: 'hewes', vaat: 'far', redn: 'talk', soyfer: 'sofer', plomer: 'plumber', moler: 'painter', kinder: 'children', oygn: 'eye', hoyt: 'skin', zal: 'hall', mantl: 'coat', licht: 'candles', ayer: 'eggs', tseis: 'tzeis', hakoichuvim: 'hakochavim', alois: 'alos', ktane: 'ketana', kolel: 'kollel', keylel: 'kollel', zucht_: '', shirem: 'umbrella', regn_: '',
  ruf: 'call', rif: 'call', rufn: 'call', rifn: 'call', shik: 'send', shikn: 'send', bashtel: 'order', bashteln: 'order', koyf: 'buy', koyfn: 'buy', keyfn: 'buy', keyf: 'buy',
  borgn: 'borrow', gefinen: 'find', gefin: 'find', zuch: 'looking for', zucht: 'is looking for', zich: '', voynt: 'lives', mach: 'make', machn: 'make', macht: 'makes',
  kum: 'come', kumen: 'come', gey: 'go', gayn: 'go', geyn: 'go', forn: 'drive', furn: 'drive', fort: 'drives', furt: 'drives', efnt: 'opens', farmacht: 'closes', davnt: 'daven', davenen: 'daven', leyen: 'read', layen: 'read', her: 'hear', hern: 'hear',
  // things
  nimer: 'number', numer: 'number', nummer: 'number', telefon: 'phone', imayl: 'email', imeyl: 'email', mesedzh: 'message', briv: 'letter', liste: 'list', list: 'list',
  gesheft: 'store', gesheftn: 'stores', krom: 'store', ofn: 'open', ofen: 'open', farmachn: 'closed', doktor: 'doctor', dokter: 'doctor', apoyntment: 'appointment', kar: 'car', servis: 'service', taksi: 'taxi',
  prayz: 'price', praaz: 'price', prays: 'price', bilig: 'cheap', bilige: 'cheap', tayer: 'expensive', veter: 'weather', regn: 'rain', regenen: 'rain', shney: 'snow', kalt: 'cold', heys: 'hot', varem: 'warm',
  minyen: 'minyan', minyan: 'minyan', minche: 'mincha', mincha: 'mincha', mairev: 'maariv', mayriv: 'maariv', mayrev: 'maariv', maariv: 'maariv', shachris: 'shacharis', shachres: 'shacharis', shakhris: 'shacharis',
  shier: 'shiur', shiur: 'shiur', chasene: 'wedding', chasuna: 'wedding', kidesh: 'kiddush', bris: 'bris', shul: 'shul', shil: 'shul', beys: 'beis', medresh: 'medrash',
  farloyrn: 'lost', farleyrn: 'lost', gefunen: 'found', arbeter: 'worker', arbet: 'job', dire: 'apartment', voynung: 'apartment', gemach: 'gemach', gmach: 'gemach', avtobus: 'bus', bus: 'bus', trefik: 'traffic',
  strit: 'street', evenyu: 'avenue', avenyu: 'avenue', roud: 'road', parkvey: 'parkway', grosery: 'grocery', apteyk: 'pharmacy', farmasi: 'pharmacy', restorant: 'restaurant', koshere: 'kosher', hotel: 'hotel',
  vayt: 'far', noent: 'near', lang: 'long', nekste: 'next', ershte: 'first', letste: 'last', shpetste: 'latest', friste: 'earliest', friyer: 'earlier', shpeter: 'later', gitn: 'good', gite: 'good', tsurik: 'back', tsirik: 'back',
  // days and times
  haynt: 'today', haant: 'today', hant: 'today', morgn: 'tomorrow', morgen: 'tomorrow', ibermorgn: 'the day after tomorrow', nechtn: 'yesterday', baynacht: 'tonight', banacht: 'tonight', inderfri: 'in the morning', voch: 'week',
  zuntog: 'sunday', zintig: 'sunday', zuntik: 'sunday', montog: 'monday', montig: 'monday', mantig: 'monday', dinstog: 'tuesday', dinstig: 'tuesday', mitvoch: 'wednesday', mitvokh: 'wednesday',
  donershtog: 'thursday', donershtig: 'thursday', fraytog: 'friday', fraatig: 'friday', fraytik: 'friday', shabbes: 'shabbos', shabes: 'shabbos', shabbos: 'shabbos',
  // towns said the Yiddish way
  villiamsburg: 'williamsburg', vilyamsburg: 'williamsburg', fletbush: 'flatbush', flatbush: 'flatbush', passeik: 'passaic', paseik: 'passaic', monro: 'monroe', kvins: 'queens', tsirich: 'zurich', tsirikh: 'zurich',
  lundn: 'london', london: 'london', shikago: 'chicago', shikage: 'chicago', filadelfie: 'philadelphia', clivland: 'cleveland', klivland: 'cleveland', baltimor: 'baltimore', antverpn: 'antwerp', antverp: 'antwerp',
  blumingburg: 'bloomingburg', geytshed: 'gateshead', geitshed: 'gateshead', miron: 'meron', montrial: 'montreal', montreal: 'montreal', maiami: 'miami', bostn: 'boston', yerushulayim: 'jerusalem', yerushalayim: 'jerusalem', tsfas: 'safed', rokavey: 'rockaway', lakvud: 'lakewood',
};

const HOUR_WORD = '(eyns|ayns|eyn|tsvey|tsvay|tsvei|dray|draa|drei|fir|finf|finef|fimf|zeks|zeksn|zibn|zibm|acht|akht|nayn|naan|nein|tsen|tson|tsehn|elf|elef|tsvelf|tsvelef|\\d{1,2})';
const JOINED = new RegExp(`\\b(halb|fertl)${HOUR_WORD}\\b`, 'g');
const hour = (w) => (/^\d+$/.test(w) ? Number(w) : NUM[w]);
const prev = (h) => (h === 1 ? 12 : h - 1);

// Yiddish times to English: "halb draa" 2:30, "a fertl tsi acht" 7:45, "a fertl nuch naan" 9:15, "elf azeyger" 11:00.
function times(s) {
  s = s.replace(JOINED, '$1 $2');
  return s
    .replace(new RegExp(`\\b(?:a )?fertl (?:tsi|tsu|far) ${HOUR_WORD}\\b`, 'g'), (x, h) => `${prev(hour(h))}:45`)
    .replace(new RegExp(`\\b(?:a )?fertl (?:nuch|noch|nukh) ${HOUR_WORD}\\b`, 'g'), (x, h) => `${hour(h)}:15`)
    .replace(new RegExp(`\\bhalb ${HOUR_WORD}\\b`, 'g'), (x, h) => `${prev(hour(h))}:30`)
    .replace(new RegExp(`\\b${HOUR_WORD} (?:a ?zeyger|a ?zayger|a ?zeiger)\\b`, 'g'), (x, h) => `${hour(h)}:00`)
    .replace(/\b(\d{1,2}:\d{2})\b/g, 'at $1').replace(/\bat at\b/g, 'at');
}

// Clearly Yiddish: at least two Yiddish words that are not English words too.
const MARK = new Set('arbeter kolel keylel makht macht geshikt batsoln kum antshildigt antshuldigt bite kimt azoy iz ich vu vos vus ven ver vifl darf vil hob hot mir mich di fun fin oyf noch nuch azeyger azayger haynt haant morgn ibermorgn zintig zuntog montog montig dinstog dinstig mitvoch donershtog donershtig fraytog fraatig gesheft gesheftn nimer numer keyfn koyfn bashtel minyen minche mairev shachris vek dermon shrayb shraab loz rif ruf farbind voynt zucht ofn efnt vayt kar servis prayz veter chasene halb fertl tsi tsu kayn keyn un velche zenen davnt shier borgn gefinen mesedzh imayl apoyntment doktor baynacht banacht'.split(' '));
function isYiddish(text) {
  const w = String(text || '').toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean);
  if (w.length < 3) return false;
  const n = w.filter((x) => MARK.has(x)).length;
  return n >= 2 && n / w.length >= 0.2;
}

// English words for a Yiddish sentence; anything else is returned unchanged.
function toEnglish(text) {
  if (!isYiddish(text)) return String(text || '');
  let s = ` ${String(text).toLowerCase().replace(/[^a-z0-9:' ]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  s = times(s).replace(/^ (?:her|hert|zog|nu) /, ' ');
  // Whole sentence shapes: "ven makht tsu X" (when does X close), "ven efnt X" (when does X open).
  s = s.replace(/ ven ma[ck]h?t (?:tsu|zu) (.+?) $/, ' what time does $1 close ').replace(/ ven efnt (?:zich )?(.+?) $/, ' what time does $1 open ')
    .replace(/ ver hot mir geshikt /, ' who sent me ').replace(/ vi kum ich (?:tsu|keyn|kayn) /, ' how do i get to ').replace(/ vos far bills darf ich batsoln /, ' what bills are due ');
  for (const [y, e] of PHRASES) s = s.split(` ${y} `).join(` ${e} `);
  s = s.trim().split(' ').map((w) => (Object.prototype.hasOwnProperty.call(WORDS, w) ? WORDS[w] : w)).filter(Boolean).join(' ');
  s = s.replace(/\bfor rock?away\b/g, 'far rockaway').replace(/\b(?:i|we) need borrow\b/g, 'i need to borrow').replace(/\bi want buy\b/g, 'i want to buy');
  return s.replace(/\bwhere does live ([a-z]+ [a-z]+)/, 'where does $1 live').replace(/\s+/g, ' ').trim();
}

module.exports = { isYiddish, toEnglish, times };
