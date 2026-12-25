'use strict';
// The waiting sound (owner, R3). For a slow lookup, Dialjet answers at once
// ("One moment"), plays a soft waiting sound, and starts the lookup as a
// second request to its own phone address, signed the same way Twilio signs
// its requests. That request saves its answer for a few minutes (Sync,
// "prep:<key>"); the call checks for it after each sound. If the answer is
// not there after a few sounds, the call does the lookup itself, the old
// way, so the worst case is the same as before.
// Nothing here is logged; the saved answer is only the next screen's TwiML.

const crypto = require('crypto');
const https = require('https');

// Twilio's request signature: HMAC-SHA1 over the address and the sorted
// parameters, with the account's auth token.
function signature(authToken, address, params) {
  const data = address + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

// Starts the request and resolves once it has been sent (at most 900 ms);
// the answer is never waited for.
function makePrep({ domain, authToken, request = https.request }) {
  if (!/^[a-z0-9.-]+\.twil\.io$/i.test(String(domain || '')) || !authToken) return null;
  const address = `https://${domain}/voice`;
  return (params) => new Promise((resolve) => {
    const p = {};
    for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null) p[k] = String(v);
    const body = new URLSearchParams(p).toString();
    let done = false;
    const end = (ok) => { if (!done) { done = true; resolve(ok); } };
    try {
      const req = request(address, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), 'X-Twilio-Signature': signature(authToken, address, p) } });
      // Sent means: the secure connection is open and the body was handed
      // to it (before that, a paused process would never send it).
      let open = false, written = false;
      const check = () => { if (open && written) setTimeout(() => end(true), 30); };
      req.on('socket', (sock) => {
        if (sock.encrypted && !sock.connecting && sock.authorized !== undefined) { open = true; check(); }
        sock.once('secureConnect', () => { open = true; check(); });
        sock.once('connect', () => { if (!sock.encrypted) { open = true; check(); } });
      });
      req.on('error', () => end(false));
      req.on('response', (res) => { res.resume(); });
      req.on('finish', () => { written = true; check(); });
      req.end(body);
    } catch { end(false); }
    setTimeout(() => end(false), 900);
  });
}

module.exports = { makePrep, signature };
