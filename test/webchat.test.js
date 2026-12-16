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
  assert.deepStrictEqual(JSON.parse(job.body), { url: 'https://acme.com/chat', co: 'Acme' });
  await store.set('chatin:abcdef123456', ['hello']);
  const r = JSON.parse((await runnerRequest({ p: 'chatsync', id: 'abcdef123456', k: 'right', st: 'ready', out: '["Hi <b>there</b>"]' }, { store })).body);
  assert.deepStrictEqual(r.in, ['hello']);
  assert.deepStrictEqual((await store.get('chatout:abcdef123456')).out, ['Hi  b there /b ']);
});

test('not set up: tells you where to turn it on', async () => {
  const srv = await startServer();
  try {
    const c = new Call(srv);
    await c.dial(); await c.press(PIN); await c.press('8');
    const r = await c.press('3');
    assert.match(r.text, /Website chat is not set up yet/);
  } finally { await srv.close(); }
});

test('by phone: find the chat, start it, form, hear the agent, answer, end', async () => {
  const srv = await startServer(ENV);
  try {
    const c = new Call(srv);
    await c.dial(); await c.press(PIN);
    let r = await c.press('8');
    assert.match(r.text, /To chat with a company on its website, with a live agent, press 3\./);
    r = await c.press('3');
    assert.match(r.text, /Say the company you want to chat with/);
    r = await c.sayWords('Acme');
    assert.match(r.text, /I found a chat page on acme dot com\. To start the chat, press 1\./);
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
    // Quiet waiting never hangs up.
    for (let i = 0; i < 5; i++) { r = await c.silence(); assert.ok(!r.hangup); }
    r = await c.press('5');
    assert.match(r.text, /The chat said: Agent Dana: How can I help\?/);
    r = await c.press('9');
    assert.match(r.text, /The chat is ended\. Ask anything\./);
    assert.strictEqual(await srv.store.get('chatend:' + id), 1);
  } finally { await srv.close(); }
});

test('by phone: a page with no chat box is explained', async () => {
  const srv = await startServer(ENV);
  try {
    const c = new Call(srv);
    await c.dial(); await c.press(PIN); await c.press('8'); await c.press('3');
    await c.sayWords('Acme');
    await c.press('1');
    const { id, k } = srv.calls.github[0].body.inputs;
    await runnerRequest({ p: 'chatsync', id, k, st: 'failed', why: 'robot' }, { store: srv.store });
    const r = await c.silence();
    assert.match(r.text, /That website wants to check that I am not a robot, so I cannot use it\. Ask anything\./);
  } finally { await srv.close(); }
});
