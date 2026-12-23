'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { blocked, firstUrl, runnerRequest } = require('../src/webchat');
const { createMemoryStore } = require('../src/shop/store');
const { startServer, Call, PIN } = require('./sim');

const ENV = { DIALDESK_GITHUB_TOKEN: 'github_pat_' + 'a'.repeat(50), DIALDESK_CHAT_REPO: 'someone/dialdesk-chat' };

test('never types passwords, PINs, codes, card or account numbers', () => {
  assert.ok(blocked('my password is hello123'));
  assert.ok(blocked('the PIN is 4321'));
  assert.ok(blocked('my verification code is 556677'));
  assert.ok(blocked('card 4111 1111 1111 1111'));
  assert.ok(blocked('my account number is 12345'));
  assert.ok(!blocked('Where is my order 111-2223334-4445556?'));
  assert.ok(!blocked('Call me at 732 555 0100 please'));
  assert.ok(!blocked('I want to change my flight to Tuesday'));
});

test('finds a web address in an answer', () => {
  assert.strictEqual(firstUrl('Here: https://www.acme.com/chat.'), 'https://www.acme.com/chat');
  assert.strictEqual(firstUrl('NONE'), null);
  assert.strictEqual(firstUrl('https://127.0.0.1/x'), null);
});

test('the hidden browser needs the chat secret', async () => {
  const store = createMemoryStore();
  await store.set('chat:abcdef123456', { k: 'right', url: 'https://acme.com/chat', co: 'Acme', at: 1 });
  assert.strictEqual((await runnerRequest({ p: 'chatjob', id: 'abcdef123456', k: 'wrong' }, { store })).status, 404);
  const job = await runnerRequest({ p: 'chatjob', id: 'abcdef123456', k: 'right' }, { store });
  assert.deepStrictEqual(JSON.parse(job.body), { url: 'https://acme.com/chat', co: 'Acme', mode: 'chat' });
  await store.set('chatin:abcdef123456', ['hello']);
  const r = JSON.parse((await runnerRequest({ p: 'chatsync', id: 'abcdef123456', k: 'right', st: 'ready', out: '["Hi <b>there</b>"]' }, { store })).body);
  assert.deepStrictEqual(r.in, ['hello']);
  assert.deepStrictEqual((await store.get('chatout:abcdef123456')).out, ['Hi  b there /b ']);
});

test('not set up: tells you where to turn it on', async () => {
  const srv = await startServer();
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial(); await c.press(PIN); await c.press('4');
    await c.press('3');
    await c.sayWords('Acme');
    const r = await c.press('1');
    assert.match(r.text, /Website chat is not set up yet/);
  } finally { await srv.close(); }
});

