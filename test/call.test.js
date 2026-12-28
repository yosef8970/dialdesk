'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN, BASE } = require('./sim');
const session = require('../src/session');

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
// Getting around (2), then 3: call a car or taxi.
async function carMenu(c) {
  c.classic = false;
  await c.press('2');
  return c.press('3');
}
// Money (7), then 4: pay someone through your bank's own phone line.
async function payMenu(c) {
  c.classic = false;
  await c.press('7');
  return c.press('4');
}

test('unsigned or wrongly signed requests are refused with 403', () => withServer(async (srv) => {
  const c = new Call(srv);
  let r = await c.post(`${BASE}/voice`, {}, { sign: false });
  assert.equal(r.status, 403);
  const bad = new Call(srv, { authToken: 'wrong-token' });
  r = await bad.dial();
  assert.equal(r.status, 403);
}));

test('nothing personal is said before the PIN; three wrong PINs hang up', () => withServer(async (srv) => {
  const c = new Call(srv);
  let r = await c.dial();
  assert.match(r.text, /Enter your PIN/);
  assert.equal(r.gather.finishOnKey, '#');
  r = await c.press('000000');
  assert.match(r.text, /not correct/);
  assert.doesNotMatch(r.text, /Jane|bill|Main menu|email/i);
  r = await c.silence();
  assert.match(r.text, /enter your PIN/i);
  r = await c.press('123');
  assert.ok(r.hangup, 'third failure hangs up');
  assert.match(r.text, /not correct. Goodbye/);
  assert.ok(!srv.calls.some((x) => x.url.includes('gmail')), 'gmail never touched before auth');
}));

test('silence at the PIN three times says "I did not hear anything"', () => withServer(async (srv) => {
  const c = new Call(srv);
  await c.dial();
  await c.silence();
  await c.silence();
  const r = await c.silence();
  assert.ok(r.hangup);
  assert.match(r.text, /I did not hear anything\. Goodbye\./);
  assert.doesNotMatch(r.text, /not correct/);
}));

test('Hebrew text is read by the Hebrew voice, never by the English one', () => {
  const T = require('../src/twiml');
  const x = T.say('Subject: שבת שלום לכולם. From Moshe.', { rate: 2 });
  assert.match(x, /<Say voice="Polly\.Joanna-Neural">Subject: <\/Say><Say voice="Google\.he-IL-Wavenet-A" language="he-IL">שבת שלום לכולם\.<\/Say><Say voice="Polly\.Joanna-Neural">From (<phoneme[^>]*>)?Moshe(<\/phoneme>)?\.<\/Say>/);
  const off = T.say('Subject: שבת שלום', { hebrewVoice: 'off' });
  assert.equal(off, '<Say voice="Polly.Joanna-Neural">Subject: This part is in Hebrew.</Say>');
  assert.equal(T.say('Plain English.'), '<Say voice="Polly.Joanna-Neural">Plain English.</Say>');
});

test('caller ID alone is not enough: same phone number, no PIN, gets nothing', () => withServer(async (srv) => {
  const c = new Call(srv);
  await c.dial();
  // Try to jump straight to an authenticated state with a forged token.
  const forged = session.encode('not-the-secret-0123456789abcdef0123456789', { c: c.callSid, s: 'main', auth: 1 });
  const r = await c.post(`${BASE}/voice?t=${encodeURIComponent(forged)}`, { Digits: '1' });
  assert.ok(r.hangup);
  assert.doesNotMatch(r.text, /Unread|Jane/);
}));

test('tokens are bound to the call and expire', async () => {
  let clock = Date.UTC(2026, 11, 14, 20, 0);
  await withServer(async (srv) => {
    const c = new Call(srv);
    await c.dial();
    await c.press(PIN);
    const tokenUrl = c.next;
    // Replayed in another call: rejected.
    const other = new Call(srv);
    let r = await other.post(tokenUrl, { Digits: '1' });
    assert.ok(r.hangup);
    // Idle for 11 minutes: expired.
    clock += 11 * 60 * 1000;
    r = await c.press('1');
    assert.ok(r.hangup);
    assert.match(r.text, /expired/);
  }, {}, { now: () => clock });
});

test('three silences in a menu hang up politely', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.silence();
  await c.silence();
  let r = await c.silence();
  // "Are you still there?" first (owner, 6c).
  assert.ok(!r.hangup);
  assert.match(r.text, /^Are you still there\?/);
  r = await c.silence();
  assert.ok(r.hangup);
  assert.match(r.text, /did not hear anything/);
}));

test('wrong keys are explained and the menu repeats; 0 is help everywhere', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('8');
  assert.match(r.text, /^Calls and contacts\./);
  r = await c.press('7');
  assert.match(r.text, /not an option/);
  r = await c.press('*');
  r = await c.press('0');
  assert.match(r.text, /Help/);
  r = await c.press('5');
  assert.match(r.text, /^More services\. To call a car, press 1\./);
}));

test('email home says the new-mail count first, then the choices; folders on 5', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('1');
  assert.match(r.text, /^One moment\. Email\. You have 4 new emails\. To hear them, press 1\. To write an email, press 2\. To track your packages, press 3\. To find emails from someone, press 4\. For folders, press 5\. To send a letter by mail or fax, press 6\. To go back, press star\.$/);
  r = await c.press('2');
  // 5 at a time (src/paged.js); 9 says the rest.
  for (const s of ['For Important, press 1.', 'For Personal, press 2.', 'For Bills, press 3.', 'For Orders and deliveries, press 4.', 'For Promotions, press 5.', 'For more, press 9.']) assert.ok(r.text.includes(s), `missing: ${s}`);
  r = await c.press('9');
  for (const s of ['For All mail, press 6.', 'For Sent, press 7.']) assert.ok(r.text.includes(s), `missing: ${s}`);
}));

