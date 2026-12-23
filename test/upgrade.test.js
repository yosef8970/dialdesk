'use strict';
// Dialjet, Part 0: an owner on the previous version updates. Their line
// was used on the old version (a call that saved things, the website signed
// in and a setting saved); then the new version starts with the same saved
// data, and every main-menu key and every private page still works.
//
// It needs the previous version in a folder: scripts/upgrade-check.sh makes
// one (a clone of the public repository before this change) and runs this
// file with UPGRADE_FROM set. Without UPGRADE_FROM it is skipped.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const crypto = require('crypto');

const OLD = process.env.UPGRADE_FROM ? path.resolve(process.env.UPGRADE_FROM) : '';
const BAD = /slow to answer|went wrong|try again in a minute|\berror\b|undefined|NaN|\[object/i;
const PAGES = ['', 'list', 'connect', 'features', 'settings', 'security', 'money', 'accounts', 'alerts', 'services', 'sites', 'support', 'today'];

// One version's call and website, sharing one saved-data store.
async function line(dir, store, secret) {
  const sim = require(path.join(dir, 'test', 'sim.js'));
  const { createWebApp } = require(path.join(dir, 'src', 'app.js'));
  const { hashPin } = require(path.join(dir, 'src', 'session.js'));
  const srv = await sim.startServer({}, { store });
  const web = createWebApp({ ...srv.env, DIALDESK_SESSION_SECRET: secret, DIALDESK_PIN_HASH: hashPin(sim.PIN) }, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => '' }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => {
    const out = await web.handle({ params, cookie });
    if (out.setCookie) cookie = out.setCookie;
    return { ...out, k: (String(out.body).match(/name="k" value="([^"]+)"/) || [])[1] };
  };
  const call = async () => { const c = new sim.Call(srv); c.classic = false; await c.dial(); await c.press(sim.PIN); return c; };
  return { srv, post, call, PIN: sim.PIN };
}

test('update from the previous version: saved data, every call path and the private site still work', { skip: !OLD && 'set UPGRADE_FROM to the previous version (scripts/upgrade-check.sh)' }, async () => {
  const { createMemoryStore } = require(path.join(OLD, 'src', 'shop', 'store.js'));
  const store = createMemoryStore();
  const secret = crypto.randomBytes(32).toString('hex');

  // 1. The previous version: a call that saves an item, and the website.
  const old = await line(OLD, store, secret);
  try {
    const c = await old.call();
    let r = await c.sayWords('add milk to my list');
    if (/press 1/i.test(r.text) && !/^Added/.test(r.text)) r = await c.press('1');
    let w = await old.post({ a: 'login', pin: old.PIN });
    assert.ok(w.k, 'the old website signs in');
    w = await old.post({ k: w.k, p: 'list' });
    assert.match(w.body, /milk/i, 'the old version saved the item');
  } finally { await old.srv.close(); }
  const saved = JSON.parse(JSON.stringify([...store.m.entries()]));
  assert.ok(saved.length > 0, 'the old version saved something');

  // 2. The new version, with the same saved data.
  const ROOT = path.join(__dirname, '..');
  const { createMemoryStore: newStore } = require(path.join(ROOT, 'src', 'shop', 'store.js'));
  const store2 = newStore();
  for (const [k, v] of saved) store2.m.set(k, v);
  const now = await line(ROOT, store2, secret);
  try {
    // Every main-menu key, help, and back.
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '0']) {
      const c = await now.call();
      const r = await c.press(k);
      assert.ok(r.text && r.gather, `key ${k} answers and listens`);
      assert.doesNotMatch(r.text, BAD, `key ${k}: ${r.text}`);
      const back = await c.press('*');
      assert.match(back.text, /^Main menu\./, `star after ${k}`);
    }
    // What the old version saved is still there.
    const c = await now.call();
    let r = await c.press('3');
    r = await c.press('2');
    r = await c.press('1');
    assert.match(r.text, /milk/i, 'the list saved on the old version is read');
    // The private site: sign in with the same PIN; every page opens.
    let w = await now.post({ a: 'login', pin: now.PIN });
    assert.ok(w.k, 'the new website signs in with the same PIN');
    for (const p of PAGES) {
      const page = await now.post({ k: w.k, p });
      assert.equal(page.status || 200, 200, `page ${p || 'home'}`);
      assert.doesNotMatch(String(page.body).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<textarea[\s\S]*?<\/textarea>/g, ''), /went wrong|\bundefined\b|\[object Object\]/, `page ${p || 'home'}`);
      if (page.k) w = page;
    }
    w = await now.post({ k: w.k, p: 'list' });
    assert.match(w.body, /milk/i, 'the new website shows the old list');
  } finally { await now.srv.close(); }
});
