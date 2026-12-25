'use strict';
// The zmanim library reads dates in the server's own time zone, which
// shifts sunrise by an hour in Europe on the day US clocks change when the
// server is not on UTC (Twilio is). Dialjet always runs on UTC, as Twilio
// does; every time it says is formatted in the place's own time zone.
if (process.env.TZ !== 'UTC') process.env.TZ = 'UTC';
// Zmanim and the Jewish calendar for any place on Earth, computed on the
// spot (no website, no cost): @hebcal/core (the same math as hebcal.com)
// and the place's own time zone (@photostructure/tz-lookup, offline), so
// daylight saving time changes are always right.

const { Zmanim, GeoLocation, HDate, HebrewCalendar, flags } = require('@hebcal/core');
const tzLookup = require('@photostructure/tz-lookup');

function tzOf(lat, lng) {
  try { return tzLookup(lat, lng); } catch { return 'America/New_York'; }
}

// The place's own calendar day for a moment: { y, m, d, w (0 = Sunday) }.
function localDay(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), w: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

function sayClock(ms, tz) {
  if (!Number.isFinite(ms)) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)).replace(':00', '').replace('AM', 'A M').replace('PM', 'P M');
}

// "HH:MM" on that place's day, as a moment (ms). Works across DST.
function atClock(day, hhmm, tz) {
  const [h, mi] = String(hhmm).split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(mi)) return NaN;
  let guess = Date.UTC(day.y, day.m - 1, day.d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess)).map((x) => [x.type, Number(x.value)]));
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const want = Date.UTC(day.y, day.m - 1, day.d, h, mi);
    if (shown === want) break;
    guess += want - shown;
  }
  return guess;
}

const ms = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : NaN);

// Holiday names as the rest of the phone says them (Ashkenazi: Sukkos,
// Shavuos, Taanis Bechoros), with the day spoken out ("the second day of").
const DAYS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8 };
// Days few people keep: left out of what the phone says.
const LITTLE_KNOWN = /^(Chag HaBanot|Rosh Hashana LaBehemot|Rosh Hashana LaBehemos)$/i;
// "Chanukah: 3 Candles" is the day whose evening lights the third candle:
// by day it is the second day; tonight is the third night.
function chanukahNight(raw) {
  const m = /^Chanukah: (\d) Candles?$/.exec(String(raw || ''));
  return m ? `the ${DAYS[Number(m[1])]} night of Chanukah` : '';
}
function holidayName(raw) {
  let t = String(raw || '').replace(/[’‘]/g, "'").replace(/\s+\d{4}$/, '');
  const ch = /^Chanukah: (\d) Candles?$/.exec(t);
  if (ch) return Number(ch[1]) > 1 ? `the ${DAYS[Number(ch[1]) - 1]} day of Chanukah` : 'Erev Chanukah';
  const c8 = /^Chanukah: 8th Day$/.exec(t);
  if (c8) return 'the eighth day of Chanukah';
  // Adar in a leap year: Adar Aleph and Adar Beis (never "the first day of").
  t = t.replace(/\bAdar II\b/g, 'Adar Beis').replace(/\bAdar I\b/g, 'Adar Aleph');
  // hebcal's short name "(CH''M)" is said in words, before anything else
  // reads the brackets (Polly would spell out "C H").
  t = t.replace(/\(CH''M\)/g, '(Chol HaMoed)').replace(/\bCH''M\b/g, 'Chol HaMoed');
  // One spelling: Katan (Purim Katan, Yom Kippur Katan).
  t = t.replace(/\bKoton\b/g, 'Katan');
  // "Sukkos VII (Hoshana Raba)": the day's own name.
  const own = / \((?!Chol HaMoed)([^)]+)\)$/.exec(t);
  if (own) return own[1].replace(/\bRaba\b/, 'Rabba');
  t = t.replace(/\bTa'anis\b/g, 'Taanis').replace(/\bTish'a B'Av\b/g, "Tisha B'Av").replace(/\bAsara B'Teves\b/g, "Asara B'Teves");
  const cm = / \(Chol HaMoed\)$/.test(t);
  t = t.replace(/ \(Chol HaMoed\)$/, '');
  const m = t.match(/^(.*?)\s+(VIII|VII|VI|IV|V|III|II|I)$/);
  if (m) t = `the ${DAYS[ROMAN[m[2]]]} day of ${m[1]}`;
  if (cm) t += ', Chol Hamoed';
  return t;
}

