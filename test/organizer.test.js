'use strict';
// The calendar, to-do list, notes and saved numbers by phone
// (src/organizer.js): the same saved things as My phone on the website.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { createMemoryStore } = require('../src/shop/store');
const { understand, eventOf } = require('../src/organizer');
const { act } = require('../src/shop/myphone');

const NOW = Date.parse('2027-01-03T15:00:00Z'); // a Sunday
const TODAY = '2027-01-03';
async function phone(fn, store = createMemoryStore()) {
  const srv = await startServer({}, { now: () => NOW, store });
  try {
    const c = new Call(srv); c.classic = false; c.autoStepUp = false;
    await c.dial(); await c.press(PIN);
    await fn(c, store, srv);
  } finally { await srv.close(); }
}
const web = (store, a, p) => act(a, p, { store, now: () => NOW });

test('a day and a time said in words', () => {
  const e = (t) => { const x = eventOf(t, TODAY); return `${x.t}|${x.d}|${x.h}`; };
  assert.equal(e('dentist Tuesday at 3'), 'Dentist|2027-01-05|15:00');
  assert.equal(e('Dentist, on Tuesday at 3:30 p.m.'), 'Dentist|2027-01-05|15:30');
  assert.equal(e('meeting with Dr. Klein tomorrow at nine thirty'), 'Meeting with Dr Klein|2027-01-04|09:30');
  assert.equal(e('chasuna on January 21st at 6:30 in the evening'), 'Chasuna|2027-01-21|18:30');
  assert.equal(e('January fifth parent teacher meeting at 8 pm'), 'Parent teacher meeting|2027-01-05|20:00');
  assert.equal(e('Shabbos guests Friday'), 'Shabbos guests|2027-01-08|');
  assert.equal(e('pick up 3 boxes today'), 'Pick up 3 boxes|2027-01-03|');
  assert.equal(e('lunch at noon on Thursday'), 'Lunch|2027-01-07|12:00');
  assert.equal(e('dentist December 5'), 'Dentist|2027-12-05|');
  assert.equal(e('haircut'), 'Haircut||');
});

test('only its own requests are taken; the rest go on as before', () => {
  const k = (t) => { const x = understand(t, TODAY); return x ? x.k : null; };
  for (const t of ['What do I have tomorrow?', "What's on my calendar", 'my schedule for Tuesday', 'do I have anything on January 5th', 'when is my dentist appointment', 'add dentist to my calendar Tuesday at 3']) assert.equal(k(t), 'c', t);
  for (const t of ['my to-do list', "what's on my to do list", 'add call the school to my to do list']) assert.equal(k(t), 't', t);
  for (const t of ['take a note', 'read my notes', 'my note about the gate']) assert.equal(k(t), 'n', t);
  assert.equal(k("what is Avi's number"), 'w');
  for (const t of ["what's on my list", 'add milk to my list', 'things to do in Lakewood', 'weather tomorrow', 'when is Mincha tomorrow', 'make an appointment with Dr Klein', 'what time is shkia on Tuesday', 'read my email', 'what do I have in my account', 'track my package', 'bank balance']) assert.equal(k(t), null, t);
});

test('saved on the website, heard on the phone', () => phone(async (c, store) => {
  await web(store, 'phevent', { d: '2027-01-04', h: '14:30', t: 'Dentist' });
  await web(store, 'phevent', { d: '2027-01-02', t: 'Over already' });
  await web(store, 'phtodo', { t: 'Call the school' });
  await web(store, 'phnote', { text: 'Gate code\nis 55 blue' });
  await web(store, 'phperson', { n: 'Avi Cohen', ph: '732-555-0142' });
  let r = await c.press('5');
  assert.match(r.text, /For your calendar, press 3\. For your to-do list, press 4\. For your notes, press 5\./);
  r = await c.press('3');
  assert.match(r.text, /^Your calendar\. Nothing today\. Tomorrow: Dentist at 2:30 P M\./);
  assert.doesNotMatch(r.text, /Over already/);
  r = await c.press('*');
  assert.match(r.text, /^Today is/);
  r = await c.press('4');
  assert.match(r.text, /1 thing to do\. Call the school\./);
  r = await c.press('1'); r = await c.press('1');
  assert.match(r.text, /Call the school: done\..*Nothing to do/);
  assert.equal((await store.get('ph-todo'))[0].done, true, 'the website sees it done');
  await c.press('*'); await c.press('5'); await c.press('1');
  r = await c.press('1');
  assert.match(r.text, /^Gate code\. is 55 blue\. To hear it again/);
  r = await c.sayWords('main menu');
  r = await c.sayWords("What is Avi's number?");
  assert.match(r.text, /Avi Cohen: 7 3 2, 5 5 5, 0 1 4 2\./);
  assert.doesNotMatch(r.xml, /<Dial/);
  await c.sayWords('main menu');
  r = await c.sayWords('What do I have tomorrow?');
  assert.match(r.text, /Tomorrow: Dentist at 2:30 P M\./);
  await c.sayWords('main menu');
  r = await c.sayWords("what's on my calendar this week");
  assert.match(r.text, /^Your calendar\. .*Dentist/);
}));

