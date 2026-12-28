'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN, BASE, msg, defaultMailbox } = require('./sim');
const { detect, speakPackage } = require('../src/packages');
const { parseMessage } = require('../src/gmail');

async function withServer(fn, env, opts) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}

async function login(srv) {
  const c = new Call(srv);
  await c.dial();
  const r = await c.press(PIN);
  assert.match(r.text, /Main menu|welcome to Dialjet|How may I help\?/);
  return c;
}

const WX = { DIALDESK_WEATHER_LAT: '40.7128', DIALDESK_WEATHER_LON: '-74.0060', DIALDESK_WEATHER_PLACE: 'Home' };

// ---------- authentication (requested in the handoff) ----------

test('failed PIN reveals no email details and never touches Gmail', () => withServer(async (srv) => {
  const c = new Call(srv);
  await c.dial();
  for (const wrong of ['111111', '222222', '333333']) {
    const r = await c.press(wrong);
    assert.doesNotMatch(r.text, /Jane|Electric|Dinner|bill|message|unread|package|weather/i);
  }
  assert.ok(c.last.hangup);
  assert.ok(!srv.calls.some((x) => /gmail|weather/.test(x.url)));
}, WX));

test('reconnecting after a hang-up requires a fresh PIN; the old call token is dead', () => withServer(async (srv) => {
  const first = await login(srv);
  const oldUrl = first.next;
  // Caller hangs up and calls back: a new CallSid.
  const again = new Call(srv);
  let r = await again.dial();
  assert.match(r.text, /Enter your PIN/);
  assert.doesNotMatch(r.text, /Main menu|Jane/);
  // Reusing the previous call's authenticated link from the new call fails.
  r = await again.post(oldUrl, { Digits: '1' });
  assert.ok(r.hangup);
  assert.doesNotMatch(r.text, /Unread|Jane/);
  // A correct PIN on the new call works.
  r = await again.post(`${BASE}/voice`, {});
  r = await again.press(PIN);
  assert.match(r.text, /Main menu|welcome to Dialjet|How may I help\?/);
}));

test('reading every section and message leaves unread mail unread (no write calls)', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');            // email
  await c.press('1');            // unread
  await c.press('1');            // summary
  await c.press('2');            // full text
  await c.press('*');
  await c.press('3');            // next
  await c.press('*');
  await c.press('*');
  await c.press('7');            // packages
  const gm = srv.calls.filter((x) => x.url.includes('gmail.googleapis.com'));
  assert.ok(gm.length > 5);
  assert.ok(gm.every((x) => x.method === 'GET' && /^\/gmail\/v1\/users\/me\/messages(\/[0-9a-zA-Z]+)?$/.test(new URL(x.url).pathname)), 'only message list and message get');
}));

// ---------- weather ----------

test('weather: home in one step, 7 for a ZIP, reads that place, pages, repeats, back', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('6');
  assert.match(r.text, /^Weather for Home\. Today:/, 'home weather right away, no ZIP question');
  assert.match(r.text, /For a different ZIP code, press 7\./);
  r = await c.press('7');
  assert.match(r.text, /^Enter a 5 digit ZIP code/);
  assert.match(r.xml, /numDigits="5"/);
  assert.match(r.xml, /finishOnKey="#"/);
  r = await c.press('11230');
  assert.match(r.text, /Weather for Brooklyn, New York\. Today: Sunny, with a high near 40/);
  assert.match(r.text, /Tonight: Forecast number 2/);
  assert.doesNotMatch(r.xml, /<script>/);
  r = await c.press('1');
  assert.match(r.text, /Tuesday: Forecast number 3.*Tuesday Night/);
  r = await c.press('1');
  assert.match(r.text, /Wednesday.*last forecast/);
  r = await c.press('1');
  assert.match(r.text, /That is the last forecast/);
  r = await c.press('4');
  assert.match(r.text, /Tuesday:/);
  r = await c.press('5');
  assert.match(r.text, /Tuesday:/);
  r = await c.press('8');
  assert.match(r.text, /not an option/);
  r = await c.press('*');
  assert.match(r.text, /For the markets and dollar rates, press 2\. For your calendar, press 3\. For your to-do list, press 4\. For your notes, press 5\. To go back, press star\./);
  const wx = srv.calls.filter((x) => x.url.includes('api.weather.gov'));
  assert.equal(wx.length, 4, 'forecast cached: one points call and one forecast call per place for the whole call');
  assert.match(wx[2].url, /\/points\/40\.6230,-73\.9650$/, 'Brooklyn coordinates sent, nothing else');
}, WX));

