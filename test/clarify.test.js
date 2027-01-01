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
test('a short question after an answer keeps what was asked before', () => {
  const last = { do: 'minyan', place: 'lakewood', prayer: 'm' };
  assert.equal(C.follow('until what time', last), 'the latest mincha in lakewood');
  assert.equal(C.follow('what about Monsey?', last), 'when is mincha in monsey');
  assert.equal(C.follow('and maariv', last), 'when is maariv in lakewood');
  assert.equal(C.follow('and tomorrow', last), 'when is mincha in lakewood tomorrow');
  for (const t of ['what about my package', 'and read my email', 'how about calling Avi']) assert.equal(C.follow(t, last), '', t);
  assert.equal(C.follow('until what time', null), '');
});
test('one name for two towns is asked; a state said is enough', () => {
  assert.match(C.twin('when is mincha in monroe').ask, /New York.*New Jersey/);
  for (const t of ['when is mincha in monroe new york', 'when is mincha in lakewood', 'call manchester bakery']) assert.equal(C.twin(t), null, t);
  assert.equal(C.twinSaid('the New Jersey one'), 'new jersey');
  assert.equal(require('../src/zips').findTown('monroe new jersey').name, 'Monroe Township, New Jersey');
});
test('"that\'s wrong" marks the last question, and the top list counts the same words together', async () => {
  const T = require('../src/turnlog'); const mem = new Map();
  const store = { get: async (k) => mem.get(k) || null, set: async (k, v) => { mem.set(k, v); } };
  const at = Date.parse('2026-12-17T17:00:00Z');
  await T.record(store, { at, screen: 'main', heard: 'who sells testware', did: 'shop' });
  assert.equal(await T.flagLast(store, at + 1000), true);
  assert.equal(await T.flagLast(store, at + 2000), false);
  for (let i = 1; i < 4; i++) await T.record(store, { at: at + i * 5000, screen: 'main', heard: 'Sample words', did: 'not understood' });
  const top = T.top(await T.list(store, 2, at + 60000));
  assert.deepEqual(top.map((x) => [x.h, x.n, x.wrong]), [['Sample words', 3, 0], ['who sells testware', 1, 1]]);
  for (const t of ["that's wrong", 'That is not what I asked', 'wrong answer']) assert.ok(C.wrong(t), t);
  for (const t of ['wrong number', 'what is wrong with my order', 'that is right']) assert.ok(!C.wrong(t), t);
});
test('by phone: "and maariv" keeps the town; "that\'s wrong" asks again', () => call(async (c) => {
  await c.sayWords('when is shkia in lakewood');
  let r = await c.sayWords('what about monsey');
  assert.match(r.text, /Monsey/);
  r = await c.sayWords("that's wrong");
  assert.match(r.text, /Sorry about that\. I saved it/);
}));
