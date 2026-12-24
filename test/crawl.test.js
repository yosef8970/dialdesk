'use strict';
// The tester's crawl (owner's Part R, R1 and R12): walk every menu key four
// levels deep, with fakes (no network, no cost), and fail on
//  - a key that works but MENUS.md does not list,
//  - a help screen longer than 20 seconds,
//  - a "press N, then N" or "go to X, then press N" that MENUS.md does not have,
//  - the same sentence said word for word again after a miss.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, Call, PIN } = require('./sim');

const ROOT = path.join(__dirname, '..');
const HOME = { SERPAPI_API_KEY: 'fake-serp-key', DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
const NOW = { now: () => Date.parse('2027-01-10T19:00:00Z') };
// About 2.6 spoken words a second (the tester's measure): 20 seconds.
const HELP_WORDS = 52;

function menus() {
  const md = fs.readFileSync(path.join(ROOT, 'MENUS.md'), 'utf8');
  const out = [];
  let cur = null;
  for (const line of md.split('\n')) {
    const h = /^#{2,3} ([a-z0-9-]+): (.+)$/.exec(line);
    if (h) { cur = { id: h[1], name: h[2], path: null, needs: '', keys: [] }; out.push(cur); continue; }
    if (!cur) continue;
    let m;
    if ((m = /^Path: (.*)$/.exec(line))) cur.path = /after the PIN/.test(m[1]) ? [] : m[1].trim().split(/\s+/);
    else if ((m = /^Needs: (.*)$/.exec(line))) cur.needs = m[1].trim();
    else if ((m = /^- ([0-9]): (.+)$/.exec(line))) cur.keys.push(m[1]);
  }
  return out;
}
const MENUS = menus();
const byPath = new Map(MENUS.map((m) => [m.path.join(' '), m]));
// A path MENUS.md has: a menu, or a key listed on a menu.
function known(keys) {
  if (byPath.has(keys.join(' '))) return true;
  const up = byPath.get(keys.slice(0, -1).join(' '));
  return !!(up && up.keys.includes(keys[keys.length - 1]));
}
// A key that is not on a menu; on a "say the name" screen a key is just
// not a name.
const NOT_OPTION = /^(That key is not an option\b|I did not hear a name\b)/;
// (Owner, L4: the old name, Dialdesk, is never said either.)
const BAD = /slow to answer|went wrong|try again in a minute|\berror\b|undefined|NaN|\[object|dial ?desk/i;

// "press 3, then 3" said with "from the main menu"; "go to X, then press N".
function pointerProblems(text) {
  const bad = [];
  for (const m of text.matchAll(/from the main menu,? press ([0-9])((?:,? then(?: press)? [0-9])*)/gi)) {
    const keys = [m[1], ...[...m[2].matchAll(/[0-9]/g)].map((x) => x[0])];
    if (!known(keys)) bad.push(`"${m[0]}" (${keys.join(' ')} is not in MENUS.md)`);
  }
  for (const m of text.matchAll(/\b([0-9]), then ([0-9])\b/g)) {
    const before = text.slice(Math.max(0, m.index - 12), m.index);
    if (/press $/i.test(before) && !/main menu/i.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
    if (!known([m[1], m[2]])) bad.push(`"${m[0]}" is not in MENUS.md`);
  }
  if (/\bpress 8\b/i.test(text) && /main menu/i.test(text)) bad.push('mentions the main menu key 8');
  return bad;
}

async function open(srv, keys) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial();
  let r = await c.press(PIN);
  for (const k of keys) r = await c.press(k);
  return { c, r };
}

test('crawl: src/menus-data.js is made from MENUS.md (node scripts/build-menus.js)', () => {
  const { build } = require('../scripts/build-menus');
  assert.equal(fs.readFileSync(path.join(ROOT, 'src/menus-data.js'), 'utf8'), build());
});

test('crawl: every key that works is in MENUS.md, and help is short', { timeout: 600000 }, async () => {
  const srv = await startServer(HOME, NOW);
  const bad = [];
  try {
    for (const m of MENUS) {
      if (m.needs || m.id === 'help') continue;
      for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
        if (m.keys.includes(k)) continue;
        const { r } = await open(srv, [...m.path, k]);
        if (!NOT_OPTION.test(r.text)) bad.push(`${m.path.join(' ') || 'main'} ${k} works but is not in MENUS.md: ${r.text.slice(0, 90)}`);
      }
      const { r } = await open(srv, [...m.path, '0']);
      const words = r.text.split(/\s+/).length;
      if (words > HELP_WORDS) bad.push(`${[...m.path, '0'].join(' ')} help is ${words} words (over 20 seconds): ${r.text.slice(0, 90)}`);
      for (const p of pointerProblems(r.text)) bad.push(`${[...m.path, '0'].join(' ')}: ${p}`);
    }
  } finally { await srv.close(); }
  assert.equal(bad.join('\n'), '');
});

test('crawl: four levels deep, no errors and every pointer matches MENUS.md', { timeout: 900000 }, async () => {
  const srv = await startServer(HOME, NOW);
  const bad = [];
  try {
    const walk = async (keys) => {
      const { r } = await open(srv, keys);
      if (BAD.test(r.text)) bad.push(`${keys.join(' ')}: ${r.text.slice(0, 120)}`);
      if (!r.gather && !/goodbye/i.test(r.text) && !/<Dial/.test(r.xml)) bad.push(`${keys.join(' ')}: does not listen`);
      for (const p of pointerProblems(r.text)) bad.push(`${keys.join(' ')}: ${p}`);
      if (keys.length >= 4) return;
      const m = byPath.get(keys.join(' '));
      if (!m || m.needs) return;
      for (const k of m.keys) await walk([...keys, k]);
    };
    for (const k of byPath.get('').keys) if (k !== '0') await walk([k]);
  } finally { await srv.close(); }
  assert.equal(bad.join('\n'), '');
});

test('crawl: after a miss, the same sentence is not said again word for word', { timeout: 300000 }, async () => {
  const srv = await startServer(HOME, NOW);
  const bad = [];
  try {
    // Speech the phone was not sure of (confidence 0.2), three times.
    for (const keys of [[], ['3', '2', '2'], ['4', '1'], ['4', '2'], ['4', '3'], ['6'], ['2', '1'], ['2', '2'], ['1', '4']]) {
      const { c } = await open(srv, keys);
      const heard = [];
      for (let i = 0; i < 3; i++) heard.push((await c.sayWords('blorf zindle quopp', 0.05)).text);
      const first = (t) => t.split(/(?<=[.?!])\s/)[0];
      if (first(heard[0]) === first(heard[1]) || first(heard[1]) === first(heard[2])) bad.push(`${keys.join(' ') || 'main'}: ${heard.map(first).join(' | ')}`);
      if (!/spell|press|type/i.test(heard[1] + heard[2])) bad.push(`${keys.join(' ') || 'main'}: no keypad offered after 2 misses: ${heard[1].slice(0, 100)}`);
    }
  } finally { await srv.close(); }
  assert.equal(bad.join('\n'), '');
});
