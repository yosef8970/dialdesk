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
  const wrap = (inner) => (rate === '100%' ? inner : `<prosody rate="${rate}">${inner}</prosody>`);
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

// Speech hints: the caller's own (names, stores) first, then the Hebrew
// and Yiddish words. Twilio takes up to 500 entries of up to 100 letters.
function speechHints(own) {
  const mine = String(own || '').split(',').map((h) => h.trim().slice(0, 100)).filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const h of [...mine, ...HW.HINTS]) {
    const k = h.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
    if (out.length >= 500) break;
  }
  return out.join(',');
}

function pause(seconds = 1) {
  return `<Pause${attrs({ length: seconds })}/>`;
}

// Gather wraps prompts so any keypress interrupts playback (barge-in).
// The speech model (owner, Dec 23: "yes 2.5"): Google's model made for
// phone calls, 2.5 cents a spoken answer instead of 2. DIALDESK_SPEECH_MODEL
// =default goes back to Twilio's own pick.
function speechModel() {
  const m = String(process.env.DIALDESK_SPEECH_MODEL || 'googlev2_telephony').trim();
  return m && m !== 'default' ? m : undefined;
}

function gather(inner, opts) {
  const speech = !!(opts.input && opts.input.includes('speech'));
  const model = speech ? speechModel() : undefined;
  const a = {
    input: opts.input || 'dtmf',
    action: opts.action,
    method: 'POST',
    numDigits: opts.numDigits,
    finishOnKey: opts.finishOnKey,
    timeout: opts.timeout ?? 6,
    actionOnEmptyResult: opts.actionOnEmptyResult ? 'true' : undefined,
    // A chosen model does not take "auto": a 2 second pause ends an answer.
    speechTimeout: model && (opts.speechTimeout === 'auto' || opts.speechTimeout === undefined) ? 2 : opts.speechTimeout,
    speechModel: model,
    hints: opts.input && opts.input.includes('speech') ? speechHints(opts.hints) : undefined,
    language: opts.input && opts.input.includes('speech') ? 'en-US' : undefined,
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

module.exports = { SOUNDS, HINTS: HW.HINTS, MAX_LINE, speechHints, markRaw, esc, say, pause, gather, redirect, hangup, dial, response };