test('added on the phone only after 1, then on the website', () => phone(async (c, store, srv) => {
  let r = await c.sayWords('add dentist to my calendar Tuesday at 3');
  assert.match(r.text, /Dentist, Tuesday, January 5, at 3 P M\. To save it, press 1/);
  assert.equal(await store.get('ph-cal'), null);
  r = await c.press('*');
  assert.match(r.text, /^Nothing was saved\./);
  assert.equal(await store.get('ph-cal'), null);
  r = await c.press('2'); r = await c.sayWords('haircut');
  assert.match(r.text, /^Haircut\. Which day\?/);
  r = await c.sayWords('Wednesday at 11');
  assert.match(r.text, /Haircut, Wednesday, January 6, at 11 A M/);
  r = await c.press('1');
  assert.match(r.text, /^Saved\. Your calendar\./);
  assert.deepEqual((await store.get('ph-cal')).map((x) => [x.d, x.h, x.t]), [['2027-01-06', '11:00', 'Haircut']]);
  r = await c.press('3'); r = await c.press('1');
  assert.match(r.text, /^Remove Haircut at 11 A M/);
  r = await c.press('1');
  assert.deepEqual(await store.get('ph-cal'), []);
  await c.sayWords('main menu');
  await c.sayWords('take a note');
  r = await c.sayWords('the zebra key is under the blue pot');
  assert.match(r.text, /I heard: the zebra key/);
  // The address holds the call's details in base64: read them, then look.
  const inUrl = Buffer.from(new URL(c.next).searchParams.get('t').split('.')[0], 'base64url').toString();
  assert.match(inUrl, /"s":"obk"/);
  assert.doesNotMatch(inUrl, /zebra/, 'never in a web address');
  await c.press('1');
  assert.match((await store.get('ph-notes'))[0].t, /zebra/);
  assert.doesNotMatch(JSON.stringify(await store.all('')), /"heard":"[^"]*zebra/, 'not in the record of what was said');
}));

test('two owners never hear each other, and nothing is heard without the PIN', async () => {
  const a = createMemoryStore(), b = createMemoryStore();
  await web(a, 'phtodo', { t: 'Secret errand' });
  await phone(async (c) => { const r = await c.sayWords('my to-do list'); assert.match(r.text, /Nothing to do/); assert.doesNotMatch(r.text, /errand/); }, b);
  const srv = await startServer({}, { now: () => NOW, store: a });
  try { const c = new Call(srv); c.classic = false; c.allowKeysOnlySpeech = true; await c.dial(); const r = await c.sayWords('my to-do list'); assert.doesNotMatch(r.text, /errand/); } finally { await srv.close(); }
});

test('a damaged saved note is left out, never read as a word', async () => {
  const store = createMemoryStore();
  await store.set('ph-notes', [null, { id: 'a' }, 7]);
  await phone(async (c) => { await c.press('5'); await c.press('5'); const r = await c.press('1'); assert.match(r.text, /You have no notes/); assert.doesNotMatch(r.text, /undefined/); }, store);
});

test('a near day is read back with its weekday', () => phone(async (c) => {
  const r = await c.sayWords('add dentist to my calendar Monday at 3');
  assert.match(r.text, /^Dentist, Monday, tomorrow, at 3 P M\. To save it, press 1/);
}));

test("a saved number is read first; an unsaved name goes on as before", () => phone(async (c, store) => {
  await web(store, 'phperson', { n: 'Avi', ph: '845-555-0177' });
  let r = await c.sayWords("what is Avi's number");
  assert.match(r.text, /^Avi: 8 4 5, 5 5 5, 0 1 7 7\./);
  await c.sayWords('main menu');
  r = await c.sayWords("what is Moshe's number");
  assert.doesNotMatch(r.text, /0 1 7 7/);
}));
