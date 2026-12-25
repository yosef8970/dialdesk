'use strict';
// Settings changed on the Dialjet website (stored in Twilio Sync under
// "settings"). They override the Twilio environment settings for each call.
// Safety: limits can only be LOWERED here, never raised above what the
// Twilio settings allow; nothing here can turn on money transfers.

const { lookupZip } = require('./zips');

const VOICES = {
  'Polly.Joanna-Neural': 'Joanna (woman)',
  'Polly.Matthew-Neural': 'Matthew (man)',
  'Polly.Salli-Neural': 'Salli (woman)',
  'Polly.Joey-Neural': 'Joey (man)',
  'Polly.Kendra-Neural': 'Kendra (woman)',
  'Polly.Stephen-Neural': 'Stephen (man)',
  'Polly.Ruth-Generative': 'Ruth (woman) – most natural, about 4 times the voice cost',
  'Polly.Danielle-Generative': 'Danielle (woman) – most natural, about 4 times the voice cost',
  'Polly.Matthew-Generative': 'Matthew (man) – most natural, about 4 times the voice cost',
};
const RATES = { 0: 'Slow', 1: 'A little slow', 2: 'Normal', 3: 'Fast' };
const PRON = { ashkenazi: 'Ashkenazi (Shabbos, Beis Medrash)', sephardi: 'Sephardi (Shabbat, Beit Midrash)' }; // Part E5
const BANKS = ['Capital One', 'Chase', 'Bank of America', 'Wells Fargo', 'Citi', 'TD Bank'];

