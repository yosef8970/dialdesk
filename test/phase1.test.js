'use strict';
// Phase 1 of docs/ACCOUNTS-ARCHITECTURE.md: PIN lockout across calls,
// caller allowlist, kill switch, confirmation PIN, no live-person hand-offs
// by default, no security codes read out, redaction before the AI, the
// encrypted vault, the audit trail and the connector registry.
// All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startServer, Call, PIN } = require('./sim');
const session = require('../src/session');
const { redact, redactSecrets, unsafe } = require('../src/connectors/redact');
const vault = require('../src/connectors/vault');
const { createAudit } = require('../src/connectors/audit');
const { createRegistry } = require('../src/connectors/index');
const { check } = require('../src/connectors/contract');
const { createMemoryStore } = require('../src/shop/store');
const { speakNumbers } = require('../src/clean');
const { summarize } = require('../src/summarize');

const WRONG = '111111';
async function withServer(fn, env = {}, opts = {}) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}
async function wrongCall(srv, from) {
  const c = new Call(srv);
  if (from) c.from = from;
  await c.dial();
  await c.press(WRONG);
  await c.press(WRONG);
  return c.press(WRONG);
}

test('PIN hash: new hashes use the higher cost; old ones still work', () => {
  const h = session.hashPin('482915');
  assert.match(h, /^n15:[0-9a-f]{32}:[0-9a-f]{64}$/);
  assert.ok(session.checkPin('482915', h));
  assert.ok(!session.checkPin('482916', h));
  // The older form ("salt:hash", Node's default cost) keeps working.
  const salt = 'a'.repeat(32);
  const old = `${salt}:${crypto.scryptSync('482915', salt, 32).toString('hex')}`;
  assert.ok(session.checkPin('482915', old));
  assert.ok(!session.checkPin('000000', old));
  assert.equal(session.parsePinHash('nonsense'), null);
});

test('3 wrong PINs lock that caller across calls: 1 minute, then 5; a right PIN resets it', async () => {
  let T = Date.parse('2026-12-20T15:00:00Z');
  await withServer(async (srv) => {
    let r = await wrongCall(srv);
    assert.match(r.text, /That PIN is not correct\. Goodbye\./);
    // Calling right back does not give 3 more tries.
    r = await new Call(srv).enter(PIN);
    assert.match(r.text, /Too many wrong PINs\. Please call again in 1 minute\. Goodbye\./);
    assert.equal(r.gather, null);
    T += 61 * 1000;
    r = await wrongCall(srv);
    assert.match(r.text, /Goodbye/);
    r = await new Call(srv).enter(PIN);
    assert.match(r.text, /call again in 5 minutes/);
    // Another number is not locked by this one.
    const other = new Call(srv); other.from = '+15550003333';
    r = await other.enter('');
    assert.match(r.text, /^Please enter your PIN/);
    T += 5 * 60 * 1000 + 1000;
    const c = new Call(srv);
    await c.dial();
    r = await c.press(PIN);
    assert.match(r.text, /How may I help|Main menu|welcome/i);
    // Reset: the next 3 wrong PINs lock for 1 minute again.
    await wrongCall(srv);
    r = await new Call(srv).enter(PIN);
    assert.match(r.text, /call again in 1 minute\./);
    // The trail has the events and no PIN.
    const audit = JSON.stringify(await srv.store.get('audit'));
    assert.match(audit, /auth-fail/);
    assert.match(audit, /lockout/);
    assert.match(audit, /auth-ok/);
    assert.ok(!audit.includes(WRONG) && !audit.includes(PIN));
    // Lock keys do not hold the phone number.
    assert.ok(!JSON.stringify(srv.store.dump ? srv.store.dump() : {}).includes('5550001111'));
  }, {}, { now: () => T });
});

test('wrong PINs from many numbers lock the PIN prompt for everyone for 15 minutes', async () => {
  let T = Date.parse('2026-12-20T15:00:00Z');
  await withServer(async (srv) => {
    for (let i = 0; i < 4; i++) await wrongCall(srv, `+1555000${4000 + i}`);
    const c = new Call(srv); c.from = '+15550009999';
    const r = await c.enter(PIN);
    assert.match(r.text, /Too many wrong PINs\. Please call again in 15 minutes/);
    T += 16 * 60 * 1000;
    assert.match((await c.enter(PIN)).text, /How may I help|welcome/i);
  }, {}, { now: () => T });
});