test('message header: sender, date, subject, attachments; then summary', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  let r = await c.press('1');
  assert.match(r.text, /New emails\. 4 messages\. Press a number anytime to open one\. 1\. Jane Doe, yesterday\. Dinner Friday\. 2\. Electric Co, yesterday/);
  assert.match(r.text, /To hear them one after another, press 9\. To go back, press star\.$/);
  r = await c.press('1');
  assert.match(r.text, /Message 1 of 4\. From Jane Doe, yesterday at/);
  assert.match(r.text, /yesterday at 10:05 AM/);
  assert.match(r.text, /AM\. Dinner Friday\./);
  assert.match(r.text, /1 attachment: a P D F/);
  assert.doesNotMatch(r.text, /jane@example\.com/);
  assert.match(r.text, /For a summary, press 1\. To hear it all, press 2\. For the next message, press 3\. To reply, press 6\. For more choices, press 0\. To go back, press star\.$/);
  r = await c.press('1');
  assert.match(r.text, /Summary\. Jane asks whether dinner/);
}));

test('summary falls back to the first sentences when the AI service fails', () => withServer(async (srv) => {
  srv.calls.aiFail = true;
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  await c.press('9');
  const r = await c.press('1');
  assert.match(r.text, /Summary\. Hi Yosef, Are we still on for dinner Friday at 7\?/);
}));

test('full text strips signatures and quoted replies; next/previous/repeat work', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  await c.press('9');
  let r = await c.press('2');
  assert.match(r.text, /Are we still on for dinner Friday at 7/);
  assert.doesNotMatch(r.text, /Sent from my iPhone|old quoted text/);
  r = await c.silence(); // end of a one-part message
  assert.match(r.text, /End of message/);
  r = await c.press('3');
  assert.match(r.text, /Message 2 of 4\. From Electric Co/);
  r = await c.press('4');
  assert.match(r.text, /Message 1 of 4/);
  r = await c.press('4');
  assert.match(r.text, /first message/);
  r = await c.press('5');
  assert.match(r.text, /Message 1 of 4/);
}));

test('HTML email: amounts kept, tracking links, pixels and footers removed', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('2'); // folders
  await c.press('3'); // Bills
  const r = await c.press('2');
  assert.match(r.text, /Amount due: \$84\.12 by December 20/);
  assert.doesNotMatch(r.text, /track\.example|px\.example|Unsubscribe|Privacy Policy|<p>/);
}));

test('long email is read in parts with pause, resume, back, repeat, skip and speed', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  await c.press('9');
  await c.press('3');
  let r = await c.press('3');
  assert.match(r.text, /Long Writer, yesterday at 10:05 AM\. Quarterly plan\./);
  r = await c.press('2');
  assert.match(r.text, /sentence number 1 /);
  assert.equal(r.gather.timeout, '1');
  r = await c.silence(); // auto-advances
  assert.doesNotMatch(r.text, /sentence number 1 /);
  const part2 = r.text;
  r = await c.press('5');
  assert.equal(r.text, part2, 'repeat');
  r = await c.press('4');
  assert.match(r.text, /sentence number 1 /, 'back');
  r = await c.press('6');
  assert.equal(r.text, part2, 'skip ahead');
  r = await c.press('7');
  assert.equal(r.prosody, '90%', 'slower');
  r = await c.press('7');
  assert.equal(r.prosody, '75%');
  r = await c.press('9');
  assert.equal(r.prosody, '90%', 'faster');
  r = await c.press('1');
  assert.match(r.text, /Paused/);
  r = await c.press('1');
  assert.ok(r.text.length > 50, 'resumed');
  let guard = 0;
  while (!/End of message/.test(r.text) && guard++ < 30) r = await c.silence();
  assert.match(r.text, /End of message/);
}));

test('email content cannot inject call commands (escaped as plain words)', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  await c.press('9');
  await c.press('3');
  await c.press('3');
  let r = await c.press('3');
  assert.match(r.text, /From Attacker/);
  assert.doesNotMatch(r.xml, /<Dial>/);
  r = await c.press('2');
  assert.doesNotMatch(r.xml, /<Dial>/);
  assert.match(r.xml, /&lt;Dial&gt;/);
}));

test('mail stays unread: only read-only GET calls reach Gmail', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  await c.press('9');
  await c.press('3');
  const gm = srv.calls.filter((x) => x.url.includes('gmail.googleapis.com'));
  assert.ok(gm.length > 0);
  assert.ok(gm.every((x) => x.method === 'GET'));
  assert.ok(gm.every((x) => !/modify|trash|send|batch/.test(x.url)));
}));

test('search by favorite sender', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  let r = await c.press('3');
  assert.match(r.text, /Jane: press 1/);
  r = await c.press('1');
  assert.match(r.text, /Messages from Jane\. 1 message/);
  assert.match(r.text, /From Jane Doe/);
}));

test('speech search only when the paid speech option is on', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  let r = await c.press('3');
  assert.equal(r.gather.input, 'dtmf speech');
  r = await c.sayWords('Long Writer');
  assert.match(r.text, /Messages from Long Writer\. 1 message/);
}, { DIALDESK_SPEECH: 'on' }));

