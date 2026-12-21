'use strict';
// Tier 1C: turns one alert email into one short spoken sentence.
// Fixed patterns only, no AI. Keeps only: what happened, who, how much,
// when, and the last 4 digits of a card or account. The email body is
// never stored. Every sentence passes through the redactor.

const { redact } = require('../redact');

const KINDS = ['zelle', 'bank', 'bills', 'orders', 'travel'];
const KIND_SAY = { zelle: 'Zelle', bank: 'Bank and card', bills: 'Bills and autopay', orders: 'Orders and shipping', travel: 'Travel' };

// Who may send each kind. An alert is said as fact only when the sender's
// real address is on one of these domains (or a subdomain) AND Gmail's
// Authentication-Results shows DKIM or SPF passed for it. The company
// name comes from this list, never from the display name.
const MONEY = ['zelle', 'bank', 'bills'];
const TRUSTED = {
  'chase.com': ['Chase', MONEY], 'bankofamerica.com': ['Bank of America', MONEY], 'capitalone.com': ['Capital One', MONEY],
  'wellsfargo.com': ['Wells Fargo', MONEY], 'citi.com': ['Citi', MONEY], 'discover.com': ['Discover', MONEY],
  'americanexpress.com': ['American Express', MONEY], 'usbank.com': ['U.S. Bank', MONEY], 'td.com': ['TD Bank', MONEY],
  'pnc.com': ['PNC', MONEY], 'zellepay.com': ['Zelle', ['zelle']],
  'ally.com': ['Ally', MONEY], 'citizensbank.com': ['Citizens', MONEY], 'santander.com': ['Santander', MONEY], 'santanderbank.com': ['Santander', MONEY],
  'navyfederal.org': ['Navy Federal', MONEY], 'synchronybank.com': ['Synchrony', MONEY], 'synchrony.com': ['Synchrony', MONEY],
  'paypal.com': ['PayPal', MONEY], 'venmo.com': ['Venmo', MONEY],
  'pseg.com': ['PSE&G', ['bills']], 'verizon.com': ['Verizon', ['bills']], 'verizonwireless.com': ['Verizon', ['bills']],
  'optimum.net': ['Optimum', ['bills']], 'optimum.com': ['Optimum', ['bills']], 'firstenergycorp.com': ['JCP&L', ['bills']], 'jcp-l.com': ['JCP&L', ['bills']],
  'njng.com': ['New Jersey Natural Gas', ['bills']], 'coned.com': ['Con Edison', ['bills']], 'xfinity.com': ['Xfinity', ['bills']], 'comcast.net': ['Xfinity', ['bills']],
  'walmart.com': ['Walmart', ['orders']], 'target.com': ['Target', ['orders']],
  'aa.com': ['American Airlines', ['travel']], 'southwest.com': ['Southwest', ['travel']], 'luv.southwest.com': ['Southwest', ['travel']],
  'amazon.com': ['Amazon', ['orders']], 'usps.com': ['USPS', ['orders']], 'ups.com': ['UPS', ['orders']], 'fedex.com': ['FedEx', ['orders']],
  'united.com': ['United', ['travel']], 'delta.com': ['Delta', ['travel']], 'elal.com': ['El Al', ['travel']], 'jetblue.com': ['JetBlue', ['travel']],
};
// extra: domains the owner added on the Accounts page, { 'mybank.com': 'My Bank' }.
function trustedRoot(domain, extra = {}) {
  const d = String(domain || '').toLowerCase();
  return [...Object.keys(TRUSTED), ...Object.keys(extra || {})].find((r) => d === r || d.endsWith('.' + r)) || '';
}
// A domain the owner may add: letters, digits, dots and dashes, with a dot.
const ownerDomain = (v) => { const d = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^.*@/, '').replace(/\/.*$/, ''); return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && d.length <= 60 ? d : ''; };
const aligned = (d, root) => !!d && (d === root || d.endsWith('.' + root));
// true: DKIM or SPF passed for this company's domain; false: it did not;
// null: no Authentication-Results to check (an older email script).
function authPassed(auth, root) {
  const a = String(auth || '').toLowerCase();
  if (!a.trim()) return null;
  for (const m of a.matchAll(/\bdkim=pass\b[^;]*?header\.(?:d|i)=@?([a-z0-9.-]+)/g)) if (aligned(m[1], root)) return true;
  for (const m of a.matchAll(/\bspf=pass\b[^;]*?smtp\.mailfrom=(?:[^@\s;]*@)?([a-z0-9.-]+)/g)) if (aligned(m[1], root)) return true;
  return false;
}

