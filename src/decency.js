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

module.exports = { badName, badPlace, badText, badNumber };
