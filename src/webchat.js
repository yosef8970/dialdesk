'use strict';
const { timed } = require('./net');
// Website live chat by phone (Ask anything, key 3). A company's chat box
// needs a web browser, so a hidden browser runs as a GitHub Action in the
// owner's private repository (runner/chat-runner.js). Dialdesk starts it,
// then passes messages both ways through Twilio Sync:
//   chat:<id>      what to open, and the chat's secret (written once, by the phone)
//   chatin:<id>    what the caller said, in order (phone writes)
//   chatform:<id>  answers to the chat's start form (phone writes)
//   chatend:<id>   the caller ended the chat (phone writes)
//   chatping:<id>  the caller is still on the line (phone writes)
//   chatout:<id>   state, the agent's messages, form questions (browser writes)
// The browser reaches Dialdesk only with the chat's own random secret.
// Only chats that need no log-in. Dialdesk never types passwords, PINs,
// one-time codes, Social Security or card numbers (see blocked()).
// Logs never hold what is said or which company.

const crypto = require('crypto');

const TTL = 2 * 3600;
const BAD_WORDS = /\b(pass ?words?|pass ?codes?|pins?|pin numbers?|security codes?|verification codes?|one[- ]time (?:codes?|passwords?)|otp|social security|ssn|cvv|cvc|card numbers?|routing numbers?|account numbers?|log ?in|user ?name)\b/i;

