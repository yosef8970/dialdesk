// Tester's night tests, Dec 28: a day said after the place is not part of
// the place, and "plug a minha" is plag hamincha (the zman), not a minyan.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../src/intent');

test('dec28: "in Crown Heights this Friday" keeps only the place', () => {
  assert.deepEqual(rules('plag time in crown heights this friday'), { do: 'zmanim', place: 'crown heights', which: 'plag' });
  assert.equal(rules('zmanim in monsey this friday').place, 'monsey');
  assert.equal(rules('mincha in monsey tomorrow').place, 'monsey');
  assert.equal(rules('shkia in lakewood next shabbos').place, 'lakewood');
});

test('dec28: "plug a minha" is plag hamincha', () => {
  for (const t of ['when is plug a minha in lakewood', 'when is plug ha minha in lakewood']) {
    const r = rules(t);
    assert.equal(r.do, 'zmanim', t);
    assert.equal(r.which, 'plag', t);
  }
});

// The owner's real calls, Dec 27-28.
test('dec28: "are there still being any minyonim in Lakewood today" is a minyan question', () => {
  const r = rules('are there still being any minyonim in lakewood today');
  assert.equal(r.do, 'minyan');
  assert.equal(r.place, 'lakewood');
  assert.equal(rules('any minyans in monsey now').do, 'minyan');
});

test('dec28: "the next minyan in Tzanz Kloyzeburg" goes to that shul, not a place', () => {
  for (const t of ['what time is the next minyan in tzanz kloyzeburg', 'what time is the next minyan in sanz klausenburg', 'when is mincha in sanz klausenburg']) {
    const r = rules(t);
    assert.equal(r.do, 'minyan', t);
    assert.equal(r.shul, 'klausenburg', t);
  }
});

test('dec28: "what is X\'s phone number" keeps only the name', () => {
  assert.deepEqual(rules("what is moshe klein's phone number"), { do: 'find', name: 'moshe klein', who: 1 });
  assert.equal(rules("what is shoprite's phone number").name, 'shoprite');
  assert.equal(rules('what is the phone number for cvs').name, 'cvs');
});

// Mishearings like those in the turn log (made-up sentences; real call words stay private).
test('mishearings: minyan words, towns and shul names go to the right place', () => {
  const { rules } = require('../src/intent');
  const clean = (s) => s.toLowerCase().replace(/[?.,]/g, '').replace(/'/g, ' ').replace(/\s+/g, ' ').trim();
  const cases = [
    ['What time is my room in Jackson today', (r) => r.do === 'minyan' && r.prayer === 'm'],
    ['what time is the next minion in the Westgate neighborhood in Lakewood New Jersey', (r) => r.do === 'minyan' && r.place === 'westgate, lakewood new jersey'],
    ['Is there a list of Minorama Lakewood', (r) => r.do === 'minyan' && r.place === 'lakewood'],
    ['Are there any Mignonan liquid still tonight?', (r) => r.do === 'minyan' && r.place === 'lakewood'],
    ["What's the Dovid Testman's phone number?", (r) => r.do === 'find' && r.name === 'dovid testman' && r.who],
    ['When is the next minyan if St. Clisbury?', (r) => r.do === 'minyan' && r.shul === 'klausenburg'],
    ['mincha in still river', (r) => r.place === 'still river'],
  ];
  for (const [said, ok] of cases) { const r = rules(clean(said)); assert.ok(ok(r), `${said} => ${JSON.stringify(r)}`); }
});

test('turn log: a question to Ask anything is logged; a dictated message is not', async () => {
  const T = require('../src/turnlog');
  const st = require('../src/shop/store').createMemoryStore();
  await T.record(st, { screen: 'asksay', heard: 'what time is the next minyan', conf: 0.9, did: 'ask' });
  await T.record(st, { screen: 'reply', heard: 'my private message', conf: 0.9, did: 'reply' });
  const items = await T.list(st, 1);
  assert.deepEqual(items.map((i) => i.s), ['asksay']);
});

test('dec28: lead phrases, store numbers with digits, "anything from X"', () => {
  assert.notEqual(rules('can you tell me what time does shoprite close tonight').do, 'ask');
  assert.notEqual(rules('do you know what time does cvs close tonight').do, 'ask');
  assert.equal(rules("what's aisle 9's number").name, 'aisle 9');
  assert.deepEqual(rules('anything from rivky today'), { do: 'mailfrom', name: 'rivky' });
  assert.equal(rules('any emails from chaim this morning').name, 'chaim');
});

// Yiddish in every accent, as the owner asked (Dec 28): Litvish, Chassidish, and as the phone hears it.
test('dec28: Yiddish weather, time, parsha, call and email in Litvish and Chassidish', () => {
  const { stripFillers } = require('../src/heard');
  const r = (s) => rules(stripFillers(s));
  for (const t of ['vos iz der veter', 'vus iz di veter', 'voss is dare vetter', 'voss is dare better', 'vus is de vetter haynt']) assert.equal(r(t).do, 'weather', t);
  assert.equal(r('vos iz der veter morgn').day, 'tomorrow');
  for (const t of ['vi shpet iz es', 'vee shpeet is es']) assert.equal(r(t).do, 'clock', t);
  assert.equal(r('vus iz di parshe').parsha, 1);
  assert.equal(r('ven iz lecht bentchen').do, 'zmanim');
  assert.deepEqual(r('rif un shoprite'), { do: 'call', name: 'shoprite' });
  assert.equal(r('vu iz mein pekl').do, 'packages');
});

test('dec28: towns named like a chassidus are not shuls (Kiryas Tosh, Bnei Brak)', () => {
  assert.notEqual(rules('traffic kiryas tosh').do, 'minyan');
  assert.notEqual(rules('when does the bus leave to kiryas tosh').do, 'minyan');
  assert.notEqual(rules('where do i get butter in bnei brak').do, 'minyan');
  assert.equal(rules('mincha in bnei brak').place, 'bnei brak');
  assert.equal(rules('mincha at tosh').shul, 'tosh');
  assert.equal(rules('klausenburg').shul, 'klausenburg');
});

test('sound-alikes of Klausenburg are Klausenburg; a question mark ends the place (made-up look-alikes)', () => {
  assert.equal(rules('when is the next minyan in claysenburg').shul, 'klausenburg');
  assert.equal(rules('next minyan in claisenberg please').shul, 'klausenburg');
  assert.equal(rules('What time is my room in Kenosha? I meant the other one').place, 'kenosha');
});
