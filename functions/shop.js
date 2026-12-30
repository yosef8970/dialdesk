// Twilio Function: path /shop, visibility "public". The shopping-list
// website; it does its own sign-in with the Dialjet PIN (src/shop/web.js).
/* global Runtime, Twilio */
'use strict';

let web = null;
// The file and line an error came from, like "web.js:512" (no values).
function where(e) {
  const m = /([\w.-]+\.js):(\d+)/.exec(String((e && e.stack) || '').split('\n').slice(1).join(' '));
  return m ? `${m[1]}:${m[2]}` : '';
}

exports.handler = async function (context, event, callback) {
  const res = new Twilio.Response();
  res.appendHeader('Cache-Control', 'no-store');
  res.appendHeader('X-Frame-Options', 'DENY');
  res.appendHeader('X-Content-Type-Options', 'nosniff');
  res.appendHeader('Referrer-Policy', 'no-referrer');
  try {
    if (!web) {
      const { createLiveWebApp } = require(Runtime.getAssets()['/dialdesk.js'].path);
      web = createLiveWebApp(context);
    }
    res.appendHeader('Content-Security-Policy', (web.cspFor ? web.cspFor(event) : web.CSP) || `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src ${web.PAGE_JS_HASH}; form-action 'self'; base-uri 'none'`);
    const req = event.request || {};
    const params = { ...event };
    delete params.request;
    const cookie = (req.cookies || {})[web.COOKIE] || '';
    // A form sends its fields in the body, with a content type; a plain web
    // address has none. Sign-in is taken only from a form.
    const ctype = String(((req.headers || {})['content-type']) || '');
    const posted = req.headers ? /x-www-form-urlencoded|multipart\/form-data/i.test(ctype) : undefined;
    // A short hiccup (the data store slow to answer) gets one more try.
    // Who is visiting, hashed (for the try-it phone's per-visitor limit):
    // the address the owner's Worker passes on, else Twilio's own.
    const hd = req.headers || {};
    const visitor = require(Runtime.getAssets()['/dialdesk.js'].path).visitorOf(hd, context.DIALDESK_VISITOR_KEY || '');
    // The website's own timer (the Worker), known by its proof.
    const timer = require(Runtime.getAssets()['/dialdesk.js'].path).isTimer(hd, context.DIALDESK_VISITOR_KEY || '');
    let out;
    try { out = await web.handle({ params, cookie, posted, visitor, timer }); } catch (e) {
      console.log(JSON.stringify({ dialdesk: 'shop-retry', kind: e.kind || e.name || 'error', at: where(e) }));
      out = await web.handle({ params, cookie, posted, visitor });
    }
    if (out.setCookie) res.setCookie(web.COOKIE, out.setCookie, ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/shop', `Max-Age=${web.SESSION_MS / 1000}`]);
    if (out.clearCookie) res.removeCookie(web.COOKIE);
    res.appendHeader('Content-Type', out.type ? out.type + '; charset=utf-8' : 'text/html; charset=utf-8');
    res.setStatusCode(out.status || 200);
    res.setBody(out.body);
  } catch (e) {
    // Names and places only, never values.
    console.log(JSON.stringify({ dialdesk: 'shop-fatal', kind: e.kind || e.name || 'config', at: where(e) }));
    web = null; // start fresh on the next visit
    res.appendHeader('Content-Type', 'text/html; charset=utf-8');
    res.setStatusCode(500);
    res.setBody('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My Dialjet</title><body style="font:20px/1.5 system-ui,sans-serif;max-width:600px;margin:40px auto;padding:0 14px"><h1>One moment</h1><p>Your Dialjet website did not load this time. Please wait a few seconds and try again.</p><p><a href="/shop">Try again</a></p></body>');
  }
  return callback(null, res);
};
