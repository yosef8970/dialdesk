'use strict';
// Owner, Dec 24: "the email menu when writing an email and adding something
// to the address book is a total mess, it doesn't understand anything."
// Who it goes to comes first; whole sentences and spelled emails are understood.
const test = require('node:test');
const assert = require('node:assert');
const { startServer, Call, PIN } = require('./sim');

const MAIL = { GMAIL_CLIENT_ID: '', DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/AKfycbTEST12345/exec', DIALDESK_MAIL_SECRET: 'f'.repeat(32), ANTHROPIC_API_KEY: '' };
async function call(srv) { const c = new Call(srv); c.classic = false; c.autoStepUp = false; await c.dial(); await c.press(PIN); return c; }

test('write an email: who first, then the message; "email Jane that ..." fills both', async () => {
  const srv = await startServer(MAIL);
  try {
    const c = await call(srv);
    await c.press('1');
    let r = await c.press('2');
    assert.match(r.text, /^Write an email\. Who is it to\? Say the name, or press: For Jane, press 1\./);
    r = await c.sayWords('Jane', 0.8);
    assert.match(r.text, /^To Jane\. Say your message now/);
    r = await c.sayWords('are we still on for friday at seven', 0.8);
    assert.match(r.text, /^Here is your email to Jane\. Are we still on for friday at seven\. To send it to Jane, press 1\. To add more, press 3\./);
    r = await c.press('3');
    r = await c.sayWords('i will bring dessert', 0.8);
    assert.match(r.text, /still on for friday at seven i will bring dessert/i);
    r = await c.press('1');
    assert.match(r.text, /^Email it to Jane, at j a n e, at e x a m p l e dot com\? To send it, press 1\./);
    assert.equal(srv.calls.sends, undefined, 'nothing is sent before the last 1');
    // All in one sentence.
    r = await c.press('*');
    assert.match(r.text, /^Not sent\. Here is your email to Jane\./);
    r = await c.press('*');
    assert.match(r.text, /Who is it to\?/);
    r = await c.sayWords('email Jane that I will be late tonight', 0.8);
    assert.match(r.text, /^Here is your email to Jane\. I will be late tonight\./);
  } finally { await srv.close(); }
});

test('write an email to someone new: add the email address by spelling it, then say the message', async () => {
  const srv = await startServer(MAIL);
  try {
    const c = await call(srv);
    await c.press('1'); await c.press('2');
    let r = await c.sayWords('Moshe Klein', 0.8);
    assert.match(r.text, /^I do not have an email address for moshe klein\. To add it now, press 1\./i);
    r = await c.press('1');
    assert.match(r.text, /Say the email address, like moshe dot klein at gmail dot com\. You can also spell it/);
    r = await c.sayWords('m o s h e k at yahoo.com', 0.8);
    assert.match(r.text, /^I heard m o s h e k, at yahoo dot com\. To save it, press 1\./);
    r = await c.press('1');
    assert.match(r.text, /Now your email to moshe klein\. Say your message now/i);
    r = await c.sayWords('mazel tov on the new baby', 0.8);
    assert.match(r.text, /^Here is your email to moshe klein\. Mazel tov on the new baby\. To send it to moshe klein, press 1\./i);
    const book = await srv.store.get('book');
    assert.equal(book.find((x) => /moshe/i.test(x.name)).email, 'moshek@yahoo.com');
  } finally { await srv.close(); }
});

test('address book: a whole sentence gives the name and the email; an email on the address step is caught', async () => {
  const srv = await startServer(MAIL);
  try {
    const c = await call(srv);
    await c.press('4'); await c.press('4');
    let r = await c.press('1');
    r = await c.sayWords('my brother Moshe his email is moshe dot klein at yahoo dot com', 0.8);
    assert.match(r.text, /^Moshe, email m o s h e dot k l e i n, at yahoo dot com\. To save it, press 1\./);
    r = await c.press('1');
    assert.match(r.text, /^Saved for Moshe\./);
    // An email said where the mailing address was asked.
    r = await c.press('1');
    r = await c.sayWords('moshe one two at aol', 0.8);
    assert.match(r.text, /^I heard m o s h e 1 2, at aol dot com\./);
    r = await c.press('1');
    assert.equal((await srv.store.get('book')).find((x) => x.name === 'Moshe').email, 'moshe12@aol.com');
    // Not understood twice: how to spell it, and the website.
    r = await c.press('2');
    r = await c.sayWords('i do not know', 0.8);
    assert.match(r.text, /^I did not get the email address\. Say it slowly/);
    r = await c.sayWords('hmm', 0.8);
    assert.match(r.text, /Spell the part before the at, letter by letter.*on your website, in the Address book/);
  } finally { await srv.close(); }
});
