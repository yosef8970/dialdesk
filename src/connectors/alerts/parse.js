'use strict';
// Tier 1C: turns one alert email into one short spoken sentence.
// Fixed patterns only, no AI. Keeps only: what happened, who, how much,
// when, and the last 4 digits of a card or account. The email body is
// never stored. Every sentence passes through the redactor.

const { redact } = require('../redact');

const KINDS = ['zelle', 'bank', 'bills', 'orders', 'travel'];
const KIND_SAY = { zelle: 'Zelle', bank: 'Bank and card', bills: 'Bills and autopay', orders: 'Orders and shipping', travel: 'Travel' };

// Promotions and newsletters are not alerts.
const PROMO = /\b(unsubscribe from (?:these )?(?:offers|promotions)|special offer|limited time|% off|percent off|sale ends|shop now|earn \d+x|apply now|pre-?approved|you('|’)re invited|webinar|newsletter)\b/i;

const has = (t, re) => re.test(t);
const ZELLE = /\bzelle\b/i;
const TRAVEL = /\b(flight|boarding pass|gate change|check[- ]in (?:is )?(?:now )?open|itinerary|departure|layover|your trip to)\b/i;
const BILLS = /\b(your (?:\w+ )?(?:bill|statement) is (?:ready|available)|amount due|payment due|minimum payment|due date|autopay|auto-?pay|automatic payment|payment (?:received|scheduled|posted|confirmation)|thank you for your payment|e-?bill)\b/i;
const BANK = /\b(transaction|purchase|charge[ds]?|card (?:was )?used|debit|withdrawal|deposit(?:ed)?|direct deposit|available balance|low balance|balance alert|account alert|large (?:purchase|transaction)|card ending|account ending)\b/i;
const ORDERS = /\b(order (?:confirmed|confirmation|received|#|number)|has shipped|have shipped|shipped|out for delivery|was delivered|has been delivered|delivered|arriving (?:today|tomorrow)|delivery (?:update|attempt))\b/i;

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
const title = (w) => (w.length <= 3 && /^[A-Z&]+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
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
      if (/\b(you sent|sent to|payment to|you paid)\b/i.test(t)) { const to = nameAfter(t, 'to'); return `You sent${amt ? ' ' + amt : ' money'}${to ? ' to ' + to : ''} with Zelle.`; }
      if (/\brequest(?:ed)?\b/i.test(t)) { const by = nameAfter(t, 'from') || (/^([A-Z][\w'-]+(?: [A-Z][\w'-]+)?) (?:requested|is requesting)/.exec(t) || [])[1] || ''; return `A Zelle request${amt ? ' for ' + amt : ''}${by ? ' from ' + title(by) : ''}.`; }
      let fromName = nameAfter(t, 'from');
      if (!fromName) { const m = /\b([A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+){0,2}) sent you\b/.exec(t); if (m) fromName = m[1].split(' ').map(title).join(' '); }
      return `You received${amt ? ' ' + amt : ' money'}${fromName ? ' from ' + fromName : ''} with Zelle.`;
    }
    case 'bank': {
      const four = lastFour(t);
      const on = four ? `, on the account or card ending in ${four}` : '';
      if (/\blow balance\b/i.test(t)) return `${who ? who + ': ' : ''}low balance alert${amt ? ', ' + amt : ''}${on}.`;
      if (/\b(available )?balance\b/i.test(t) && !/\b(purchase|transaction|charge)\b/i.test(t)) return `${who ? who + ': ' : ''}your balance is ${amt || 'in the email'}${on}.`;
      if (/\bdeposit/i.test(t)) return `${who ? who + ': ' : ''}a deposit${amt ? ' of ' + amt : ''}${on}.`;
      if (/\bwithdrawal\b/i.test(t)) return `${who ? who + ': ' : ''}a withdrawal${amt ? ' of ' + amt : ''}${on}.`;
      const at = nameAfter(t, 'at');
      return `${who ? who + ': ' : ''}a charge${amt ? ' of ' + amt : ''}${at ? ' at ' + at : ''}${on}.`;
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
      const st = /\bout for delivery\b/i.test(t) ? 'out for delivery' : /\bdelivered\b/i.test(t) ? 'delivered' : /\bshipped\b/i.test(t) ? 'shipped' : /\barriving today\b/i.test(t) ? 'arriving today' : /\barriving tomorrow\b/i.test(t) ? 'arriving tomorrow' : /\bdelivery attempt\b/i.test(t) ? 'a delivery attempt was missed' : 'order confirmed';
      return `${who ? who + ': ' : ''}your order${st === 'order confirmed' ? ' is confirmed' : st === 'a delivery attempt was missed' ? ': ' + st : ' is ' + st}${amt && st === 'order confirmed' ? ', ' + amt : ''}.`;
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
function dayOf(ms) {
  if (!ms) return '';
  const d = new Date(ms - 5 * 3600 * 1000); // Eastern, near enough for a day name
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// msg: { from, subject, text, date } as the mail client gives it.
function parseAlert(msg) {
  const subject = String(msg.subject || '');
  const t = `${subject}. ${String(msg.text || '').slice(0, 2500)}`.replace(/\s+/g, ' ');
  if (PROMO.test(t)) return null;
  const kind = kindOf(t);
  if (!kind) return null;
  const from = String(msg.from || '').replace(/<[^>]*>/g, '').replace(/["']/g, '').trim().slice(0, 30);
  const s = sentence(kind, from, t);
  if (!s) return null;
  const day = dayOf(Number(msg.date) || 0);
  const say = redact(`${s.charAt(0).toUpperCase()}${s.slice(1)}${day ? ' ' + day + '.' : ''}`).replace(/\s+/g, ' ').trim();
  return { k: kind, s: say.slice(0, 300), d: Number(msg.date) || 0 };
}

// One Gmail search for every kind; promotions left out.
const QUERY = 'newer_than:14d -category:promotions -category:social (zelle OR "you received" OR "you sent" OR "sent you" OR transaction OR purchase OR "card ending" OR "account ending" OR deposit OR withdrawal OR "available balance" OR "low balance" OR "bill is ready" OR "statement is ready" OR "amount due" OR "payment due" OR autopay OR "payment received" OR "thank you for your payment" OR shipped OR "out for delivery" OR delivered OR "order confirmed" OR flight OR "gate change" OR "check in" OR itinerary)';

module.exports = { parseAlert, kindOf, money, KINDS, KIND_SAY, QUERY };