test('by phone: find the chat, start it, form, hear the agent, answer, end', async () => {
  // With connecting calls turned off by the owner, the chat is offered instead.
  const srv = await startServer({ ...ENV, DIALDESK_CONNECT: 'off' });
  try {
    const c = new Call(srv); c.classic = false;
    await c.dial(); await c.press(PIN);
    let r = await c.press('4');
    assert.match(r.text, /To reach a company by chat, phone or email, without logging in, press 3\./);
    r = await c.press('3');
    assert.match(r.text, /Contact a company, without logging in\. Say the company/);
    r = await c.sayWords('Acme');
    // Not on the checked list: it looks on the web right away.
    assert.match(r.text, /^I heard Acme\. One moment, I am finding their chat page\. I found a chat page on acme dot com\. To start the chat, press 1\./);
    r = await c.press('1');
    assert.match(r.text, /Opening the chat\. Please hold\./);
    const gh = srv.calls.github[0];
    assert.match(gh.url, /repos\/someone\/dialdesk-chat\/actions\/workflows\/chat\.yml\/dispatches$/);
    const { id, k } = gh.body.inputs;
    const chat = await srv.store.get('chat:' + id);
    assert.strictEqual(chat.url, 'https://www.acme.com/help/chat');
    // The browser finds a start form.
    await runnerRequest({ p: 'chatsync', id, k, st: 'form', form: '["Your name","Email"]' }, { store: srv.store });
    r = await c.silence();
    assert.match(r.text, /The chat asks for: Your name\. Say it after the tone\./);
    r = await c.sayWords('Moshe');
    assert.match(r.text, /The chat asks for: Email\./);
    r = await c.sayWords('moshe at example dot com');
    assert.match(r.text, /Thank you\. Starting the chat\./);
    const fv = await srv.store.get('chatform:' + id);
    assert.deepStrictEqual(fv, { 'Your name': 'Moshe', Email: 'moshe@example.com', _done: 1 });
    await runnerRequest({ p: 'chatsync', id, k, st: 'ready', out: '["Agent Dana: How can I help?"]' }, { store: srv.store });
    r = await c.silence();
    assert.match(r.text, /The chat says: Agent Dana: How can I help\? To answer, press 1 and speak\./);
    r = await c.press('1');
    assert.match(r.text, /Say your message after the tone\./);
    r = await c.sayWords('my PIN is 1234');
    assert.match(r.text, /For your safety, I do not type passwords/);
    r = await c.press('1');
    r = await c.sayWords('Where is my refund');
    assert.match(r.text, /^Sent\./);
    assert.deepStrictEqual(await srv.store.get('chatin:' + id), ['Where is my refund']);
    // Quick answers on the keypad.
    r = await c.press('1');
    assert.match(r.text, /Or press 1 for yes, 2 for no, 3 for thank you, 4 to ask for a person/);
    r = await c.press('3');
    assert.match(r.text, /^Sent\./);
    assert.deepStrictEqual(await srv.store.get('chatin:' + id), ['Where is my refund', 'Thank you.']);
    // Quiet waiting never hangs up.
    for (let i = 0; i < 5; i++) { r = await c.silence(); assert.ok(!r.hangup); }
    r = await c.press('5');
    assert.match(r.text, /The chat said: Agent Dana: How can I help\?/);
    r = await c.press('9');
    assert.match(r.text, /The chat is ended\. Calls and contacts\./);
    // Calling a number typed on the keypad, from the phone finder.
    r = await c.press('1');
    assert.match(r.text, /[Tt]o call a number you know, type it now, 10 digits/);
    r = await c.press('7325550100');
    assert.match(r.text, /Connecting calls is turned off on your website, in Settings/);
    assert.strictEqual(await srv.store.get('chatend:' + id), 1);
  } finally { await srv.close(); }
});

test('by phone: a page with no chat box is explained', async () => {
  const srv = await startServer(ENV);
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial(); await c.press(PIN); await c.press('4'); await c.press('3');
    await c.sayWords('Acme'); await c.press('1');
    await c.press('1');
    const { id, k } = srv.calls.github[0].body.inputs;
    await runnerRequest({ p: 'chatsync', id, k, st: 'failed', why: 'robot' }, { store: srv.store });
    const r = await c.silence();
    assert.match(r.text, /That website wants to check that I am not a robot, so I cannot use it\. .*To call their customer service instead, press 1\. To try another company, press 2\./);
    const r2 = await c.press('1');
    assert.match(r2.text, /One moment, I am finding their customer service number\./);
  } finally { await srv.close(); }
});

const BOOK_ENV = { ...ENV, GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on', SERPAPI_API_KEY: 'a'.repeat(64), DIALDESK_WEATHER_LAT: '40.09', DIALDESK_WEATHER_LON: '-74.21', DIALDESK_WEATHER_PLACE: 'Lakewood, NJ' };

test('taxis near you: car services that are not on Google Maps are found on the web', async () => {
  const srv = await startServer(BOOK_ENV);
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial(); await c.press(PIN); await c.press('2'); await c.press('3');
    const r = await c.press('1');
    assert.match(r.text, /Taxis and car services near Lakewood(, NJ)?\. Press a number/);
    assert.match(r.text, /3\. Lakeway Car Service, found on the web\./);
    assert.doesNotMatch(r.text, /Made Up Cars/, 'a number that is not in the search results is never used');
    assert.doesNotMatch(r.text, /Yelp|BEST 10/);
    assert.ok(srv.calls.webTaxi.some((q) => /Lakewood, NJ/.test(q)));
  } finally { await srv.close(); }
});