function luhn(d) {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

// True when a message looks like it holds something Dialdesk never types.
function blocked(text) {
  const t = String(text || '');
  if (BAD_WORDS.test(t)) return true;
  const runs = t.replace(/(\d)[\s-]+(?=\d)/g, '$1').match(/\d{9,19}/g) || [];
  return runs.some((r) => (r.length >= 13 && luhn(r)) || (r.length === 9 && /social|ssn/i.test(t)));
}

// The first https address in an answer, if it is a real web address.
function firstUrl(text) {
  const m = String(text || '').match(/https:\/\/[^\s<>"')\]]+/);
  if (!m) return null;
  try {
    const u = new URL(m[0].replace(/[.,;]+$/, ''));
    if (!/\./.test(u.hostname) || /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname)) return null;
    return u.toString().slice(0, 500);
  } catch { return null; }
}
const site = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

function newChat(url, company, now) {
  return { id: crypto.randomBytes(6).toString('hex'), k: crypto.randomBytes(16).toString('hex'), url, co: String(company || '').slice(0, 60), at: now };
}

// Start the hidden browser: a GitHub Actions run in the owner's repository.
async function startRunner({ token, repo, chat, base, fetchImpl }) {
  fetchImpl = timed(fetchImpl);
  const res = await fetchImpl(`https://api.github.com/repos/${repo}/actions/workflows/chat.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dialdesk', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { id: chat.id, k: chat.k, site: base } }),
  });
  return { ok: Boolean(res && (res.status === 204 || res.ok)), status: res ? res.status : 0 };
}

// A form question from the browser: a plain label, or { l: label, t: type,
// o: choices } for booking forms.
function cleanField(x) {
  if (typeof x === 'string') return x.replace(/[<>]/g, ' ').slice(0, 60);
  if (!x || typeof x !== 'object' || !x.l) return null;
  const t = /^(text|date|time|select)$/.test(x.t) ? x.t : 'text';
  const o = Array.isArray(x.o) ? x.o.slice(0, 9).map((y) => String(y).replace(/[<>]/g, ' ').slice(0, 40)).filter(Boolean) : [];
  return { l: String(x.l).replace(/[<>]/g, ' ').slice(0, 60), t, o };
}

// A day said on the phone ("today", "tomorrow", "Sunday", "December 20",
// "the 20th") as YYYY-MM-DD in New York time, never in the past. '' if unclear.
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function nyParts(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'long' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), w: DAYS.indexOf(String(p.weekday).toLowerCase()) };
}
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function spokenDate(text, nowMs = Date.now()) {
  const t = String(text || '').toLowerCase().replace(/(\d+)(st|nd|rd|th)\b/g, '$1');
  const today = nyParts(nowMs);
  const plus = (n) => { const p = nyParts(nowMs + n * 86400000); return ymd(p.y, p.m, p.d); };
  if (/\btoday|tonight|now\b/.test(t)) return ymd(today.y, today.m, today.d);
  if (/\btomorrow\b/.test(t)) return plus(1);
  const wd = DAYS.findIndex((d) => t.includes(d));
  if (wd >= 0) return plus(((wd - today.w + 7) % 7) || 7);
  const mi = MONTHS.findIndex((m) => new RegExp(`\\b${m.slice(0, 3)}`).test(t));
  const dn = (t.match(/\b([12]?\d|3[01])\b/) || [])[1];
  if (dn) {
    const d = Number(dn);
    let m = mi >= 0 ? mi + 1 : today.m; let y = today.y;
    if (mi < 0 && d < today.d) m += 1;
    if (m > 12) { m = 1; y += 1; }
    if (mi >= 0 && (m < today.m || (m === today.m && d < today.d))) y += 1;
    if (d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return '';
    return ymd(y, m, d);
  }
  return '';
}
// A time said on the phone ("3 30 pm", "noon", "10 in the morning") as HH:MM.
function spokenTime(text) {
  const t = String(text || '').toLowerCase().replace(/\./g, '').replace(/o'?clock/g, '');
  if (/\bnoon\b/.test(t)) return '12:00';
  if (/\bmidnight\b/.test(t)) return '00:00';
  const m = t.match(/\b(\d{1,2})(?:[:\s]?(\d{2}))?\b/);
  if (!m) return '';
  let h = Number(m[1]); const mi = Number(m[2] || 0);
  if (h > 23 || mi > 59) return '';
  const pm = /\bp ?m\b|afternoon|evening|night/.test(t); const am = /\ba ?m\b|morning/.test(t);
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (!pm && !am && h >= 1 && h <= 6) h += 12; // "at 3" means the afternoon
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

function same(a, b) {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// The browser's side of the website (/shop?p=chatjob and p=chatsync).
async function runnerRequest(params, { store, log = () => {} }) {
  const id = String(params.id || '');
  if (!/^[0-9a-f]{12}$/.test(id)) return { status: 404, body: '{}' };
  const chat = await store.get('chat:' + id).catch(() => null);
  if (!chat || !same(chat.k, params.k)) return { status: 404, body: '{}' };
  if (params.p === 'chatjob') return { status: 200, body: JSON.stringify({ url: chat.url, co: chat.co, mode: chat.mode === 'book' ? 'book' : 'chat', pre: chat.mode === 'book' ? (chat.pre || {}) : undefined }) };
  // chatsync: the browser reports; it gets back what the caller said.
  const prev = (await store.get('chatout:' + id).catch(() => null)) || { st: 'opening', out: [] };
  let add = [];
  try { add = JSON.parse(params.out || '[]'); } catch { add = []; }
  let form = prev.form || null;
  try { if (params.form) form = JSON.parse(params.form); } catch { /* keep */ }
  const st = /^(opening|form|ready|review|failed|closed)$/.test(params.st || '') ? params.st : prev.st;
  const fs = params.form ? Math.min(9, Math.max(1, Number(params.fs) || 1)) : (prev.fs || 1);
  const out = [...(prev.out || []), ...(Array.isArray(add) ? add : []).map((x) => String(x).replace(/[<>]/g, ' ').slice(0, 1500)).filter(Boolean)].slice(-60);
  const next = { st, out, form: Array.isArray(form) ? form.slice(0, 12).map(cleanField).filter(Boolean) : null, fs, why: String(params.why || prev.why || '').slice(0, 20), seen: Date.now() };
  await store.set('chatout:' + id, next, TTL);
  if (st !== prev.st) log('webchat', { step: 'runner-' + st, why: next.why || undefined });
  const [said, fv, end, ping] = await Promise.all(['chatin:', 'chatform:', 'chatend:', 'chatping:'].map((p) => store.get(p + id).catch(() => null)));
  return { status: 200, body: JSON.stringify({ in: Array.isArray(said) ? said : [], form: fv || null, end: Boolean(end), ping: Number(ping) || chat.at }) };
}

module.exports = { spokenDate, spokenTime, cleanField, blocked, luhn, firstUrl, site, newChat, startRunner, runnerRequest, TTL };