// Month names the way an Ashkenazi listener says them, for the phone voice.
function sayMonths(t) {
  return String(t).replace(/[’']/g, "'")
    .replace(/\bIyyar\b/g, 'Iyar').replace(/\bSh'vat\b/g, 'Shvat').replace(/\bTamuz\b/g, 'Tammuz')
    .replace(/\bAdar II\b/g, 'Adar Beis').replace(/\bAdar I\b/g, 'Adar Aleph');
}

// Everything for one place and one day. dayOffset: 0 today, 1 tomorrow.
function dayInfo(lat, lng, nowMs, dayOffset = 0) {
  const tz = tzOf(lat, lng);
  const day = localDay(nowMs + dayOffset * 86400000, tz);
  const date = new Date(Date.UTC(day.y, day.m - 1, day.d, 12));
  const gl = new GeoLocation(null, lat, lng, 0, tz);
  const z = new Zmanim(gl, date, false);
  const t = {
    alos: ms(z.alotHaShachar()), neitz: ms(z.sunrise()), shma: ms(z.sofZmanShma()), tfila: ms(z.sofZmanTfilla()),
    chatzos: ms(z.chatzot()), mg: ms(z.minchaGedola()), mk: ms(z.minchaKetana()), plag: ms(z.plagHaMincha()),
    shkia: ms(z.sunset()), tzeis: ms(z.tzeit(8.5)),
  };
  const il = tz === 'Asia/Jerusalem';
  const hd = new HDate(date);
  const evs = HebrewCalendar.getHolidaysOnDate(hd, il) || [];
  const has = (f) => evs.some((e) => e.getFlags() & f);
  // Rosh Chodesh of 2 days: the 30th is the first day, the 1st the second.
  const rcDay = (name) => {
    if (!/^Rosh Chodesh /.test(name)) return name;
    if (hd.getDate() === 30) return `the first day of ${name}`;
    const prev = new HDate(hd.abs() - 1);
    return prev.getDate() === 30 ? `the second day of ${name}` : name;
  };
  const kept = evs.filter((e) => !(e.getFlags() & (flags.MODERN_HOLIDAY | flags.USER_EVENT)) && !LITTLE_KNOWN.test(e.render('ashkenazi')));
  const names = kept.map((e) => rcDay(sayMonths(holidayName(e.render('ashkenazi'))))).slice(0, 3);
  const tonight = kept.map((e) => chanukahNight(e.render('ashkenazi'))).filter(Boolean);
  const yomTov = has(flags.CHAG);
  const erev = day.w === 5 || has(flags.EREV) || evs.some((e) => /^Erev /.test(e.getDesc()));
  return {
    tz, day, t, il,
    hebrew: sayMonths(hd.render('ashkenazi')),
    events: names,
    tonight, // "the third night of Chanukah", said after the day's names
    shabbos: day.w === 6,
    yomTov,
    fast: has(flags.MAJOR_FAST) || has(flags.MINOR_FAST),
    roshChodesh: has(flags.ROSH_CHODESH),
    candles: erev && Number.isFinite(t.shkia) ? t.shkia - (il ? 40 : 18) * 60000 : NaN,
  };
}

// A short spoken summary of the day's zmanim.
function sayZmanim(info) {
  const c = (k) => sayClock(info.t[k], info.tz);
  const parts = [
    `Dawn, alos, ${c('alos')}`, `sunrise, neitz, ${c('neitz')}`, `latest Shema, ${c('shma')}`, `latest Shacharis, ${c('tfila')}`,
    `midday, chatzos, ${c('chatzos')}`, `earliest Mincha, ${c('mg')}`, `plag hamincha, ${c('plag')}`, `sunset, shkia, ${c('shkia')}`, `nightfall, tzeis, ${c('tzeis')}`,
  ].filter((x) => !/, $/.test(x));
  const cand = Number.isFinite(info.candles) ? ` Candle lighting ${sayClock(info.candles, info.tz)}.` : '';
  return parts.join('. ') + '.' + cand;
}

// The zmanim still coming up today, in order, from nowMs.
const ZMAN_NAMES = [['alos', 'alos'], ['neitz', 'neitz'], ['shma', 'latest Shema'], ['tfila', 'latest Shacharis'], ['chatzos', 'chatzos'], ['mg', 'earliest Mincha'], ['plag', 'plag hamincha'], ['shkia', 'shkia'], ['tzeis', 'tzeis']];
function upcoming(info, nowMs) {
  const list = ZMAN_NAMES.map(([k, name]) => ({ k, name, t: info.t[k] }));
  if (Number.isFinite(info.candles)) list.push({ k: 'candles', name: 'candle lighting', t: info.candles });
  return list.filter((z) => Number.isFinite(z.t) && z.t > nowMs).sort((a, b) => a.t - b.t);
}
// "It is 1 P M. Next is plag hamincha at 3:36 P M, then shkia, sunset, at 4:34 P M."
function sayNext(info, nowMs, tomorrow) {
  const now = `It is ${sayClock(nowMs, info.tz)}.`;
  const next = upcoming(info, nowMs);
  if (next.length) {
    const [a, b] = next;
    return `${now} Next is ${a.name} at ${sayClock(a.t, info.tz)}${b ? `, then ${b.name} at ${sayClock(b.t, info.tz)}` : ''}.`;
  }
  const t = tomorrow && tomorrow.t;
  return `${now} Today's zmanim are over.${t && Number.isFinite(t.alos) ? ` Tomorrow, alos is at ${sayClock(t.alos, tomorrow.tz)}, and neitz at ${sayClock(t.neitz, tomorrow.tz)}.` : ''}`;
}

function sayDayNote(info) {
  const bits = [];
  if (info.events.length) bits.push(`Today is ${info.events.join(', and ')}${info.shabbos ? ', on Shabbos' : ''}.`);
  else if (info.shabbos) bits.push('Today is Shabbos.');
  if (info.tonight && info.tonight.length) bits.push(`Tonight is ${info.tonight.join(', and ')}.`);
  if (info.fast && !bits.join(' ').match(/fast|tzom|tisha|yom kippur|esther|gedaliah|tevet|tammuz/i)) bits.push('It is a fast day.');
  return bits.join(' ');
}

// When each prayer may be said: [from, until] (ms), for "the zman" key.
function window(info, prayer) {
  const t = info.t;
  if (prayer === 's') return [t.neitz, t.tfila];
  if (prayer === 'm') return [t.mg, t.shkia];
  return [t.tzeis, NaN];
}

// The fast today or the next one (up to 400 days ahead): its name, when it
// begins and when it ends, from the same zmanim as the rest of the phone.
// A minor fast begins at dawn (alos); Yom Kippur and Tisha B'Av begin at
// sunset (shkia) the evening before. Every fast ends at nightfall (tzeis).
function nextFast(lat, lng, nowMs) {
  for (let i = -1; i <= 400; i++) {
    const info = dayInfo(lat, lng, nowMs, i);
    if (!info.fast) continue;
    const hd = new HDate(new Date(Date.UTC(info.day.y, info.day.m - 1, info.day.d, 12)));
    // Not Erev Yom Kippur or Erev Tisha B'Av, and not Yom Kippur Katan
    // (a custom some keep, not a public fast).
    const ev = (HebrewCalendar.getHolidaysOnDate(hd, info.il) || []).find((e) => (e.getFlags() & (flags.MAJOR_FAST | flags.MINOR_FAST)) && !(e.getFlags() & (flags.EREV | flags.YOM_KIPPUR_KATAN)) && !/^Erev |Katan/i.test(e.getDesc()));
    if (!ev) continue;
    const major = !!(ev.getFlags() & flags.MAJOR_FAST) || /Tish'a B'Av/i.test(ev.getDesc());
    const before = major ? dayInfo(lat, lng, nowMs, i - 1) : null;
    const start = major ? before.t.shkia : info.t.alos;
    const end = info.t.tzeis;
    if (!Number.isFinite(end) || end < nowMs) continue;
    const name = sayMonths(holidayName(ev.render('ashkenazi'))).replace(/^Yom Kippur$/, 'Yom Kippur');
    return { name, major, start, end, startDay: major ? before.day : info.day, day: info.day, tz: info.tz, offset: i };
  }
  return null;
}

// Parsha names the Ashkenazi way, like "Shabbos" and "Teves" everywhere
// else. hebcal's own names are Sephardi (Shemot, Yitro, Ki Tisa). Spelled so
// the phone voice says them right.
const PARSHA_ASHK = {
  Bereshit: 'Bereishis', Noach: 'Noach', 'Lech-Lecha': 'Lech Lecha', Vayera: 'Vayeira', 'Chayei Sara': 'Chayei Sarah',
  Toldot: 'Toldos', Vayetzei: 'Vayeitzei', Vayishlach: 'Vayishlach', Vayeshev: 'Vayeishev', Miketz: 'Mikeitz',
  Vayigash: 'Vayigash', Vayechi: 'Vayechi', Shemot: 'Shemos', Vaera: "Va'eira", Bo: 'Bo', Beshalach: 'Beshalach',
  Yitro: 'Yisro', Mishpatim: 'Mishpatim', Terumah: 'Terumah', Tetzaveh: 'Tetzaveh', 'Ki Tisa': 'Ki Sisa',
  Vayakhel: 'Vayakhel', Pekudei: 'Pekudei', Vayikra: 'Vayikra', Tzav: 'Tzav', Shmini: 'Shemini', Tazria: 'Tazria',
  Metzora: 'Metzora', 'Achrei Mot': 'Acharei Mos', Kedoshim: 'Kedoshim', Emor: 'Emor', Behar: 'Behar',
  Bechukotai: 'Bechukosai', Bamidbar: 'Bamidbar', Nasso: 'Naso', "Beha'alotcha": 'Behaaloscha', "Sh'lach": 'Shelach',
  Korach: 'Korach', Chukat: 'Chukas', Balak: 'Balak', Pinchas: 'Pinchas', Matot: 'Mattos', Masei: 'Masei',
  Devarim: 'Devarim', Vaetchanan: "Va'eschanan", Eikev: 'Eikev', "Re'eh": "Re'eh", Shoftim: 'Shoftim',
  'Ki Teitzei': 'Ki Seitzei', 'Ki Tavo': 'Ki Savo', Nitzavim: 'Nitzavim', Vayeilech: 'Vayeilech', "Ha'azinu": 'Haazinu',
  'Vezot Haberakhah': "V'zos Habracha",
};
function parshaName(n) {
  const k = String(n).replace(/[’‘]/g, "'");
  return PARSHA_ASHK[k] || k;
}

// This week's parsha: the one read on the coming Shabbos (today, on Shabbos).
function parshaOf(nowMs, tz = 'America/New_York', il = false) {
  const { Sedra } = require('@hebcal/core');
  const day = localDay(nowMs, tz);
  const ahead = (6 - day.w + 7) % 7;
  const sat = new HDate(new Date(Date.UTC(day.y, day.m - 1, day.d + ahead, 12)));
  const r = new Sedra(sat.getFullYear(), il).lookup(sat);
  if (!r || r.chag || !Array.isArray(r.parsha) || !r.parsha.length) {
    // Shabbos Chol Hamoed has its own reading, not a weekly parsha.
    const evs = HebrewCalendar.getHolidaysOnDate(sat, il) || [];
    const cm = evs.map((e) => String(e.render('ashkenazi')).replace(/[’‘]/g, "'")).find((n) => /CH''M/.test(n));
    if (cm) return `This Shabbos is Shabbos Chol Hamoed ${/^Sukk/.test(cm) ? 'Sukkos' : 'Pesach'}.`;
    return 'This Shabbos is Yom Tov, so there is no weekly parsha.';
  }
  // A double parsha is said as one name: Parshas Chukas-Balak.
  return `This week's parsha is Parshas ${r.parsha.map(parshaName).join('-')}.`;
}
// "When is Chanukah": the next one, from the same calendar (owner, T13).
const WHEN = [
  [/\b(chanuka|chanukah|hanuka|hanukkah|chanike)\b/, /^Chanukah: 1 Candle$/, 'night'],
  [/\bshushan purim\b/, /^Shushan Purim$/],
  [/\bpurim\b/, /^Purim$/],
  [/\brosh chodesh\b/, /^Rosh Chodesh /],
  [/\b(pesach|passover|peisach)\b/, /^Pesach I$/, 'eve'],
  [/\b(shavuos|shavuot|shavuous)\b/, /^Shavuos I$/, 'eve'],
  [/\b(rosh hashana|rosh hashanah|rosh hashono)\b/, /^Rosh Hashana \d/, 'eve'],
  [/\b(yom kippur|yom kipur)\b/, /^Yom Kippur$/, 'eve'],
  [/\b(simchas torah|simchat torah)\b/, /^Simchas Torah$/, 'eve'],
  [/\b(sukkos|sukkot|succos|sukkoth)\b/, /^Sukkos I$/, 'eve'],
  [/\b(tu bishvat|tu b shvat|tu beshvat)\b/, /^Tu BiShvat$/],
  [/\b(lag baomer|lag b omer)\b/, /^Lag BaOmer$/],
  [/\b(tisha b ?av|tisha bav|tishabav)\b/, /^Tish.a B.Av$/, 'fast'],
];
function whenIs(q, nowMs, tz = 'America/New_York', il = false) {
  const t = String(q || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ');
  const w = WHEN.find(([re]) => re.test(t));
  if (!w) return '';
  const today = localDay(nowMs, tz);
  const start = new Date(Date.UTC(today.y, today.m - 1, today.d));
  const evs = HebrewCalendar.calendar({ start, end: new Date(start.getTime() + 400 * 864e5), il, locale: 'ashkenazi' });
  const hits = evs.filter((e) => w[1].test(e.render('ashkenazi')));
  if (!hits.length) return '';
  const first = hits[0].getDate().greg();
  const days = [first];
  // Rosh Chodesh is sometimes two days.
  if (/Rosh Chodesh/.test(hits[0].render('ashkenazi')) && hits[1] && hits[1].render('ashkenazi') === hits[0].render('ashkenazi')) days.push(hits[1].getDate().greg());
  const fmt = (d) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(d.getUTCFullYear() !== today.y ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  const isToday = first.getTime() === start.getTime();
  const name = sayMonths(holidayName(hits[0].render('ashkenazi')));
  if (w[2] === 'night') return `${isToday ? 'Tonight' : 'On the night of ' + fmt(first)}, the first Chanukah candle is lit.`;
  const when = isToday ? 'today' : days.length > 1 ? `${fmt(days[0])} and ${fmt(days[1])}` : fmt(first);
  return `${name.charAt(0).toUpperCase() + name.slice(1)} is ${when}.${w[2] === 'eve' && !isToday ? ' It begins the night before, at candle lighting.' : w[2] === 'fast' && !isToday ? ' The fast begins at sunset the night before.' : ''}`;
}

module.exports = { whenIs, PARSHA_ASHK, parshaName, nextFast, parshaOf, holidayName, sayMonths, dayInfo, sayZmanim, sayNext, upcoming, sayDayNote, sayClock, atClock, localDay, tzOf, window };
