'use strict';
const { timed } = require('./net');
const { badText } = require('./decency');
// Read-only Gmail access (scope: gmail.readonly). Reading a message through
// the API never changes its unread status, and this scope cannot modify,
// send or delete anything.

const { bodyToSpeech } = require('./clean');

// Email home: key 1 hears new (unread) mail. These are the folders (Email, then 3).
const NEW_MAIL = 'in:inbox is:unread';
const SECTIONS = [
  { key: 1, name: 'Important', q: 'in:inbox (is:starred OR (is:important -category:promotions -category:social -category:forums -subject:(offer OR offers OR sale OR deal OR deals OR discount OR coupon OR promo OR "percent off" OR "free shipping" OR savings OR webinar OR newsletter OR "limited time" OR exclusive OR "last chance" OR reward OR rewards))) newer_than:30d' },
  { key: 2, name: 'Personal', q: 'in:inbox category:primary' },
  { key: 3, name: 'Bills', q: 'in:inbox (bill OR invoice OR statement OR "payment due" OR "amount due" OR autopay) newer_than:60d' },
  { key: 4, name: 'Orders and deliveries', q: 'in:inbox (category:purchases OR order OR shipped OR delivery OR tracking) newer_than:60d' },
  { key: 5, name: 'Promotions', q: 'category:promotions' },
  { key: 6, name: 'All mail', q: 'in:inbox' },
  { key: 7, name: 'Sent', q: 'in:sent' },
];

const MAX_LIST = 50;

function makeGmail({ clientId, clientSecret, refreshToken, fetchImpl = fetch, tokenUrl = 'https://oauth2.googleapis.com/token', apiBase = 'https://gmail.googleapis.com/gmail/v1/users/me' }) {
  fetchImpl = timed(fetchImpl);
  let cached = null; // { token, exp }

  async function accessToken() {
    if (cached && cached.exp > Date.now() + 60_000) return cached.token;
    const res = await fetchImpl(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }).toString(),
    });
    if (!res.ok) throw new GmailError('auth', res.status);
    const j = await res.json();
    cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
    return cached.token;
  }

  async function api(path) {
    const res = await fetchImpl(`${apiBase}${path}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
    if (!res.ok) throw new GmailError('api', res.status);
    return res.json();
  }

  // Returns { ids, more }: up to MAX_LIST newest message ids.
  async function list(q) {
    const j = await api(`/messages?maxResults=${MAX_LIST}&q=${encodeURIComponent(q)}`);
    return { ids: (j.messages || []).map((m) => m.id), more: Boolean(j.nextPageToken) };
  }

  async function get(id) {
    if (!/^[0-9a-zA-Z]{6,40}$/.test(id)) throw new GmailError('bad-id', 400);
    return parseMessage(await api(`/messages/${id}?format=full`));
  }

  return { list, get };
}

class GmailError extends Error {
  constructor(kind, status) {
    super(`gmail ${kind} ${status}`);
    this.kind = kind;
    this.status = status;
  }
}

function header(msg, name) {
  const h = (msg.payload?.headers || []).find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h ? h.value : '';
}

function decodeB64(data) {
  return Buffer.from(String(data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function walk(part, acc) {
  if (!part) return acc;
  const mime = (part.mimeType || '').toLowerCase();
  if (part.filename && part.filename.length) {
    acc.attachments.push(part.filename);
  } else if (mime === 'text/plain' && part.body?.data && !acc.plain) {
    acc.plain = decodeB64(part.body.data);
  } else if (mime === 'text/html' && part.body?.data && !acc.html) {
    acc.html = decodeB64(part.body.data);
  }
  (part.parts || []).forEach((p) => walk(p, acc));
  return acc;
}

// The sender's real address ("jane@example.com"), lower case, or ''.
function addrOf(from) {
  const s = String(from || '');
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(s) || /([^\s<>"]+@[^\s<>"]+)/.exec(s);
  return m ? m[1].toLowerCase().replace(/[^a-z0-9@._+-]/g, '') : '';
}

function speakableFrom(from) {
  // "Jane Doe <jane@example.com>" -> "Jane Doe"; bare address -> "jane at example.com"
  const m = String(from).match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (m && m[1].trim()) return m[1].trim();
  return String(from).replace(/[<>]/g, '').replace('@', ' at ').trim() || 'an unknown sender';
}

// Emails that look indecent (spam) are never read out: the caller hears
// that one is hidden, and can see it on the computer.
function hideIndecent(m) {
  if (!badText(`${m.subject} ${m.from} ${String(m.text || '').slice(0, 3000)}`)) return m;
  return { ...m, subject: 'a message that may not be appropriate', text: 'This email was hidden because it may not be appropriate. You can see it on your computer.', attachments: [], hidden: true };
}

function parseMessage(msg) {
  const parts = walk(msg.payload, { plain: '', html: '', attachments: [] });
  const text = parts.plain ? bodyToSpeech(parts.plain, false) : bodyToSpeech(parts.html || msg.snippet || '', Boolean(parts.html));
  return hideIndecent({
    id: msg.id,
    from: speakableFrom(header(msg, 'From')),
    fromAddr: addrOf(header(msg, 'From')),
    auth: (msg.payload?.headers || []).filter((x) => x.name.toLowerCase() === 'authentication-results').map((x) => x.value).join('; ').slice(0, 3000),
    subject: header(msg, 'Subject').trim() || 'no subject',
    date: Number(msg.internalDate) || Date.parse(header(msg, 'Date')) || 0,
    attachments: parts.attachments,
    text,
    links: require('./packages').trackLinks(`${parts.plain} ${parts.html}`),
    unread: (msg.labelIds || []).includes('UNREAD'),
  });
}

module.exports = { makeGmail, parseMessage, hideIndecent, speakableFrom, addrOf, SECTIONS, NEW_MAIL, MAX_LIST, GmailError };
