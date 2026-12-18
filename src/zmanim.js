'use strict';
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
function holidayName(raw) {
  let t = String(raw || '').replace(/[’‘]/g, "'").replace(/\s+\d{4}$/, '');
  t = t.replace(/\bTa'anis\b/g, 'Taanis').replace(/\bTish'a B'Av\b/g, "Tisha B'Av").replace(/\bAsara B'Teves\b/g, "Asara B'Teves");
  t = t.replace(/\bCH''M\b/g, 'Chol HaMoed');
  const cm = / \(Chol HaMoed\)$/.test(t);
  t = t.replace(/ \(Chol HaMoed\)$/, '');
  const m = t.match(/^(.*?)\s+(VIII|VII|VI|IV|V|III|II|I)$/);
  if (m) t = `the ${DAYS[ROMAN[m[2]]]} day of ${m[1]}`;
  if (cm) t += ', Chol HaMoed';
  return t;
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
  const names = evs.filter((e) => !(e.getFlags() & (flags.MODERN_HOLIDAY | flags.USER_EVENT))).map((e) => holidayName(e.render('ashkenazi'))).slice(0, 3);
  const yomTov = has(flags.CHAG);
  const erev = day.w === 5 || has(flags.EREV) || evs.some((e) => /^Erev /.test(e.getDesc()));
  return {
    tz, day, t, il,
    hebrew: hd.render('ashkenazi').replace(/’/g, "'"),
    events: names,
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

function sayDayNote(info) {
  const bits = [];
  if (info.events.length) bits.push(`Today is ${info.events.join(', and ')}.`);
  else if (info.shabbos) bits.push('Today is Shabbos.');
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

module.exports = { holidayName, dayInfo, sayZmanim, sayDayNote, sayClock, atClock, localDay, tzOf, window };
