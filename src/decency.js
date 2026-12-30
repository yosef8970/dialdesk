'use strict';
// One strict filter for everything Dialjet says or dials: nothing sexual
// or immodest, and no gambling, psychics or drug shops. Used for places
// from Google Maps (names and kinds), phone numbers found on the web,
// spoken searches, website chats, Ask anything, and email subjects.
// Words are matched whole, so towns like Sussex or Essex are fine.

const WORDS = [
  // sexual and immodest
  'sex', 'sexy', 'sexual', 'sexting', 'erotic\\w*', 'sensual', 'porn\\w*', 'xxx', 'nude\\w*', 'nudity', 'naked', 'nudist\\w*', 'topless',
  'fetish\\w*', 'bdsm', 'kink\\w*', 'dominatrix', 'orgasm\\w*', 'horny', 'hookups?', 'hook ?up', 'one night stands?', 'swingers?( club)?',
  'escorts?', 'escort service', 'call girls?', 'hookers?', 'prostitut\\w*', 'brothels?', 'stripp?ers?', 'strip ?clubs?', 'striptease',
  'gentlem[ae]n\'?s clubs?', 'cabaret', 'go ?go (danc\\w*|bars?|girls?|clubs?|boys)', 'burlesque', '(exotic|pole|topless) danc\\w*', 'peep ?shows?', 'lap ?dances?', 'bikini (bar|club|car ?wash)',
  'showgirls?', 'hooters', 'playboy', 'hustler', 'spearmint rhino', 'deja vu (club|gentle\\w*|show\\w*)', 'scores (club|gentle\\w*|cabaret|new york|nyc)', 'onlyfans', 'cam ?girls?', 'webcam models?',
  'adult (store|shop|toys?|entertainment|video|videos|books?|bookstore|club|novelt\\w*|chat|line|dating|website|content|cinema|theater|theatre|massage|services?)',
  'sex (shop|store|toys?|line|chat|club)', 'phone sex', 'chat lines?', 'party lines?', 'singles (line|chat)', 'live chat girls?',
  'dating (line|app|site|service)', 'lingerie', 'vibrators?', 'dildos?', 'condoms?', 'aphrodisiac\\w*', 'viagra', 'cialis',
  'body ?rubs?', 'happy endings?', 'erotic massage', 'asian massage', 'nuru', 'tantric', 'massage parlou?rs?', 'night ?clubs?',
  // crude words and immodest clothing or pictures (owner, Dec 28: "everything
  // filtered"). Medical words are not here: a doctor's email must open.
  'puss(y|ies)', 'boobs?', 'boobies', 'titt(y|ies)', '(big|nice|hot) tits', 'cleavage', 'camel ?toes?', 'up ?skirts?', 'down ?blouse', 'crotchless',
  'blow ?jobs?', 'hand ?jobs?', 'masturbat\\w*', 'jerk(ing)? off', 'hentai', 'milfs?', 'threesomes?', 'gang ?bang\\w*', 'cum ?shots?', 'creampie', 'camgirls?', 'sugar (daddy|daddies|baby|babies)', 'sluts?', 'slutty', 'whores?',
  'fuck\\w*', 'motherfuck\\w*', 'bikinis?', 'thongs?', 'nsfw', 'noodes', 'sexx+y?', 'seggs\\w*', 'pron(o|hub)', 'pr[o0]n', 'linger(ee|y|ie|i)', 'nak+id', 'nekk?id', 'strip ?joints?', '(body )?massages? by (a )?(women|woman|girls?|ladies|lady|female)', 'red ?tube', 'chatur ?bate', 'only ?fan[sz]', 'strip ?chat', 'fansly', 'tinder', 'ashley ?madison', 'ok ?cupid', 'grindr', 'mini ?skirts?', 'micro ?skirts?', 'crop ?tops?', 'cropped tops?', 'tube ?tops?', 'halter ?tops?', 'low ?cut (dress|dresses|tops?|shirts?|blouses?)', 'strapless \\w+', 'backless (dress|dresses|gowns?|tops?)', 'thc', 'delta ?[89]', 'cbd', '(bras?|bra) (and|&) (panties|panty)', '(women\'?s?|ladies\'?|lady\'?s) (swim ?suits?|swim ?wear|bathing suits?)', '(swim ?suits?|swim ?wear|bathing suits?) (for )?(women|ladies)', 'g ?strings?( (panties|panty|underwear|lingerie))', 'negligees?', 'babydoll (lingerie|nightie|nightwear)', 'boudoir', '(see ?(through|thru)|sheer) (dress|blouse|shirt|top|gown|clothing|underwear)\\w*', 'hot ?pants', '(short ?shorts|booty ?shorts)', 'body ?con( dress\\w*)?', 'spaghetti ?straps?( \\w+)?',
  '(swimsuit|swimwear|underwear|bikini|glamou?r) (models?|calendars?|photos?|pictures?|pics)', 'pin ?up (girls?|models?|calendars?)', '(hot|sexy|naughty|dirty) (girls?|women|ladies|chicks|babes|pictures?|pics|photos?|videos?|movies?|jokes?)',
  'centerfolds?', 'adult (magazines?|films?|movies?|pictures?|photos?|cam|cams)', 'penthouse (magazine|letters)', 'personal lubricants?', 'sexual wellness', 'love dolls?',
  // gambling, fortune telling, drugs
  'casinos?', 'sportsbooks?', 'sports betting', 'betting', 'bookies?', 'gambling', 'poker room', 'slot (machines|parlou?r)',
  'psychics?', 'tarot', 'fortune tell\\w*', 'palm read\\w*', '(psychic|spirit\\w*) mediums?', 'astrolog\\w*', 'witch\\w*', 'bet ?365', 'draft ?kings', 'fan ?duel', 'bet ?mgm', 'bet ?online', 'lotto', 'lottery (tickets?|scratch\\w*|numbers?)', 'scratch ?offs? (tickets?|cards?|games?)', 'power ?ball', 'mega ?millions', 'bovada', 'poker ?stars', 'occult',
  'cannabis', 'marijuana', 'weed (shop|store|delivery)', 'dispensar(y|ies)', 'head ?shops?', 'smoke shops?', 'vape shops?', 'hookah\\w*', 'kratom',
];
const BAD = new RegExp(`(^|[^a-z0-9])(${WORDS.join('|')})(?=$|[^a-z0-9])`, 'i');
// Google kinds that are never shown, whatever the name says.
const BAD_KIND = /\b(night ?club|adult|strip|casino|gambling|lingerie|cannabis|marijuana|dispensary|psychic|astrolog|tobacco shop|vape|hookah|smoke shop|liquor)\b/i;
// Some of these are ordinary words in most sentences: in free text
// (questions, emails) only the clearer words count.
const LOOSE = new Set(['cabaret', 'betting', 'witch\\w*', 'astrolog\\w*', 'condoms?']);
const BAD_TEXT = new RegExp(`(^|[^a-z0-9])(${WORDS.filter((w) => !LOOSE.has(w)).join('|')})(?=$|[^a-z0-9])`, 'i');

