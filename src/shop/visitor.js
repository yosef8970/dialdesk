'use strict';
// Who is visiting the try-it phone, hashed, for its per-visitor limit
// (tester list 8). The owner's Worker passes the visitor's address in
// x-dd-visitor with a proof (an HMAC of the address with a key only the
// Worker and Twilio know). Without a matching proof the header is not
// trusted: anyone can send it straight to twil.io. Then Twilio's own last
// x-forwarded-for hop is used, which a caller cannot choose. The address
// is only hashed, never kept.
const crypto = require('crypto');

const proofOf = (key, ip) => crypto.createHmac('sha256', String(key)).update('dd-visitor:' + ip).digest('hex');

function same(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function visitorOf(headers, key = '') {
  const hd = headers || {};
  const said = String(hd['x-dd-visitor'] || '').trim();
  let ip = '';
  if (key && said && same(hd['x-dd-proof'] || '', proofOf(key, said))) ip = said;
  if (!ip) {
    const hops = String(hd['x-forwarded-for'] || '').split(',').map((h) => h.trim()).filter(Boolean);
    ip = hops.length ? hops[hops.length - 1] : '';
  }
  // No address at all: one shared bucket, so there is still a limit.
  return crypto.createHash('sha256').update('dialdesk-demo:' + (ip || 'unknown')).digest('hex').slice(0, 32);
}

// The Worker's timer (src/worker-code.js) proves itself with the same key.
function isTimer(headers, key = '') { return !!key && same((headers || {})['x-dd-timer'] || '', crypto.createHmac('sha256', String(key)).update('dd-timer').digest('hex')); }

module.exports = { visitorOf, proofOf, isTimer };
