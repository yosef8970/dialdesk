'use strict';
// Private settings page at /settings. Password sign-in (scrypt hash in
// DIALDESK_ADMIN_HASH), signed HttpOnly cookie for 30 minutes, 5 failed
// sign-ins lock it for 15 minutes. Shows connection status, costs, test
// status and the keypad guide, and builds settings text to paste into the
// Twilio environment variables. It stores nothing and never shows secrets.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const COOKIE = 'dd_admin';
const SESSION_MS = 30 * 60 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`;
}

function checkPassword(pw, stored) {
  if (!stored || typeof pw !== 'string' || pw.length < 10 || pw.length > 200) return false;
  const [salt, h] = String(stored).split(':');
  if (!salt || !/^[0-9a-f]{64}$/.test(h || '')) return false;
  const got = crypto.scryptSync(pw, salt, 32);
  return crypto.timingSafeEqual(got, Buffer.from(h, 'hex'));
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function parseJson(v, fb) { try { return v ? JSON.parse(v) : fb; } catch { return fb; } }

function createAdmin(env, { now = () => Date.now(), log = () => {}, statusFile = path.join(__dirname, '..', 'test-status.json') } = {}) {
  const secret = env.DIALDESK_SESSION_SECRET;
  const base = String(env.DIALDESK_BASE_URL || '').replace(/\/$/, '');
  let fails = [];

  const sign = (p) => crypto.createHmac('sha256', secret).update('admin|' + p).digest('base64url');
  function makeCookie() {
    const p = String(now() + SESSION_MS);
    return `${p}.${sign(p)}`;
  }
  function validCookie(header) {
    const m = String(header || '').match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`));
    if (!m) return false;
    const [p, mac] = m[1].split('.');
    const want = sign(p || '');
    if (!mac || mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return false;
    return Number(p) > now();
  }
  const setCookie = (v, maxAge) => `${COOKIE}=${v}; Path=/settings; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

  function page(body, nonce) {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Dialdesk settings</title>
<style nonce="${nonce}">body{font:18px/1.5 system-ui,sans-serif;max-width:820px;margin:24px auto;padding:0 16px;color:#1b1b1b}h1{font-size:28px}h2{font-size:21px;margin-top:32px;border-bottom:2px solid #eee}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:6px 8px;text-align:left;vertical-align:top}.on{color:#0a7a2f;font-weight:600}.off{color:#a15c00;font-weight:600}input,textarea,select,button{font:inherit;padding:6px}textarea{width:100%;min-height:90px}button{background:#1a56db;color:#fff;border:0;border-radius:6px;padding:8px 16px;cursor:pointer}pre{background:#f5f5f5;padding:10px;white-space:pre-wrap;word-break:break-all}.muted{color:#666}</style></head><body>${body}</body></html>`;
  }

  function loginPage(msg, nonce) {
    return page(`<h1>Dialdesk settings</h1>${msg ? `<p class="off">${esc(msg)}</p>` : ''}<form method="post" action="/settings/login"><label>Password<br><input type="password" name="password" autocomplete="current-password" required minlength="10"></label> <button>Sign in</button></form>`, nonce);
  }

  function readStatus() {
    try { return JSON.parse(fs.readFileSync(statusFile, 'utf8')); } catch { return null; }
  }

  function dashboard(nonce) {
    const yes = (b, on = 'Connected', off = 'Not connected') => `<span class="${b ? 'on' : 'off'}">${b ? on : off}</span>`;
    const favs = parseJson(env.DIALDESK_FAVORITE_SENDERS, []);
    const places = parseJson(env.DIALDESK_SAVED_PLACES, []);
    const rate = Number(env.DIALDESK_RATE ?? 2);
    const st = readStatus();
    const rows = [
      ['Phone line (Twilio webhook)', yes(Boolean(base), 'Set up', 'Not set up'), 'Answers your calls. Connects you onward only when you press a key for it.'],
      ['Gmail', yes(Boolean(env.GMAIL_REFRESH_TOKEN)), 'Reads your mail. Nothing is ever deleted. With the email script, it sends a reply, forward or letter only when you press 1.'],
      ['AI summaries', yes(Boolean(env.ANTHROPIC_API_KEY), 'On', 'Off (first sentences are read instead)'), 'Under 1 cent per summary.'],
      ['Weather', yes(Boolean(env.DIALDESK_WEATHER_LAT && env.DIALDESK_WEATHER_LON), 'On', 'Not set up'), 'Free (US National Weather Service).'],
      ['Packages', yes(Boolean(env.GMAIL_REFRESH_TOKEN), 'On', 'Needs Gmail'), 'Free: read from your order and shipping emails.'],
      ['Maps and directions (Google Maps)', yes(Boolean(env.GOOGLE_MAPS_KEY), 'On', 'Not connected'), 'Inside Google\'s free monthly amounts for personal use.'],
      ['Speaking instead of keys', yes(env.DIALDESK_SPEECH === 'on', 'On', 'Off until you approve'), 'Paid Twilio feature: needs your approval.'],
      ['Shopping list, best price and ordering', yes(Boolean(env.ZINC_API_KEY), String(env.ZINC_API_KEY).startsWith('zn_test_') ? 'Practice mode' : 'On', 'Needs Zinc'), 'Orders are placed only after you hear the total and press 1. Up to 150 dollars an order and 300 a month.'],
      ['Shopping assistant (talking)', yes(Boolean(env.ANTHROPIC_API_KEY), 'On', 'Needs a Claude key'), 'Shopping only; anything else gets: I can only help with shopping.'],
      ['Send money (Gelt and your bank)', yes(env.DIALDESK_CONNECT === 'on', 'On', 'Off'), 'Connects your call to Gelt or your bank. Your codes go only to them.'],
      ['Connecting your call to a store', yes(env.DIALDESK_CONNECT === 'on', 'On', 'Off'), 'About 2 cents a minute, 30 minutes at most per connection.'],
      ['Zelle and payments', '<span class="off">Off</span>', 'Dialdesk never sends money. It can only save a reminder for you to send at your bank\'s website. Never asks for banking passwords, PINs or codes.'],
    ];
    const tests = st ? `<p>Last run ${esc(st.date)}: <b class="${st.fail ? 'off' : 'on'}">${st.pass} passed, ${st.fail} failed</b> (simulated calls with fake Twilio and a fake mailbox).</p><details><summary>Show tests</summary><ul>${st.tests.map((t) => `<li>${t.ok ? '✅' : '❌'} ${esc(t.name)}</li>`).join('')}</ul></details>` : '<p class="muted">No test results on this server yet.</p>';
    return page(`<h1>Dialdesk settings</h1>
<form method="post" action="/settings/logout"><button>Sign out</button></form>
<h2>Connections</h2><table><tr><th>Feature</th><th>Status</th><th>Notes</th></tr>${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${esc(r[2])}</td></tr>`).join('')}</table>
<h2>Costs (estimates)</h2><table><tr><th>Item</th><th>Cost</th></tr>
<tr><td>Twilio phone number</td><td>About $1.15 a month</td></tr>
<tr><td>Incoming call minutes and voice</td><td>About 1 to 2 cents per minute (Twilio)</td></tr>
<tr><td>AI email summary</td><td>Under 1 cent each</td></tr>
<tr><td>Weather, packages, this website</td><td>Free</td></tr>
<tr><td>Google Maps</td><td>Free monthly amounts cover personal use</td></tr><tr><td>Speaking a place (key 8 in Maps)</td><td>About 2 cents each time, only when you press 8</td></tr></table>
<h2>Test status</h2>${tests}
<h2>Keypad guide</h2>
<p>Call your Twilio number, type your PIN, then <b>#</b>. On every menu: <b>0</b> help, <b>*</b> back.</p>
<table><tr><th>Main menu key</th><th>What it does</th></tr><tr><td>1</td><td>Email, packages and letters</td></tr><tr><td>2</td><td>Getting around: directions, call a car, flights, trips</td></tr><tr><td>3</td><td>Shopping</td></tr><tr><td>4</td><td>Calls and contacts: find a number, reach a company, address book, speed dial</td></tr><tr><td>5</td><td>Weather and markets</td></tr><tr><td>6</td><td>Minyan and zmanim</td></tr><tr><td>7</td><td>Money: bank balances and paying someone</td></tr><tr><td>8</td><td>Ask the assistant, or say what you want</td></tr><tr><td>9</td><td>Hang up</td></tr><tr><td>0</td><td>Help</td></tr></table>
<h2>Your settings</h2>
<p>Voice speed now: <b>${['slow', 'a little slow', 'normal', 'fast'][rate] || 'normal'}</b>. Favorite senders: <b>${favs.length ? favs.map((f) => esc(f.name)).join(', ') : 'none'}</b>. Saved places: <b>${places.length ? places.map((p) => esc(p.name)).join(', ') : 'none'}</b>.</p>
<p>To change them, fill this in and press <b>Make settings</b>. Then copy each line into your Twilio service's Environment Variables and deploy. Nothing is saved on this page.</p>
<form id="f"><p><label>Voice speed <select id="rate"><option value="0">Slow</option><option value="1">A little slow</option><option value="2" selected>Normal</option><option value="3">Fast</option></select></label></p>
<p><label>Favorite senders, one per line: <i>Name, email address</i><br><textarea id="favs" placeholder="Mom, mom@example.net"></textarea></label></p>
<p><label>Saved places, one per line: <i>Name, full address</i><br><textarea id="places" placeholder="Home, 1 Main St, Springfield"></textarea></label></p>
<p><label>Weather location: latitude <input id="lat" size="9"> longitude <input id="lon" size="9"> name <input id="wname" size="12" placeholder="Home"></label></p>
<button type="button" id="make">Make settings</button></form><pre id="out" class="muted">Your settings appear here.</pre>
<script nonce="${nonce}">
document.getElementById('make').onclick=function(){
 function rows(id){return document.getElementById(id).value.split('\\n').map(function(l){var i=l.indexOf(',');return i<0?null:[l.slice(0,i).trim(),l.slice(i+1).trim()]}).filter(function(r){return r&&r[0]&&r[1]}).slice(0,9)}
 var favs=rows('favs').map(function(r){return {name:r[0],q:r[1]}});
 var places=rows('places').map(function(r){return {name:r[0],address:r[1]}});
 var lines=['DIALDESK_RATE='+document.getElementById('rate').value,'DIALDESK_FAVORITE_SENDERS='+JSON.stringify(favs),'DIALDESK_SAVED_PLACES='+JSON.stringify(places)];
 var la=document.getElementById('lat').value.trim(),lo=document.getElementById('lon').value.trim();
 if(la&&lo){lines.push('DIALDESK_WEATHER_LAT='+la,'DIALDESK_WEATHER_LON='+lo,'DIALDESK_WEATHER_PLACE='+(document.getElementById('wname').value.trim()||'Home'))}
 var o=document.getElementById('out');o.textContent=lines.join('\\n');o.className='';
};
</script>`, nonce);
  }

  function send(res, status, html, nonce, extra = {}) {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      ...extra,
    });
    res.end(html);
  }

  function sameOrigin(req) {
    const o = req.headers.origin;
    return !o || o === base;
  }

  // Returns true when it handled the request.
  function handle(req, res, u, body) {
    if (!u.pathname.startsWith('/settings')) return false;
    const nonce = crypto.randomBytes(16).toString('base64');
    if (!env.DIALDESK_ADMIN_HASH) { send(res, 404, page('<p>Settings page is not set up.</p>', nonce), nonce); return true; }
    if (req.method === 'GET' && u.pathname === '/settings') {
      if (validCookie(req.headers.cookie)) send(res, 200, dashboard(nonce), nonce);
      else send(res, 200, loginPage('', nonce), nonce);
      return true;
    }
    if (req.method === 'POST' && !sameOrigin(req)) { send(res, 403, page('<p>Not allowed.</p>', nonce), nonce); return true; }
    if (req.method === 'POST' && u.pathname === '/settings/login') {
      fails = fails.filter((t) => now() - t < LOCK_MS);
      if (fails.length >= MAX_FAILS) {
        log('admin-locked', {});
        send(res, 429, loginPage('Too many wrong passwords. Try again in 15 minutes.', nonce), nonce);
        return true;
      }
      const pw = new URLSearchParams(body).get('password') || '';
      if (!checkPassword(pw, env.DIALDESK_ADMIN_HASH)) {
        fails.push(now());
        log('admin-fail', { count: fails.length });
        send(res, 401, loginPage('That password is not correct.', nonce), nonce);
        return true;
      }
      fails = [];
      log('admin-ok', {});
      res.writeHead(303, { Location: '/settings', 'Set-Cookie': setCookie(makeCookie(), SESSION_MS / 1000), 'Cache-Control': 'no-store' });
      res.end();
      return true;
    }
    if (req.method === 'POST' && u.pathname === '/settings/logout') {
      res.writeHead(303, { Location: '/settings', 'Set-Cookie': setCookie('x', 0) });
      res.end();
      return true;
    }
    send(res, 404, page('<p>Not found.</p>', nonce), nonce);
    return true;
  }

  return { handle };
}

module.exports = { createAdmin, hashPassword, checkPassword };