test('send money: key 4 then 1 connects to Gelt; 2 lists banks with the caller\'s own bank first', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await payMenu(c);
  assert.match(r.text, /^Pay someone\. Dialjet never sends money itself\. To pay someone you saved, through Gelt or your bank, press 1\. To call Gelt, press 2\. To call your bank, press 3\. To go back, press star\./);
  r = await c.press('2');
  assert.match(r.xml, /<Number>\+18482049000<\/Number>/);
  assert.match(r.text, /PIN and codes go only to Gelt/);
  c.next = r.xml.match(/action="([^"]+)"/)[1].replace(/&amp;/g, '&');
  r = await c.silence();
  assert.match(r.text, /^Pay someone\./, 'after the call ends, back to send money');
  r = await c.press('3');
  assert.match(r.text, /^For Example Bank, press 1\. For Capital One, press 2\./);
  r = await c.press('1');
  assert.match(r.xml, /<Dial[^>]*><Number>\+18005551000<\/Number>/);
  assert.doesNotMatch(r.text, /password|PIN/i);
}, { DIALDESK_CONNECT: 'on', DIALDESK_BANK_NAME: 'Example Bank', DIALDESK_BANKS: JSON.stringify([{ name: 'Capital One', number: '8006552265' }, { name: 'Example Bank', number: '8005551000' }]) }));

test('banks: with connecting off, transfers stay off and nothing is dialed', () => withServer(async (srv) => {
  const c = await login(srv);
  const r = await payMenu(c);
  assert.match(r.text, /Your bank is set to Example Bank/);
  assert.match(r.text, /never ask for a banking password, PIN or code/);
  assert.doesNotMatch(r.xml, /<Dial/);
}, { DIALDESK_BANK_NAME: 'Example Bank', DIALDESK_CONNECT: 'off' }));

test('maps say plainly when no maps key is set', () => withServer(async (srv) => {
  const c = await login(srv);
  const r = await c.press('2');
  assert.match(r.text, /Directions need Google Maps, on your website, on the Connections page/);
}));

test('logs never contain PINs, message text, addresses or phone numbers', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  await c.press('9');
  await c.press('1');
  await c.press('2');
  const all = srv.logs.join('\n');
  for (const bad of [PIN, 'Jane', 'dinner', 'jane@example.com', '+1555', 'Dinner Friday']) assert.ok(!all.includes(bad), `log leaked ${bad}`);
  assert.match(all, /auth-ok/);
}));

test('email with no sign-in token returns to the main menu, says it is not connected, and does not crash', () => withServer(async (srv) => {
  const c = await login(srv);
  const r = await c.press('1');
  assert.match(r.text, /Email is not connected yet\./);
  assert.match(r.text, /Email, 1\. Getting around/);
}, { GMAIL_REFRESH_TOKEN: '' }));

test('email list: pick by number, star returns to the list, bad key', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  let r = await c.press('2');
  assert.match(r.text, /Message 2 of 4\. From Electric Co/);
  r = await c.press('*');
  assert.match(r.text, /^Press a number anytime to open one\. 1\. Jane Doe, yesterday/);
  r = await c.press('8');
  assert.match(r.text, /^There are no older ones here\./);
  r = await c.press('5');
  assert.match(r.text, /^That key is not an option\./);
  r = await c.press('*');
  assert.match(r.text, /^(Email\. )?You have 4 new emails\./);
}));

test('send money to a saved person: amount, limit, read-back, then connect with the details', () => withServer(async (srv) => {
  const c = await login(srv);
  await payMenu(c);
  let r = await c.press('1');
  assert.match(r.text, /^Who do you want to pay\? For Mom, press 1\. For Sam, press 2\. To go back, press star\./);
  r = await c.press('1');
  assert.match(r.text, /How many dollars to send to Mom\?/);
  assert.equal(r.gather.finishOnKey, '#');
  r = await c.press('900');
  assert.match(r.text, /more than your limit of 300 dollars/);
  r = await c.press('50');
  assert.match(r.text, /^Send 50 dollars to Mom, at phone number 2 1 2, 5 5 5, 0 1 9 9, with Gelt\. To be connected to Gelt now, press 1\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  r = await c.press('*');
  assert.match(r.text, /^Canceled\. Nothing was sent\./);
  await c.press('1');
  await c.press('2');
  r = await c.press('25');
  assert.match(r.text, /25 dollars to Sam, at email s a m dot l e e, at gmail dot com, with Example Bank/);
  r = await c.press('1');
  assert.match(r.text, /When Example Bank answers, tell them: send 25 dollars to Sam/);
  assert.match(r.xml, /<Number>\+18005551000<\/Number>/);
  const logs = srv.logs.join('\n');
  assert.ok(!logs.includes('Sam') && !logs.includes('gmail'), 'no payee details in logs');
}, { DIALDESK_CONNECT: 'on', DIALDESK_BANK_NAME: 'Example Bank', DIALDESK_PAY_LIMIT: '300', DIALDESK_BANKS: JSON.stringify([{ name: 'Example Bank', number: '8005551000' }]), DIALDESK_PAYEES: JSON.stringify([{ name: 'Mom', to: '2125550199', via: 'gelt' }, { name: 'Sam', to: 'sam.lee@gmail.com', via: 'bank' }]) }));

test('email folders chosen on the website are read on the phone in order', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  let r = await c.press('2');
  assert.match(r.text, /^Folders\. For Banking, press 1\. For Security codes, press 2\. For Kids school, press 3\. To go back, press star\.$/);
  r = await c.press('4');
  assert.match(r.text, /That key is not an option/);
}, { DIALDESK_MAIL_FOLDERS: JSON.stringify([{ name: 'Banking', q: 'in:inbox bank' }, { name: 'Security codes', q: 'in:inbox code' }, { name: 'Kids school', q: 'in:inbox {school PTA}' }]) }));

