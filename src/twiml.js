'use strict';
// Minimal TwiML builder. Every piece of text is XML-escaped, so email
// content can never inject TwiML verbs or attributes.

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Strip control characters that are invalid in XML 1.0.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
}

function attrs(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
}

// rate: 'slow' | 'medium' | 'fast' ... mapped to SSML prosody percentages.
const RATES = { 0: '75%', 1: '90%', 2: '100%', 3: '115%' };

// Hebrew letters can't be read by the English voice. Parts in Hebrew are
// read by Twilio's Hebrew voice (Google, he-IL, from Twilio's voice list),
// or, with hebrewVoice 'off', replaced by "This part is in Hebrew."
const HEB_RUN = /[\u0590-\u05FF][\u0590-\u05FF\s\d.,:;!?'"()\-\u05F3\u05F4]*/g;
// How the English voice should say Hebrew and Yiddish words, in shul
// names, prayers and zmanim, the way a frum caller says them (Ashkenazi by
// default, Sephardi when chosen in Settings): the list, the short forms
// and the speech hints are in src/hebrew-words.js.
const HW = require('./hebrew-words');
// One-word sounds, Ashkenazi (kept for older callers and tests).
const SOUNDS = Object.fromEntries(HW.WORDS.filter((w) => !w.word.includes(' ')).map((w) => [w.word, w.ipa]));
// Clock times ("7:12 A M", "7 P M", "6:30 a.m."). In a line with two or
// more (a zmanim or minyan list) each gets a short pause around it.
const CLOCK_RE = /\b\d{1,2}(?::\d{2})?\s?(?:[AaPp] ?\.?[Mm]\b\.?)/g;
const BREAK = '<break time="300ms"/>';
// Keep every Polly line under 3,000 characters (Twilio's limit is higher;
// this leaves room).
const MAX_LINE = 3000;
// Raw text in; escaped text out, each known word marked for the voice.
function markRaw(t, opts = {}) {
  const { re, map } = HW.matcher(opts.dialect, opts.fixes);
  const times = (t.match(CLOCK_RE) || []).length >= 2 && opts.breaks !== false;
  const all = times ? new RegExp(`${re.source}|${CLOCK_RE.source}`, 'gi') : new RegExp(re.source, 'gi');
  let out = '';
  let at = 0;
  for (const m of t.matchAll(all)) {
    out += esc(t.slice(at, m.index));
    const w = m[0];
    const hit = map.get(w.toLowerCase().replace(/\s+/g, ' '));
    if (!hit) out += `${BREAK}${esc(w)}${BREAK}`;
    else if (hit.sayAs) out += `<sub alias="${esc(hit.sayAs)}">${esc(w)}</sub>`;
    else {
      const ws = w.split(/(\s+)/);
      const ph = hit.ipa.split(' ');
      let k = 0;
      out += ws.map((x) => (/^\s+$/.test(x) ? x : `<phoneme alphabet="ipa" ph="${esc(ph[k++] || ph[ph.length - 1])}">${esc(x)}</phoneme>`)).join('');
    }
    at = m.index + w.length;
  }
  return out + esc(t.slice(at));
}
function say(text, opts = {}) {
  // The name is said as two words, "Dial jet" (owner, Part 0).
  text = String(text ?? '').replace(/\bDialjet\b/g, 'Dial jet');
  const voice = opts.voice || 'Polly.Joanna-Neural';
  const rate = RATES[opts.rate ?? 2] || '100%';
  // Only Amazon Polly voices get the sound marks (the basic voices take no
  // SSML at all).
  const polly = /^Polly\./.test(voice);
  const mark = polly && opts.sounds !== false ? (x) => markRaw(x, opts) : esc;
  // Louder (owner, R2): Polly's prosody volume, "loud" or "x-loud".
  const vol = polly ? ({ 1: 'loud', 2: 'x-loud' })[opts.volume] || '' : '';
  const wrap = (inner) => (rate === '100%' && !vol ? inner : `<prosody${rate === '100%' ? '' : ` rate="${rate}"`}${vol ? ` volume="${vol}"` : ''}>${inner}</prosody>`);
  // One English line, split at sentence ends if it would be too long.
  const lines = (t) => {
    const inner = wrap(mark(t));
    if (inner.length <= MAX_LINE || t.length < 40) return [inner];
    const mid = Math.floor(t.length / 2);
    let cut = -1;
    for (const m of t.matchAll(/[.!?;,]\s+/g)) if (cut < 0 || Math.abs(m.index - mid) < Math.abs(cut - mid)) cut = m.index + m[0].length;
    if (cut <= 0 || cut >= t.length) cut = t.lastIndexOf(' ', mid) > 0 ? t.lastIndexOf(' ', mid) + 1 : mid;
    return [...lines(t.slice(0, cut)), ...lines(t.slice(cut))];
  };
  const en = (t) => lines(t).map((x) => `<Say${attrs({ voice })}>${x}</Say>`).join('');
  const t = polly ? HW.expand(text) : String(text ?? '');
  if (!/[\u0590-\u05FF]/.test(t)) return en(t);
  const heb = opts.hebrewVoice === undefined ? 'Google.he-IL-Wavenet-A' : opts.hebrewVoice;
  const parts = [];
  let at = 0;
  for (const m of t.matchAll(HEB_RUN)) {
    if (m.index > at) parts.push({ en: t.slice(at, m.index) });
    parts.push({ he: m[0].trim() });
    at = m.index + m[0].length;
  }
  if (at < t.length) parts.push({ en: t.slice(at) });
  if (!heb || heb === 'off') {
    const joined = parts.map((p) => (p.he ? ' This part is in Hebrew. ' : p.en)).join('').replace(/(This part is in Hebrew\.\s*)+/g, 'This part is in Hebrew. ').replace(/\s+/g, ' ').trim();
    return en(joined);
  }
  return parts.filter((p) => (p.he || p.en || '').trim()).map((p) => (p.he ? `<Say${attrs({ voice: heb, language: 'he-IL' })}>${esc(p.he)}</Say>` : en(p.en))).join('');
}

// Speech hints (tester, Dec 23): only words that fit the screen, and a
// short list. The Hebrew and Yiddish words go only to the minyan and zmanim
// screens (opts.hebrew); a long list of unrelated words hurts recognition.
// Owner, Dec 24 (A4): at most 50 a screen. Minyan and zmanim screens: up
// to 25 of the screen's own words, then the most useful Hebrew words, 60 in
// all. Deepgram's nova-3 takes a short list of "keyterms"; a long list can
// make the speech step fail, so no screen ever sends more than 60.
const MAX_HINTS = 50;
const MAX_HEBREW_HINTS = 60;
const MAX_OWN_ON_HEBREW = 25;
const HEBREW_FIRST = ['Shacharis', 'Mincha', 'Maariv', 'Minyan', 'Minyanim', 'Zmanim', 'Shul', 'Shuls', 'Shkia', 'Netz', 'Alos', 'Chatzos', 'Tzeis', 'Plag Hamincha', 'Sof Zman', 'Krias Shema', 'Mincha Gedola', 'Mincha Ketana', 'Vasikin', 'Rabbeinu Tam', 'Shabbos', 'Motzei', 'Erev', 'Havdalah', 'Rosh Chodesh', 'Mussaf', 'Selichos', 'Daven', 'Davening', 'Bais', 'Beis', 'Medrash', 'Kollel', 'Shtiebel', 'Yeshiva', 'Sefard', 'Ashkenaz', 'Chabad', 'Satmar', 'Bobov', 'Belz', 'Vizhnitz', 'Skver', 'Karlin Stolin', 'Agudas', 'Kehillas', 'Tiferes', 'Ahavas', 'Anshei', 'Bnei', 'Ohr', 'Khal', 'Toras', 'Shaarei', 'Yisroel', 'Chaim', 'Breslov', 'Spinka', 'Munkatch', 'Klausenburg'];
function speechHints(own, hebrew) {
  let mine = String(own || '').split(',').map((h) => h.trim().slice(0, 100)).filter(Boolean);
  if (hebrew) mine = mine.slice(0, MAX_OWN_ON_HEBREW);
  const seen = new Set();
  const out = [];
  for (const h of [...mine, ...(hebrew ? HEBREW_FIRST : [])]) {
    const k = h.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
    if (out.length >= (hebrew ? MAX_HEBREW_HINTS : MAX_HINTS)) break;
  }
  return out.join(',');
}

function pause(seconds = 1) {
  return `<Pause${attrs({ length: seconds })}/>`;
}

// Gather wraps prompts so any keypress interrupts playback (barge-in).
// The speech models (owner, Dec 23: "yes 2.5", 2.5 cents a spoken answer):
// Deepgram Nova 3 for everything said in words, and Google's phone-call
// model for spelling, which it reads letter by letter. Either can be
// changed in Twilio: DIALDESK_SPEECH_MODEL (words), DIALDESK_SPELL_MODEL;
// "default" goes back to Twilio's own pick.
function pickModel(name, fallback) {
  const m = String(process.env[name] || fallback).trim();
  return m && m !== 'default' ? m : undefined;
}
function speechModel(kind) {
  return kind === 'spell' ? pickModel('DIALDESK_SPELL_MODEL', 'googlev2_telephony') : pickModel('DIALDESK_SPEECH_MODEL', 'deepgram_nova-3');
}

// Room to speak (tester S2): never "auto", which stops at the first breath.
// Silence that ends an answer: 2 seconds; long answers (an address, an
// email, a question) 3; spelling 4, so every letter is heard. 8 seconds to
// start talking. Speaking during the prompt stops it (barge-in).
function gather(inner, opts) {
  const speech = !!(opts.input && opts.input.includes('speech'));
  const kind = opts.speechKind || '';
  const model = speech ? speechModel(kind) : undefined;
  const want = kind === 'spell' ? 4 : opts.long ? 3 : 2;
  let st;
  if (speech) {
    const n = Number(opts.speechTimeout);
    st = opts.speechTimeout === 'auto' || opts.speechTimeout === undefined || !Number.isFinite(n) ? want : Math.max(n, want);
  }
  const startWait = opts.quick ? 3 : 8;
  const a = {
    input: opts.input || 'dtmf',
    action: opts.action,
    method: 'POST',
    numDigits: opts.numDigits,
    finishOnKey: opts.finishOnKey,
    timeout: speech ? Math.max(opts.quick ? 0 : (opts.timeout ?? 6), startWait) : (opts.timeout ?? 6),
    actionOnEmptyResult: opts.actionOnEmptyResult ? 'true' : undefined,
    speechTimeout: st,
    speechModel: model,
    profanityFilter: speech ? 'false' : undefined,
    hints: speech ? (kind === 'spell' ? ['$OOV_CLASS_ALPHANUMERIC_SEQUENCE', speechHints(opts.hints, false)].filter(Boolean).join(',') : speechHints(opts.hints, !!opts.hebrew)) || undefined : undefined,
    language: speech ? 'en-US' : undefined,
  };
  return `<Gather${attrs(a)}>${inner}</Gather>`;
}

function redirect(url) {
  return `<Redirect method="POST">${esc(url)}</Redirect>`;
}

function hangup() {
  return '<Hangup/>';
}

// Connects the caller to another phone number. When that call ends,
// Twilio posts to action, so the caller comes back to Dialjet.
function dial(number, opts = {}) {
  const a = { action: opts.action, method: 'POST', timeLimit: opts.timeLimit, callerId: opts.callerId };
  return `<Dial${attrs(a)}><Number>${esc(number)}</Number></Dial>`;
}

function response(...parts) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${parts.join('')}</Response>`;
}

module.exports = { SOUNDS, HINTS: HW.HINTS, MAX_LINE, speechModel, speechHints, markRaw, esc, say, pause, gather, redirect, hangup, dial, response };