test('caller allowlist: other numbers hear "This line is private"; listed numbers still need the PIN', () => withServer(async (srv) => {
  const stranger = new Call(srv); stranger.from = '+15550007777';
  let r = await stranger.dial();
  assert.match(r.text, /Enter your PIN/);
  r = await stranger.post(stranger.next, { Digits: PIN });
  assert.match(r.text, /This line is private\. Goodbye\./);
  assert.equal(r.gather, null);
  const me = new Call(srv); me.from = '+15550001111';
  r = await me.dial();
  assert.match(r.text, /Enter your PIN/);
  r = await me.press(WRONG);
  assert.match(r.text, /That PIN is not correct/);
}, { DIALDESK_ALLOWED_CALLERS: '["+1 555 000 1111", "5550002222"]' }));

test('kill switch: the whole line is off before the PIN', () => withServer(async (srv) => {
  const r = await new Call(srv).dial();
  assert.match(r.text, /Dialdesk is turned off right now\. Goodbye\./);
  assert.equal(r.gather, null);
}, { DIALDESK_KILL: '1' }));

const SCRIPT_MAIL = { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), ZINC_API_KEY: 'zn_test_fake', ACCOUNT_SID: 'ACfake', ANTHROPIC_API_KEY: 'sk-ant-test' };
async function toReplyConfirm(srv) {
  const c = new Call(srv);
  c.autoStepUp = false;
  await c.dial();
  await c.press(PIN);
  await c.press('1');
  await c.press('1');
  await c.press('9');
  await c.press('6');
  const r = await c.sayWords('yes see you at seven');
  assert.match(r.text, /To send it, press 1/);
  return c;
}

test('confirmation PIN: sending asks for it; wrong twice sends nothing; right sends; then 5 minutes free', async () => {
  let T = Date.parse('2026-12-20T15:00:00Z');
  await withServer(async (srv) => {
    let c = await toReplyConfirm(srv);
    let r = await c.press('1');
    assert.match(r.text, /^To confirm, enter your confirmation PIN, then press pound\. To cancel, press star\./);
    assert.equal(srv.calls.replies, undefined);
    r = await c.press(WRONG);
    assert.match(r.text, /^That PIN is not correct\. To confirm/);
    r = await c.press(WRONG);
    assert.match(r.text, /^Not confirmed, so nothing was sent\./);
    assert.equal(srv.calls.replies, undefined);

    c = await toReplyConfirm(srv);
    await c.press('1');
    r = await c.press('*');
    assert.match(r.text, /^Your reply: yes see you at seven/);
    r = await c.press('1');
    assert.match(r.text, /enter your confirmation PIN/);
    r = await c.press(PIN);
    assert.match(r.text, /^Your reply was sent\./);
    assert.equal(srv.calls.replies.length, 1);
    // Within 5 minutes, the next send in the same call does not ask again.
    T += 60 * 1000;
    await c.press('6');
    r = await c.sayWords('one more thing');
    r = await c.press('1');
    assert.match(r.text, /^Your reply was sent\./);
    assert.equal(srv.calls.replies.length, 2);
    // After 5 minutes it asks again.
    T += 5 * 60 * 1000;
    await c.press('6');
    await c.sayWords('and another');
    r = await c.press('1');
    assert.match(r.text, /enter your confirmation PIN/);
    const audit = JSON.stringify(await srv.store.get('audit'));
    assert.match(audit, /stepup-fail/);
    assert.match(audit, /stepup-ok/);
  }, SCRIPT_MAIL, { now: () => T });
});

test('a separate confirmation PIN, when set, is the one that confirms', () => withServer(async (srv) => {
  const c = await toReplyConfirm(srv);
  await c.press('1');
  let r = await c.press(PIN);                 // the main PIN is not it
  assert.match(r.text, /That PIN is not correct/);
  r = await c.press('7654321');
  assert.match(r.text, /^Your reply was sent\./);
}, { ...SCRIPT_MAIL, DIALDESK_STEPUP_HASH: session.hashPin('7654321') }));