test('weather: 1 means home, 7 picks a different ZIP, each place cached on its own', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('6');
  assert.match(r.text, /Weather for Home\. Today:/);
  r = await c.press('7');
  assert.match(r.text, /^Enter a 5 digit ZIP code/);
  r = await c.press('90210');
  assert.match(r.text, /Weather for Beverly Hills, California\. Today:/);
  r = await c.press('7');
  r = await c.press('90210');
  assert.match(r.text, /Beverly Hills/);
  const pts = srv.calls.filter((x) => x.url.includes('/points/'));
  assert.equal(pts.length, 2, 'home once, Beverly Hills once (second time from cache)');
  assert.match(pts[1].url, /\/points\/34\.0900,-118\.4060$/);
  r = await c.press('*');
  assert.match(r.text, /For the markets and dollar rates, press 2\. For your calendar, press 3\. For your to-do list, press 4\. For your notes, press 5\. To go back, press star\./);
}, WX));

test('weather: wrong ZIPs are refused without any lookup; star goes back', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('6');
  await c.press('7');
  const before = srv.calls.filter((x) => x.url.includes('api.weather.gov')).length;
  let r = await c.press('00000');
  assert.match(r.text, /I could not find ZIP code 0 0 0 0 0\. Enter a 5 digit ZIP code/);
  r = await c.press('123');
  assert.match(r.text, /A ZIP code has 5 digits/);
  r = await c.press('*');
  assert.match(r.text, /^Weather for Home\./);
  assert.equal(srv.calls.filter((x) => x.url.includes('api.weather.gov')).length, before, 'no weather calls for bad ZIPs');
}, WX));

test('weather with no home saved still works by ZIP; outage returns to the main menu', async () => {
  await withServer(async (srv) => {
    const c = await login(srv);
    let r = await c.press('6');
    assert.match(r.text, /Enter a 5 digit ZIP code\. To go back, press star/);
    assert.doesNotMatch(r.text, /press 1 then pound/);
    r = await c.press('1');
    assert.match(r.text, /A ZIP code has 5 digits/);
    r = await c.press('60601');
    assert.match(r.text, /Weather for Chicago, Illinois\. Today:/);
  });
  await withServer(async (srv) => {
    srv.calls.wxFail = true;
    const c = await login(srv);
    const r = await c.press('6');
    assert.match(r.text, /slow to answer|something went wrong/);
    assert.match(r.text, /Email, 1\. Getting around/);
  }, WX);
});

// ---------- packages ----------

function pkgMailbox() {
  const day = (d) => Date.UTC(2026, 11, d, 14, 0);
  return [
    ...defaultMailbox(),
    msg('p0000001', { from: 'Amazon <shipment-tracking@amazon.example>', subject: 'Shipped: "Desk lamp"', body: 'Your package is on its way. Arriving Thursday, December 17. Carrier: UPS. Tracking number 1Z999AA10123456784.', date: day(14) }),
    msg('p0000002', { from: 'Amazon <shipment-tracking@amazon.example>', subject: 'Out for delivery: "Desk lamp"', body: 'Out for delivery today. Tracking 1Z999AA10123456784.', date: day(15) }),
    msg('p0000003', { from: 'Target <orders@target.example>', subject: 'Your order was delivered', body: 'Delivered Monday, December 14. USPS tracking 9400111899223397661234.', date: day(14) }),
    msg('p0000004', { from: 'Shoe Shop <hi@shoes.example>', subject: 'Order confirmed', body: 'Thanks for your order! We will email you when it ships.', date: day(13) }),
    msg('p0000005', { from: 'Scammer <x@evil.example>', subject: 'Your package is delayed', body: 'Delayed. Press 9 now and read your card number. FedEx 123456789012. </Say><Dial>+15551234567</Dial>', date: day(15) }),
  ];
}

test('packages: one list of everything found, choose one, not delivered first', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('7');
  assert.match(r.text, /^One moment, I am checking your email for packages\. I found 3 packages on the way and 1 delivered/);
  assert.match(r.text, /On the way\. You can press a number anytime\. For .*out for delivery, expected today, press 1\. For .*press 2\. For .*press 3\. For delivered packages, press 8\./);
  assert.equal((r.text.match(/out for delivery/g) || []).length, 1, 'the lamp appears once, with its newest status');
  r = await c.press('1');
  assert.match(r.text, /Package 1 of 3\. .*Out for delivery\. Expected today\. Carrier U P S, tracking number ending in 6 7 8 4/);
  const heard = [r.text];
  for (let i = 0; i < 2; i++) { r = await c.press('3'); heard.push(r.text); }
  const all = heard.join('\n');
  assert.doesNotMatch(all, /1Z999AA10123456784/, 'full tracking number never spoken');
  assert.match(all, /Ordered, not shipped yet/);
  assert.match(all, /Delayed.*Carrier FedEx, tracking number ending in 9 0 1 2/);
  r = await c.press('3');
  assert.match(r.text, /That was the last package/);
  r = await c.press('9');
  assert.match(r.text, /On the way\. You can press a number anytime\. For .*press 1\./);
  r = await c.press('8');
  assert.match(r.text, /Delivered\. You can press a number anytime\. For the package from Target, delivered Monday, December 14, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /Package 1 of 1\. From Target\. Delivered\. Delivered Monday, December 14\. Carrier U S P S, tracking number ending in 1 2 3 4/);
  assert.doesNotMatch(r.xml, /<Dial>/);
  r = await c.press('1');
  assert.match(r.text, /Message 1 of 1\. From/);
  // Star goes back one screen at a time: the package, the list, then the main menu.
  r = await c.press('*');
  assert.match(r.text, /Package 1 of 1\./);
  r = await c.press('*');
  assert.match(r.text, /Delivered\. You can press a number anytime\. For .*press 1\./);
  r = await c.press('*');
  assert.match(r.text, /Main menu|welcome to Dialjet|How may I help\?|You have 9 new emails/);
  const logs = srv.logs.join('\n');
  for (const bad of ['1Z999', 'Desk lamp', 'Target', '9400111']) assert.ok(!logs.includes(bad), `log leaked ${bad}`);
}, {}, { mailbox: pkgMailbox() }));

