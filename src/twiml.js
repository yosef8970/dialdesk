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

function say(text, opts = {}) {
  const voice = opts.voice || 'Polly.Joanna-Neural';
  const rate = RATES[opts.rate ?? 2] || '100%';
  const body = rate === '100%' ? esc(text) : `<prosody rate="${rate}">${esc(text)}</prosody>`;
  return `<Say${attrs({ voice })}>${body}</Say>`;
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

module.exports = { esc, say, pause, gather, redirect, hangup, dial, response };
