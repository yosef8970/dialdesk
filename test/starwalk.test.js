'use strict';
// Every screen two levels down from the main menu (owner, Dec 23): keys
// always work (no screen is speech only), and star goes back exactly one
// step. All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
const NOW = { now: () => Date.parse('2026-12-17T19:00:00Z'), wrapFetch: () => async () => { throw new Error('no network in this test'); } };

const screen = (r) => {
  if (!r || !r.action) return '';
  try { return JSON.parse(Buffer.from(new URL(r.action).searchParams.get('t').split('.')[0], 'base64url').toString()).s || ''; } catch { return ''; }
};
const keysOk = (r) => !r.gather || !r.gather.input || /dtmf/.test(r.gather.input);

async function walk(srv, path) {
  const c = new Call(srv); c.classic = false; c.autoStepUp = false;
  await c.dial();
  let r = await c.press(PIN);
  const seen = [screen(r)];
  for (const k of path) { r = await c.press(k); seen.push(screen(r)); }
  return { c, r, seen };
}

test('every screen two levels down: keys work, and star goes back one step', { timeout: 300000 }, async () => {
  const srv = await startServer(HOME, NOW);
  const bad = [];
  try {
    for (const k1 of '12345678') {
      const one = await walk(srv, [k1]);
      const s1 = one.seen[1];
      if (!keysOk(one.r)) bad.push(`${k1} (${s1}): speech only`);
      if (!s1 || s1 === 'main') continue;
      const back1 = await one.c.press('*');
      if (screen(back1) !== 'main') bad.push(`${k1} (${s1}) then star: ${screen(back1) || 'no menu'}, not main`);
      for (const k2 of '123456789') {
        const two = await walk(srv, [k1, k2]);
        const s2 = two.seen[2];
        if (!keysOk(two.r)) bad.push(`${k1} ${k2} (${s2}): speech only`);
        // Same screen (a page turn, an answer) or no menu (a call placed): nothing to go back from.
        if (!s2 || s2 === s1 || s2 === 'main' || two.r.hangup) continue;
        const back = await two.c.press('*');
        if (screen(back) !== s1) bad.push(`${k1} ${k2} (${s2}) then star: ${screen(back) || 'no menu'}, not ${s1}`);
      }
    }
  } finally { await srv.close(); }
  assert.deepEqual(bad, []);
});