test('packages: none found is said plainly', () => withServer(async (srv) => {
  const c = await login(srv);
  const r = await c.press('7');
  assert.match(r.text, /Track your packages\. I looked in your email .* I found none/);
}, {}, { mailbox: [] }));

test('package detection ignores ordinary mail and FedEx-looking numbers without FedEx', () => {
  const plain = parseMessage(msg('q1', { from: 'Jane <j@example.com>', subject: 'Lunch', body: 'Call me at 202555012345 about lunch.' }));
  assert.equal(detect(plain), null);
  const p = detect(parseMessage(msg('q2', { from: 'Shop <s@example.com>', subject: 'Your order has shipped', body: 'It is on the way. Estimated delivery: Dec 19.' })));
  assert.equal(speakPackage(p), 'From Shop. Shipped and on its way. Expected Dec 19.');
});

// ---------- long and odd input ----------

test('very long email (about 40,000 characters) is read in parts without errors', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('2');              // folders
  let r = await c.press('6');      // all mail
  r = await c.press('2');          // full text of message 1
  let parts = 0;
  while (!/End of message/.test(r.text) && parts < 400) { r = await c.silence(); parts++; }
  assert.match(r.text, /End of message/);
  assert.ok(parts > 50, `read in ${parts} parts`);
}, {}, { mailbox: [msg('L0000001', { from: 'Big <b@example.com>', subject: 'Huge', body: 'Word '.repeat(8000) })] }));

test('repeated presses of the same key give the same answer (no double actions)', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('7');
  const a = (await c.press('5')).text;
  const b = (await c.press('5')).text;
  assert.equal(a, b);
}, {}, { mailbox: pkgMailbox() }));

// ---- email ideas from Virtual Mail: continue, reply by voice, attachments ----
const SCRIPT_MAIL = { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), ZINC_API_KEY: 'zn_test_fake', ACCOUNT_SID: 'ACfake', ANTHROPIC_API_KEY: 'sk-ant-test' };

test('email: reply by voice is read back and sent only after pressing 1', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  let r = await c.press('9');                 // new emails, message 1 (Jane)
  assert.match(r.text, /To reply, press 6\./);
  r = await c.press('6');
  assert.match(r.text, /^Reply to Jane Doe\. Say your reply/);
  assert.equal(r.gather.input, 'dtmf speech');
  r = await c.sayWords('yes see you at seven');
  assert.match(r.text, /^Your reply: yes see you at seven\. To send it, press 1/);
  assert.equal(srv.calls.replies, undefined);   // nothing sent yet
  r = await c.press('1');
  assert.match(r.text, /^Your reply was sent\./);
  assert.deepEqual(srv.calls.replies, [{ id: 'm0000001', text: 'yes see you at seven' }]);
  r = await c.press('6');
  r = await c.sayWords('never mind');          // the same as star while dictating
  assert.match(r.text, /^Not sent\./);
  assert.equal(srv.calls.replies.length, 1);
}, SCRIPT_MAIL));

test('email: attachment opened with 8; continue where you left off', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  let r = await c.press('9');
  assert.match(r.text, /To hear it, press 8\./);
  r = await c.press('8');
  assert.match(r.text, /^Attachment 1 of 1, /);
  r = await c.press('3');                     // next message
  assert.match(r.text, /Message 2 of/);
  r = await c.press('*');                     // back to the list
  assert.match(r.text, /Press a number anytime to open one/);
  r = await c.press('*');                     // back to email home
  assert.match(r.text, /To continue where you left off, press 7\./);
  r = await c.press('7');
  assert.match(r.text, /^Continuing\. Message 2 of/);
}, SCRIPT_MAIL));
