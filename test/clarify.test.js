'use strict';
// Unclear callers (owner, Dec 30): corrections, repeats, cut-off sentences,
// vague words, "Gut Shabbos" as a hello, and Yiddish questions. Made-up names.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules } = require('../src/intent');
const C = require('../src/clarify');
const Y = require('../src/yiddish-ask');

test('the last thing said counts when the caller corrects himself', () => {
  for (const [said, want] of [
    ['when is mincha in monsey no lakewood', 'when is mincha in lakewood'],
    ['what time is candle lighting in Flatbush, no wait, Boro Park', 'what time is candle lighting in Boro Park'],
    ['call Moshe no I mean Yanky', 'call Yanky'],
    ['order milk no make that bread', 'order bread'],
    ['call my son no my daughter', 'call my daughter'],
    ['wake me up tomorrow at 7:30, I mean 8:15', 'wake me up tomorrow at 8:15'],
    ['Send an email to Avi Testman, no, I mean Sampleberg that I am coming', 'Send an email to Avi Sampleberg that I am coming'],
    ['ven iz mincha in monsey, nayn, ich mayn lakewood', 'ven iz mincha in lakewood'],
  ]) assert.equal(C.tidy(said), want, said);
});
test('words that only look like a correction stay', () => {
  for (const t of ['there is no school today', 'order no name brand paper towels', 'tell my wife no problem', 'is there a minyan in monsey or no',
    'call 845 555 0100', 'What time is my room in Kenosha? I meant the other one', 'order no salt matzos', 'what do i mean', 'when does the new york new york show start', 'find see um near miller road']) assert.equal(C.tidy(t), t);
});
test('a missing detail is asked for, never guessed', () => {
  for (const [said, ask] of [['when is mincha in', 'In which town?'], ['remind me tomorrow at', 'At what time?'], ['directions to', 'To where?'],
    ['call that guy', 'What is the name?'], ['get me the thing', 'Which item?'], ['when is mincha in there', 'Which town?']]) assert.equal((C.missing(said) || {}).ask, ask, said);
  for (const t of ['when is mincha', 'when is mincha in lakewood', 'call home', 'what is that store called', 'find a shul near east in', 'what emails came in']) assert.equal(C.missing(t), null, t);
  assert.equal(C.join('when is mincha in', 'in Lakewood'), 'when is mincha in Lakewood');
  assert.equal(C.join('call ___', 'Avi Testman'), 'call Avi Testman');
  assert.equal(C.join('when is mincha in', 'read my emails please'), 'read my emails please');
});
test('Yiddish letters and every way of saying it reach the English question', () => {
  for (const t of ['ווען איז מנחה היינט אין לעיקוואוד', 'ven iz minche haant in lakewood', 'ven iz mincha haynt in lakewood'])
    assert.equal(Y.english(t), 'When is Mincha today in Lakewood', t);
  assert.deepEqual(rules('ווער פארקויפט מילך אין מאנסי').do, rules('Who sells milk in Monsey').do);
  assert.equal(rules('nem arop a telefon fun di liste').do, 'unlist');
  assert.equal(rules('ven iz mincha in monsey, nayn, ich mayn lakewood').place, 'lakewood');
  // A neighbor town is never swapped for the bigger one next to it.
  for (const town of ['edison', 'skokie', 'cedarhurst', 'clifton', 'midwood']) assert.match(Y.english(`ven iz minche haynt in ${town}`), new RegExp(town, 'i'), town);
  for (const t of ['when is mincha in lakewood', 'order milk', 'call me a cab', 'is there a bus to monsey']) assert.equal(Y.english(t), t);
});
test('"Main Street" is an address, not mail; a shul number is not its minyan times', () => {
  assert.equal(rules('Where is Main Street?').do, 'directions');
  assert.equal(rules('what is the number of the testman shul').do, 'find');
  assert.equal(rules('where is my mail').do, rules('where is my email').do);
});
test('emergencies are still heard first, also in a corrected sentence', () => {
  const E = require('../src/emergency');
  for (const t of ['call hatzolah no wait', 'call my son no call hatzolah', 'help me i mean call an ambulance']) assert.ok(E.detect(t), t);
});

const ENV = { DIALDESK_WEATHER_LAT: '40.0954', DIALDESK_WEATHER_LON: '-74.2221', DIALDESK_WEATHER_PLACE: 'Lakewood', DIALDESK_SPEECH: 'on', DIALDESK_SHOP_SPEECH: 'on' };
async function call(fn) {
  const srv = await startServer(ENV, { now: () => Date.parse('2026-12-17T17:00:00Z') });
  try { const c = new Call(srv); c.classic = false; await c.dial(); await c.press(PIN); await fn(c); } finally { await srv.close(); }
}
test('by phone: "Gut Shabbos" first is a hello; at the end it is a goodbye', () => call(async (c) => {
  let r = await c.sayWords('Gut Shabbos');
  assert.match(r.text, /Gut Shabbos\. How may I help you/); assert.doesNotMatch(r.xml, /<Hangup/);
  r = await c.sayWords('what time is it');
  assert.doesNotMatch(r.xml, /<Hangup/);
  await c.press('*');
  r = await c.sayWords('a dank, gut shabbos');
  assert.match(r.xml, /<Hangup/);
}));
test('by phone: a cut-off question is asked for the town, and the answer finishes it', () => call(async (c) => {
  let r = await c.sayWords('when is mincha in');
  assert.match(r.text, /In which town\?/);
  r = await c.sayWords('Lakewood');
  assert.doesNotMatch(r.text, /In which town|did not understand/i);
  assert.match(r.text, /mincha|minyan|lakewood/i);
}));
