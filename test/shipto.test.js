'use strict';
// Tester S10: the delivery address by phone. Made-up addresses; the
// practice store places nothing real. No network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { parse, problem, spoken } = require('../src/shop/shipto');

const ON = { ZINC_API_KEY: 'zn_test_fake', ACCOUNT_SID: 'ACfake', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_CONNECT: 'on' };
const HOME = { first: 'Test', last: 'Caller', line1: '12 Main Street', line2: '', city: 'Lakewood', state: 'NJ', zip: '08701', phone: '7325550100', label: 'home' };
const LIST = { items: [{ id: 'a1', name: 'paper towels', qty: 1, skip: false, store: null }], addresses: [HOME] };

async function withServer(fn, list = LIST) {
  const srv = await startServer(ON, {});
  await srv.store.set('list', list);
  try { await fn(srv); } finally { await srv.close(); }
}
async function toConfirm(srv) {
  const c = new Call(srv); c.autoStepUp = false; await c.dial(); await c.press(PIN);
  await c.press('3'); await c.press('2');
  await c.press('4');
  return { c, r: await c.press('1') };
}

test('a spoken address is read the way a person says it; numbers said as words count', () => {
  const a = parse('twelve Main Street apartment 3B Lakewood New Jersey zero eight seven oh one');
  assert.equal(problem(a), '');
  assert.equal(spoken(a), '12 Main Street, apartment 3B, Lakewood, New Jersey, 0 8 7 0 1');
  assert.equal(problem(parse('12 Main Street Monsey 08701')), 'zipcity', 'a town that does not fit the ZIP is asked about');
  assert.equal(problem(parse('45 Forest Avenue')), 'zip');
  assert.equal(problem(parse('Lakewood New Jersey 08701')), 'street');
});

test('before ordering: where it goes is said; 2 picks another address; a new address is read back and fixed one part at a time', { timeout: 120000 }, () => withServer(async (srv) => {
  let { c, r } = await toConfirm(srv);
  assert.match(r.text, /Place the order: 1 item, total .*It goes to home, 12 Main Street\. For another address, press 2\. To confirm, press 1\./);
  r = await c.press('2');
  assert.match(r.text, /^Where should it go\? For home, 12 Main Street, press 1\. To say a new address, press 8\. Or say a name from your address book/);
  r = await c.press('8');
  assert.match(r.text, /^Say the full address: house number and street, apartment, town, state and ZIP\./);
  assert.match(r.xml, /speechTimeout="3"/, 'three seconds of quiet before it stops listening');
  r = await c.sayWords('45 Forest Avenue apartment 2 Monsey New York 08701', 0.7);
  assert.match(r.text, /^I heard Monsey, but ZIP 0 8 7 0 1 is in Lakewood\. Was the ZIP wrong\? Say just the ZIP code, or type it\./);
  r = await c.press('10952');
  assert.match(r.text, /^Thank you\. I have: 45 Forest Avenue, apartment 2, Monsey, New York, 1 0 9 5 2\. To use it for this order, press 1\./);
  assert.doesNotMatch(r.text, /spell/i);
  r = await c.press('4');
  assert.match(r.text, /^Say just the apartment/);
  r = await c.sayWords('apartment 3B', 0.8);
  assert.match(r.text, /apartment 3B, Monsey/);
  r = await c.press('1');
  assert.match(r.text, /^It will go to 45 Forest Avenue, apartment 3B, Monsey, New York, 1 0 9 5 2\. .*Place the order: 1 item.*It goes to the new address, 45 Forest Avenue\./);
  r = await c.press('1');
  if (/confirmation PIN/.test(r.text)) r = await c.press(PIN);
  assert.match(r.text, /Done\./);
  const sent = srv.calls.zincOrders[0].shipping_address;
  assert.equal(sent.address_line1, '45 Forest Avenue');
  assert.equal(sent.postal_code, '10952');
  assert.equal(sent.first_name, 'Test', 'your name stays on the order');
  assert.equal((await srv.store.get('list')).addresses.length, 1, 'used once, not saved');
}));

test('saving a new address needs the confirmation PIN; a wrong PIN saves nothing', { timeout: 120000 }, () => withServer(async (srv) => {
  let { c } = await toConfirm(srv);
  await c.press('2'); await c.press('8');
  let r = await c.sayWords('1450 East 9th Street Brooklyn New York 11230', 0.6);
  assert.match(r.text, /^I have: 1450 East 9th Street, Brooklyn, New York, 1 1 2 3 0\./);
  r = await c.press('2');
  assert.match(r.text, /^To save it, enter your confirmation PIN\./);
  r = await c.press('000000#');
  assert.match(r.text, /^That PIN is not correct\./);
  r = await c.press(PIN);
  // A short name, said (tester 2e), never "Address 2".
  assert.match(r.text, /^What should I call this address\? For example, office/);
  r = await c.sayWords('office', 0.7);
  assert.match(r.text, /^Saved as Office\. It will go to 1450 East 9th Street/);
  const l = await srv.store.get('list');
  assert.equal(l.addresses.length, 2);
  assert.equal(l.addresses[1].zip, '11230');
  assert.equal(l.addresses[1].label || l.addresses[1].name, 'Office');
}));

test('"send it to Avi": a person in the address book with an address', { timeout: 120000 }, () => withServer(async (srv) => {
  await srv.store.set('book', [{ name: 'Avi', line1: '7 Oak Lane', city: 'Lakewood', state: 'NJ', zip: '08701' }]);
  let { c } = await toConfirm(srv);
  let r = await c.press('2');
  assert.match(r.text, /For Avi, 7 Oak Lane, press 2\./);
  r = await c.sayWords('send it to Avi', 0.55);
  assert.match(r.text, /^It will go to Avi, 7 Oak Lane, Lakewood, New Jersey, 0 8 7 0 1\./);
  r = await c.press('1');
  if (/confirmation PIN/.test(r.text)) r = await c.press(PIN);
  assert.equal(srv.calls.zincOrders[0].shipping_address.address_line1, '7 Oak Lane');
  assert.equal(srv.calls.zincOrders[0].shipping_address.first_name, 'Avi');
}));
