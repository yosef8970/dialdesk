// Twilio Function: path /voice, visibility "protected" (Twilio itself
// rejects any request without a valid X-Twilio-Signature).
// Point the phone number's "A call comes in" webhook here (HTTP POST).
//
// The first request of a call (no t, no p) is answered right here, with no
// bundle and no storage, so the greeting starts at once even on a cold
// start. The same words as firstGreeting() in src/ivr.js
// (test/calllog.test.js checks it). The bundle loads while the caller
// types the PIN. The PIN arrives with p=1, and the checks run then.
/* global Runtime, Twilio */
'use strict';

let app = null;
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function greeting(env) {
  if (/^(1|on|true|yes)$/i.test(String(env.DIALDESK_KILL || ''))) return null;
  const base = String(env.DIALDESK_BASE_URL || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(base)) return null;
  const len = /^(6|7|8|9|10|11|12)$/.test(String(env.DIALDESK_PIN_LENGTH || '')) ? Number(env.DIALDESK_PIN_LENGTH) : 0;
  const words = len ? 'Welcome to Dial jet. Enter your PIN.' : 'Welcome to Dial jet. Enter your PIN, then press pound.';
  const voice = env.DIALDESK_VOICE || 'Polly.Joanna-Neural';
  // Dialjet's own two-note start sound (owner, 6d), from Twilio itself.
  const chime = !/^off$/i.test(String(env.DIALDESK_CHIME || '')) && /^[a-z0-9.-]+\.twil\.io$/i.test(String(env.DOMAIN_NAME || '')) ? `<Play>https://${esc(env.DOMAIN_NAME)}/chime.wav</Play>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="dtmf" action="${esc(base + '/voice?p=1')}" method="POST" numDigits="${len || 12}" finishOnKey="#" timeout="10" actionOnEmptyResult="true">${chime}<Say voice="${esc(voice)}">${esc(words)}</Say></Gather></Response>`;
}

function loadApp(context) {
  if (!app) {
    const { createLiveApp } = require(Runtime.getAssets()['/dialdesk.js'].path);
    app = createLiveApp(context);
  }
  return app;
}

exports.greeting = greeting;
exports.handler = async function (context, event, callback) {
  const res = new Twilio.Response();
  res.appendHeader('Content-Type', 'text/xml');
  try {
    if (!event.t && !event.p && /^CA[0-9a-f]{32}$/i.test(String(event.CallSid || ''))) {
      const fast = (app && app.first && app.first()) || greeting(context);
      if (fast) {
        console.log(JSON.stringify({ dialdesk: 'call-start', fast: 1 }));
        res.setBody(fast);
        // Load the bundle and wake the email script after answering.
        setImmediate(() => { try { const a = loadApp(context); if (a.warm) a.warm(); } catch { /* the PIN step reports it */ } });
        return callback(null, res);
      }
    }
    const params = { ...event, t: event.t };
    res.setBody(await loadApp(context).handle(params));
  } catch (e) {
    // Names and places only, never values: like "ivr.js:1746".
    const at = (/([\w.-]+\.js):(\d+)/.exec(String((e && e.stack) || '').split('\n').slice(1).join(' ')) || []).slice(1, 3).join(':');
    console.log(JSON.stringify({ dialdesk: 'fatal', kind: e.kind || 'config', at }));
    res.setBody('<?xml version="1.0" encoding="UTF-8"?><Response><Say>Dial jet is not available right now. Goodbye.</Say><Hangup/></Response>');
  }
  return callback(null, res);
};
