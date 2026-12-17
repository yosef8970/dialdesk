'use strict';
// Package tracking read from order and shipping emails (Gmail read-only).
// No carrier accounts or paid tracking APIs. Each package is spoken as:
// who sent it, its latest status, the expected or delivery date when the
// email states one, and the carrier with the last 4 characters of the
// tracking number (the full number is never read aloud or logged).

// Only the subject line is searched, and ads and social mail are skipped,
// so an insurance payment or an airline email that says "on its way"
// somewhere in the text is not taken for a package.
const QUERY = 'newer_than:30d -category:promotions -category:social subject:(shipped OR delivered OR "out for delivery" OR "on its way" OR "on the way" OR arriving OR shipment OR tracking OR package OR delivery OR "order confirmation")';
const MAX_SCAN = 15;

const CARRIERS = [
  { name: 'U P S', re: /\b1Z[0-9A-Z]{16}\b/ },
  { name: 'Amazon Logistics', re: /\bTBA\d{12}\b/ },
  { name: 'U S P S', re: /\b(?:9[2-5]\d{20}|9[2-5]\d{24}|[A-Z]{2}\d{9}US)\b/ },
  { name: 'FedEx', re: /\b(?:\d{12}|\d{15})\b/, need: /fed\s?ex/i },
  { name: 'D H L', re: /\b\d{10}\b/, need: /\bdhl\b/i },
];

// Most advanced status wins.
const STATUSES = [
  { rank: 5, say: 'Delivered', re: /\b(delivered|was left at|has been delivered)\b/i },
  { rank: 4, say: 'Out for delivery', re: /\bout for delivery\b/i },
  { rank: 3, say: 'Delayed', re: /\b(delayed|running late|delivery exception|attempted delivery)\b/i },
  { rank: 2, say: 'Shipped and on its way', re: /\b(shipped|on its way|on the way|in transit|has left)\b/i },
  { rank: 1, say: 'Ordered, not shipped yet', re: /\b(order (?:confirmed|received|placed)|thanks for your order|order confirmation)\b/i },
];

const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.? \\d{1,2}';
const WHEN = new RegExp(`\\b(?:arriv(?:es|ing)|out for delivery|expected(?: delivery)?|estimated delivery|delivery (?:by|date)|get it|delivered)(?: on| by|:)?\\s+((?:today|tomorrow|${DAY}(?:,? ${MONTH})?|${MONTH}))`, 'i');

// Emails that talk about payments, insurance, bills, flights or hotels are
// not packages unless they carry a real tracking number.
const NOT_PACKAGE = /\b(payment|paid|insurance|policy|premium|bill|billing|statement|invoice due|autopay|flight|boarding|check[- ]?in|itinerary|reservation|hotel|trip|bank|credit card|loan|claim|subscription|renewal|password|verify|verification|code)\b/i;

function detect(m) {
  const hay = `${m.subject}\n${m.text}`;
  let carrier = null;
  let tracking = null;
  for (const c of CARRIERS) {
    if (c.need && !c.need.test(hay)) continue;
    const t = hay.match(c.re);
    if (t) { carrier = c.name; tracking = t[0]; break; }
  }
  // The status comes from the subject. The text of the email counts only
  // when it also has a tracking number.
  const subjFirst = STATUSES.find((s) => s.re.test(m.subject)) || (tracking ? STATUSES.find((s) => s.re.test(m.text)) : null);
  if (!subjFirst && !tracking) return null; // not a package email
  if (!tracking && NOT_PACKAGE.test(`${m.from} ${m.subject}`)) return null;
  const w = hay.match(WHEN);
  return {
    id: m.id,
    from: m.from,
    date: m.date,
    status: subjFirst ? subjFirst.say : 'Shipping update',
    rank: subjFirst ? subjFirst.rank : 0,
    when: w ? w[1].replace(/\.$/, '') : '',
    carrier,
    key: tracking || `${m.from}|${m.subject.replace(/\b(shipped|delivered|out for delivery|order|your|has|been)\b/gi, '').trim().toLowerCase()}`,
    last4: tracking ? tracking.slice(-4).split('').join(' ') : '',
  };
}

// Newest email per tracking number; packages not delivered come first.
// Emails are read a few at a time in parallel, so a full scan fits in one
// phone step. An email that cannot be read is skipped.
// It stops reading at the deadline, so the phone never waits too long.
async function findPackages(gmail, { max = MAX_SCAN, parallel = 8, deadline = Infinity } = {}) {
  const { ids } = await gmail.list(QUERY);
  const todo = ids.slice(0, max);
  const found = new Array(todo.length).fill(null);
  let next = 0;
  async function worker() {
    while (next < todo.length && Date.now() < deadline) {
      const i = next++;
      try { found[i] = detect(await gmail.get(todo[i])); } catch { found[i] = null; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, todo.length) }, worker));
  const seen = new Map();
  for (const p of found) {
    if (!p) continue;
    const prev = seen.get(p.key);
    if (!prev || p.date > prev.date || (p.date === prev.date && p.rank > prev.rank)) seen.set(p.key, p);
  }
  // Two emails from the same store with the same news and no tracking
  // number are one package as far as the caller can tell.
  const same = new Map();
  for (const p of seen.values()) {
    const k = p.carrier ? p.key : `${p.from}|${p.status}|${p.when}`;
    const prev = same.get(k);
    if (!prev || p.date > prev.date) same.set(k, p);
  }
  return [...same.values()].sort((a, b) => (a.rank === 5) - (b.rank === 5) || b.date - a.date);
}

// One short line for the list: "From Amazon, out for delivery, expected today."
function shortPackage(p) {
  const when = p.when ? `, ${p.rank === 5 ? 'delivered' : 'expected'} ${p.when}` : '';
  return `From ${p.from}, ${p.status.charAt(0).toLowerCase() + p.status.slice(1)}${when}.`;
}

function speakPackage(p) {
  const when = p.when ? ` ${p.rank === 5 ? 'Delivered' : 'Expected'} ${p.when}.` : '';
  const trk = p.carrier ? ` Carrier ${p.carrier}${p.last4 ? `, tracking number ending in ${p.last4}` : ''}.` : '';
  return `From ${p.from}. ${p.status}.${when}${trk}`;
}

module.exports = { findPackages, detect, speakPackage, shortPackage, QUERY };