test('Zelle people go on the Zelle list for the computer; nothing is dialed or sent', () => withServer(async (srv) => {
  const c = await login(srv);
  await payMenu(c);
  await c.press('1');
  let r = await c.press('1');
  assert.match(r.text, /How many dollars to send to Mom\?/);
  r = await c.press('40');
  assert.match(r.text, /^Zelle 40 dollars to Mom, at phone number 2 1 2, 5 5 5, 0 1 9 9\. To put it on your Zelle list for the computer, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Saved on your Zelle list\. Nothing is sent yet\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  const list = await srv.store.get('zelle-todo');
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Mom');
  assert.equal(list[0].amount, 40);
  assert.ok(!srv.logs.join('\n').includes('Mom'), 'no payee details in logs');
}, { DIALDESK_CONNECT: 'on', DIALDESK_PAYEES: JSON.stringify([{ name: 'Mom', to: '2125550199', via: 'zelle' }]) }));

test('friendly sender names, subjects and days', () => {
  const { niceFrom, niceSubject, dayWord } = require('../src/ivr');
  assert.equal(niceFrom('Amazon.com'), 'Amazon');
  assert.equal(niceFrom('no-reply at walmart.com'), 'Walmart');
  assert.equal(niceFrom('auto-confirm@amazon.com'), 'Amazon');
  assert.equal(niceFrom('jane at example.com'), 'jane at example.com');
  assert.equal(niceSubject('RE: Fwd: Lunch tomorrow?!!'), 'Reply about: Lunch tomorrow');
  // Security codes are never read out (src/connectors/redact.js).
  assert.equal(niceSubject('🎉 Your code is 482913 🎉'), 'Your code (not read)');
  assert.equal(niceSubject(''), 'No subject');
  assert.equal(niceSubject('one two three four five', 3), 'one two three, and more');
  const now = Date.parse('2026-12-15T15:00:00Z');
  assert.equal(dayWord(Date.parse('2026-12-15T14:00:00Z'), now), 'today');
  assert.equal(dayWord(Date.parse('2026-12-14T14:00:00Z'), now), 'yesterday');
  assert.equal(dayWord(Date.parse('2026-12-11T14:00:00Z'), now), 'on Friday');
  assert.equal(dayWord(Date.parse('2026-11-02T14:00:00Z'), now), 'on November 2');
});

test('more services: saved car service with a pickup place, local taxis near home, Uber with the caller\'s own number', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await carMenu(c);
  assert.match(r.text, /^Call a car or taxi\. For taxis and car services near you, press 1\. For your saved car services, press 2\. For Uber, press 3\. To add a car service, press 4\. To go back, press star\.$/);
  r = await c.press('2');
  assert.match(r.text, /^Your saved car services\. For Town Car, press 1\. To add one, press 8\./);
  r = await c.press('1');
  assert.match(r.text, /Where should Town Car pick you up\? For Home, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /tell them: pick me up at 5 Oak St, Lakewood/);
  assert.match(r.xml, /<Number>\+17325550199<\/Number>/);
  const c2 = await login(srv);
  await carMenu(c2);
  r = await c2.press('1');
  // Lakewood is a Jewish neighborhood: what Google finds for Jewish and
  // heimish car services there comes first, in the one list.
  assert.match(r.text, /^One moment, I am finding taxis and car services near you\. Taxis and car services near Lakewood\. Press a number anytime to call one\. 1\. Heimish Car Service, rated 4\.7 by 60 people\. 2\. Route 9 Taxi, rated 4\.6 by 30 people\. 3\. No Site Taxi, rated 4\.9 by 500 people\. 4\. Lakeview Taxi, rated 4\.8 by 320 people\. 5\. Quick Cab/);
  assert.doesNotMatch(r.text, /Bad Taxi/, 'low rating: left out');
  r = await c2.press('4');
  r = await c2.press('9');
  assert.match(r.xml, /<Number>\+17325550101<\/Number>/);
  const before = srv.calls.taxiSearches;
  const c3 = await login(srv);
  await carMenu(c3);
  r = await c3.press('1');
  assert.equal(srv.calls.taxiSearches, before, 'the taxi list is kept, not looked up every call');
  const c4 = await login(srv);
  await carMenu(c4); await c4.press('3');
  r = await c4.press('9');
  assert.match(r.xml, /callerId="\+15550001111"/, 'Uber sees the caller\'s own number');
  assert.match(r.xml, /<Number>\+18338738237<\/Number>/);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on', DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood', DIALDESK_CARS: JSON.stringify([{ name: 'Town Car', number: '7325550199' }]), DIALDESK_SAVED_PLACES: JSON.stringify([{ name: 'Home', address: '5 Oak St, Lakewood' }]) }));

test('forward an email with its documents to someone in the address book, only after pressing 1', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1');
  await c.press('1');
  let r = await c.press('1');
  assert.match(r.text, /For more choices, press 0\./);
  r = await c.press('0');
  assert.match(r.text, /To forward, press 7\./);
  r = await c.press('7');
  assert.match(r.text, /^Who should get this email\? For Jane, press 1\. To go back, press star\.$/);
  r = await c.press('1');
  assert.match(r.text, /^Forward the email from Jane Doe, with 1 attachment, to Jane, at j a n e, at e x a m p l e dot com\? To send it, press 1\./);
  assert.equal(srv.calls.forwards, undefined, 'nothing sent before pressing 1');
  r = await c.press('1');
  assert.match(r.text, /^Sent to Jane\./);
  assert.deepEqual(srv.calls.forwards, [{ id: 'm0000001', to: 'jane@example.com' }]);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32) }));

test('forwarding with no one to send to: add their email right there, then back to forwarding', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1'); await c.press('1'); await c.press('1');
  let r = await c.press('7');
  assert.match(r.text, /^No one with an email address is in your address book yet\. Let us add one now\. Say the name of the person, like Mom/);
  assert.doesNotMatch(r.text, /website|Settings|main menu/);
  r = await c.sayWords('Mom');
  assert.match(r.text, /^Mom\. Say the email address/);
  r = await c.sayWords('mom at example dot com');
  assert.match(r.text, /I heard m o m, at e x a m p l e dot com\. To save it, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Saved for Mom\. Who should get this email\? For Mom, press 1\. To go back, press star\.$/);
  r = await c.press('1');
  assert.match(r.text, /to Mom, at m o m, at e x a m p l e dot com\? To send it, press 1\./);
  r = await c.press('1');
  assert.deepEqual(srv.calls.forwards, [{ id: 'm0000001', to: 'mom@example.com' }]);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), DIALDESK_FAVORITE_SENDERS: '[]' }));

