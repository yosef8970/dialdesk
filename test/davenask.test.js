'use strict';
// A davening question read as a whole (owner, Jan 1).
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../src/intent');
const D = require('../src/davenask');
test('a davening question is understood whole', () => {
  for (const [q, p, place] of [['i am looking for a minyan', 'n', 'home'], ['i want a minyan shachris', 's', 'home'], ['find me a shul', 'n', 'home'], ['get me a minyan nearby', 'n', 'home'], ['i need a minyan for mayriv near flatbush tonight', 'a', 'flatbush'], ['when is the next mayriv in kew gardens hills', 'a', 'kew gardens hills'],
    ['find every shul in passaic', 'n', 'passaic'], ['boro park mincha', 'm', 'boro park'], ['um i have to catch min cha please', 'm', 'home'], ['tonight find me a minyan for shacharit around clifton', 's', 'clifton']]) { const r = I.rules(q); assert.deepEqual([r.do, r.prayer, r.place, r.shul], ['minyan', p, place, undefined], q); }
});
test('a time said with it', () => {
  for (const [q, say] of [['maariv after nine', 'after 9 P M'], ['a minyan for my son shacharis at 8', 'around 8 A M'], ['mincha before three', 'before 3 P M'], ['mincha at 1:45 in boro park', 'around 1:45 P M'], ['maariv after one in the morning', 'after 1 A M'], ['is there a minyan after eight pm', 'after 8 P M']]) assert.equal((I.rules(q).at || {}).say, say, q);
  assert.equal(I.rules('mincha near 08701').at, undefined);
});
test('other things with a davening word are left alone', () => {
  for (const q of ['what is mincha', 'how do i daven', 'call the shul', 'is the shul open', 'bobov shul', 'young israel of flatbush', 'i want to buy a siddur', 'mincha and maariv', 'remind me about mincha', 'what time is shkia']) assert.equal(D.read(q), null, q);
});
test('made-up sentences: none goes anywhere but to the minyanim', () => {
  const { c } = require('../scripts/minyan-million').run(91, 12000);
  for (const k in c) { for (const bad of ['wrong', 'place', 'prayer', 'assistant', 'asked', 'time']) assert.equal(c[k][bad] || 0, 0, `${k} ${bad}`); }
});
test('whole calls: a minyan is found, nothing "expired", no source named', async () => {
  const r = await require('../scripts/minyan-million').calls(12, 5); assert.deepEqual(r.bad, []);
});
