'use strict';
// MENUS.md is the plan for every phone menu (owner, Dec 23). The phone must
// say each menu's line, and the private website and the public guide must
// list the same keys. All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, Call, PIN } = require('./sim');

const ROOT = path.join(__dirname, '..');
const HOME = { SERPAPI_API_KEY: 'fake-serp-key', DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z'), wrapFetch: () => async () => { throw new Error('no network in this test'); } };

// ---------- reading MENUS.md ----------
function menus() {
  const md = fs.readFileSync(path.join(ROOT, 'MENUS.md'), 'utf8');
  const out = [];
  let cur = null;
  for (const line of md.split('\n')) {
    const h = /^#{2,3} ([a-z0-9-]+): (.+)$/.exec(line);
    if (h) { cur = { id: h[1], name: h[2], path: null, says: '', needs: '', keys: [] }; out.push(cur); continue; }
    if (!cur) continue;
    let m;
    if ((m = /^Path: (.*)$/.exec(line))) cur.path = /after the PIN/.test(m[1]) ? [] : m[1].trim().split(/\s+/);
    else if ((m = /^Says: (.*)$/.exec(line))) cur.says = m[1].trim();
    else if ((m = /^Needs: (.*)$/.exec(line))) cur.needs = m[1].trim();
    else if ((m = /^- ([0-9]): (.+)$/.exec(line))) cur.keys.push({ key: m[1], what: m[2].trim() });
  }
  return out;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const saysRe = (says) => new RegExp(says.split(/\{[^}]*\}/).map(esc).join('[\\s\\S]*?'));

test('MENUS.md: every menu has a path, a line and keys that the line says', () => {
  const all = menus();
  assert.ok(all.length >= 20, 'all the menus are there');
  for (const m of all) {
    assert.ok(m.path, `${m.id}: a path`);
    assert.ok(m.says, `${m.id}: a line`);
    const said = m.keys.filter((k) => !/\((optional|in help)\)$/.test(k.what));
    assert.ok(said.length <= 7 || m.id === 'main', `${m.id}: at most 5 choices`);
    // Email stays as it was (the owner's word); main and minyan list more.
    if (!['main', 'minyan', 'email'].includes(m.id)) assert.ok(said.length <= 5, `${m.id}: at most 5 choices`);
    assert.ok(m.path.length <= 3, `${m.id}: at most 3 levels`);
    for (const k of m.keys) {
      if (k.key === '0' && m.id === 'main') continue;
      if (/\((optional|in help)\)$/.test(k.what)) continue;
      assert.match(m.says, new RegExp(`(press ${k.key}\\b|, ${k.key}\\.|press (?:[0-9]+, )*(?:[0-9]+ or )?${k.key}\\b|\\b${k.key} (to|for))`), `${m.id}: the line says key ${k.key}`);
    }
  }
});

test('MENUS.md: the phone says each menu line', { timeout: 300000 }, async () => {
  const srv = await startServer(HOME, NOW);
  const bad = [];
  try {
    for (const m of menus()) {
      if (m.needs) continue; // checked in that section's own tests
      const c = new Call(srv); c.classic = false; c.autoStepUp = false;
      await c.dial();
      let r = await c.press(PIN);
      for (const k of m.path) r = await c.press(k);
      if (!saysRe(m.says).test(r.text)) bad.push(`${m.id} (${m.path.join(' ') || 'main'}):\n  plan:  ${m.says}\n  phone: ${r.text}`);
    }
  } finally { await srv.close(); }
  assert.equal(bad.join('\n'), '');
});

// The website and the guide: each section's text lists its keys as "N what".
function sectionTexts() {
  const web = fs.readFileSync(path.join(ROOT, 'src/shop/web.js'), 'utf8');
  const pk = eval(/const PHONE_KEYS = (\[[\s\S]*?\]\]);/.exec(web)[1]); // eslint-disable-line no-eval
  const guide = fs.readFileSync(path.join(ROOT, 'guide/index.html'), 'utf8');
  // A row: key, name, short text, long text, and (optional) what it uses.
  const rows = [...guide.matchAll(/\['([0-9])','([^']+)','((?:[^'\\]|\\.)*)','((?:[^'\\]|\\.)*)'(?:,'(?:[^'\\]|\\.)*')?\]/g)].map((x) => [x[1], x[2], `${x[3]} ${x[4]}`]);
  return { web: Object.fromEntries(pk.map(([k, t]) => [k, t])), guide: Object.fromEntries(rows.map(([k, n, t]) => [k, `${n}: ${t}`])) };
}

test('MENUS.md: the website and the public guide list the same keys', () => {
  const all = menus();
  const main = all.find((m) => m.id === 'main');
  const { web, guide } = sectionTexts();
  const bad = [];
  for (const [where, texts] of [['website', web], ['guide', guide]]) {
    const keys = Object.keys(texts).filter((k) => k !== '0' || where === 'website').sort();
    const want = main.keys.map((k) => k.key).filter((k) => k !== '0' || where === 'website').sort();
    if (keys.join() !== want.join()) bad.push(`${where}: keys ${keys.join()} (plan: ${want.join()})`);
    for (const k of main.keys) {
      if (k.key === '0') continue;
      const t = texts[k.key] || '';
      if (!t.toLowerCase().startsWith(k.what.split(',')[0].toLowerCase())) bad.push(`${where} ${k.key}: should start with "${k.what}": ${t.slice(0, 60)}`);
    }
    for (const m of all.filter((x) => x.path && x.path.length === 1 && x.path[0] !== '0')) {
      const t = (texts[m.path[0]] || '').toLowerCase();
      for (const k of m.keys) if (!/\((optional|in help)\)$/.test(k.what) && !t.includes(`${k.key} ${k.what.toLowerCase()}`)) bad.push(`${where} ${m.path[0]}: missing "${k.key} ${k.what}"`);
    }
  }
  assert.equal(bad.join('\n'), '');
});

// Star twice, quickly, goes to the main menu from three levels down; one
// star, then a wait, goes back one step.
test('MENUS.md: star twice goes to the main menu', { timeout: 60000 }, async () => {
  const srv = await startServer({ ...HOME, DIALDESK_STAR_TWICE_MS: '2500' }, NOW);
  try {
    const c = new Call(srv); c.classic = false; c.autoStepUp = false;
    await c.dial();
    await c.press(PIN);
    await c.press('3'); await c.press('2');
    let r = await c.press('2');
    assert.match(r.text, /^Add an item|item/i);
    r = await c.press('*');
    assert.match(r.text, /^My list/);
    r = await c.press('*');
    assert.match(r.text, /^Main menu\./);
    // Slowly: one step at a time.
    await c.press('3');
    r = await c.press('2');
    await new Promise((res) => setTimeout(res, 2700));
    r = await c.press('*');
    assert.match(r.text, /^Shopping\./);
  } finally { await srv.close(); }
});

// "The menus are new" is no longer said (owner, R9: fewer words).
test('MENUS.md: the welcome no longer says the menus are new', { timeout: 60000 }, async () => {
  for (const [day, want] of [['2026-12-24T15:00:00Z', false], ['2027-01-02T15:00:00Z', false]]) {
    const srv = await startServer(HOME, { ...NOW, now: () => Date.parse(day) });
    try {
      const c = new Call(srv); c.classic = false; c.autoStepUp = false;
      await c.dial();
      const r = await c.press(PIN);
      assert.equal(/The menus are new: press 0 to hear them\./.test(r.text), want, `${day}: ${r.text}`);
    } finally { await srv.close(); }
  }
});
