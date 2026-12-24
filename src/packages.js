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
  { id: 'ups', name: 'U P S', re: /\b1Z[0-9A-Z]{16}\b/ },
  { id: 'amazon', name: 'Amazon Logistics', re: /\bTBA\d{12}\b/ },
  { id: 'usps', name: 'U S P S', re: /\b(?:9[2-5]\d{20}|9[2-5]\d{24}|[A-Z]{2}\d{9}US)\b/ },
  { id: 'fedex', name: 'FedEx', re: /\b(?:\d{12}|\d{15}|\d{20})\b/, need: /fed\s?ex/i },
  { id: 'ontrac', name: 'OnTrac', re: /\b(?:[CD]\d{14}|1LS\d{12,15}|LX\d{8,10})\b/, need: /ontrac|lasership/i },
  { id: 'dhl', name: 'D H L', re: /\b\d{10}\b/, need: /\bdhl\b/i },
];
// Tracking links in shipping emails carry the number even when the text
// does not show it.
const LINKS = [
  { id: 'ups', re: /ups\.com\/[^\s"']*?(?:tracknum|trackNums|InquiryNumber1)=([0-9A-Z]{18})/i },
  { id: 'usps', re: /usps\.com\/[^\s"']*?(?:tLabels|qtc_tLabels1|tLc=\d+&tLabels)=([0-9A-Z]{13,34})/i },
  { id: 'fedex', re: /fedex\.com\/[^\s"']*?(?:trknbr|tracknumbers|tracknumber)=(\d{12,22})/i },
  { id: 'dhl', re: /dhl\.com\/[^\s"']*?(?:tracking-id|AWB|trackingNumber)=(\d{10,11})/i },
  { id: 'ontrac', re: /ontrac\.com\/[^\s"']*?(?:tracking|trackingnumber|number)=?\/?([A-Z0-9]{10,20})/i },
];
// Carrier tracking links, kept aside from the email text (which has its
// links taken out for reading aloud), so the number in them is found.
const LINK_HOSTS = /https?:\/\/[^\s"'<>]*(?:ups|usps|fedex|dhl|ontrac|lasership)\.com\/[^\s"'<>]*/gi;
function trackLinks(raw) {
  return [...new Set((String(raw || '').replace(/&amp;/g, '&').match(LINK_HOSTS) || []))].slice(0, 5);
}
const BY_ID = Object.fromEntries(CARRIERS.map((c) => [c.id, c]));

// The carriers' own phone lines (from their websites). Their automated
// lines take the tracking number on the keypad.
const CARRIER_PHONES = { ups: '8007425877', usps: '8002758777', fedex: '8004633339', dhl: '8002255345', amazon: '8882804331', ontrac: '8003346681' };

// What kind of number someone typed on the keypad (digits only).
function carrierOf(n) {
  const t = String(n || '').toUpperCase().replace(/[\s-]/g, '');
  if (/^1Z[0-9A-Z]{16}$/.test(t)) return 'ups';
  if (/^TBA\d{12}$/.test(t)) return 'amazon';
  if (/^9[2-5](\d{20}|\d{24})$/.test(t) || /^[A-Z]{2}\d{9}US$/.test(t)) return 'usps';
  if (/^(\d{12}|\d{15}|\d{20})$/.test(t)) return 'fedex';
  if (/^\d{10}$/.test(t)) return 'dhl';
  return '';
}

// "last scanned in Secaucus, NJ" from the email text, when it says so.
const ST = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR';
const WHERE = new RegExp(`\\b(?:arrived at|departed|left|in transit (?:to|through)|at (?:the )?(?:post office|facility|hub)? ?in|processed (?:at|through)|out for delivery in|delivered in|was in|is in|location:?)\\s+(?:[A-Za-z ]*?(?:facility|hub|center|office|station),?\\s+)?(?:in\\s+)?([A-Z][A-Za-z.' ]{1,30}),\\s*(${ST})\\b`, 'gi');
function whereFrom(text) {
  let last = '';
  for (const m of String(text || '').matchAll(WHERE)) {
    if (m[2] !== m[2].toUpperCase() || !/^[A-Z]/.test(m[1])) continue;
    const town = m[1].trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
    if (!/^(Your|The|Our|This|We|You|It|Order|Package)\b/.test(town)) last = `${town}, ${m[2]}`;
  }
  return last;
}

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
  const hay = `${m.subject}\n${m.text}\n${(m.links || []).join(' ')}`;
  let carrier = null;
  let tracking = null;
  let cid = '';
  for (const l of LINKS) {
    const t = hay.match(l.re);
    if (t) { cid = l.id; carrier = BY_ID[l.id].name; tracking = t[1].toUpperCase(); break; }
  }
  if (!tracking) {
    for (const c of CARRIERS) {
      if (c.need && !c.need.test(hay)) continue;
      const t = hay.match(c.re);
      if (t) { cid = c.id; carrier = c.name; tracking = t[0]; break; }
    }
  }
  // The status comes from the subject. The text of the email counts only
  // when it also has a tracking number.
  const subjFirst = STATUSES.find((s) => s.re.test(m.subject)) || (tracking ? STATUSES.find((s) => s.re.test(m.text)) : null);
  if (!subjFirst && !tracking) return null; // not a package email
  if (!tracking && NOT_PACKAGE.test(`${m.from} ${m.subject}`)) return null;
  const w = hay.match(WHEN);
  // What is in it, from the subject when it says so ("Your order of Hanes
  // socks has shipped", or a name in quotes).
  const subj = String(m.subject || '');
  const im = subj.match(/["“]([^"”]{3,60})["”]/) || subj.match(/\b(?:order of|your)\s+(.{3,50}?)\s+(?:has shipped|have shipped|shipped|is on its way|are on (?:their|the) way|is out for delivery|was delivered|were delivered|has been delivered|has arrived)\b/i);
  const item = im && !/^(?:order|package|shipment|items?|amazon(?:\.com)? order|purchase|delivery)$/i.test(im[1].trim()) ? im[1].replace(/\s+/g, ' ').replace(/\.{3}|…/g, '').trim().slice(0, 50) : '';
  return {
    item,
    id: m.id,
    from: m.from,
    date: m.date,
    status: subjFirst ? subjFirst.say : 'Shipping update',
    rank: subjFirst ? subjFirst.rank : 0,
    when: w ? w[1].replace(/\.$/, '') : '',
    carrier,
    cid,
    trk: tracking || '',
    where: whereFrom(m.text),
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
// One line of the list: what it is and where it stands, then its key
// (owner, Dec 24: "For the Amazon package, out for delivery, press 1").
function shortPackage(p, key) {
  const when = p.when ? `, ${p.rank === 5 ? 'delivered' : 'expected'} ${p.when}` : '';
  const what = p.item ? `${p.item}, from ${p.from}` : `the package from ${p.from}`;
  const st = p.rank === 5 && p.when ? `delivered ${p.when}` : `${p.status.charAt(0).toLowerCase() + p.status.slice(1)}${when}`;
  return key ? `For ${what}, ${st}, press ${key}.` : `${what.charAt(0).toUpperCase() + what.slice(1)}, ${st}.`;
}

function speakPackage(p) {
  const when = p.when ? ` ${p.rank === 5 ? 'Delivered' : 'Expected'} ${p.when}.` : '';
  const at = p.where ? ` The email says it was last in ${p.where}.` : '';
  const trk = p.carrier ? ` Carrier ${p.carrier}${p.last4 ? `, tracking number ending in ${p.last4}` : ''}.` : '';
  return `${p.item ? `${p.item}, from ${p.from}` : `From ${p.from}`}. ${p.status}.${when}${at}${trk}`;
}

module.exports = { trackLinks, findPackages, detect, speakPackage, shortPackage, carrierOf, whereFrom, CARRIER_PHONES, CARRIERS, QUERY };
