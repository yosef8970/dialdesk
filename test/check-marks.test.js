'use strict';
// Every way the owner's files mark an unsure number hides it (owner's rule:
// a number marked "check" is never given to a caller). Made-up entries only.
const test = require('node:test');
const assert = require('node:assert/strict');
const dir = require('../src/directory');

const storeOf = (parts) => ({ get: async (k) => parts[k] || null });
const found = async (data, who) => (await dir.find(storeOf(dir.build(dir.entriesOf(data))), who)).flatMap((h) => h.phones);
const row = (extra) => [{ name: 'Testman Plumbing', category: 'Plumbers', area: 'Lakewood', phone: '732-555-0111', source: 'Made-up 2026', ...extra }];

test('a mark on the listing hides its number, by name and by kind', async () => {
  assert.deepEqual(await found(row({}), 'testman plumbing'), ['7325550111']);
  assert.deepEqual(await found(row({ checkNumber: false, readFromPicture: true }), 'testman plumbing'), ['7325550111']);
  for (const m of [{ check: true }, { checkNumber: true }, { verify: true }, { checkNumbers: ['0111'] }, { note: 'may be outdated, check' }]) {
    assert.deepEqual(await found(row(m), 'testman plumbing'), [], JSON.stringify(m));
    const k = await dir.findKind(storeOf(dir.build(dir.entriesOf(row(m)))), 'a plumber', 'lakewood');
    assert.equal(k.hits.length, 0, JSON.stringify(m));
  }
});

test('a mark on one number hides only that number', async () => {
  const phones = [{ number: '732-555-0111' }, { number: '732-555-0122', check: true }, { number: '732-555-0133', label: 'fax' }];
  assert.deepEqual(await found(row({ phone: undefined, phones }), 'testman plumbing'), ['7325550111', '7325550133']);
  assert.deepEqual(await found(row({ phone: undefined, phones: ['732-555-0122 (check)'] }), 'testman plumbing'), []);
});

test('a store with "check" in its name is not hidden, and a 2023 list is not called 2026', async () => {
  assert.deepEqual(await found([{ name: 'Testman Check Cashing', area: 'Monsey', phone: '845-555-0144' }], 'testman check cashing'), ['8455550144']);
  const [e] = dir.entriesOf({ about: 'Listings from the 2023 Yiddish pages', listings: [{ name_english: 'Avi Testman', name_yiddish: 'x', name_sure: true, phone: '718-555-0155', more_numbers: [{ what: 'fax', phone: '718-555-0156' }] }] });
  assert.equal(e.s, 'Brooklyn Jewish Business Directory 2023');
  assert.ok(e.f & dir.F.old);
  assert.deepEqual(e.p, ['7185550155', '7185550156']);
});