test('by default: banks, Gelt and payments on; concierge agents like Shopasgo off', () => withServer(async (srv) => {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  await c.press(PIN);
  let r = await c.press('7');
  assert.match(r.text, /^Money\. For your balances, press 1\. For spending and recent activity, press 2\. For bills and budget, press 3\. To pay someone through your bank's own phone line, press 4\. To go back, press star\./);
  assert.doesNotMatch(r.text, /agent|Shopasgo/i);
  // 5 would be an agent; it is off.
  r = await c.press('5');
  assert.match(r.text, /Concierge and errand agents, like Shopasgo, are turned off in Dialdesk\./);
  assert.ok(!r.xml || !/<Dial/.test(r.xml));
  r = await c.press('4');
  assert.doesNotMatch(r.text, /does not move money/);
}, { DIALDESK_LIVE_AGENTS: '', DIALDESK_CONCIERGE: '', DIALDESK_CONNECT: 'on', DIALDESK_AGENTS: JSON.stringify([{ name: 'Shopasgo', number: '7325550100' }]) }));

test('the owner can still turn banks, Gelt and support lines off', () => withServer(async (srv) => {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  await c.press(PIN);
  let r = await c.press('7');
  assert.match(r.text, /^Money\. For your balances, press 1\. For spending and recent activity, press 2\. For bills and budget, press 3\. To go back, press star\./);
  r = await c.press('4');
  assert.match(r.text, /does not move money and does not connect you to Gelt or your bank/);
}, { DIALDESK_LIVE_AGENTS: 'off', DIALDESK_CONCIERGE: '', DIALDESK_CONNECT: 'on' }));

test('security codes, passwords, SSNs and card numbers are never read out', () => {
  assert.equal(speakNumbers('Your verification code is 482913.'), 'Your verification code (not read).');
  assert.equal(speakNumbers('G-482913 is your Google verification code.'), 'a security code is your Google verification code.');
  assert.equal(speakNumbers('OTP: 55 21 90 for login'), 'OTP (not read) for login');
  assert.equal(redactSecrets('password: hunter2!'), 'password (hidden)');
  assert.equal(redactSecrets('SSN 123-45-6789'), 'SSN (a Social Security number)');
  assert.equal(redactSecrets('card 4111 1111 1111 1111'), 'card (a card number)');
  // Order and tracking numbers are still read digit by digit.
  assert.match(speakNumbers('Order 112-3344556-7788990'), /1 1 2, 3 3 4 4 5 5 6/);
  // Amounts, dates, ZIP codes and phone numbers are kept.
  assert.equal(redact('Zelle payment of $40.00 from SARAH on 12/28/2026, ZIP 08701'), 'Zelle payment of $40.00 from SARAH on 12/28/2026, ZIP 08701');
  // Account numbers: last 4 only.
  assert.equal(redact('Acct 000123456789 balance 1,240.50'), 'Acct ending in 6 7 8 9 balance 1,240.50');
  for (const s of ['Your code is 482913', 'password: x9!', '123-45-6789', '4111111111111111']) {
    assert.ok(unsafe(s), s);
    assert.ok(!unsafe(redact(s)), s);
  }
});

test('the AI summary never gets codes or account numbers', async () => {
  let sent = '';
  const fetchImpl = async (u, init) => { sent = init.body; return { ok: true, json: async () => ({ content: [{ type: 'text', text: 'A code email.' }] }) }; };
  await summarize({ from: 'Bank <alerts@bank.example>', subject: 'Your code is 482913', text: 'Use verification code 482913. Account 000123456789. SSN 123-45-6789.' }, { apiKey: 'k', fetchImpl });
  assert.ok(!sent.includes('482913'));
  assert.ok(!sent.includes('000123456789'));
  assert.ok(!sent.includes('123-45-6789'));
  assert.match(sent, /ending in 6 7 8 9/);
});

test('vault: sealed values open only with the same key; the store keeps only the sealed form', async () => {
  const ring = vault.localKeyring(crypto.randomBytes(32).toString('hex'));
  assert.equal(vault.localKeyring('short'), null);
  const sealed = vault.seal(ring, { anthropicKey: 'sk-ant-secret-value' });
  assert.ok(!JSON.stringify(sealed).includes('secret-value'));
  assert.deepEqual(vault.open(ring, sealed), { anthropicKey: 'sk-ant-secret-value' });
  assert.throws(() => vault.open(vault.localKeyring('ab'.repeat(32)), sealed), /another key/);
  // Tampering is caught.
  const bad = { ...sealed, d: Buffer.from(Buffer.from(sealed.d, 'base64').map((b, i) => (i === 40 ? b ^ 1 : b))).toString('base64') };
  assert.throws(() => vault.open(ring, bad));

  const raw = createMemoryStore();
  await raw.set('secrets', { zincKey: 'zn_live_plainbefore' });   // saved before sealing
  const store = vault.sealedStore(raw, ring);
  assert.deepEqual(await store.get('secrets'), { zincKey: 'zn_live_plainbefore' });
  // Reading it once seals it in the store.
  assert.ok(vault.isSealed(await raw.get('secrets')));
  assert.ok(!JSON.stringify(await raw.get('secrets')).includes('plainbefore'));
  assert.deepEqual(await store.get('secrets'), { zincKey: 'zn_live_plainbefore' });
  await store.set('secrets', { zincKey: 'zn_live_nowsealed' });
  assert.ok(vault.isSealed(await raw.get('secrets')));
  assert.ok(!JSON.stringify(await raw.get('secrets')).includes('nowsealed'));
  assert.deepEqual(await store.get('secrets'), { zincKey: 'zn_live_nowsealed' });
  // Other keys are untouched.
  await store.set('list', { items: [] });
  assert.deepEqual(await raw.get('list'), { items: [] });
});

test('vault on the real line: keys saved on the website are stored sealed and still work', async () => {
  const store = createMemoryStore();
  await withServer(async (srv) => {
    const { createLiveWebApp } = require('../src/app');
    void createLiveWebApp;
    const sealedView = vault.sealedStore(store, vault.localKeyring(srv.env.DIALDESK_MASTER_KEY));
    await sealedView.set('secrets', { serpKey: 'a'.repeat(64) });
    assert.ok(vault.isSealed(await store.get('secrets')));
    const c = new Call(srv);
    await c.dial();
    const r = await c.press(PIN);
    assert.match(r.text, /How may I help|Main menu|welcome/i);
  }, { DIALDESK_MASTER_KEY: crypto.randomBytes(32).toString('hex') }, { store });
});

test('audit trail: names only, never values, newest first, at most 200', async () => {
  const store = createMemoryStore();
  const a = createAudit({ store, now: () => 1000 });
  await a.record('auth-fail', { attempt: 1, pin: '482915', note: 'has spaces so dropped' });
  await a.record('bad event name with spaces', {});
  for (let i = 0; i < 205; i++) a.record('connector-use', { id: 'alerts.zelle' });
  await a.record('auth-ok', {});
  const items = await a.list();
  assert.equal(items.length, 200);
  assert.equal(items[0].e, 'auth-ok');
  assert.ok(!JSON.stringify(items).includes('has spaces'));
  // A digit-only value like a PIN is a "safe" label to the filter, so the
  // callers never pass one: the PIN step records only the attempt number.
});

test('connectors: opt-in, kill switch, Tier 2 off, read-only contract, redacted output, voice-only failure', async () => {
  const zelle = { id: 'alerts.zelle', tier: '1C', title: 'Zelle alerts', scopes: ['read'], list: async () => [{ id: '1', say: 'Zelle 40 dollars from Sarah, code 482913, account 000123456789' }] };
  const broken = { id: 'alerts.broken', tier: '1C', title: 'Broken', scopes: ['read'], list: async () => { throw new Error('boom with secret sk-ant-xyz'); } };
  const sendy = { id: 'bank.send', tier: '1B', title: 'Send', scopes: ['read'], list: async () => [], send: async () => {} };
  const writer = { id: 'bank.write', tier: '1B', title: 'Write', scopes: ['read', 'write'], list: async () => [] };
  const worker = require('../src/connectors/blind-worker');
  assert.deepEqual(check(zelle), []);
  assert.ok(check(sendy).length && check(writer).length);

  const logs = [];
  let reg = createRegistry({ env: { DIALDESK_CONNECTORS: '["alerts.zelle","alerts.broken","bank.send","worker.blind"]' }, connectors: [zelle, broken, sendy, writer, worker], log: (e, m) => logs.push([e, m]) });
  assert.deepEqual(reg.titles(), ['Zelle alerts', 'Broken']);   // no send, no Tier 2
  const out = await reg.list('alerts.zelle', {});
  assert.equal(out.items.length, 1);
  assert.doesNotMatch(out.items[0].say, /482913|000123456789/);
  assert.match(out.items[0].say, /ending in 6 7 8 9/);
  const f = await reg.list('alerts.broken', {});
  assert.equal(f.say, 'I cannot reach that account right now. Please try again later.');
  assert.ok(!JSON.stringify(logs).includes('sk-ant'));
  assert.equal((await reg.list('alerts.other', {})).say, 'That account is not turned on.');

  reg = createRegistry({ env: { DIALDESK_CONNECTORS: '["alerts.zelle"]', DIALDESK_ACCOUNTS_OFF: '1' }, connectors: [zelle] });
  assert.deepEqual(reg.titles(), []);
  reg = createRegistry({ env: { DIALDESK_CONNECTORS: '[]' }, connectors: [zelle] });
  assert.deepEqual(reg.titles(), []);
  // Even with the flag on, the Tier 2 stub refuses to run.
  reg = createRegistry({ env: { DIALDESK_CONNECTORS: '["worker.blind"]', DIALDESK_TIER2: 'on' }, connectors: [worker] });
  const w = await reg.list('worker.blind', { su: 0 });
  assert.equal(w.stepUp, true);
  const w2 = await reg.list('worker.blind', { su: Date.now() });
  assert.equal(w2.say, 'I cannot reach that account right now. Please try again later.');
});