// Words written together ("sexshop"). Only what is in no ordinary word.
const JOINED = /porn(?!ic)|lingerie|hentai|xvideos?|xnxx|xhamster|nsfw|onlyfans|sugardadd|(^|[^a-z])(hot|sexy|naughty|nude|naked|cam|call)(girls?|women|babes|chicks)|(^|[^a-z])sex(y|shop|store|toy|tape|chat|cam|video|movie|pic|photo|doll|party|club|line|site|worker)|stripclub|nightclub|bikini|blowjob|(^|[^a-z])gstrings/i;
// The ways a text can be read, so that tricks do not get past the list:
// accents, look-alike letters, hidden characters, digits for letters,
// stars, and letters spelled apart. Ordinary phrases that only sound like
// a bad one (witch hazel, thong sandals) are taken out first. It uses
// nothing outside itself: the QR reader page runs this same code.
function views(text) {
  var LOOK = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ї: 'i', ѕ: 's', ј: 'j', к: 'k', м: 'm', н: 'h', т: 't', в: 'b', ԁ: 'd', ɡ: 'g', ո: 'n', α: 'a', ε: 'e', ο: 'o', ρ: 'p', υ: 'u', χ: 'x', ι: 'i', κ: 'k', ν: 'v', τ: 't', ı: 'i', ɪ: 'i', ø: 'o', ł: 'l', đ: 'd', ß: 'ss' };
  var LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i', '|': 'i' };
  var t = String(text || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f\u00ad\u034f\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '').replace(/[^\x00-\x7f]/g, function (c) { return LOOK[c] || c; }).replace(/[\u2019`]/g, "'");
  t = t.replace(/(^|[^a-z])s\*+x(y|ual)?(?![a-z])/g, '$1sex$2').replace(/(^|[^a-z])(p\*+rn|po\*+n|p\*+n)(?![a-z])/g, '$1porn').replace(/(^|[^a-z])f(u\*+k|\*+ck|\*+k)/g, '$1fuck');
  var tidy = function (x) {
    return x.replace(/[*_.-]+/g, ' ').replace(/\s+/g, ' ')
      .replace(/(^|[^a-z])(puss(y|ies) ?willows?|witch ?hazel|thongs? ?(style )?(sandals?|slippers?|flip ?flops?|shoes?)|(flip ?flops?|sandals?|leather) thongs?|golf swingers?( club)?|naked (juices?|wines?|nutrition)|(boy|men|man)'?s?'? short ?shorts|short ?shorts (for )?(boys?|men)('?s)?|tinder ?box(es)?(?! ?((app|site|dating) ?)?(app|dat(e|es|ing)|profiles?|match\w*|hook|girls?|women|account|login))|(kindling|fire|firewood|dry) (and |& )?tinder(?! ?(app|dat(e|es|ing)|profiles?|match\w*|hook|girls?|women|account|login))|tinder (sticks?|wood|bundles?|fungus)(?! ?(\w+ )?(app|dat(e|es|ing)|profiles?|match\w*|hook|girls?|women|account|login))|(police|security|medical|funeral) escorts?|escort (me |him |her |them |us )?(to|from|at) the (airport|gate|car|bus|doctor|hospital|shul|school)(?! ?(\w+ ){0,3}(girls?|wom[ae]n|ladies|lady|service|agency|babes?))|(modest|kosher|tznius) ((women|ladies|lady)'?s?'? )?(swim ?suits?|swim ?wear|bathing suits?)( for (women|ladies))?)(?![a-z])/g, '$1 ');
  };
  var plain = tidy(t);
  // "s3xy", "n00des": only words that mix letters with digits or signs.
  var leet = tidy(t.replace(/[a-z0-9@$!|]+/g, function (w) { return /[a-z]/.test(w) && /[0-9@$!|]/.test(w) ? w.replace(/[!|]+$/, '').replace(/[013457@$!|]/g, function (c) { return LEET[c]; }) : w; }));
  var out = [plain];
  if (leet !== plain) out.push(leet);
  // "s e x y": three or more single letters in a row are one word.
  out.slice().forEach(function (v) { var x = v.replace(/(^|[^a-z0-9'])((?:[a-z][ ,]+){2,}[a-z])(?![a-z0-9'])/g, function (m, a, b) { return a + b.replace(/[ ,]+/g, ''); }); if (x !== v) out.push(x); });
  return out;
}
const hits = (re, text) => views(text).some((v) => re.test(v) || JOINED.test(v));

// A business name, kind or company name.
function badName(text) { return hits(BAD, text) || require('./blocklist').blockedName(text); }
// A place from Google Maps (name and kind).
function badPlace(d) { return !!d && (badName(d.name) || BAD_KIND.test(String(d.kind || '')) || badName(d.kind) || require('./blocklist').blockedListing(d)); }
// Free text: something said on the phone, an answer, an email subject.
function badText(text) { return hits(BAD_TEXT, text); }

// Phone numbers that are never dialed: premium (900, 976), emergency (911),
// and North American codes outside the US that cost a lot to call (the
// Caribbean, Canada's premium lines) and are used by phone scams.
// +1 numbers outside Twilio's US price list (the Caribbean, Bermuda, and the
// Pacific territories: 670 Northern Mariana Islands, 671 Guam, 684 American
// Samoa) cost international rates, so they are never dialed.
const NOT_US = /^(242|246|264|268|284|345|441|473|649|658|664|670|671|684|721|758|767|784|809|829|849|868|869|876)/;
function badNumber(d10) {
  const d = String(d10 || '');
  if (require('./blocklist').blockedNumber(d)) return true;
  return !/^[2-9]\d{2}[2-9]\d{6}$/.test(d) || /^(900|976|911|555)/.test(d) || /^\d{3}976/.test(d) || NOT_US.test(d) || /^[2-9]11/.test(d) || /5551212$/.test(d);
}

// A website's name, where words run together. Towns and plain words that
// only look alike (Sussex, Essex, unisex) are fine.
const HOST = /porn|xxx|hentai|xvideos?|xnxx|xhamster|redtube|youjizz|spankbang|chaturbate|stripchat|livejasmin|bongacams|camsoda|myfreecams|(?:^|[.-])cam4|brazzers|bangbros|onlyfan[sz]|fansly|playboy|hustler|penthousemag|ashleymadison|adultfriend|eroti[ck]|hotgirls|sexy|nudes?(?=[.-]|$)|naked(?!juice|wines?|nutrition)|escorts|rule34|e621|motherless|eporner|tnaflix|(?:^|[.-])beeg\.|(^|[.-])sex(?!ton)|(free|live|video|cam|phone)sex|\.(xxx|porn|adult|sex|sexy|cam|dating|webcam|casino|bet|poker)$|casino|gambl|bet365|betonline|betmgm|draftkings|fanduel|bovada|pokerstars|(^|[.-])(tinder|grindr|okcupid|bumble|hinge)\./i;
// xn--: a name in look-alike letters, never opened.
function badHost(host) { return /(^|\.)xn--/i.test(String(host || '')) || HOST.test(String(host || '').replace(/\.$/, '')); }

module.exports = { HOST, BAD_TEXT, JOINED, views, badHost, badName, badPlace, badText, badNumber };
