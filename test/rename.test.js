'use strict';
// Dialjet, Part 0: the new name everywhere a person reads or hears it, the
// old address moving page visits to the new one, and nothing that posts to
// the old address breaking.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('../src/twiml');
const { workerCode } = require('../src/worker-code');
const { attachDomains } = require('../scripts/deploy-worker');
const { PUBLIC_PAGES } = require('../src/shop/pages');
const { HOST } = require('../src/shop/host');

const ROOT = path.join(__dirname, '..');
const MOVED = { 'mydialdesk.com': 'godialjet.com', 'www.mydialdesk.com': 'godialjet.com', 'www.godialjet.com': 'godialjet.com' };
function loadWorker(opts) {
  const mod = {};
  new Function('module', workerCode('https://example.twil.io', '', opts).replace('export default', 'module.exports ='))(mod);
  return mod.exports;
}
// The Worker asks the Twilio site for each page; a fake answers here.
async function withFakeTwilio(fn) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (u, init) => { asked.push({ url: String(u.url || u), method: (init && init.method) || (u && u.method) || 'GET' }); return new Response('<html><title>Dialjet</title></html>', { status: 200, headers: { 'content-type': 'text/html' } }); };
  try { return await fn(asked); } finally { globalThis.fetch = real; }
}
const ctx = { waitUntil: () => {} };
// The Worker's edge copy: an empty one here.
global.caches = global.caches || { default: { match: async () => undefined, put: async () => {} } };

test('the voice says the name as two words, "Dial jet"', () => {
  assert.match(T.say('Welcome to Dialjet.'), />Welcome to Dial jet\.</);
  const fast = fs.readFileSync(path.join(ROOT, 'functions', 'voice.protected.js'), 'utf8');
  assert.match(fast, /Welcome to Dial jet\./);
  assert.doesNotMatch(fast, /Welcome to Dial(desk|jet)\./);
});

test('the address on every page and in every search file is godialjet.com', () => {
  assert.equal(HOST, 'https://godialjet.com');
  const guide = fs.readFileSync(path.join(ROOT, 'guide', 'index.html'), 'utf8');
  assert.match(guide, /hello@godialjet\.com/);
  assert.doesNotMatch(guide, /hello@mydialdesk\.com/);
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme.split('\n')[0], /https:\/\/godialjet\.com/, 'the README\'s first line links the site');
  assert.doesNotMatch(readme, /Dialdesk/);
  assert.doesNotMatch(readme, /mydialdesk\.com/);
});

// Owner, L4: the old name is gone from everything a person reads or hears.
// Only these stay: setting names (DIALDESK_...), the GitHub repository's name (yosef8970/dialdesk), the
// Twilio service name "dialdesk" (renaming it would break existing users),
// and the old address's 301 move.
const KEEP = /\bDIALDESK_[A-Z0-9_]+|github\.com\/yosef8970\/dialdesk|raw\.githubusercontent\.com\/yosef8970\/dialdesk|service name "dialdesk"|service named `dialdesk`/g;
const OLD = /dialdesk/i;
test('no "Dialdesk" or "mydialdesk" in any public page, the private website or a spoken prompt', async () => {
  const files = ['guide/index.html', 'README.md', 'whatsnew.json', 'MENUS.md', 'LESSONS.md',
    ...fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f),
    ...fs.readdirSync(path.join(ROOT, 'src', 'shop')).filter((f) => f.endsWith('.js') && f !== 'guide.js').map((f) => 'src/shop/' + f),
    'functions/voice.protected.js', 'functions/shop.js'];
  const bad = [];
  for (const f of files) {
    fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      // Code names stay (storage keys, env var names, file names, log
      // fields): only the word as a person reads it counts.
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/\bDialdesk\b|mydialdesk\.com/.test(line.replace(KEEP, '')) && !/WORKER_MOVED|MOVED_HOSTS/.test(line)) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(bad, []);
  // Every public page as it is served, plus the search files and the 404 page.
  const { createWebApp } = require('../src/app');
  const { createMemoryStore } = require('../src/shop/store');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io' }, { store: createMemoryStore() });
  const { PAGES } = require('../src/shop/pages');
  for (const p of [undefined, ...Object.keys(PAGES), 'llms', 'robots', 'sitemap', 'nosuchpage']) {
    const b = String((await web.handle({ params: p ? { p } : {}, cookie: '' })).body || '');
    const left = b.replace(KEEP, '');
    assert.doesNotMatch(left, OLD, `page ${p || 'home'}: ${(left.match(/.{0,60}dialdesk.{0,40}/i) || [''])[0]}`);
  }
  // The private website's sign-in page.
  const signin = String((await web.handle({ params: { p: 'home' }, cookie: '' })).body || '');
  assert.doesNotMatch(signin.replace(KEEP, ''), OLD);
});

test('the welcome tells about the new name for two weeks, without the old name', () => {
  const ivr = fs.readFileSync(path.join(ROOT, 'src', 'ivr.js'), 'utf8');
  assert.match(ivr, /RENAMED = \['2026-12-23', '2027-01-06'\]/);
  assert.match(ivr, /Our new name is Dialjet\. Nothing else changed\. /);
  const news = JSON.parse(fs.readFileSync(path.join(ROOT, 'whatsnew.json'), 'utf8'));
  assert.ok(news.some((n) => /new name is Dialjet/.test(n.text) && n.text.length <= 160));
});