// Promotions and newsletters are not alerts.
const PROMO = /\b(unsubscribe from (?:these )?(?:offers|promotions)|special offer|limited time|% off|percent off|sale ends|shop now|earn \d+x|apply now|pre-?approved|you('|’)re invited|webinar|newsletter)\b/i;

const has = (t, re) => re.test(t);
const ZELLE = /\bzelle\b/i;
const TRAVEL = /\b(flight|boarding pass|gate change|check[- ]in (?:is )?(?:now )?open|itinerary|departure|layover|your trip to)\b/i;
const BILLS = /\b(your (?:\w+ )?(?:bill|statement) is (?:ready|available)|amount due|payment due|minimum payment|due date|autopay|auto-?pay|automatic payment|payment (?:received|scheduled|posted|confirmation)|thank you for your payment|e-?bill)\b/i;
const BANK = /\b(overdra(?:wn|ft)|insufficient funds|transaction|purchase|charge[ds]?|card (?:was )?used|debit|withdrawal|deposit(?:ed)?|direct deposit|available balance|low balance|balance alert|account alert|large (?:purchase|transaction)|card ending|account ending)\b/i;
const ORDERS = /\b(order (?:confirmed|confirmation|received|#|number)|has shipped|have shipped|shipped|out for delivery|was delivered|has been delivered|delivered|arriving (?:today|tomorrow)|delivery (?:update|attempt(?:ed)?)|attempted delivery|delivery was attempted|missed (?:your )?delivery|we missed you)\b/i;

function kindOf(t) {
  if (has(t, ZELLE)) return 'zelle';
  if (has(t, TRAVEL)) return 'travel';
  if (has(t, BILLS)) return 'bills';
  if (has(t, BANK)) return 'bank';
  if (has(t, ORDERS)) return 'orders';
  return null;
}

// "$1,240.50" -> "1,240 dollars and 50 cents"
function money(t) {
  const m = /\$\s?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?/.exec(t);
  if (!m) return '';
  const d = m[1];
  const c = m[2] && m[2] !== '00' ? ` and ${Number(m[2])} cent${m[2] === '01' ? '' : 's'}` : '';
  return `${d} dollar${d === '1' ? '' : 's'}${c}`;
}

const STOP = /^(on|for|at|to|from|in|via|with|using|was|is|has|have|the|your|and|ending|account|card|today|yesterday|zelle|has|sent|received)$/i;
// Store names in normal capitals: "BEST BUY" and "Best BUY" -> "Best Buy".
// Real initials stay: CVS, UPS, TJ, AT&T.
const ACRONYMS = new Set(['CVS', 'UPS', 'USPS', 'DHL', 'TJ', 'BJ', 'AT&T', 'HP', 'GNC', 'TD', 'PNC', 'BP', 'KFC', 'AMC', 'IKEA', 'H&M', 'JCP&L', 'PSE&G', 'NJ', 'NY', 'USA']);
const title = (w) => (ACRONYMS.has(w.toUpperCase()) || (/^[A-Z&]{2,4}$/.test(w) && !/[AEIOUY]/.test(w)) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
// The name after a word like "from", "to" or "at": up to 4 capitalized words.
function nameAfter(t, word) {
  const re = new RegExp(`\\b${word}\\s+((?:[A-Z][\\w.'&-]*\\s?){1,5})`, 'g');
  let m;
  while ((m = re.exec(t))) {
    const words = m[1].trim().split(/\s+/);
    const out = [];
    for (const w of words) {
      if (STOP.test(w) || /\d/.test(w)) break;
      out.push(title(w.replace(/[.,]$/, '')));
      if (/[.,]$/.test(w) && !/^[A-Z]\.$/.test(w)) break; // a sentence or list ends the name
    }
    if (out.length) return out.join(' ').slice(0, 40);
  }
  return '';
}
const lastFour = (t) => { const m = /\b(?:ending(?: in)?|last 4(?: digits)?|x+|\*+)\s*:?\s*(\d{4})\b/i.exec(t); return m ? m[1].split('').join(' ') : ''; };
function dueDate(t) {
  const m = /\bdue (?:date|on|by)?:?\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.? \d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i.exec(t);
  return m ? m[1] : '';
}
const flightNo = (t) => { const m = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})\b(?=[^.]{0,60}\b(?:flight|delayed|cancel|gate|depart|board))|\bflight\s+([A-Z]{2})\s?(\d{1,4})\b/.exec(t); if (!m) return ''; const a = m[1] || m[3]; const n = m[2] || m[4]; return `${a.split('').join(' ')} ${n.split('').join(' ')}`; };

function sentence(kind, from, t) {
  const amt = money(t);
  const who = from || '';
  switch (kind) {
    case 'zelle': {
      // What happened comes first: declined, cancelled, returned, failed,
      // pending and requests are never read as money sent or received.
      const to = nameAfter(t, 'to');
      const toSay = to ? ' to ' + to : '';
      if (/\brequest(?:ed|ing)?\b/i.test(t)) {
        const m = /\b([A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+){0,2}) (?:has requested|requested|is requesting|sent you a request)\b/.exec(t);
        let by = m && !/^(Zelle|You|Your|A|The)$/.test(m[1]) ? m[1].split(' ').map(title).join(' ') : '';
        if (!by) { const f = nameAfter(t, 'from'); by = f && !/^you$/i.test(f) ? f : ''; }
        return `A Zelle request${amt ? ' for ' + amt : ''}${by ? ' from ' + by : ''}.`;
      }
      if (/\b(declined|failed|was not sent|could not be (?:sent|completed)|unsuccessful)\b/i.test(t)) return `Your Zelle payment${amt ? ' of ' + amt : ''}${toSay} was ${/\bdeclined\b/i.test(t) ? 'declined' : 'not completed'}.`;
      if (/\b(cancel+ed|returned|reversed|refunded)\b/i.test(t)) {
        const ret = /\breturned|refunded\b/i.test(t) ? ' and returned to your account' : '';
        const what = /\breversed\b/i.test(t) && !/\bcancel+ed\b/i.test(t) ? 'reversed' : 'cancelled';
        if (/\b(you sent|sent to|payment to|you paid)\b/i.test(t) || to) return `The ${amt || 'money'} you sent${toSay} with Zelle was ${what}${ret}.`;
        return `A Zelle payment${amt ? ' of ' + amt : ''} was ${what}${ret}.`;
      }
      if (/\bpending\b/i.test(t)) return `Your Zelle payment${amt ? ' of ' + amt : ''}${toSay} is pending.`;
      if (/\b(you sent|sent to|payment to|you paid)\b/i.test(t)) return `You sent${amt ? ' ' + amt : ' money'}${toSay} with Zelle.`;
      let fromName = nameAfter(t, 'from');
      if (!fromName) { const m = /\b([A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+){0,2}) sent you\b/.exec(t); if (m) fromName = m[1].split(' ').map(title).join(' '); }
      if (/^zelle$/i.test(fromName)) fromName = '';
      return `You received${amt ? ' ' + amt : ' money'}${fromName ? ' from ' + fromName : ''} with Zelle.`;
    }
    case 'bank': {
      const four = lastFour(t);
      const on = four ? `, on the account or card ending in ${four}` : '';
      const at0 = nameAfter(t, 'at');
      const atSay = at0 ? ' at ' + at0 : '';
      if (/\boverdrawn\b/i.test(t)) return `${who ? who + ': ' : ''}your account${four ? ' ending in ' + four : ''} is overdrawn${amt ? ' by ' + amt : ''}.`;
      if (/\b(overdraft|insufficient funds|nsf) fee\b/i.test(t)) return `${who ? who + ': ' : ''}an overdraft fee${amt ? ' of ' + amt : ''}${on}.`;
      if (/\boverdraft\b/i.test(t)) return `${who ? who + ': ' : ''}an overdraft alert${amt ? ', ' + amt : ''}${on}.`;
      if (/\brefund/i.test(t)) return `${who ? who + ': ' : ''}a refund${amt ? ' of ' + amt : ''}${atSay}${on}.`;
      if (/\b(declined|denied|was not approved)\b/i.test(t)) return `${who ? who + ': ' : ''}a charge${amt ? ' of ' + amt : ''}${atSay} was declined${on}.`;
      if (/\b(reversed|cancel+ed|voided)\b/i.test(t)) return `${who ? who + ': ' : ''}a charge${amt ? ' of ' + amt : ''}${atSay} was cancelled${on}.`;
      if (/\bfailed\b/i.test(t)) return `${who ? who + ': ' : ''}a payment${amt ? ' of ' + amt : ''} failed${on}.`;
      if (/\blow balance\b/i.test(t)) return `${who ? who + ': ' : ''}low balance alert${amt ? ', ' + amt : ''}${on}.`;
      if (/\b(available )?balance\b/i.test(t) && !/\b(purchase|transaction|charge)\b/i.test(t)) return `${who ? who + ': ' : ''}your balance is ${amt || 'in the email'}${on}.`;
      if (/\bdeposit/i.test(t)) return `${who ? who + ': ' : ''}a deposit${amt ? ' of ' + amt : ''}${on}.`;
      if (/\bwithdrawal\b/i.test(t)) return `${who ? who + ': ' : ''}a withdrawal${amt ? ' of ' + amt : ''}${on}.`;
      return `${who ? who + ': ' : ''}a ${/\bpending\b/i.test(t) ? 'pending ' : ''}charge${amt ? ' of ' + amt : ''}${atSay}${on}.`;
    }
    case 'bills': {
      const due = dueDate(t);
      if (/\b(payment (?:received|posted)|thank you for your payment)\b/i.test(t)) return `${who ? who + ': ' : ''}payment received${amt ? ', ' + amt : ''}.`;
      const billReady = /\b(bill|statement) is (?:ready|available)|amount due|payment due|minimum payment\b/i.test(t);
      if (!billReady && /\b(auto-?pay|automatic payment|payment scheduled)\b/i.test(t)) {
        const on = due || (/\b(?:scheduled for|on)\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.? \d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i.exec(t) || [])[1] || '';
        return `${who ? who + ': ' : ''}autopay${amt ? ' of ' + amt : ''}${on ? ', on ' + on : ''}.`;
      }
      return `${who ? who + ': ' : ''}a bill${amt ? ' of ' + amt : ''}${due ? ', due ' + due : ''}.`;
    }
    case 'orders': {
      const pre = who ? who + ': ' : '';
      if (/\b(attempted delivery|delivery (?:was )?attempt(?:ed)?|missed (?:your )?delivery|we missed you)\b/i.test(t)) return `${pre}they tried to deliver your package, but no one got it.`;
      if (/\bout for delivery\b/i.test(t)) return `${pre}your order is out for delivery.`;
      if (/\bdelivered\b/i.test(t)) return `${pre}your order was delivered.`;
      if (/\bshipped\b/i.test(t)) return `${pre}your order has shipped.`;
      if (/\barriving today\b/i.test(t)) return `${pre}your order is arriving today.`;
      if (/\barriving tomorrow\b/i.test(t)) return `${pre}your order is arriving tomorrow.`;
      return `${pre}your order is confirmed${amt ? ', ' + amt : ''}.`;
    }
    case 'travel': {
      const f = flightNo(t);
      const fl = f ? `flight ${f}` : 'your flight';
      if (/\bcancel+ed\b/i.test(t)) return `${who ? who + ': ' : ''}${fl} is cancelled.`;
      if (/\bdelay(ed)?\b/i.test(t)) return `${who ? who + ': ' : ''}${fl} is delayed.`;
      if (/\bgate change\b/i.test(t)) return `${who ? who + ': ' : ''}gate change for ${fl}.`;
      if (/\bcheck[- ]in\b/i.test(t)) { const to = nameAfter(t, 'to'); return `${who ? who + ': ' : ''}check-in is open for ${fl}${to ? ' to ' + to : ''}.`; }
      const to = nameAfter(t, 'to');
      return `${who ? who + ': ' : ''}a travel update${to ? ' for your trip to ' + to : ''}.`;
    }
    default: return '';
  }
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dayOf(ms, timeZone = 'America/New_York') {
  if (!ms) return '';
  try { return new Date(ms).toLocaleDateString('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }); } catch { return ''; }
}

// The company on the list that a display name (or the address) claims to
// be: "Wells Fargo Online" or "wellsfargo-alerts@mail.example" -> Wells Fargo.
function claimedCompany(shown, addr) {
  const flat = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = flat(shown); const where = flat(addr);
  for (const [dom, [company]] of Object.entries(TRUSTED)) {
    const c = flat(company); const d = flat(dom.split('.')[0]);
    if ((c.length >= 3 && (name.includes(c) || where.includes(c))) || (d.length >= 4 && (name.includes(d) || where.includes(d)))) return company;
  }
  return '';
}

// A bill's numbers, for "bills due" (src/connectors/plaid/money.js): the
// company, the amount in cents, the due date as YYYY-MM-DD, paid, autopay.
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function dueIso(raw, sentMs) {
  if (!raw) return '';
  let m = /^([a-z]{3})[a-z]*\.? (\d{1,2})$/i.exec(raw.trim());
  let mo; let da; let yr = 0;
  if (m) { mo = MON[m[1].toLowerCase()]; da = Number(m[2]); } else {
    m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(raw.trim());
    if (!m) return '';
    mo = Number(m[1]); da = Number(m[2]); yr = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : 0;
  }
  if (!mo || mo > 12 || !da || da > 31) return '';
  const sent = new Date(sentMs || Date.now());
  if (!yr) {
    // No year: the one that puts the date closest to when the email came
    // ("Jan 5" in a December email is next January).
    const y0 = sent.getUTCFullYear();
    yr = [y0 - 1, y0, y0 + 1].sort((p, q) => Math.abs(Date.UTC(p, mo - 1, da) - sent) - Math.abs(Date.UTC(q, mo - 1, da) - sent))[0];
  }
  return `${yr}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}
function billFacts(company, t, sentMs) {
  const m = /\$\s?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?/.exec(t);
  const a = m ? Number(m[1].replace(/,/g, '')) * 100 + Number(m[2] || 0) : 0;
  const paid = /\b(payment (?:received|posted)|thank you for your payment)\b/i.test(t);
  const billReady = /\b(bill|statement) is (?:ready|available)|amount due|payment due|minimum payment\b/i.test(t);
  const auto = !billReady && /\b(auto-?pay|automatic payment|payment scheduled)\b/i.test(t);
  return { co: String(company || '').slice(0, 30), a, due: paid ? '' : dueIso(dueDate(t), sentMs), ...(paid ? { paid: 1 } : {}), ...(auto ? { auto: 1 } : {}) };
}

// msg: { from, subject, text, date } as the mail client gives it.
function parseAlert(msg, { extra = {} } = {}) {
  const subject = String(msg.subject || '');
  const t = `${subject}. ${String(msg.text || '').slice(0, 2500)}`.replace(/\s+/g, ' ');
  if (PROMO.test(t)) return null;
  const kind = kindOf(t);
  if (!kind) return null;
  const shown = String(msg.from || '').replace(/<[^>]*>/g, '').replace(/["']/g, '').replace(/\S+@\S+/g, '').replace(/\s+at\s+\S+\.\S+$/, '').trim().slice(0, 30);
  const addr = String(msg.fromAddr || (/<([^>]+@[^>]+)>/.exec(String(msg.from || '')) || [])[1] || '').toLowerCase();
  const root = trustedRoot(addr.split('@')[1] || '', extra);
  const known = root ? (TRUSTED[root] || [String(extra[root] || root).slice(0, 30), MONEY]) : null;
  const auth = root ? authPassed(msg.auth, root) : false;
  const day = dayOf(Number(msg.date) || 0);
  const tail = day ? ' ' + day + '.' : '';
  // Not from a known company, or its check failed: never said as fact.
  if (!root || auth === false) {
    const claimed = shown ? shown.split(' ').map(title).join(' ') : '';
    const fake = !root && claimedCompany(shown, addr);
    const an = (w) => (/^[AEIOU]/i.test(w) ? 'an' : 'a');
    let say;
    if (root) say = `An email that looks like ${an(known[0])} ${known[0]} alert did not pass Gmail's check that it really came from them. It may be a scam. Do not call any number in it.`;
    else if (fake) say = `An email that looks like ${an(fake)} ${fake} alert came from an address that is not ${fake}'s. It may be a scam. Do not call any number in it.`;
    else say = `An email${claimed ? ' from ' + claimed : ''} looks like ${an(KIND_SAY[kind])} ${KIND_SAY[kind].toLowerCase()} alert, but Dialdesk does not know this sender and could not check it. Do not call any number in it.`;
    return { k: kind, s: redact(say + tail).slice(0, 300), d: Number(msg.date) || 0, ...(fake || root ? { w: 1 } : { u: 1 }) };
  }
  const [company, kinds] = known;
  const k = kinds.includes(kind) ? kind : kinds[0];
  const s = sentence(k, k === 'zelle' || auth === null ? '' : company, t);
  if (!s) return null;
  const body = `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
  const said = auth === null ? `An email from ${company} says: ${body} Dialdesk could not check that it is real, so do not call any number in it.` : body;
  const say = redact(`${said}${tail}`).replace(/\s+/g, ' ').trim();
  return { k, s: say.slice(0, 340), d: Number(msg.date) || 0, ...(auth === null ? { u: 1 } : {}), ...(k === 'bills' && auth === true ? { b: billFacts(company, t, Number(msg.date) || 0) } : {}) };
}

// One Gmail search for every kind; promotions left out.
const QUERY = 'newer_than:14d -category:promotions -category:social (zelle OR "you received" OR "you sent" OR "sent you" OR transaction OR purchase OR "card ending" OR "account ending" OR deposit OR withdrawal OR "available balance" OR "low balance" OR overdrawn OR overdraft OR "bill is ready" OR "statement is ready" OR "amount due" OR "payment due" OR autopay OR "payment received" OR "thank you for your payment" OR shipped OR "out for delivery" OR delivered OR "order confirmed" OR flight OR "gate change" OR "check in" OR itinerary)';

module.exports = { dueIso, billFacts, parseAlert, claimedCompany, kindOf, money, dayOf, trustedRoot, authPassed, ownerDomain, KINDS, KIND_SAY, QUERY, TRUSTED };