test('adding someone right there: star goes back with nothing saved', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('1'); await c.press('1'); await c.press('1');
  let r = await c.press('7');
  assert.match(r.text, /Let us add one now/);
  r = await c.press('*');
  assert.match(r.text, /^Nothing was saved\. /);
  assert.doesNotMatch(r.text, /Let us add/);
  assert.match(r.text, /For more choices, press 0\./);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), DIALDESK_FAVORITE_SENDERS: '[]' }));

test('fresh line with email not connected: email and packages say so, never "slow to answer"', () => withServer(async (srv) => {
  let c = await login(srv);
  let r = await c.press('1');
  assert.doesNotMatch(r.text, /slow to answer|went wrong/);
  assert.match(r.text, /is not connected yet\. To add it, open your Dialjet website, sign in, and go to the Connections page\. Back at the main menu\. Email, 1\./);
  c = await login(srv);
  c.classic = false;
  await c.press('8');
  r = await c.sayWords('where is my package');
  assert.doesNotMatch(r.text, /slow to answer|went wrong/);
  assert.match(r.text, /Packages are found in your shipping emails, and email is not connected yet/);
}, { GMAIL_CLIENT_ID: '', GMAIL_CLIENT_SECRET: '', GMAIL_REFRESH_TOKEN: '', DIALDESK_MAIL_URL: '', DIALDESK_MAIL_SECRET: '' }));

test('mail a PDF from an email by USPS: saved address, cost read back, sent only after pressing 1, monthly limit', () => withServer(async (srv) => {
  await srv.store.set('list', { address: { first: 'Sam', last: 'Lee', line1: '1 Elm St', city: 'Lakewood', state: 'NJ', zip: '08701', phone: '7325550100' } });
  const c = await login(srv);
  let r = await c.press('5');
  assert.match(r.text, /To write a letter, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /To say a new letter, press 1\. To mail a P D F from your email, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /These emails have a P D F\. 1\. From Jane Doe/);
  assert.doesNotMatch(r.text, /Electric/);
  r = await c.press('1');
  assert.match(r.text, /^Where should it be mailed\? For County Clerk, in Toms River, press 1\. To go back, press star\.$/);
  r = await c.press('1');
  assert.match(r.text, /Mail this document to County Clerk, 33 Washington St, Toms River, by U S P S first class\? It costs about 1 to 2 dollars/);
  assert.equal(srv.calls.letters, undefined, 'nothing mailed before pressing 1');
  r = await c.press('1');
  assert.match(r.text, /^Done\. It goes to County Clerk by U S P S first class/);
  assert.equal(srv.calls.letters.length, 1);
  assert.deepEqual(srv.calls.letters[0], { to: 'County Clerk', toZip: '08753', from: '1 Elm St', pdf: 9, cls: 'first_class', place: 'insert_blank_page' });
  r = await c.press('2');
  assert.match(r.text, /You already mailed 1 letters this month, your limit\./);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), POSTGRID_API_KEY: 'live_sk_testtesttest', DIALDESK_MAIL_LIMIT: '1', DIALDESK_MAIL_TO: JSON.stringify([{ name: 'County Clerk', line1: '33 Washington St', city: 'Toms River', state: 'NJ', zip: '08753' }]) }));

test('mailing documents stays off until a PostGrid key is connected', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('5');
  const r = await c.press('2');
  assert.match(r.text, /^Sending letters by mail or fax needs a mailing address or a fax number\. .*press 4, then 4\. You have 4 new emails/);
}));

