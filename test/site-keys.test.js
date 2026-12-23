'use strict';
// Every key the public website names must be a real key in MENUS.md (the
// plan for every phone menu). Renders every public page: the homepage (with
// its key panels, the keypad labels, the FAQ and its JSON-LD), every article
// page, the privacy page, the not-found page and llms.txt. Fails on any
// "press N", "N, then N", "key N" or "Key N" that MENUS.md does not have.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const seo = require('../src/shop/seo');
const MENUS = seo.parseMenus(fs.readFileSync(path.join(ROOT, 'MENUS.md'), 'utf8'));
const at = (p) => MENUS.find((m) => m.path && m.path.join(' ') === p.join(' '));
const MAIN = at([]);
// A key path is real if it is a menu, or a key on a menu.
function real(keys) {
  if (at(keys)) return true;
  const menu = at(keys.slice(0, -1));
  return !!(menu && menu.keys.some((k) => k.key === keys[keys.length - 1]));
}
// Keys that some menu in MENUS.md has (a bare "press N" deep in a menu).
const ANY_KEY = new Set(['0', ...MENUS.flatMap((m) => m.keys.map((k) => k.key))]);

async function pages() {
  const { createWebApp } = require('../src/app');
  const web = createWebApp({ DIALDESK_PIN_HASH: 'a'.repeat(32) + ':' + 'b'.repeat(64), DIALDESK_SESSION_SECRET: 'x'.repeat(40), DIALDESK_BASE_URL: 'https://example.twil.io', DIALDESK_DEMO: 'on' }, { store: require('../src/shop/store').createMemoryStore() });
  const out = [['homepage', (await web.handle({ params: {}, cookie: '' })).body], ['llms.txt', (await web.handle({ params: { p: 'llms' }, cookie: '' })).body]];
  const P = require('../src/shop/pages');
  for (const k of Object.keys(P.PAGES)) out.push([P.PAGES[k].path, (await web.handle({ params: { p: k }, cookie: '' })).body]);
  out.push(['not found', P.notFound()]);
  return out;
}
const text = (html) => String(html).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\\n/g, ' ').replace(/[ \t]+/g, ' ');

function badKeys(t) {
  const bad = [];
  // "2, then 4", "press 2, 2, then 2"
  for (const m of t.matchAll(/\b(\d)((?:, \d)*), then (\d)\b/g)) {
    const keys = [m[1], ...(m[2].match(/\d/g) || []), m[3]];
    if (!real(keys)) bad.push(`"${m[0]}" is not a path in MENUS.md`);
  }
  // "Key 8", "key 8": the main menu's keys.
  for (const m of t.matchAll(/\b[Kk]ey (\d)\b/g)) if (!MAIN.keys.some((k) => k.key === m[1])) bad.push(`"${m[0]}" is not a main-menu key`);
  // "press 8": a key no menu has.
  for (const m of t.matchAll(/\b[Pp]ress (\d)\b(?!,? then| ?\d)/g)) if (!ANY_KEY.has(m[1])) bad.push(`"${m[0]}" is not a key in MENUS.md`);
  // Where things are (src/menumap.js, from MENUS.md): a taxi, flights.
  const { shortKeys } = require('../src/menumap');
  for (const [re, id] of [[/taxi(?: or car service)?(?::|,? press| is) (\d(?:, \d)*, then \d)/gi, 'car'], [/flights?[^.\d]{0,40}press (\d(?:, \d)*, then \d)/gi, 'flights']]) {
    for (const m of t.matchAll(re)) if (m[1] !== shortKeys(id)) bad.push(`"${m[0]}": ${id} is ${shortKeys(id)}`);
  }
  // The old main menu: 8 for the assistant, 9 to hang up, eight parts.
  for (const re of [/\bpress 8\b[^.]{0,30}assistant/i, /\b8 (?:for )?the assistant/i, /\b9 (?:to )?hang up|\b9 hangs up/i, /eight parts|from 1 to 8|1 to 8\b/i, /listens only once|once (?:a|per) call/i]) {
    const m = re.exec(t);
    if (m) bad.push(`old main menu: "${m[0]}"`);
  }
  return bad;
}

test('site keys: the checker itself catches old keys', () => {
  assert.equal(badKeys('Press 2, then 4. Press 6, then 3. Key 7: Money. Press 1, then 2. 2, 3, then 1 hmm 2, 2, then 2.').join('\n'), '');
  assert.ok(badKeys('a taxi: 2, then 2').length);
  assert.ok(badKeys('How do I book a flight? Press 2, then 3.').length);
  assert.ok(badKeys('then press 7, then 6').length);
  assert.ok(badKeys('Key 8: Ask the assistant').length);
  assert.ok(badKeys('Press 8 for the assistant').length);
  assert.ok(badKeys('9 to hang up').length);
});

test('site keys: every public page names only keys that MENUS.md has', async () => {
  const bad = [];
  for (const [where, html] of await pages()) for (const b of badKeys(text(html))) bad.push(`${where}: ${b}`);
  assert.equal(bad.join('\n'), '');
});

test('site keys: the homepage key panels are made from MENUS.md (run node scripts/sync-guide.js)', async () => {
  const guide = fs.readFileSync(path.join(ROOT, 'guide', 'index.html'), 'utf8');
  const want = seo.keyRows(MENUS);
  assert.deepEqual(seo.guideRows(guide), want, 'guide/index.html');
  assert.deepEqual(seo.guideRows(require('../src/shop/guide')), want, 'src/shop/guide.js');
  // Every main-menu key has a panel, and no others (no Key 8 card).
  assert.deepEqual(want.map((r) => r[0]), MAIN.keys.map((k) => k.key));
  // llms.txt lists the same choices.
  for (const [k, n, c] of want.filter((r) => r[0] !== '0')) assert.ok(seo.LLMS.includes(`- ${k} ${n}: ${c.join('; ')}.`), `llms.txt key ${k}`);
});

test('site keys: the demo keypad has no "Assistant" or "Hang up" label, and its picture text matches', () => {
  const g = fs.readFileSync(path.join(ROOT, 'guide', 'index.html'), 'utf8');
  const pad = new Map(JSON.parse(g.match(/const pad=(\[\[.*?\]\]);/)[1].replace(/'/g, '"')));
  for (const k of ['8', '9']) assert.equal(pad.get(k), '', `key ${k} has no label`);
  for (const [, label] of pad) assert.doesNotMatch(label, /assistant|talk|hang up/i);
  const aria = g.match(/<p class="vh" id="padsum">([^<]+)<\/p>/)[1];
  assert.doesNotMatch(aria, /assistant|hang up/i);
  assert.doesNotMatch(g, /'8':\['Talk'|'9':\['Hang up'/);
  // The demo itself has no key labels of its own.
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'src', 'demo.js'), 'utf8'), /Assistant'|'Hang up/);
});

test('site keys: the FAQ JSON-LD says the same as the page (flights 2, then 4; JFK 5 3 5; filters)', async () => {
  const [[, home]] = await pages();
  const ld = JSON.parse(home.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema.org","@type":"FAQPage".*?)<\/script>/)[1]);
  const flight = ld.mainEntity.find((e) => e.name === 'How do I book a flight?').acceptedAnswer.text;
  assert.match(flight, /press 2, then 4\./);
  assert.match(flight, /5 3 5 for JFK/);
  assert.ok(home.includes(flight), 'the page says it word for word');
  assert.ok(ld.mainEntity.some((e) => /internet filter/.test(e.name) && /support@techloq\.com/.test(e.acceptedAnswer.text)));
});
