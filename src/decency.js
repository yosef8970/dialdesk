'use strict';
// One strict filter for everything Dialjet says or dials: nothing sexual
// or immodest, and no gambling, psychics or drug shops. Used for places
// from Google Maps (names and kinds), phone numbers found on the web,
// spoken searches, website chats, Ask anything, and email subjects.
// Words are matched whole, so towns like Sussex or Essex are fine.

const WORDS = [
  // sexual and immodest
  'sex', 'sexy', 'sexual', 'sexting', 'erotic\\w*', 'sensual', 'porn\\w*', 'xxx', 'nude\\w*', 'nudity', 'naked', 'nudist\\w*', 'topless',
  'fetish\\w*', 'bdsm', 'kink\\w*', 'dominatrix', 'orgasm\\w*', 'horny', 'hookups?', 'hook ?up', 'one night stands?', 'swingers?',
  'escorts?', 'escort service', 'call girls?', 'hookers?', 'prostitut\\w*', 'brothels?', 'stripp?ers?', 'strip ?clubs?', 'striptease',
  'gentlem[ae]n\'?s clubs?', 'cabaret', 'go ?go', 'burlesque', 'peep ?shows?', 'lap ?dances?', 'bikini (bar|club|car ?wash)',
  'showgirls?', 'hooters', 'playboy', 'hustler', 'spearmint rhino', 'deja vu', 'scores', 'onlyfans', 'cam ?girls?', 'webcam models?',
  'adult (store|shop|toys?|entertainment|video|videos|books?|bookstore|club|novelt\\w*|chat|line|dating|website|content|cinema|theater|theatre|massage|services?)',
  'sex (shop|store|toys?|line|chat|club)', 'phone sex', 'chat lines?', 'party lines?', 'singles (line|chat)', 'live chat girls?',
  'dating (line|app|site|service)', 'lingerie', 'vibrators?', 'dildos?', 'condoms?', 'aphrodisiac\\w*', 'viagra', 'cialis',
  'body ?rubs?', 'happy endings?', 'erotic massage', 'asian massage', 'nuru', 'tantric', 'massage parlou?rs?', 'night ?clubs?',
  // crude words and immodest clothing or pictures (owner, Dec 28: "everything
  // filtered"). Medical words are not here: a doctor's email must open.
  'puss(y|ies)(?! ?willow)', 'boobs?', 'boobies', 'titt(y|ies)', '(big|nice|hot) tits', 'cleavage', 'camel ?toes?', 'up ?skirts?', 'down ?blouse', 'crotchless',
  'blow ?jobs?', 'hand ?jobs?', 'masturbat\\w*', 'jerk(ing)? off', 'hentai', 'milfs?', 'threesomes?', 'gang ?bang\\w*', 'cum ?shots?', 'creampie', 'camgirls?', 'sugar (daddy|daddies|baby|babies)', 'sluts?', 'slutty', 'whores?',
  'fuck\\w*', 'motherfuck\\w*', 'bikinis?', 'thongs?(?! ?(sandals?|slippers?|flip ?flops?|shoes?))', 'negligees?', 'babydoll (lingerie|nightie|nightwear)', 'boudoir', 'see ?through (dress|blouse|shirt|top|gown|clothing|underwear)\\w*',
  '(swimsuit|swimwear|underwear|bikini|glamou?r) (models?|calendars?|photos?|pictures?|pics)', 'pin ?up (girls?|models?|calendars?)', '(hot|sexy|naughty|dirty) (girls?|women|ladies|chicks|babes|pictures?|pics|photos?|videos?|movies?|jokes?)',
  'centerfolds?', 'adult (magazines?|films?|movies?|pictures?|photos?|cam|cams)', 'penthouse (magazine|letters)', 'personal lubricants?', 'sexual wellness', 'love dolls?',
  // gambling, fortune telling, drugs
  'casinos?', 'sportsbooks?', 'sports betting', 'betting', 'bookies?', 'gambling', 'poker room', 'slot (machines|parlou?r)',
  'psychics?', 'tarot', 'fortune tell\\w*', 'palm read\\w*', 'mediums?', 'astrolog\\w*', 'witch\\w*', 'occult',
  'cannabis', 'marijuana', 'weed (shop|store|delivery)', 'dispensar(y|ies)', 'head ?shops?', 'smoke shops?', 'vape shops?', 'hookah\\w*', 'kratom',
];
const BAD = new RegExp(`(^|[^a-z0-9])(${WORDS.join('|')})(?=$|[^a-z0-9])`, 'i');
// Google kinds that are never shown, whatever the name says.
const BAD_KIND = /\b(night ?club|adult|strip|casino|gambling|lingerie|cannabis|marijuana|dispensary|psychic|astrolog|tobacco shop|vape|hookah|smoke shop|liquor)\b/i;
// "medium" and "scores" are ordinary words in most sentences: in free text
// (questions, emails) only the clearer words count.
const LOOSE = new Set(['mediums?', 'scores', 'deja vu', 'go ?go', 'cabaret', 'betting', 'witch\\w*', 'astrolog\\w*', 'condoms?']);
const BAD_TEXT = new RegExp(`(^|[^a-z0-9])(${WORDS.filter((w) => !LOOSE.has(w)).join('|')})(?=$|[^a-z0-9])`, 'i');

const norm = (t) => String(t || '').replace(/[’`]/g, "'").replace(/[*_.-]+/g, ' ').replace(/\s+/g, ' ');

// A business name, kind or company name.
function badName(text) { return BAD.test(norm(text)) || require('./blocklist').blockedName(text); }
// A place from Google Maps (name and kind).
function badPlace(d) { return !!d && (badName(d.name) || BAD_KIND.test(String(d.kind || '')) || badName(d.kind) || require('./blocklist').blockedListing(d)); }
// Free text: something said on the phone, an answer, an email subject.
function badText(text) { return BAD_TEXT.test(norm(text)); }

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
const HOST = /porn|xxx|hentai|xvideos?|xnxx|xhamster|redtube|youjizz|spankbang|chaturbate|stripchat|livejasmin|bongacams|camsoda|myfreecams|(?:^|[.-])cam4|brazzers|bangbros|onlyfans|fansly|playboy|hustler|penthousemag|ashleymadison|adultfriend|eroti[ck]|hotgirls|sexy|nudes?(?=[.-]|$)|naked(?!juice|wines?|nutrition)|escorts|rule34|e621|motherless|eporner|tnaflix|(?:^|[.-])beeg\.|(^|[.-])sex(?!ton)|(free|live|video|cam|phone)sex|\.(xxx|porn|adult|sex|sexy|cam|dating|webcam|casino|bet|poker)$|casino|gambl/i;
function badHost(host) { return HOST.test(String(host || '').replace(/\.$/, '')); }

module.exports = { HOST, BAD_TEXT, badHost, badName, badPlace, badText, badNumber };