// Email folders heard on the phone (Email, then 3). Ready-made ones the
// owner can switch on, in this order, plus up to 4 of their own made from
// words or senders. At most 9 (keys 1 to 9).
const FOLDER_PRESETS = [
  { id: 'important', name: 'Important', q: 'in:inbox (is:starred OR (is:important -category:promotions -category:social -category:forums -subject:(offer OR offers OR sale OR deal OR deals OR discount OR coupon OR promo OR "percent off" OR "free shipping" OR savings OR webinar OR newsletter OR "limited time" OR exclusive OR "last chance" OR reward OR rewards))) newer_than:30d', on: true },
  { id: 'personal', name: 'Personal', q: 'in:inbox category:primary', on: true },
  { id: 'bills', name: 'Bills', q: 'in:inbox (bill OR invoice OR statement OR "payment due" OR "amount due" OR autopay) newer_than:60d', on: true },
  { id: 'orders', name: 'Orders and deliveries', q: 'in:inbox (category:purchases OR order OR shipped OR delivery OR tracking) newer_than:60d', on: true },
  { id: 'offers', name: 'Offers and promotions', q: 'category:promotions', on: true },
  { id: 'banking', name: 'Banking', q: 'in:inbox (bank OR zelle OR deposit OR withdrawal OR "credit card" OR "account alert" OR "transaction") newer_than:60d', on: false },
  // No "Security codes" folder: Dialjet never reads 2FA codes out loud.
  { id: 'health', name: 'Doctors and health', q: 'in:inbox (doctor OR appointment OR pharmacy OR prescription OR "lab results" OR clinic) newer_than:90d', on: false },
  { id: 'travel', name: 'Travel', q: 'in:inbox (flight OR "boarding pass" OR hotel OR reservation OR itinerary OR booking) newer_than:90d', on: false },
  { id: 'gov', name: 'Government and taxes', q: 'in:inbox (IRS OR tax OR DMV OR "social security" OR medicare OR medicaid OR county OR court) newer_than:90d', on: false },
  { id: 'social', name: 'Social and groups', q: 'category:social OR category:forums', on: false },
  { id: 'all', name: 'All mail', q: 'in:inbox', on: true },
  { id: 'sent', name: 'Sent', q: 'in:sent', on: true },
];
const MAX_FOLDERS = 9;
// "chase, zelle, jane@example.com" -> in:inbox {chase zelle from:jane@example.com}
function wordsQuery(words) {
  const parts = String(words || '').split(/[,\n]/).map((w) => w.replace(/["{}()\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 10)
    .map((w) => (/^[^\s@]+@[^\s@]+$|^@?[a-z0-9-]+\.[a-z.]{2,}$/i.test(w) ? `from:${w.replace(/^@/, '')}` : / /.test(w) ? `"${w}"` : w));
  return parts.length ? `in:inbox {${parts.join(' ')}}` : '';
}
function folderList(folders) {
  if (!folders || !Array.isArray(folders.on)) return null;
  const pre = FOLDER_PRESETS.filter((f) => folders.on.includes(f.id)).map(({ name, q }) => ({ name, q }));
  const own = (folders.custom || []).map((c) => ({ name: c.name, q: wordsQuery(c.words) })).filter((c) => c.name && c.q);
  const all = [...pre, ...own].slice(0, MAX_FOLDERS);
  return all.length ? all : null;
}

// The phone's main menu, by key. Each part can be turned off on the
// website (Features); its key then is left out of the menus, and the
// other keys keep their numbers.
// The phone builds its main menu from this list (src/ivr.js): `name` is
// what the short menu says ("Today, 5."), `say` is the full menu
// sentence. The Features page shows the same words, so they never drift.
const AREAS = [
  { key: '1', id: 'mail', name: 'Email', say: 'For email, packages and letters' },
  { key: '2', id: 'travel', name: 'Getting around', say: 'For directions, a taxi, flights or trips' },
  { key: '3', id: 'shop', name: 'Shopping', say: 'For shopping' },
  { key: '4', id: 'calls', name: 'Calls and contacts', say: 'To find a phone number, reach a company or call a business' },
  { key: '5', id: 'today', name: 'Today', say: 'For the weather and markets today' },
  { key: '6', id: 'minyan', name: 'Minyan and zmanim', say: 'For minyanim and zmanim' },
  { key: '7', id: 'money', name: 'Money', say: 'For bank balances and paying someone', sayNoPay: 'For bank balances' },
  // The assistant is the main menu itself (just speak); 8 still opens it,
  // but it is not read as a choice (owner, Dec 23).
  { key: '8', id: 'ask', name: 'Ask the assistant', say: 'To ask the assistant anything, or say what you want', hidden: true },
];
const DEFAULTS = { pron: 'ashkenazi', pronFixes: [], off: [], connect: true, shopSpeech: true, speech: false, voice: 'Polly.Joanna-Neural', rate: 2, bank: '', homeZip: '', orderLimit: 150, monthLimit: 300, aiLimit: 20, payLimit: 500, senders: [], places: [], payees: [], cars: [], agents: [], mailTo: [], faxTo: [], folders: null, news: ['gnews', 'ywn'], stocks: [], investPhone: '', investName: '' };

const clip = (v, n = 80) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };

// From the website form (checkboxes arrive as "on" or are missing).
function fromForm(p) {
  const lines = (t, max) => String(t || '').split(/\r?\n/).map((l) => l.split(',')).filter((x) => x[0] && x[0].trim() && x[1] && x[1].trim()).slice(0, max);
  return clean({
    off: AREAS.filter((a) => p['on_' + a.id] !== 'on').map((a) => a.id),
    connect: p.connect === 'on',
    shopSpeech: p.shopSpeech === 'on',
    speech: p.speech === 'on',
    voice: p.voice,
    rate: p.rate,
    pron: p.pron, // Part E5: Ashkenazi or Sephardi pronunciation
    bank: p.bank,
    homeZip: p.homeZip,
    orderLimit: p.orderLimit,
    monthLimit: p.monthLimit,
    aiLimit: p.aiLimit,
    senders: lines(p.senders, 8).map(([name, ...rest]) => ({ name: clip(name, 40), q: clip(rest.join(','), 80) })),
    news: Object.keys(require('./today').FEEDS).filter((k) => p['news_' + k] === 'on'),
    stocks: String(p.stocks || '').toUpperCase().split(/[\s,]+/),
    investPhone: p.investPhone,
    investName: p.investName,
    places: lines(p.places, 7).map(([name, ...rest]) => ({ name: clip(name, 40), address: clip(rest.join(','), 120) })),
  });
}

function clean(s = {}) {
  const out = { ...DEFAULTS };
  out.off = Array.isArray(s.off) ? [...new Set(s.off.filter((id) => AREAS.some((a) => a.id === id)))] : [];
  for (const k of ['connect', 'shopSpeech', 'speech']) if (typeof s[k] === 'boolean') out[k] = s[k];
  if (VOICES[s.voice]) out.voice = s.voice;
  out.rate = num(s.rate, 0, 3, DEFAULTS.rate);
  // Part E5/E6: pronunciation of Hebrew words, and the owner's own fixes
  // (a word and how to say it), from Settings, Pronunciation.
  out.pron = PRON[s.pron] ? s.pron : DEFAULTS.pron;
  out.pronFixes = Array.isArray(s.pronFixes) ? s.pronFixes.map(require('./hebrew-words').cleanFix).filter(Boolean).slice(0, 40) : [];
  out.bank = BANKS.includes(s.bank) ? s.bank : '';
  out.homeZip = /^\d{5}$/.test(String(s.homeZip || '')) && lookupZip(s.homeZip) ? String(s.homeZip) : '';
  out.orderLimit = num(s.orderLimit, 1, 1000, DEFAULTS.orderLimit);
  out.monthLimit = num(s.monthLimit, 1, 5000, DEFAULTS.monthLimit);
  out.aiLimit = num(s.aiLimit, 0, 100, DEFAULTS.aiLimit);
  out.senders = Array.isArray(s.senders) ? s.senders.filter((x) => x && x.name && x.q).slice(0, 8).map((x) => ({ name: clip(x.name, 40), q: clip(x.q, 80) })) : [];
  out.payLimit = num(s.payLimit, 1, 5000, DEFAULTS.payLimit);
  out.payees = Array.isArray(s.payees) ? s.payees.map(cleanPayee).filter(Boolean).slice(0, 8) : [];
  out.cars = Array.isArray(s.cars) ? s.cars.map(cleanCar).filter(Boolean).slice(0, 7) : [];
  out.agents = Array.isArray(s.agents) ? s.agents.map(cleanCar).filter(Boolean).slice(0, 6) : [];
  out.faxTo = Array.isArray(s.faxTo) ? s.faxTo.map(cleanCar).filter(Boolean).slice(0, 6) : [];
  out.mailTo = Array.isArray(s.mailTo) ? s.mailTo.map(require('./postmail').cleanMailAddress).filter(Boolean).slice(0, 6) : [];
  if (s.folders && Array.isArray(s.folders.on)) {
    out.folders = {
      on: s.folders.on.filter((id) => FOLDER_PRESETS.some((f) => f.id === id)),
      custom: (Array.isArray(s.folders.custom) ? s.folders.custom : []).map((c) => ({ name: clip(c && c.name, 30), words: clip(c && c.words, 200) })).filter((c) => c.name && c.words).slice(0, 4),
    };
  }
  const FEEDS = require('./today').FEEDS;
  if (Array.isArray(s.news)) out.news = s.news.filter((k) => FEEDS[k]).slice(0, 4);
  out.stocks = Array.isArray(s.stocks) ? [...new Set(s.stocks.map((x) => String(x || '').toUpperCase().trim()).filter((x) => /^[A-Z][A-Z.-]{0,9}$/.test(x)))].slice(0, 6) : [];
  const ip = String(s.investPhone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  out.investPhone = /^[2-9]\d{9}$/.test(ip) && !require('./decency').badNumber(ip) ? ip : '';
  out.investName = clip(String(s.investName || '').replace(/[<>]/g, ''), 40);
  out.places = Array.isArray(s.places) ? s.places.filter((x) => x && x.name && x.address).slice(0, 7).map((x) => ({ name: clip(x.name, 40), address: clip(x.address, 120) })) : [];
  return out;
}

// A person to send money to: a name, their Zelle phone (10 digits) or
// email, and how it is sent: 'zelle' (saved to a list the owner sends
// themselves on their computer, the default), Gelt, or the owner's bank. No bank
// details are ever kept.
// A car service: a name said on the phone and a 10-digit US number.
function cleanCar(x) {
  if (!x || !x.name) return null;
  const name = clip(x.name, 30);
  const number = String(x.number || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  const dec = require('./decency');
  // Blocked lines (AI, chat, dating, adult, psychic, betting) can't be saved (Part 9).
  if (!name || !/^[2-9]\d{9}$/.test(number) || dec.badNumber(number) || dec.badName(name)) return null;
  const website = /^https:\/\/[^\s<>"']+$/.test(String(x.website || '')) ? String(x.website).slice(0, 200) : '';
  return website ? { name, number, website } : { name, number };
}

function cleanPayee(x) {
  if (!x || !x.name) return null;
  const name = clip(x.name, 30);
  const raw = String(x.to || '').trim();
  const digits = raw.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  const to = /^[^\s@<>]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(raw) ? raw.toLowerCase() : /^[2-9]\d{9}$/.test(digits) ? digits : '';
  if (!name || !to) return null;
  return { name, to, via: ['bank', 'gelt'].includes(x.via) ? x.via : 'zelle' };
}

// The Twilio settings with the website's choices applied on top.
function applySettings(env, saved) {
  if (!saved) return env;
  const s = clean(saved);
  const cap = (key, fallback, want) => String(Math.min(Number(env[key]) > 0 ? Number(env[key]) : fallback, want));
  const out = {
    ...env,
    DIALDESK_CONNECT: s.connect && env.DIALDESK_CONNECT !== 'off' ? 'on' : 'off',
    DIALDESK_SHOP_SPEECH: s.shopSpeech ? 'on' : 'off',
    DIALDESK_SPEECH: s.speech ? 'on' : 'off',
    DIALDESK_VOICE: s.voice,
    DIALDESK_RATE: String(s.rate),
    DIALDESK_PRON: s.pron, // Part E5
    DIALDESK_PRON_FIXES: JSON.stringify(s.pronFixes), // Part E6
    DIALDESK_ORDER_LIMIT: cap('DIALDESK_ORDER_LIMIT', 150, s.orderLimit),
    DIALDESK_MONTH_LIMIT: cap('DIALDESK_MONTH_LIMIT', 300, s.monthLimit),
    DIALDESK_AI_LIMIT: cap('DIALDESK_AI_LIMIT', 20, s.aiLimit),
  };
  if (s.bank) out.DIALDESK_BANK_NAME = s.bank;
  if (s.senders.length) out.DIALDESK_FAVORITE_SENDERS = JSON.stringify(s.senders);
  if (s.places.length) out.DIALDESK_SAVED_PLACES = JSON.stringify(s.places);
  out.DIALDESK_OFF = JSON.stringify(s.off);
  out.DIALDESK_PAY_LIMIT = String(s.payLimit);
  if (s.payees.length) out.DIALDESK_PAYEES = JSON.stringify(s.payees);
  out.DIALDESK_CARS = JSON.stringify(s.cars);
  out.DIALDESK_AGENTS = JSON.stringify(s.agents || []);
  out.DIALDESK_MAIL_TO = JSON.stringify(s.mailTo);
  out.DIALDESK_FAX_TO = JSON.stringify(s.faxTo);
  out.DIALDESK_NEWS = JSON.stringify(s.news && s.news.length ? s.news : DEFAULTS.news);
  out.DIALDESK_STOCKS = JSON.stringify(s.stocks || []);
  out.DIALDESK_INVEST_PHONE = s.investPhone || env.DIALDESK_INVEST_PHONE || '';
  out.DIALDESK_INVEST_NAME = s.investName || env.DIALDESK_INVEST_NAME || '';
  const fl = folderList(s.folders);
  if (fl) out.DIALDESK_MAIL_FOLDERS = JSON.stringify(fl);
  // The home place: the home ZIP, or else the ZIP in a saved place called
  // home (tester 2b: never ask for a ZIP the caller already gave).
  const homeAt = (s.places || []).find((x) => /^(my )?(home|house)$/i.test(String(x.name).trim()));
  const placeZip = homeAt && (String(homeAt.address).match(/\b(\d{5})(?:-\d{4})?\s*$/) || [])[1];
  const z = (s.homeZip && lookupZip(s.homeZip)) || (placeZip && lookupZip(placeZip));
  if (z) { out.DIALDESK_WEATHER_LAT = String(z.lat); out.DIALDESK_WEATHER_LON = String(z.lon); out.DIALDESK_WEATHER_PLACE = z.name || 'Home'; }
  return out;
}

module.exports = { AREAS, DEFAULTS, VOICES, RATES, PRON, BANKS, FOLDER_PRESETS, MAX_FOLDERS, fromForm, clean, applySettings, cleanPayee, cleanCar, folderList, wordsQuery };
