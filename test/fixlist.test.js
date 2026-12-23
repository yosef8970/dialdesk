'use strict';
// The fix list from testing (December 2026): alert sender checks and
// wording, trusted callers, master-key changes, what is and is not read
// out, long menus 5 at a time, duplicate keys, "more choices", and
// sound-alike words. All with fakes: no network, no calls, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startServer, Call, PIN, defaultMailbox, msg } = require('./sim');
const { parseAlert, dayOf, trustedRoot, authPassed } = require('../src/connectors/alerts/parse');
const { redact, redactSecrets, hasGateCode } = require('../src/connectors/redact');
const { speakNumbers } = require('../src/clean');
const { createGuard } = require('../src/security');
const vault = require('../src/connectors/vault');
const { createMemoryStore } = require('../src/shop/store');
const { createLiveWebApp } = require('../src/app');
const { hashPin } = require('../src/session');
const { paged } = require('../src/paged');
const { rules } = require('../src/intent');
const { COMPANIES } = require('../src/support-data');

const D = Date.parse('2026-12-15T15:00:00Z');
const from = (name, dom, auth = 'pass') => ({ from: `${name} <alerts@${dom}>`, fromAddr: `alerts@${dom}`, auth: auth == null ? undefined : `mx.google.com; dkim=${auth} header.i=@${dom} header.d=${dom}` });
const alert = (who, subject, text) => parseAlert({ ...who, subject, text, date: D });

// ---------- Part 1: account alerts ----------

test('alerts: only listed company domains (and subdomains) with a DKIM or SPF pass are said as fact', () => {
  assert.equal(trustedRoot('chase.com'), 'chase.com');
  assert.equal(trustedRoot('alerts.chase.com'), 'chase.com');
  assert.equal(trustedRoot('chase.com.evil.example'), '');
  assert.equal(trustedRoot('notchase.com'), '');
  assert.equal(authPassed('dkim=pass header.d=chase.com', 'chase.com'), true);
  assert.equal(authPassed('spf=pass smtp.mailfrom=bounce.chase.com', 'chase.com'), true);
  assert.equal(authPassed('dkim=pass header.d=evil.example', 'chase.com'), false);
  assert.equal(authPassed(undefined, 'chase.com'), null);
  const ok = alert(from('Chase', 'chase.com'), 'Your $12.34 transaction', 'A $12.34 transaction was made at AMAZON MKTPLACE on your card ending in 9876.');
  assert.match(ok.s, /^Chase: a charge of 12 dollars and 34 cents at Amazon Mktplace/);
  assert.equal(ok.w, undefined);
  for (const d of ['bankofamerica.com', 'capitalone.com', 'wellsfargo.com', 'citi.com', 'discover.com', 'americanexpress.com', 'usbank.com', 'td.com', 'pnc.com', 'zellepay.com', 'pseg.com', 'verizon.com', 'amazon.com', 'usps.com', 'ups.com', 'fedex.com', 'united.com', 'delta.com', 'elal.com', 'jetblue.com']) {
    assert.ok(trustedRoot('mail.' + d), d);
  }
});