test('a slow email script gets "One moment" and a second try, not an error', () => withServer(async (srv) => {
  const c = await login(srv);
  srv.calls.mailSlow = 1;
  let r = await c.press('1');
  assert.match(r.text, /^One moment\. Still loading\. One more moment\. Email\. You have 4 new emails/);
  srv.calls.mailSlow = 2;
  r = await c.press('*');
  r = await c.press('1');
  // After the second try: say so, and stay on the Email menu (owner, 10a).
  assert.match(r.text, /One moment\. Still loading\. One more moment\. I can't reach your email right now\. Please try again in a minute\. To write an email, press 2\./);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32) }));

test('say a letter on the phone, hear it, then mail or fax it; write an email the same way; each only after pressing 1', () => withServer(async (srv) => {
  await srv.store.set('list', { address: { first: 'Sam', last: 'Lee', line1: '1 Elm St', city: 'Lakewood', state: 'NJ', zip: '08701', phone: '7325550100' } });
  const c = await login(srv);
  await c.press('5');
  let r = await c.press('2');
  assert.match(r.text, /^Letters by mail or fax\. To say a new letter, press 1\./);
  const say = async () => {
    r = await c.press('1');
    assert.match(r.text, /Say your letter now/);
    assert.equal(r.gather.input, 'dtmf speech');
    r = await c.sayWords('please send me a copy of my birth certificate');
    assert.match(r.text, /^Saved\. To add more, press 1\. To hear your letter, press 2/);
    r = await c.press('1');
    r = await c.sayWords('my date of birth is march 3 1960 thank you');
    r = await c.press('2');
    assert.match(r.text, /^Here is your letter\. .+ To mail it by U S P S, press 1\. To fax it, press 2\. To hear it again, press 4\. To change it, press 5\./);
  };
  // 1. Mail
  await say();
  r = await c.press('1');
  assert.match(r.text, /^Who should I mail it to\? For County Clerk, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /Mail it to County Clerk, 33 Washington St, Toms River, by U S P S first class, for about 1 to 2 dollars\?/);
  assert.equal(srv.calls.letters, undefined, 'nothing mailed before pressing 1');
  r = await c.press('1');
  assert.match(r.text, /^Done\. Your letter goes to County Clerk/);
  assert.match(srv.calls.letters[0].html, /Dear County Clerk,.*birth certificate.*march 3 1960.*Sincerely,<\/p><p>Sam Lee/i);
  // 2. Email: Email, then 2 (write an email). After sending a letter, the
  // caller is back on Letters; star goes to Email.
  r = await c.press('*');
  assert.match(r.text, /^Email\. You have 4 new emails/);
  r = await c.press('2');
  // Who it is to comes first (owner, Dec 24).
  assert.match(r.text, /^Write an email\. Who is it to\? Say the name, or press: For Jane, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^To Jane\. Say your message now/);
  r = await c.sayWords('please send me a copy of my birth certificate');
  assert.match(r.text, /^Here is your email to Jane\. .+ To send it to Jane, press 1\./);
  assert.doesNotMatch(r.text, /U S P S|fax/);
  r = await c.press('1');
  assert.match(r.text, /Email it to Jane, at j a n e, at e x a m p l e dot com\? To send it, press 1\./);
  assert.equal(srv.calls.sends, undefined);
  r = await c.press('1');
  assert.match(r.text, /^Done\. Your email was sent to Jane\. You have 4 new emails/);
  assert.equal(srv.calls.sends[0].to, 'jane@example.com');
  assert.equal(srv.calls.sends[0].subject, 'A message from Sam Lee');
  assert.match(srv.calls.sends[0].text, /birth certificate/);
  r = await c.press('6');
  assert.match(r.text, /^Letters by mail or fax\./);
  // 3. Fax
  await say();
  r = await c.press('2');
  assert.match(r.text, /^Who should I fax it to\? For Doctor, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /Fax it to Doctor, at 7 3 2/);
  assert.equal(srv.calls.faxes, undefined);
  r = await c.press('1');
  assert.match(r.text, /^Done\. Your fax is on its way to Doctor\./);
  assert.deepEqual(srv.calls.faxes[0].body, { connection_id: 'app1', from: '+17325550111', to: '+17325550123', media_name: srv.calls.faxes[0].body.media_name });
  assert.match(srv.calls.faxMedia[0], /^%PDF-1\.4[\s\S]*Dear Doctor,[\s\S]*%%EOF\n$/);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), POSTGRID_API_KEY: 'live_sk_testtesttest', TELNYX_API_KEY: 'KEYtesttesttesttesttesttest', ANTHROPIC_API_KEY: '', DIALDESK_FAX_TO: JSON.stringify([{ name: 'Doctor', number: '7325550123' }]), DIALDESK_MAIL_TO: JSON.stringify([{ name: 'County Clerk', line1: '33 Washington St', city: 'Toms River', state: 'NJ', zip: '08753' }]) }));

test('car services: added on the website (no numbers by phone), then called by name', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await carMenu(c);
  assert.match(r.text, /To add a car service, press 4\./);
  r = await c.press('4');
  assert.match(r.text, /calls by name only, so a car service's number is added on your website/);
  assert.doesNotMatch(r.text, /Type its 10 digit phone number/);
  await srv.store.set('mycars', [{ name: 'Lakeway', number: '7325550188' }]);
  r = await c.press('2');
  assert.match(r.text, /^Your saved car services\. For Lakeway, press 1\./);
  r = await c.press('1');
  assert.match(r.xml, /<Number>\+17325550188<\/Number>/);
}, { DIALDESK_CONNECT: 'on' }));

test('taxi with no home ZIP: asks for a ZIP code once, remembers it, lists local taxis', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await carMenu(c);
  assert.match(r.text, /For taxis and car services near you, press 1\./);
  assert.doesNotMatch(r.text, /For Jewish car services near you/, 'no separate key for Jewish car services');
  r = await c.press('1');
  assert.match(r.text, /Type the 5 digit ZIP code where you want to be picked up/);
  assert.match(r.xml, /numDigits="5"/);
  r = await c.press('08701');
  assert.match(r.text, /^One moment, I am finding taxis and car services near Lakewood\. Taxis and car services near Lakewood\. .* 1\. Heimish Car Service/);
  const c2 = await login(srv);
  await carMenu(c2);
  r = await c2.press('1');
  assert.match(r.text, /Taxis and car services near Lakewood/, 'the ZIP code is remembered');
  r = await c2.press('8');
  assert.match(r.text, /Type the 5 digit ZIP code/);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' }));

test('ask anything: a spoken question gets a short spoken answer, kept out of the logs', () => withServer(async (srv) => {
  const c = await login(srv);
  c.classic = false;
  // Main menu 8 is gone (owner, R1): the main menu itself listens.
  assert.match(c.last.xml, /input="dtmf speech"/);
  let r = await c.sayWords('how many people live in monsey');
  // The made-up assistant gives a neutral answer, not the weather (item 5h).
  assert.match(r.text, /One moment, I am looking that up\. Here is a short test answer from the made-up assistant\./);
  assert.doesNotMatch(r.text, /\*/, 'no markdown read aloud');
  assert.match(r.text, /To continue, just talk\. To go back, press star\.$/);
  assert.match(r.xml, /input="dtmf speech"/, 'it listens for the next question right away');
  const body = srv.calls.asks[0];
  assert.equal(body.model, 'claude-haiku-5-5');
  assert.equal(body.tools[0].type, 'web_search_20260318');
  assert.equal(body.tools[0].max_uses, 2);
  r = await c.press('5');
  assert.match(r.text, /^Here is a short test answer from the made-up assistant\./);
  r = await c.sayWords('should I go to school today');
  assert.match(r.text, /That choice is yours to make/);
  assert.equal(srv.calls.asks.length, 1, 'a personal choice is stopped before any paid call');
  assert.doesNotMatch(JSON.stringify(srv.logs || []), /monsey|school/i);
}, { ANTHROPIC_API_KEY: 'sk-test' }));

test('the assistant is a chat: just keep talking; the last 10 are remembered; an action is done, not answered', () => withServer(async (srv) => {
  const c = await login(srv);
  c.classic = false;
  await c.press('8');
  let r = await c.sayWords('how many people live in monsey');
  for (let i = 2; i <= 12; i++) {
    r = await c.sayWords('and the day after');
    assert.doesNotMatch(r.text, /press 1|follow up|conversation is complete/);
    const sent = srv.calls.asks[i - 1].messages;
    assert.equal(sent.length, Math.min(i - 1, 10) * 2 + 1, `question ${i} carries up to 10 before it`);
  }
  r = await c.silence();
  assert.match(r.text, /^Please ask your next question, or press star to go back\./);
  r = await c.press('1');
  assert.match(r.text, /^New conversation\. Go ahead, I am listening\./);
  r = await c.sayWords('how many people live in monsey');
  assert.equal(srv.calls.asks[12].messages.length, 1, 'a new conversation starts fresh');
  // Said in the middle of the chat, "go to my shopping list" is done.
  const asks = srv.calls.asks.length;
  r = await c.sayWords('read my shopping list');
  assert.equal(srv.calls.asks.length, asks, 'an action is not sent to the AI');
  assert.match(r.text, /list/i);
  r = await c.press('*');
  assert.doesNotMatch(r.text, /^Assistant/);
}, { ANTHROPIC_API_KEY: 'sk-test' }));

test('find a phone number by name and town, then call it', () => withServer(async (srv) => {
  const c = await login(srv);
  c.classic = false;
  await c.press('4');
  let r = await c.press('2');
  assert.match(r.text, /^Find a phone number\. Say the business name\. Add the town if you know it/);
  r = await c.sayWords('evergreen in monsey');
  assert.match(r.text, /I found 1\. To call it, press 1\. 1\. Evergreen Kosher, Monsey, NY\. Open now\. Phone: 8 4 5, 5 5 5, 0 1 1 0\./);
  r = await c.press('1');
  assert.match(r.xml, /<Number>\+18455550110<\/Number>/);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' }));

test('phone finder: a company not on the map is looked up on the web', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('8');
  await c.press('2');
  const r = await c.sayWords('zzz no such place');
  assert.match(r.text, /I did not find it on the map\. One moment, I am looking on the web\./);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' }));

test('address book by phone: add an address and an email (no phone numbers), then see them', () => withServer(async (srv) => {
  const c = await login(srv);
  c.classic = false;
  await c.press('4');
  let r = await c.press('4');
  assert.match(r.text, /^Address book\. To add a person or place, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /Say the name of the person or place, like Mom/);
  r = await c.sayWords('Aunt Rivky');
  assert.match(r.text, /^Aunt Rivky\. What do you want to save\? For a mailing address, press 1\./);
  r = await c.press('1');
  r = await c.sayWords('twelve main street lakewood new jersey');
  assert.match(r.text, /I found 12 Main St, Lakewood, NJ, 0 8 7 0 1\. To save it, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Saved for Aunt Rivky\. To save something else for Aunt Rivky, choose it now\./);
  r = await c.press('2');
  r = await c.sayWords('rivky dot cohen at gmail dot com');
  assert.match(r.text, /I heard r i v k y dot c o h e n, at gmail dot com\. To save it, press 1\./);
  r = await c.press('1');
  r = await c.press('4');
  assert.match(r.text, /^That key is not an option\./, 'no phone numbers in the address book');
  r = await c.press('*');
  assert.match(r.text, /Nothing was saved|Address book/);
  r = await c.press('2');
  assert.match(r.text, /Your contacts\. For Aunt Rivky, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /Aunt Rivky\. Address: 12 Main St, Lakewood\. Email: r i v k y dot c o h e n, at gmail dot com\. To add or change something, press 2\./);
  const logs = srv.logs.join('\n');
  for (const bad of ['Rivky', 'cohen', '5550188', 'Main St']) assert.ok(!logs.includes(bad), `log leaked ${bad}`);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' }));

test('address book: a contact added by phone can get an email written by voice', () => withServer(async (srv) => {
  const c = await login(srv);
  c.classic = false;
  c.classic = false;
  await c.press('4'); await c.press('4'); await c.press('1');
  await c.sayWords('Dovid');
  await c.press('2');
  await c.sayWords('dovid at example dot com');
  await c.press('1');
  let r = await c.press('*');
  assert.match(r.text, /^Done\. Address book\./);
  await c.press('*');
  await c.press('*');
  await c.press('1');
  r = await c.press('2');
  assert.match(r.text, /^Write an email\. Who is it to\? .*For Dovid, press \d\./);
  r = await c.sayWords('Dovid');
  r = await c.sayWords('please call me back tomorrow');
  assert.match(r.text, /^Here is your email to Dovid\. .*To send it to Dovid, press 1/);
  r = await c.press('1');
  assert.match(r.text, /Email it to Dovid, at d o v i d, at e x a m p l e dot com\?/);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32) }));

test('card numbers: never stored, sent anywhere or repeated (shopping, ask, phone finder)', () => withServer(async (srv) => {
  const { hasCard } = require('../src/cardcheck');
  assert.ok(hasCard('my card number is 4111 1111 1111 1111'));
  assert.ok(hasCard('4111-1111-1111-1111'));
  assert.ok(hasCard('four one one one one one one one one one one one one one one one'));
  assert.ok(!hasCard('call 845 555 0110'));
  assert.ok(!hasCard('4111 1111 1111 1112'), 'fails the Luhn check');
  assert.ok(!hasCard('two gallons of milk'));
  const c = await login(srv);
  await c.press('3');
  await c.press('2');
  await c.press('8');
  const before = JSON.stringify(await srv.store.get('list'));
  let r = await c.sayWords('my card number is 4111 1111 1111 1111');
  assert.match(r.text, /For your safety, Dialjet never takes card numbers\. Please don't say them on the phone\./);
  assert.doesNotMatch(r.text, /4111|4 1 1 1/);
  assert.equal(JSON.stringify(await srv.store.get('list')), before, 'nothing added');
  // Ask: nothing goes to the answer service.
  const c2 = await login(srv);
  c2.classic = false;
  await c2.press('8');
  const asks = (srv.calls.asks || []).length;
  r = await c2.sayWords('my card number is 4111 1111 1111 1111');
  assert.match(r.text, /never takes card numbers/);
  assert.match(r.text, /Main menu\./);
  assert.equal((srv.calls.asks || []).length, asks);
  // Phone finder: nothing goes to Google.
  const c3 = await login(srv);
  await c3.press('4');
  await c3.press('2');
  const places = JSON.stringify(srv.calls).length;
  r = await c3.sayWords('4111 1111 1111 1111');
  assert.match(r.text, /never takes card numbers/);
  assert.equal(JSON.stringify(srv.calls).length, places);
  const dump = JSON.stringify(srv.store.dump ? srv.store.dump() : {}) + JSON.stringify(srv.logs || []);
  assert.doesNotMatch(dump, /4111/);
}, { ANTHROPIC_API_KEY: 'sk-test', DIALDESK_SHOP_SPEECH: 'on' }));

test('costly +1 numbers: Guam, Northern Mariana Islands and American Samoa are never dialed; Alaska says its real cost', () => {
  const { badNumber } = require('../src/decency');
  for (const n of ['6705551234', '6715551234', '6845551234', '8765551234']) assert.ok(badNumber(n), n);
  for (const n of ['7325551234', '9075551234', '2125551234']) assert.ok(!badNumber(n), n);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'ivr.js'), 'utf8');
  assert.match(src, /\/\^907\/\.test\(d\) \? 'This is a call to Alaska, so it costs about 10 cents a minute\.'/);
});

test('phone finder: "911" says to hang up and dial 9 1 1, with no search and no dial', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('8');
  await c.press('2');
  const before = srv.calls.length;
  const r = await c.sayWords('911');
  assert.match(r.text, /^If this is an emergency, hang up now and dial 9 1 1\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  assert.equal(srv.calls.slice(before).filter((x) => /maps|places|search/.test(x.url)).length, 0);
}, { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' }));

// The owner asked (Dec 21) to add attachments to an email written by
// phone: a file from an email they got, or a document they say (a P D F).
test('write an email with attachments: a file from email and a spoken document; old script says to update', () => withServer(async (srv) => {
  await srv.store.set('list', { address: { first: 'Sam', last: 'Lee', line1: '1 Elm St', city: 'Lakewood', state: 'NJ', zip: '08701', phone: '7325550100' } });
  const c = await login(srv);
  c.classic = false;
  let r = await c.press('1');
  assert.match(r.text, /To write an email, press 2/);
  r = await c.press('2');
  assert.match(r.text, /^Write an email\. Who is it to\?/);
  r = await c.press('1');
  r = await c.sayWords('here is the menu for friday');
  assert.match(r.text, /To send it to Jane, press 1\. To add more, press 3\. To add an attachment, press 6\./);
  r = await c.press('6');
  assert.match(r.text, /^Add an attachment\. For a file from an email you got, press 1\. To say a document now/);
  r = await c.press('1');
  assert.match(r.text, /^Files in your email\. 1\. menu, a P D F, from Jane/);
  r = await c.press('1');
  assert.match(r.text, /^Attached\. Here is your email to Jane\. .* It has 1 attachment: menu, a P D F\./);
  r = await c.press('6');
  r = await c.press('2');
  assert.match(r.text, /^Say the document now/);
  assert.equal(r.gather.input, 'dtmf speech');
  r = await c.sayWords('shopping list two challahs and grape juice');
  assert.match(r.text, /^Saved\. To add more, press 1\. To attach it, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /^Attached as Document\. Here is your email to Jane\. .* It has 2 attachments: menu, a P D F, Document, a P D F\. .*To take the attachments off, press 7\./);
  r = await c.press('1');
  assert.match(r.text, /Email it to Jane, at .*, with the 2 attachments\? To send it, press 1\./);
  assert.equal(srv.calls.sends, undefined, 'nothing sent before pressing 1');
  r = await c.press('1');
  assert.match(r.text, /^Done\. Your email was sent to Jane\./);
  const sent = srv.calls.sends[0];
  assert.equal(sent.to, 'jane@example.com');
  assert.match(sent.text, /menu for friday/);
  assert.deepEqual(sent.atts, [{ m: 'm0000001', n: 0 }]);
  assert.equal(sent.docs.length, 1);
  assert.equal(sent.docs[0].name, 'Document.pdf');
  assert.match(Buffer.from(sent.docs[0].b64, 'base64').toString('latin1'), /^%PDF-1\.4[\s\S]*challahs/i);
  // An email script from before attachments: nothing is sent, and it says how to update.
  srv.calls.oldScript = true;
  r = await c.press('2');
  r = await c.press('1');
  r = await c.sayWords('one more note');
  r = await c.press('6');
  r = await c.press('1');
  r = await c.press('1');
  r = await c.press('1');
  r = await c.press('1');
  assert.match(r.text, /needs the new email script\. Update it on your website, on the Connections page\. Nothing was sent\./);
  assert.equal(srv.calls.sends.length, 1);
}, { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), ANTHROPIC_API_KEY: '' }));