test('book a ride on a car service website: fills the form, pays the driver, books only after 1', async () => {
  const srv = await startServer(BOOK_ENV);
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial(); await c.press(PIN); await c.press('2'); await c.press('3'); await c.press('1');
    let r = await c.press('5'); // Lakeview Taxi has a website
    assert.match(r.text, /Lakeview Taxi\. To call them, press 1\. To book on their website, press 2\./);
    r = await c.press('2');
    assert.match(r.text, /Opening the Lakeview Taxi website/);
    const { id, k } = srv.calls.github[0].body.inputs;
    const job = JSON.parse((await runnerRequest({ p: 'chatjob', id, k }, { store: srv.store })).body);
    assert.strictEqual(job.mode, 'book');
    assert.strictEqual(job.url, 'https://lakeview.example');
    const form = [{ l: 'Pickup address', t: 'text' }, { l: 'Date', t: 'date' }, { l: 'Time', t: 'time' }, { l: 'Passengers', t: 'select', o: ['1', '2', '3'] }];
    await runnerRequest({ p: 'chatsync', id, k, st: 'form', fs: '1', form: JSON.stringify(form) }, { store: srv.store });
    r = await c.silence();
    assert.match(r.text, /The booking form asks for: Pickup address\./);
    r = await c.sayWords('my card number is 4111 1111 1111 1111');
    assert.match(r.text, /For your safety, (I do not type|Dialdesk never takes card numbers)/);
    r = await c.sayWords('5 Oak Street Lakewood');
    assert.match(r.text, /asks for the day/);
    assert.match(r.text, /Or type the month and day, 4 digits/);
    // Two days from now, so the date is never in the past.
    const soon = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 2 * 86400000)).replace('/', '');
    r = await c.press(soon);
    assert.match(r.text, /asks for the time/);
    r = await c.press('0330');
    assert.match(r.text, /3 30\. For A M, press 1\. For P M, press 2\./);
    r = await c.press('2');
    assert.match(r.text, /Passengers\. For 1, press 1\. For 2, press 2\. For 3, press 3\./);
    r = await c.press('2');
    assert.match(r.text, /Filling it in\./);
    const fv = await srv.store.get('chatform:' + id);
    assert.strictEqual(fv.Time, '15:30');
    assert.match(fv.Date, new RegExp(`^20\\d\\d-${soon.slice(0, 2)}-${soon.slice(2)}$`));
    assert.strictEqual(fv.Passengers, '2');
    assert.strictEqual(fv._done, 1);
    assert.ok(!fv._go, 'nothing is booked yet');
    await runnerRequest({ p: 'chatsync', id, k, st: 'review', out: '["Pickup: 5 Oak St. Time: 3:30 PM"]' }, { store: srv.store });
    r = await c.silence();
    assert.match(r.text, /Here is the booking, as filled in on the website: Pickup: 5 Oak St\. Time: 3:30 PM Payment: you pay the driver\. To book it, press 1\./);
    r = await c.press('1');
    assert.match(r.text, /Booking it now/);
    assert.strictEqual((await srv.store.get('chatform:' + id))._go, 1);
    await runnerRequest({ p: 'chatsync', id, k, st: 'closed', out: '["Thank you, your ride is booked. Confirmation 4471."]' }, { store: srv.store });
    r = await c.silence();
    assert.match(r.text, /The website says: Thank you, your ride is booked\. Confirmation 4471\./);
  } finally { await srv.close(); }
});

test('booking stops when the website wants a card, and offers the call or an agent', async () => {
  const srv = await startServer(BOOK_ENV);
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial(); await c.press(PIN); await c.press('2'); await c.press('3'); await c.press('1');
    await c.press('5'); await c.press('2');
    const { id, k } = srv.calls.github[0].body.inputs;
    await runnerRequest({ p: 'chatsync', id, k, st: 'failed', why: 'card' }, { store: srv.store });
    let r = await c.silence();
    assert.match(r.text, /That website wants a card number, and I never type card numbers\. To call Lakeview Taxi, press 1\. To get help from one of your agents, press 3\./);
    r = await c.press('3');
    assert.match(r.text, /Get help from an agent\. No agents are saved yet\. To add an agent, press 8\./);
  } finally { await srv.close(); }
});

