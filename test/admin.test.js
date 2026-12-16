'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, BASE } = require('./sim');
const { hashPassword } = require('../src/admin');

const PW = 'correct horse battery';

async function withServer(fn, env = {}, opts) {
  const srv = await startServer({ DIALDESK_ADMIN_HASH: hashPassword(PW), GOOGLE_MAPS_KEY: '', ...env }, opts);
  try { await fn(srv); } finally { await srv.close(); }
}

function req(srv, path, { method = 'GET', body, cookie, origin } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  return fetch(`http://127.0.0.1:${srv.port}${path}`, { method, headers, body, redirect: 'manual' });
}

async function signIn(srv, pw = PW) {
  const r = await req(srv, '/settings/login', { method: 'POST', body: new URLSearchParams({ password: pw }).toString(), origin: BASE });
  const sc = r.headers.get('set-cookie') || '';
  return { r, cookie: sc.split(';')[0], sc };
}

test('settings page: sign-in required, nothing private before sign-in', () => withServer(async (srv) => {
  const r = await req(srv, '/settings');
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /type="password"/);
  assert.doesNotMatch(html, /Jane|Gmail|Connections/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
}));

test('settings page: right password signs in with a secure cookie; dashboard shows status but no secrets', () => withServer(async (srv) => {
  assert.ok(srv.env.GMAIL_REFRESH_TOKEN.length > 10);
  const { r, cookie, sc } = await signIn(srv);
  assert.equal(r.status, 303);
  assert.match(sc, /HttpOnly/);
  assert.match(sc, /Secure/);
  assert.match(sc, /SameSite=Strict/);
  const d = await req(srv, '/settings', { cookie });
  const html = await d.text();
  assert.match(html, /Connections/);
  assert.match(html, /Gmail \(read-only\)<\/td><td><span class="on">Connected/);
  assert.match(html, /Maps and directions \(Google Maps\)<\/td><td><span class="off">Not connected/);
  assert.match(html, /Favorite senders: <b>Jane<\/b>/);
  assert.match(html, /Keypad guide/);
  for (const secret of [srv.env.DIALDESK_SESSION_SECRET, srv.env.GMAIL_REFRESH_TOKEN, 'fake-key', srv.env.DIALDESK_PIN_HASH, srv.env.DIALDESK_ADMIN_HASH, 'jane@example.com']) {
    assert.ok(!html.includes(secret), 'dashboard leaked a secret');
  }
}, { GMAIL_REFRESH_TOKEN: 'fake-refresh-token-0123456789' }));

test('settings page: wrong passwords are refused and lock after 5 tries', () => withServer(async (srv) => {
  for (let i = 0; i < 5; i++) {
    const { r } = await signIn(srv, 'wrong password ' + i);
    assert.equal(r.status, 401);
  }
  const { r } = await signIn(srv);
  assert.equal(r.status, 429, 'even the right password waits during the lock');
  assert.ok(!srv.logs.join('').includes('wrong password'));
}));

test('settings page: forged, expired and cross-site requests are refused', async () => {
  let clock = Date.UTC(2026, 11, 15, 12, 0);
  await withServer(async (srv) => {
    let html = await (await req(srv, '/settings', { cookie: 'dd_admin=99999999999999.forged' })).text();
    assert.match(html, /type="password"/);
    const { cookie } = await signIn(srv);
    clock += 31 * 60 * 1000;
    html = await (await req(srv, '/settings', { cookie })).text();
    assert.match(html, /type="password"/, 'session expired after 30 minutes');
    const x = await req(srv, '/settings/login', { method: 'POST', body: 'password=' + encodeURIComponent(PW), origin: 'https://evil.example' });
    assert.equal(x.status, 403);
  }, {}, { now: () => clock });
});

test('settings page is hidden when no admin password is set', async () => {
  const srv = await startServer({});
  try {
    const r = await req(srv, '/settings');
    assert.equal(r.status, 404);
  } finally { await srv.close(); }
});
