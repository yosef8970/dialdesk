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
// names, prayers and zmanim, the way a frum caller says them (Ashkenazi):
// "Bais Medrash", "Yisroel", "Mincha". Only English sound symbols from
// Amazon Polly's en-US table are used: one it does not know would make
// Twilio skip the whole sentence (test/pronounce.test.js checks each one).
// The "ch" of Chaim and Mincha is said as an h, the closest English sound.
const SOUNDS = {
  bais: 'beɪs', beis: 'beɪs', medrash: 'ˈmɛd.rəʃ', hamedrash: 'hɑˈmɛd.rəʃ', yisroel: 'ˈjɪs.rɔɪ.əl',
  kehillas: 'kəˈhɪ.ləs', kehilas: 'kəˈhɪ.ləs', tiferes: 'ˈtɪ.fə.rəs', ahavas: 'ɑˈhɑ.vəs', agudas: 'ɑˈgʊ.dəs', anshei: 'ˈɑn.ʃeɪ',
  toras: 'ˈtɔɪ.rəs', emes: 'ˈɛ.məs', shaarei: 'ˈʃɑ.ə.reɪ', kneses: 'ˈknɛ.səs', adas: 'ˈɑ.dəs', bnei: 'bəˈneɪ',
  ohr: 'ɔr', chabad: 'hʌˈbɑd', chaim: 'ˈhaɪ.ɪm', chayim: 'ˈhaɪ.ɪm', shul: 'ʃʊl', shuls: 'ʃʊlz',
  shacharis: 'ˈʃɑ.hə.rɪs', mincha: 'ˈmɪn.hə', maariv: 'ˈmɑ.ə.rɪv', kollel: 'koʊˈleɪl',
  minyan: 'ˈmɪn.jən', minyanim: 'ˌmɪn.jɑˈnim', shtiebel: 'ˈʃti.bəl', shtiebels: 'ˈʃti.bəlz', yeshiva: 'jəˈʃi.və',
  sefard: 'səˈfɑrd', ashkenaz: 'ˈɑʃ.kə.nɑz', zmanim: 'zmɑˈnim', satmar: 'ˈsɑt.mɑr', bobov: 'ˈbɔ.bɔv',
  belz: 'bɛlts', vizhnitz: 'ˈvɪʒ.nɪts', skver: 'skvɪr', spinka: 'ˈspɪŋ.kə', karlin: 'ˈkɑr.lɪn',
  munkatch: 'ˈmʊn.kɑtʃ', klausenburg: 'ˈklaʊ.zən.bʊrg', pupa: 'ˈpʊ.pɑ', sheiris: 'ˈʃeɪ.rɪs', shearis: 'ˈʃeɪ.rɪs',
  chesed: 'ˈhɛ.səd', yosef: 'ˈjoʊ.səf', ohel: 'ˈoʊ.həl', tefilla: 'tə.fɪˈlɑ', tefillah: 'tə.fɪˈlɑ',
  netz: 'nɛts', shkia: 'ʃkiˈjɑ', shkiah: 'ʃkiˈjɑ', mussaf: 'ˈmʊ.səf', daven: 'ˈdɑ.vən', davening: 'ˈdɑ.və.nɪŋ',
};
// Amazon writes the English r as ɹ.
for (const k of Object.keys(SOUNDS)) SOUNDS[k] = SOUNDS[k].replace(/r/g, 'ɹ');
const SOUND_RE = new RegExp(`\\b(${Object.keys(SOUNDS).join('|')})\\b`, 'gi');
// Escaped text in, the same text with each known word marked for the voice.
const sounds = (t) => t.replace(SOUND_RE, (w) => `<phoneme alphabet="ipa" ph="${SOUNDS[w.toLowerCase()]}">${w}</phoneme>`);
function say(text, opts = {}) {
  const voice = opts.voice || 'Polly.Joanna-Neural';
  const rate = RATES[opts.rate ?? 2] || '100%';
  // Only Amazon Polly voices get the sound marks (the basic voices take no
  // SSML at all).
  const mark = /^Polly\./.test(voice) && opts.sounds !== false ? sounds : (x) => x;
  const one = (t) => (rate === '100%' ? mark(esc(t)) : `<prosody rate="${rate}">${mark(esc(t))}</prosody>`);
  const t = String(text ?? '');
  if (!/[\u0590-\u05FF]/.test(t)) return `<Say${attrs({ voice })}>${one(t)}</Say>`;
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
    return `<Say${attrs({ voice })}>${one(joined)}</Say>`;
  }
  return parts.filter((p) => (p.he || p.en || '').trim()).map((p) => (p.he ? `<Say${attrs({ voice: heb, language: 'he-IL' })}>${esc(p.he)}</Say>` : `<Say${attrs({ voice })}>${one(p.en)}</Say>`)).join('');
}

function pause(seconds = 1) {
  return `<Pause${attrs({ length: seconds })}/>`;
}

// Gather wraps prompts so any keypress interrupts playback (barge-in).
function gather(inner, opts) {
  const a = {
    input: opts.input || 'dtmf',
    action: opts.action,
    method: 'POST',
    numDigits: opts.numDigits,
    finishOnKey: opts.finishOnKey,
    timeout: opts.timeout ?? 6,
    actionOnEmptyResult: opts.actionOnEmptyResult ? 'true' : undefined,
    speechTimeout: opts.speechTimeout,
    hints: opts.hints ? String(opts.hints).slice(0, 2000) : undefined,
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
// Twilio posts to action, so the caller comes back to Dialdesk.
function dial(number, opts = {}) {
  const a = { action: opts.action, method: 'POST', timeLimit: opts.timeLimit, callerId: opts.callerId };
  return `<Dial${attrs(a)}><Number>${esc(number)}</Number></Dial>`;
}

function response(...parts) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${parts.join('')}</Response>`;
}

module.exports = { SOUNDS, esc, say, pause, gather, redirect, hangup, dial, response };
