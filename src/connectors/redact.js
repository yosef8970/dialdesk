'use strict';
// One redactor for everything that leaves a connector, goes to the AI
// summary, or is written to a log. Dialdesk never says, stores, logs or
// sends to an AI: a security code, a password, a full account or card
// number, or a Social Security number.

const { luhn } = require('../cardcheck');

const CODE_SAY = 'not read';
// "code 123456", "OTP: 4821", "verification code is 55 21 90", "passcode 9X7K2"
const CODE_WORDS = '(?:(?:security|verification|confirmation|sign[- ]?in|login|log[- ]in|one[- ]time|access|authentication|auth|2fa|mfa)\\s+)?(?:code|codes|otp|passcode|pass code|pin)';
const CODE_VALUE = '(?:[A-Z]-)?\\d(?:[ -]?\\d){3,9}\\b|\\b(?=[A-Z0-9]*\\d[A-Z0-9]*\\d[A-Z0-9]*\\d)[A-Z0-9]{4,10}\\b';
const CODE_RE = new RegExp(`\\b(${CODE_WORDS})(?:\\s*(?:is|was|:|#|-|=)\\s*|\\s+)(${CODE_VALUE})`, 'gi');
// "123456 is your code", "G-482913 is your Google verification code"
const CODE_FIRST = /\b(?:[A-Z]-)?\d{4,8}\b(?=\s+is\s+your\b[^.\n]{0,40}\b(?:code|otp|passcode|pin)\b)/gi;
const PASSWORD_RE = /\b(password|passwd|pwd)(\s*(?:is|was|:|=)?\s*)\S+/gi;
const SSN_RE = /\b\d{3}[- ]\d{2}[- ]\d{4}\b/g;
const CARD_RE = /\b(?:\d{4}[ -]?){3}\d{1,7}\b/g;
// Account, routing or other long numbers: keep only the last 4 digits.
const LONG_RE = /\b\d(?:[\d -]{3,}\d)\b/g;

function lastFour(digits) { return `ending in ${digits.slice(-4).split('').join(' ')}`; }

// Codes, passwords, SSNs and card numbers. Used on everything Dialdesk
// reads out loud (email, subjects, summaries, attachments).
function redactSecrets(text) {
  if (text == null) return text;
  let t = String(text);
  t = t.replace(PASSWORD_RE, (m, w) => `${w} (hidden)`);
  t = t.replace(CODE_FIRST, 'a security code');
  t = t.replace(CODE_RE, (m, w) => `${w} (${CODE_SAY})`);
  t = t.replace(SSN_RE, '(a Social Security number)');
  t = t.replace(CARD_RE, (m) => { const d = m.replace(/\D/g, ''); return d.length >= 13 && luhn(d) ? '(a card number)' : m; });
  return t;
}

// Everything above, and long account-like numbers cut to their last 4
// digits. Used on connector output, AI input and logs.
function redact(text) {
  if (text == null) return text;
  let t = redactSecrets(text);
  t = t.replace(LONG_RE, (m) => {
    const d = m.replace(/\D/g, '');
    // Dates, amounts, years, ZIP codes and phone numbers stay; 9 digits and more are account-like.
    return d.length >= 9 && !/^1?\d{10}$/.test(d) ? lastFour(d) : m;
  });
  return t;
}

// True if the text still holds something that must never be said or kept.
function unsafe(text) {
  const t = String(text || '');
  if (SSN_RE.test(t)) { SSN_RE.lastIndex = 0; return true; }
  SSN_RE.lastIndex = 0;
  const cards = t.match(CARD_RE) || [];
  if (cards.some((m) => { const d = m.replace(/\D/g, ''); return d.length >= 13 && luhn(d); })) return true;
  if (/\b(password|passwd)\s*(?:is|:|=)\s*\S+/i.test(t)) return true;
  CODE_RE.lastIndex = 0;
  const hit = CODE_RE.test(t); CODE_RE.lastIndex = 0; if (hit) return true;
  CODE_FIRST.lastIndex = 0; const first = CODE_FIRST.test(t); CODE_FIRST.lastIndex = 0; if (first) return true;
  return false;
}

module.exports = { redact, redactSecrets, unsafe, CODE_SAY };