test('alerts: a look-alike sender is called a possible scam, by the real company name', () => {
  const fake = alert({ from: 'Wells Fargo Online <alerts@wf-secure-login.example>', fromAddr: 'alerts@wf-secure-login.example' }, 'Zelle payment declined', 'Your Zelle payment of $200 to JOHN SMITH was declined. Call 800-555-0100.');
  assert.equal(fake.s, "An email that looks like a Wells Fargo alert came from an address that is not Wells Fargo's. It may be a scam. Do not call any number in it. Tuesday, December 15.");
  assert.equal(fake.w, 1);
  // The right domain but a failed check: also a warning.
  const failed = alert(from('Amazon', 'amazon.com', 'fail'), 'Shipped', 'Your order has shipped.');
  assert.match(failed.s, /^An email that looks like an Amazon alert did not pass Gmail's check/);
  // A company that is not on the list: no details, and no claim it is fake.
  const unknown = alert({ from: 'Shore Water Co <billing@utility.example>', fromAddr: 'billing@utility.example' }, 'Your bill is ready', 'Amount due: $112.40.');
  assert.match(unknown.s, /^An email from Shore Water Co looks like a bills and autopay alert, but Dialjet does not know this sender/);
  assert.equal(unknown.u, 1);
  // No check result at all (older email script): said with a caution.
  const unchecked = alert(from('Chase', 'chase.com', null), 'Your $5.00 transaction', 'A $5.00 transaction was made at BEST BUY.');
  assert.match(unchecked.s, /^An email from Chase says: .*Best Buy.*Dialjet could not check that it is real, so do not call any number in it\./);
});

test('alerts: declined, cancelled, returned, requested, pending and refunds are said as they are', () => {
  const z = from('Zelle', 'zellepay.com');
  const c = from('Chase', 'chase.com');
  assert.match(alert(z, 'Payment declined', 'Your Zelle payment of $200.00 to JOHN SMITH was declined.').s, /declined/i);
  assert.doesNotMatch(alert(z, 'Payment declined', 'Your Zelle payment of $200.00 to JOHN SMITH was declined.').s, /You sent/);
  assert.match(alert(z, 'Payment cancelled', 'Your Zelle payment of $50.00 to SARA LEVI was cancelled.').s, /cancel+ed/i);
  assert.match(alert(z, 'Payment returned', 'The Zelle payment of $30.00 to DAVID was returned.').s, /returned/i);
  assert.match(alert(z, 'Money request', 'MOSHE KATZ requested $25.00 from you with Zelle.').s, /request/i);
  assert.match(alert(z, 'Payment pending', 'Your Zelle payment of $10.00 to ESTHER is pending.').s, /pending/i);
  assert.match(alert(c, 'Card declined', 'A $45.00 purchase at TARGET was declined on your card ending in 1111.').s, /declined/i);
  assert.match(alert(c, 'Refund posted', 'A refund of $19.99 from AMAZON posted to your card ending in 1111.').s, /refund/i);
});

test('alerts: attempted delivery, "has shipped", Best Buy, and the day in New York time', () => {
  assert.match(alert(from('USPS', 'usps.com'), 'Delivery attempted', 'We attempted delivery of your package today.').s, /^USPS: they tried to deliver your package, but no one got it\./);
  assert.match(alert(from('Amazon', 'amazon.com'), 'Your order has shipped', 'Your package has shipped.').s, /^Amazon: your order has shipped\./);
  assert.match(alert(from('Chase', 'chase.com'), 'Your $20.00 transaction', 'A $20.00 transaction was made at BEST BUY on your card.').s, /Best Buy/);
  // 11:30 PM in New York on December 15 is already December 16 in UTC.
  assert.equal(dayOf(Date.parse('2026-12-16T04:30:00Z')), 'Tuesday, December 15');
});

async function withServer(fn, env = {}, opts = {}) {
  const srv = await startServer(env, { now: () => D + 3600 * 1000, ...opts });
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv, { auto = false } = {}) {
  const c = new Call(srv);
  c.classic = false;
  c.autoStepUp = auto;
  await c.dial();
  await c.press(PIN);
  return c;
}

test('alerts by phone: star after a kind goes back to the alerts menu, even when it is empty', () => withServer(async (srv) => {
  await srv.store.set('accounts', { on: ['bills', 'orders'], off: false, setupAt: D });
  await srv.store.set('alerts', { t: D + 3000 * 1000, items: [{ k: 'bills', s: 'PSE&G: a bill of 10 dollars.', d: D }], seen: [] });
  const c = await login(srv);
  await c.press('1');
  let r = await c.press('8');
  assert.match(r.text, /^Account alerts\./);
  r = await c.press('4');                       // orders: on, but nothing yet
  assert.match(r.text, /no/i);
  r = await c.press('*');
  assert.match(r.text, /^Account alerts\./);
  r = await c.press('3');
  assert.match(r.text, /PSE&G/);
  r = await c.press('*');
  assert.match(r.text, /^Account alerts\./);
}));

// ---------- Part 2: security ----------

test('trusted callers skip the everyone-lock (still need the PIN); wrong confirmation PINs never count toward it', async () => {
  let T = Date.parse('2026-12-20T15:00:00Z');
  await withServer(async (srv) => {
    for (let i = 0; i < 4; i++) {
      const w = new Call(srv); w.from = `+1555000${4000 + i}`;
      await w.dial(); await w.press('000000'); await w.press('000000'); await w.press('000000');
    }
    const stranger = new Call(srv); stranger.from = '+15550009999';
    assert.match((await stranger.enter(PIN)).text, /Too many wrong PINs\. Please call again in 15 minutes/);
    const home = new Call(srv); home.from = '+17325550123';
    assert.match((await home.enter(PIN)).text, /How may I help|welcome/i);
    // Added on the website (Settings) works the same way.
    await srv.store.set('security', { trusted: ['+17325550188'] });
    const cell = new Call(srv); cell.from = '+17325550188';
    assert.match((await cell.enter(PIN)).text, /How may I help|welcome/i);
  }, { DIALDESK_TRUSTED_CALLERS: '(732) 555-0123' }, { now: () => T });

  const store = createMemoryStore();
  const g = createGuard({ store, secret: 'x'.repeat(32), now: () => T });
  for (let i = 0; i < 12; i++) await g.failed('+15550001234', false, { everyone: false });
  assert.equal(await store.get('pinlock:all'), null);
  for (let i = 0; i < 12; i++) await g.failed(`+1555000${1000 + i}`, false);
  assert.ok((await store.get('pinlock:all')).u > T);
});

test('master key changed: saved keys are treated as missing, one audit line, and the website says what to do', async () => {
  const raw = createMemoryStore();
  const oldRing = vault.localKeyring('11'.repeat(32));
  await raw.set('secrets', vault.seal(oldRing, { zincKey: 'zn_live_old_secret' }));
  const seen = [];
  const store = vault.sealedStore(raw, vault.localKeyring('22'.repeat(32)), { onUnreadable: (k) => seen.push(k) });
  assert.equal(await store.get('secrets'), null);
  assert.equal(await store.get('secrets'), null);
  assert.deepEqual(seen, ['secrets']);          // once, not on every read
  assert.deepEqual(store.unreadable(), ['secrets']);
  // Saving new keys needs no read of the old value, and clears the notice.
  await store.set('secrets', { zincKey: 'zn_live_new' });
  assert.deepEqual(store.unreadable(), []);
  assert.deepEqual(await store.get('secrets'), { zincKey: 'zn_live_new' });

  // On the website, after signing in.
  const site = createMemoryStore();
  await site.set('secrets', vault.seal(oldRing, { zincKey: 'zn_live_old_secret' }));
  const W = '48291573';
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(W), DIALDESK_MASTER_KEY: '22'.repeat(32) };
  const web = createLiveWebApp(env, { store: site, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => { const o = await web.handle({ params, cookie }); if (o.setCookie) cookie = o.setCookie; return { ...o, k: (o.body.match(/name="k" value="([^"]+)"/) || [])[1] }; };
  let r = await post({ a: 'login', pin: W });
  r = await post({ k: r.k, p: 'connect' });
  assert.match(r.body, /Your saved keys can't be opened, because the master key changed\. Please enter them again on the <a[^>]*>Connections page<\/a>\./);
  assert.doesNotMatch(r.body, /zn_live_old_secret/);
  const audit = JSON.stringify(await site.get('audit'));
  assert.match(audit, /secret-unreadable/);
  r = await post({ k: r.k, p: 'security' });
  assert.match(r.body, /keep a copy of DIALDESK_MASTER_KEY somewhere safe/);
});

test('read out: ZIP, promo, coupon and confirmation codes; never security codes, PINs or passwords', () => {
  for (const t of ['Your zip code 08701', 'Use promo code SAVE2025 today', 'Coupon code TAKE10', 'Confirmation code QX4B72', 'Your reservation code: 58213', 'Booking code ABC123', 'Order code 58213']) {
    assert.equal(redactSecrets(t), t, t);
  }
  for (const t of ['Your verification code is 482913.', 'Your code is 554433', 'PIN: 4821', 'Login code 99887', 'Your sign-in code 776655', 'Your one-time passcode 7788', 'Your 2FA code: 112233', 'MFA code 123456', 'Security code 445566', 'password: hunter2!']) {
    assert.match(redactSecrets(t), /\((not read|hidden)\)/, t);
  }
});

test('gate and door codes: hidden until the caller presses 1; never sent to the AI', async () => {
  assert.equal(redactSecrets('The gate code is 4821.'), 'The gate code (to hear it, press 2).');
  assert.equal(redactSecrets('The gate code is 4821.', { gate: true }), 'The gate code is 4821.');
  assert.equal(redact('Door code: 1357#'), 'Door code (hidden)');
  assert.ok(hasGateCode('Front door code 2468'));
  assert.ok(!hasGateCode('Your code is 2468'));
  assert.equal(speakNumbers('Your verification code is 482913.', { gate: true }), 'Your verification code (not read).');

  const mailbox = [msg('m0000009', { from: 'Host <host@example.com>', subject: 'Your stay', body: 'Welcome! The gate code is 4821. Checkout is at 11.' }), ...defaultMailbox()];
  await withServer(async (srv) => {
    const c = await login(srv);
    await c.press('1');
    await c.press('1');
    let r = await c.press('1');
    assert.match(r.text, /Your stay\..*This email has a gate code\. To hear it, press 2\./);
    assert.doesNotMatch(r.text, /4821/);
    r = await c.press('2');
    assert.match(r.text, /gate code is 4 8 2 1|gate code is 4821/);
  }, {}, { mailbox });
});

test('Xfinity is 1 800 XFINITY, with the day it was checked', () => {
  const x = COMPANIES.find((c) => c.id === 'xfinity');
  assert.equal(x.direct_phone, '8009346489');
  assert.match(x.last_verified, /^2026-12-\d\d$/);
});

// ---------- Part 3: menus ----------

const HOME = { DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
const NOW17 = { now: () => Date.parse('2026-12-17T19:00:00Z') };
async function walk(srv, keys) {
  const c = await login(srv, { auto: true });
  let r;
  for (const k of keys) r = await c.press(k);
  return { c, r };
}
const choices = (t) => (t.match(/press [0-8]\./g) || []).length;

test('paged(): 5 choices, then "For more, press 9"; 9 gives the rest; short menus unchanged', () => {
  const p = 'Lead. For a, press 1. For b, press 2. For c, press 3. For d, press 4. For e, press 5. For f, press 6. To go back, press star.';
  assert.equal(paged(p), 'Lead. For a, press 1. For b, press 2. For c, press 3. For d, press 4. For e, press 5. For more, press 9. To go back, press star.');
  assert.equal(paged(p, 1), 'More choices. For f, press 6. To go back, press star. To hear the first choices again, press 9.');
  assert.equal(paged('For a, press 1. To go back, press star.'), 'For a, press 1. To go back, press star.');
});

test('long lists say 5, then "For more, press 9": folders, stores, outings, banks', () => withServer(async (srv) => {
  for (const [keys, more, last] of [
    [['1', '5'], /For All mail, press 6\. For Sent, press 7\./, '7'],
    [['2', '2', '2', '1'], /For teens, press 6\./, '6'],
    [['7', '4', '3'], /For TD Bank, press 6\./, '6'],
  ]) {
    const { c, r } = await walk(srv, keys);
    assert.ok(choices(r.text) <= 5, `${keys}: ${r.text}`);
    assert.match(r.text, /For more, press 9\./, keys.join());
    const r2 = await c.press('9');
    assert.match(r2.text, more, keys.join());
    assert.match(r2.text, /To hear the first choices again, press 9\./);
    assert.ok(new RegExp(`press ${last}\\.`).test(r2.text));
    const r3 = await c.press('9');
    assert.match(r3.text, /For more, press 9\./);
  }
}, HOME, NOW17));

test('no key said twice: saved car services, shopping help, detailed help', () => withServer(async (srv) => {
  const count = (t, k) => (t.match(new RegExp(`press ${k}\\b`, 'g')) || []).length;
  // Saved car services (2, 3, 2): "add a car service" is key 4, said once.
  let { r } = await walk(srv, ['2', '3', '2']);
  assert.equal(count(r.text, 4), 1, r.text);
  ({ r } = await walk(srv, ['3', '0']));
  assert.equal((r.text.match(/\bpress 1\b/gi) || []).length, 1, r.text);
  // The main help is one level now (Dialjet D): it says no key twice.
  ({ r } = await walk(srv, ['0']));
  for (const k of ['1', '2', '3', '4', '5', '6', '7']) assert.ok((r.text.match(new RegExp(`\\b${k}\\b`, 'g')) || []).length <= 1, r.text);
}, HOME, NOW17));

test('"For more choices, press 0." on weather, zmanim, open email and call a car; 0 gives more', () => withServer(async (srv) => {
  let { c, r } = await walk(srv, ['5', '1']);
  assert.match(r.text, /For more choices, press 0\./);
  r = await c.press('0');
  assert.match(r.text, /^All choices\..*For the markets and dollar rates, press 2\./);
  ({ c, r } = await walk(srv, ['6', '5']));
  assert.match(r.text, /^Zmanim for .*For more choices, press 0\./);
  r = await c.press('0');
  assert.match(r.text, /More choices\..*For the next minyan, press 1\./);
  ({ r } = await walk(srv, ['1', '1', '1']));
  assert.match(r.text, /For more choices, press 0\./);
  // Call a car (2, 3) says its 4 choices; 0 explains them, and adding one is key 4.
  ({ c, r } = await walk(srv, ['2', '3']));
  assert.match(r.text, /^Call a car or taxi\..*To add a car service, press 4\./);
  r = await c.press('0');
  assert.match(r.text, /^Help\. You pay the driver\..*To add a car service, press 4\./);
  assert.doesNotMatch(r.text, /For more choices, press 0/);
}, HOME, NOW17));

test('sound-alikes: Mincha, minyan, Maariv, Shacharis and zmanim, without the AI', () => {
  const want = {
    'min ha near home': { do: 'minyan', prayer: 'm' },
    'mini on near home': { do: 'minyan', prayer: 'n' },
    'next many on': { do: 'minyan', prayer: 'n' },
    'my reef near home': { do: 'minyan', prayer: 'a' },
    'shah ha ris': { do: 'minyan', prayer: 's' },
    'sha harris': { do: 'minyan', prayer: 's' },
    'the monim': { do: 'zmanim' },
  };
  for (const [said, w] of Object.entries(want)) {
    const r = rules(said);
    for (const [k, v] of Object.entries(w)) assert.equal(r && r[k], v, `${said}: ${JSON.stringify(r)}`);
  }
});