test('old address: every page visit moves to the same address on godialjet.com (301), robots.txt stays (Part 8)', () => withFakeTwilio(async (asked) => {
  const w = loadWorker({ moved: MOVED });
  const pages = ['/', '/sitemap.xml', '/shop', '/shop/settings', '/some/old/page', '/llms.txt', ...Object.keys(PUBLIC_PAGES), '/favicon.svg', '/og-image.png'];
  for (const host of Object.keys(MOVED)) {
    for (const p of pages) {
      const r = await w.fetch(new Request(`https://${host}${p}?utm=x`), {}, ctx);
      assert.equal(r.status, 301, `${host}${p}`);
      assert.equal(r.headers.get('location'), `https://godialjet.com${p}?utm=x`, `${host}${p}`);
    }
  }
  assert.equal(asked.length, 0, 'a moved page is not fetched');
  assert.notEqual((await w.fetch(new Request('https://mydialdesk.com/robots.txt'), {}, ctx)).status, 301, 'robots.txt is left alone');
  for (const q of ['tick', 'chatjob', 'sitejob']) assert.notEqual((await w.fetch(new Request(`https://mydialdesk.com/shop?p=${q}`), {}, ctx)).status, 301, q);
  // HEAD moves too; the new address itself is served, not moved.
  assert.equal((await w.fetch(new Request('https://mydialdesk.com/landline', { method: 'HEAD' }), {}, ctx)).status, 301);
  const r = await w.fetch(new Request('https://godialjet.com/landline'), {}, ctx);
  assert.notEqual(r.status, 301);
}));

test('old address: forms, callbacks and posts keep working where they are', () => withFakeTwilio(async (asked) => {
  const w = loadWorker({ moved: MOVED });
  for (const [u, init] of [
    ['https://mydialdesk.com/shop', { method: 'POST', body: 'a=login', headers: { 'content-type': 'application/x-www-form-urlencoded' } }],
    ['https://mydialdesk.com/', { method: 'POST', body: 'x=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } }],
    ['https://www.mydialdesk.com/shop', { method: 'POST', body: 'a=plaid', headers: { 'content-type': 'application/x-www-form-urlencoded' } }],
  ]) {
    const r = await w.fetch(new Request(u, init), {}, ctx);
    assert.notEqual(r.status, 301, u);
    assert.notEqual(r.status, 308, u);
  }
  assert.ok(asked.some((a) => a.method === 'POST'), 'posts reach the Twilio site');
}));

test('the Worker code people copy for their own address has no move rules', () => {
  const code = workerCode('https://example.twil.io');
  assert.match(code, /const MOVED = \{\};/);
  assert.doesNotMatch(code, /mydialdesk|godialjet\.com'/);
  // Move rules take plain host names only.
  assert.match(workerCode('https://example.twil.io', '', { moved: { 'a.com': 'b.com', "x'y": 'z.com' } }), /const MOVED = \{"a\.com":"b\.com"\};/);
});

test('the deploy adds godialjet.com to the Worker, or says exactly which permission is missing', async () => {
  const fake = (rules) => async (u, init = {}) => {
    const m = (init.method || 'GET') + ' ' + u.replace('https://api.cloudflare.com/client/v4', '');
    for (const [re, res] of rules) if (re.test(m)) return { ok: res.status < 400, status: res.status, json: async () => res.body };
    return { ok: false, status: 404, json: async () => ({ success: false }) };
  };
  const base = { token: 't', account: 'a'.repeat(32), name: 'mydialdesk', hosts: ['godialjet.com', 'www.godialjet.com'] };
  let notes = await attachDomains({ ...base, fetchImpl: fake([
    [/^GET \/accounts\/a+\/workers\/domains/, { status: 200, body: { success: true, result: [{ hostname: 'www.godialjet.com' }] } }],
    [/^GET \/zones\?name=godialjet\.com/, { status: 200, body: { success: true, result: [{ id: 'z1' }] } }],
    [/^PUT \/accounts\/a+\/workers\/domains/, { status: 200, body: { success: true } }],
  ]) });
  assert.deepEqual(notes, ['domains: added godialjet.com', 'domains: www.godialjet.com is already on the Worker']);
  notes = await attachDomains({ ...base, fetchImpl: fake([[/^GET \/accounts/, { status: 403, body: { success: false } }]]) });
  assert.match(notes.join(' '), /"Account > Workers Scripts > Edit"/);
  notes = await attachDomains({ ...base, fetchImpl: fake([
    [/^GET \/accounts/, { status: 200, body: { success: true, result: [] } }],
    [/^GET \/zones/, { status: 200, body: { success: true, result: [] } }],
  ]) });
  assert.match(notes[0], /godialjet\.com is not in this Cloudflare account, or the token cannot see it.*"Zone > Zone > Read"/);
  notes = await attachDomains({ ...base, fetchImpl: fake([
    [/^GET \/accounts/, { status: 200, body: { success: true, result: [] } }],
    [/^GET \/zones/, { status: 200, body: { success: true, result: [{ id: 'z1' }] } }],
    [/^PUT /, { status: 403, body: { success: false, errors: [{ message: 'Authentication error' }] } }],
  ]) });
  assert.match(notes[0], /could not add godialjet\.com \(Cloudflare said 403: Authentication error/);
});

test('the deploy turns on the move only for the owner\'s Worker', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'deploy.yml'), 'utf8');
  assert.match(yml, /WORKER_DOMAINS: godialjet\.com,www\.godialjet\.com/);
  assert.match(yml, /WORKER_MOVED: mydialdesk\.com,www\.mydialdesk\.com,www\.godialjet\.com>godialjet\.com/);
});
