// Twilio Function: path /voice, visibility "protected" (Twilio itself
// rejects any request without a valid X-Twilio-Signature).
// Point the phone number's "A call comes in" webhook here (HTTP POST).
/* global Runtime */
'use strict';

let app = null;

exports.handler = async function (context, event, callback) {
  const res = new Twilio.Response(); // eslint-disable-line no-undef
  res.appendHeader('Content-Type', 'text/xml');
  try {
    if (!app) {
      const { createLiveApp } = require(Runtime.getAssets()['/dialdesk.js'].path);
      app = createLiveApp(context);
    }
    const params = { ...event, t: event.t };
    res.setBody(await app.handle(params));
  } catch (e) {
    console.log(JSON.stringify({ dialdesk: 'fatal', kind: e.kind || 'config' }));
    res.setBody('<?xml version="1.0" encoding="UTF-8"?><Response><Say>Dialdesk is not available right now. Goodbye.</Say><Hangup/></Response>');
  }
  return callback(null, res);
};