test('agents: add one by phone, then be connected (no recording, nothing kept)', async () => {
  const srv = await startServer({ ...ENV, DIALDESK_CONNECT: 'on', DIALDESK_AGENTS: JSON.stringify([{ name: 'Shopasgo', number: '8485550111' }]) });
  try {
    const c = new Call(srv);
    c.classic = false;
    await c.dial(); await c.press(PIN);
    let r = await c.press('7');
    assert.match(r.text, /For help from an agent, like Shopasgo, press 5\./);
    r = await c.press('5');
    assert.match(r.text, /Get help from an agent\. For Shopasgo, press 1\. To add an agent, press 8\./);
    r = await c.press('8');
    r = await c.sayWords('ProClick');
    assert.match(r.text, /ProClick\. Type its 10 digit phone number\./);
    r = await c.press('7325550122');
    assert.match(r.text, /Saved ProClick\. Get help from an agent\. For Shopasgo, press 1\. For ProClick, press 2\./);
    r = await c.press('2');
    assert.match(r.text, /Dialdesk does not record this call or keep anything you type\. Connecting you to ProClick\./);
    assert.match(r.xml, /<Number>\+17325550122<\/Number>/);
    assert.doesNotMatch(r.xml.replace(/<Say[\s\S]*?<\/Say>/g, ""), /record/i, "the call is never recorded");
  } finally { await srv.close(); }
});

// Snapfish (December 22): the chat starts with topic buttons, then "Yes!
// Connect to live agent" or "No thanks". The caller picks each by key.
test('by phone: a chat with topic buttons, picked by key, step by step', async () => {
  const srv = await startServer(ENV);
  try {
    const c = new Call(srv);
    await c.dial(); await c.press(PIN);
    c.classic = false;
    await c.press('4'); await c.press('3');
    await c.sayWords('Acme');
    await c.press('1');
    const { id, k } = srv.calls.github[0].body.inputs;
    const topics = ['Where is my Order', 'Change My Order', 'Problem With My Order', 'Something Else'];
    await runnerRequest({ p: 'chatsync', id, k, st: 'form', fs: '1', form: JSON.stringify([{ l: 'a topic', t: 'select', o: topics }]) }, { store: srv.store });
    let r = await c.silence();
    assert.match(r.text, /The chat asks you to choose a topic\. For Where is my Order, press 1\. For Change My Order, press 2\. For Problem With My Order, press 3\. For Something Else, press 4\. To hear it again, press 0\. To end the chat, press 9\./);
    r = await c.press('7');
    assert.match(r.text, /^That key is not an option\. The chat asks you to choose a topic\./);
    r = await c.press('0');
    assert.match(r.text, /The chat asks you to choose a topic\. For Where is my Order, press 1\./);
    r = await c.press('3');
    assert.match(r.text, /Thank you\. Starting the chat\./);
    assert.deepStrictEqual(await srv.store.get('chatform:' + id), { 'a topic': 'Problem With My Order', _done: 1 });
    // The next step, and a topic that needed a sign-in.
    await runnerRequest({ p: 'chatsync', id, k, st: 'form', fs: '2', form: JSON.stringify([{ l: 'the next step', t: 'select', o: ['Yes! Connect to live agent', 'No thanks'] }]) }, { store: srv.store });
    r = await c.silence();
    assert.match(r.text, /The chat asks you to choose the next step\. For Yes! Connect to live agent, press 1\. For No thanks, press 2\./);
    r = await c.press('1');
    const fv = await srv.store.get('chatform:' + id);
    assert.equal(fv['the next step'], 'Yes! Connect to live agent');
    assert.equal(fv._done, 2);
    await runnerRequest({ p: 'chatsync', id, k, st: 'ready', out: '["Agent Lee: Hi, how can I help?"]' }, { store: srv.store });
    r = await c.silence();
    assert.match(r.text, /The chat says: Agent Lee: Hi, how can I help\?/);
  } finally { await srv.close(); }
});
