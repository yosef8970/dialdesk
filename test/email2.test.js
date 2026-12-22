'use strict';
// The email menu, December 22: the summary is key 1 and the whole email
// key 2; a list offers to go on from where the caller stopped; and 9 after
// a page of 6 goes on after those 6 instead of starting over.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN, msg } = require('./sim');

const NOW = Date.parse('2026-12-22T15:00:00Z');
const box = Array.from({ length: 14 }, (_, i) => msg('m' + String(100 + i).padStart(7, '0'), { from: `Sender ${i + 1} <s${i + 1}@example.com>`, subject: `Subject number ${i + 1}`, body: `Body ${i + 1}.`, date: Date.parse('2026-12-21T15:00:00Z') - i * 60000 }));

async function call(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  await c.press(PIN);
  return c;
}

test('open email: 1 is the summary, 2 reads it all, 3 is the next one', async () => {
  const srv = await startServer({}, { mailbox: box, now: () => NOW });
  try {
    const c = await call(srv);
    await c.press('1');
    let r = await c.press('1');
    assert.match(r.text, /14 messages/);
    r = await c.press('1');
    assert.match(r.text, /Message 1 of 14\..*For a summary, press 1\. To hear it all, press 2\. For the next message, press 3\./);
    r = await c.press('1');
    assert.match(r.text, /^Summary\./);
    r = await c.press('2');
    assert.match(r.text, /Body 1\./);
    r = await c.press('3');
    assert.match(r.text, /Message 2 of 14/);
    r = await c.press('0');
    assert.match(r.text, /For a summary, press 1\. To hear it all, press 2\. For the next message, press 3\. For the previous one, press 4\. To repeat, press 5\. To reply, press 6\./);
  } finally { await srv.close(); }
});

test('9 after a page of 6 goes on with message 7, not message 1', async () => {
  const srv = await startServer({}, { mailbox: box, now: () => NOW });
  try {
    const c = await call(srv);
    await c.press('1');
    let r = await c.press('1');
    assert.match(r.text, /6\. Sender 6.*For the next ones, one at a time, press 9\./);
    r = await c.press('9');
    assert.match(r.text, /Continuing after those\. Message 7 of 14\. From Sender 7/);
    r = await c.press('3');
    assert.match(r.text, /Message 8 of 14/);
  } finally { await srv.close(); }
});

test('the next call offers to continue where the caller stopped, before reading the list', async () => {
  const srv = await startServer({}, { mailbox: box, now: () => NOW });
  try {
    let c = await call(srv);
    await c.press('1');
    await c.press('1'); // heard 1 to 6
    await c.press('9'); // message 7
    await c.press('3'); // message 8
    c = await call(srv);
    await c.press('1');
    let r = await c.press('1');
    assert.match(r.text, /Last time you stopped at message 8\. To continue from there, press 1\. To start from the newest, press 2\./);
    assert.doesNotMatch(r.text, /Sender 1,/, 'the list is not read first');
    r = await c.press('1');
    assert.match(r.text, /Continuing\. Message 8 of 14\. From Sender 8/);
    c = await call(srv);
    await c.press('1');
    await c.press('1');
    r = await c.press('2');
    assert.match(r.text, /1\. Sender 1,/);
  } finally { await srv.close(); }
});

test('only heard the list: the next call goes on after the last one heard', async () => {
  const srv = await startServer({}, { mailbox: box, now: () => NOW });
  try {
    let c = await call(srv);
    await c.press('1');
    await c.press('1'); // the list read 1 to 6
    c = await call(srv);
    await c.press('1');
    const r = await c.press('1');
    assert.match(r.text, /Last time you stopped at message 7\./);
  } finally { await srv.close(); }
});
