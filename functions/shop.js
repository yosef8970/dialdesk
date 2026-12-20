// Twilio Function: path /shop, visibility "public". The shopping-list
// website; it does its own sign-in with the Dialdesk PIN (src/shop/web.js).
/* global Runtime, Twilio */
'use strict';

let web = null;

exports.handler = async function (context, event, callback) {
  const res = new Twilio.Response();
  res.appendHeader('Content-Type', 'text/html; charset=utf-8');
  res.appendHeader('Cache-Control', 'no-store');
  res.appendHeader('X-Frame-Options', 'DENY');
  res.appendHeader('X-Content-Type-Options', 'nosniff');
  res.appendHeader('Referrer-Policy', 'no-referrer');
  try {
    if (!web) {
      const { createLiveWebApp } = require(Runtime.getAssets()['/dialdesk.js'].path);
      web = createLiveWebApp(context);
    }
    res.appendHeader('Content-Security-Policy', web.CSP || `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src ${web.PAGE_JS_HASH}; form-action 'self'; base-uri 'none'`);
    const req = event.request || {};
    const params = { ...event };
    delete params.request;
    const out = await web.handle({ params, cookie: (req.cookies || {})[web.COOKIE] || '' });
    if (out.setCookie) res.setCookie(web.COOKIE, out.setCookie, ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/shop', `Max-Age=${web.SESSION_MS / 1000}`]);
    if (out.clearCookie) res.removeCookie(web.COOKIE);
    res.setStatusCode(out.status || 200);
    res.setBody(out.body);
  } catch (e) {
    console.log(JSON.stringify({ dialdesk: 'shop-fatal', kind: e.kind || 'config' }));
    res.setStatusCode(500);
    res.setBody('<p>The shopping list is not available right now.</p>');
  }
  return callback(null, res);
};
