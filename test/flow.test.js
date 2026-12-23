'use strict';
// How the line flows: star goes back one step, spoken requests answer
// right away, and the main menu groups things that belong together.
// All with fakes: no network, no cost.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Call, PIN } = require('./sim');
const { rules } = require('../src/intent');

const HOME = { DIALDESK_WEATHER_LAT: '40.0821', DIALDESK_WEATHER_LON: '-74.2097', DIALDESK_WEATHER_PLACE: 'Lakewood', GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
async function withServer(fn, env = HOME, opts = { now: () => Date.parse('2026-12-17T19:00:00Z') }) {
  const srv = await startServer(env, opts);
  try { await fn(srv); } finally { await srv.close(); }
}
async function login(srv) {
  const c = new Call(srv);
  c.classic = false;
  await c.dial();
  await c.press(PIN);
  return c;
}

test('main menu: 2 has trips, 3 is shopping itself, 7 is money', () => withServer(async (srv) => {
  const c = await login(srv);
  let r = await c.press('2');
  assert.match(r.text, /For places nearby, and trips and outings, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /^Places nearby\./);
  assert.match(r.text, /For trips, outings and things to do, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /^Trips, outings and vacations\./);
  r = await c.press('*');
  assert.match(r.text, /^Places nearby\./, 'star goes back to Places nearby, where the caller was');
  r = await c.press('*');
  assert.match(r.text, /^Getting around\./);
  r = await c.press('*');
  assert.match(r.text, /^Main menu\./);
  r = await c.press('3');
  assert.match(r.text, /^Shopping\. Say what you need/);
  r = await c.press('*');
  r = await c.press('7');
  assert.match(r.text, /^Money\. For your balances, press 1\. For spending and recent activity, press 2\. For bills and budget, press 3\. To pay someone through your bank's own phone line, press 4\. For help from an agent, like Shopasgo, press 5\./);
}));

test('star goes back one step: to the screen the caller was on, not the top of the section', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('4');                         // Calls and contacts
  let r = await c.press('4');                 // address book
  assert.match(r.text, /^Address book\./);
  r = await c.press('*');
  assert.match(r.text, /^Calls and contacts\./);
  await c.press('5');                         // Today
  r = await c.press('*');
  assert.match(r.text, /^Main menu\./);
  // Deeper: Today, markets, then star twice.
  await c.press('5');
  r = await c.press('2');
  assert.match(r.text, /S and P 500/);
  r = await c.press('*');
  assert.match(r.text, /^Today is /);
  r = await c.press('*');
  assert.match(r.text, /^Main menu\./);
}));

test('star on a "press 1 to confirm" screen still cancels', () => withServer(async (srv) => {
  const c = await login(srv);
  await c.press('4'); await c.press('4'); await c.press('1');
  await c.sayWords('Dovid');
  await c.press('2');
  let r = await c.sayWords('dovid at example dot com');
  assert.match(r.text, /To save it, press 1\. To say it again, press 2\. To cancel, press star\./);
  r = await c.press('*');
  assert.doesNotMatch(r.text, /Saved for Dovid/);
}));

test('spoken requests answer right away: the weather for the day asked, one zman, the date', () => withServer(async (srv) => {
  let c = await login(srv);
  let r = await c.sayWords('what is the weather tomorrow');
  assert.match(r.text, /^Weather for Lakewood\. Tuesday: /, 'the first daytime forecast after today');
  assert.doesNotMatch(r.text, /^Weather\. Weather/, 'the name is said once');
  assert.doesNotMatch(r.text, /script|\.\./, 'no tags or double periods are read');
  r = await c.press('*');
  assert.match(r.text, /^Main menu\./, 'star goes back to where it was said');
  c = await login(srv);
  r = await c.sayWords('when is shkia');
  assert.match(r.text, /^Shkia, sunset, today in Lakewood is at \d{1,2}:\d\d P M\. For all of today's zmanim, press 1\./);
  r = await c.press('5');
  assert.match(r.text, /^Zmanim for Lakewood/);
  c = await login(srv);
  r = await c.sayWords('what day is it');
  assert.match(r.text, /^Today is Thursday, December 17/);
}));

test('spoken requests answer right away: new mail, the shopping list, trips, a company', () => withServer(async (srv) => {
  await srv.store.set('list', { items: [{ id: 'a', name: 'milk', qty: 2 }, { id: 'b', name: 'paper towels', qty: 1 }], avoid: [] });
  let c = await login(srv);
  let r = await c.sayWords('do I have any new mail');
  assert.match(r.text, /New emails\. 4 messages\. Press a number anytime to open one\. 1\. Jane Doe/);
  c = await login(srv);
  r = await c.sayWords('what is on my list');
  assert.match(r.text, /milk/);
  assert.match(r.text, /paper towels/);
  c = await login(srv);
  r = await c.sayWords('trips');
  assert.match(r.text, /^Family activities and outings near Lakewood\./);
  c = await login(srv);
  r = await c.sayWords('call a company');
  assert.match(r.text, /^I'm transferring you to Calls\. Call someone\. Say the name/);
}));

test('word rules: the day, the zman, the list and new mail are kept', () => {
  assert.deepEqual(rules('will it rain on shabbos'), { do: 'weather', day: 'shabbos' });
  assert.deepEqual(rules('the weather tonight'), { do: 'weather', day: 'tonight' });
  assert.equal(rules('when is candle lighting').which, 'shabbos');
  assert.equal(rules('when is nightfall').which, 'tzeis');
  assert.equal(rules('when does shabbos end').which, 'shabbos', 'this week\'s Shabbos times, not today\'s zmanim');
  assert.equal(rules('zmanim').which, undefined);
  assert.equal(rules('read my shopping list').do, 'list');
  assert.equal(rules('do I have new emails').read, 1);
  assert.equal(rules('trips').do, 'outings');
});

test('shopping by voice: add, remove with undo, read the list, "that\'s all"', () => withServer(async (srv) => {
  await srv.store.set('list', { items: [{ id: 'a', name: 'gallons of milk', qty: 2 }, { id: 'b', name: 'paper towels', qty: 1 }, { id: 'c', name: 'eggs', qty: 1 }], avoid: [] });
  let c = await login(srv);
  // Shopping, 2 my list (its count and keys), 2 add an item.
  const addScreen = async () => { c = await login(srv); await c.press('3'); await c.press('2'); return c.press('2'); };
  let r = await c.press('3');
  r = await c.press('2');
  assert.match(r.text, /^My list, 3 items\./);
  assert.match(r.text, /To add an item, press 2\./);
  r = await c.press('2');
  assert.match(r.text, /To take one off, say remove, and the item\./);
  r = await c.sayWords('remove the milk');
  assert.match(r.text, /^Removed gallons of milk\. To put it back, press 1\./);
  r = await c.press('1');
  assert.match(r.text, /^Put back\./);
  assert.equal((await srv.store.get('list')).items.length, 3);
  await addScreen();
  r = await c.sayWords('read my list');
  assert.match(r.text, /^Your list, 3 items\. 1, 2 gallons of milk\./);
  await addScreen();
  r = await c.sayWords('remove bananas');
  assert.match(r.text, /^I did not find bananas on your list\./);
  await addScreen();
  r = await c.sayWords('that is all');
  assert.match(r.text, /^Done\. Shopping\./);
  // From anywhere: "take the eggs off my list".
  c = await login(srv);
  r = await c.sayWords('take the eggs off my list');
  // From the welcome it is asked first (owner, Part C).
  assert.match(r.text, /^I'm transferring you to Shopping\. Remove eggs from your list\? Press 1\./);
  assert.equal((await srv.store.get('list')).items.length, 3, 'nothing removed before 1');
  r = await c.press('1');
  assert.match(r.text, /^Removed eggs\./);
  assert.deepEqual((await srv.store.get('list')).items.map((i) => i.name), ['gallons of milk', 'paper towels']);
}));

test('list words: commands and finding an item by its spoken name', () => {
  const { listCommand, findItem } = require('../src/shop/phone');
  assert.deepEqual(listCommand('remove the milk'), { do: 'remove', item: 'milk' });
  assert.deepEqual(listCommand('take eggs off my list'), { do: 'remove', item: 'eggs' });
  assert.equal(listCommand("what's on my list").do, 'read');
  assert.equal(listCommand("that's it").do, 'done');
  assert.equal(listCommand('two gallons of milk').do, '');
  const items = [{ name: 'gallons of milk' }, { name: 'paper towels' }, { name: 'AA batteries', brand: 'Duracell' }];
  assert.equal(findItem(items, 'milk'), 0);
  assert.equal(findItem(items, 'the paper towel'), 1);
  assert.equal(findItem(items, 'duracell batteries'), 2);
  assert.equal(findItem(items, 'bananas'), -1);
  assert.equal(rules('remove milk from my list').do, 'unlist');
});

test('reported on the phone: shkiah heard as "sky a", tomorrow kept through the ZIP, one item priced, stores near home', async () => {
  assert.equal(rules('when is sky a').do, 'zmanim');
  assert.equal(rules('when is sky a').which, 'shkia');
  assert.equal(rules('when is shkiah').which, 'shkia');
  assert.equal(rules("i'm shopping for paper towels").item, 'paper towels');
  assert.equal(rules('what is the best price for paper towels').do, 'bestprice');
  assert.equal(rules('what is the best price for paper towels').item, 'paper towels');
  await withServer(async (srv) => {
    let c = await login(srv);
    let r = await c.sayWords('when is sky a');
    assert.match(r.text, /^Shkia, sunset, today in Lakewood/);
    c = await login(srv);
    r = await c.sayWords('i am shopping for paper towels');
    assert.match(r.text, /^I'm transferring you to Shopping\. Add paper towels to your list\? Press 1\./);
    r = await c.press('1');
    assert.match(r.text, /^Added paper towels\./);
    c = await login(srv);
    r = await c.sayWords('what is the best price for paper towels');
    assert.match(r.text, /paper towels/i);
    assert.doesNotMatch(r.text, /^Shopping\./, 'it answers for that item, not the whole shopping menu');
    c = await login(srv);
    r = await c.press('3');
    r = await c.press('4');
    r = await c.press('1');
    assert.match(r.text, /^Stores near home\. Which store\?/, 'with a home, the store key lists kinds of stores, not a map question');
  });
  const NOHOME = { GOOGLE_MAPS_KEY: 'fake-maps-key', DIALDESK_NO_OSM: '1' };
  await withServer(async (srv) => {
    let c = await login(srv);
    let r = await c.sayWords('what is the weather tomorrow');
    assert.match(r.text, /^The weather tomorrow\. Enter a 5 digit ZIP code\./);
    r = await c.press('08701');
    assert.match(r.text, /^Weather for .*\. Tuesday: /, 'still tomorrow after the ZIP');
    c = await login(srv);
    r = await c.sayWords('when is shkia');
    assert.match(r.text, /ZIP code/);
    r = await c.press('08701');
    assert.match(r.text, /^Shkia, sunset, today in /);
    c = await login(srv);
    r = await c.press('3');
    r = await c.press('4');
    r = await c.press('1');
    assert.match(r.text, /^Stores near you\. Type your 5 digit ZIP code, then pound\./);
    r = await c.press('08701');
    assert.match(r.text, /^Which store\?/);
  }, NOHOME);
});

test('Shabbos times: candle lighting Friday and when Shabbos ends, not today\'s zmanim', async () => {
  for (const said of ['when does Shabbos start', 'candle lighting', 'when is Shabbos over', 'what time is havdalah']) assert.equal(rules(said.toLowerCase()).which, 'shabbos', said);
  // Thursday: this Friday.
  await withServer(async (srv) => {
    let c = await login(srv);
    let r = await c.sayWords('when does Shabbos start');
    assert.match(r.text, /^In Lakewood: Shabbos starts tomorrow, Friday, with candle lighting at 4:\d\d P M, and ends Shabbos night at 5:\d\d P M\. For all of today's zmanim, press 1\./);
    c = await login(srv);
    r = await c.sayWords('candle lighting');
    assert.match(r.text, /candle lighting at 4:\d\d P M/);
  });
  // Monday: the date of Friday.
  await withServer(async (srv) => {
    const r = await (await login(srv)).sayWords('when is Shabbos over');
    assert.match(r.text, /^In Lakewood: Shabbos starts Friday, December 18, with candle lighting/);
  }, HOME, { now: () => Date.parse('2026-12-14T17:00:00Z') });
  // On Shabbos afternoon: it started Friday, ends tonight.
  await withServer(async (srv) => {
    const r = await (await login(srv)).sayWords('when is Shabbos over');
    assert.match(r.text, /^In Lakewood: Shabbos started Friday with candle lighting at 4:\d\d P M, and ends Shabbos night at 5:\d\d P M\./);
  }, HOME, { now: () => Date.parse('2026-12-19T18:00:00Z') });
});

test('call a car: one list on 1 with Jewish car services first, saved on 2, Uber on 3; "a Jewish taxi" goes straight to the list', async () => {
  assert.deepEqual(rules('call me a jewish taxi'), { do: 'car', jewish: 1 });
  assert.deepEqual(rules('i need a heimish car service'), { do: 'car', jewish: 1 });
  assert.deepEqual(rules('call a taxi'), { do: 'car' });
  await withServer(async (srv) => {
    let c = await login(srv);
    await c.press('2');
    let r = await c.press('3');
    assert.match(r.text, /^Call a car or taxi\. For taxis and car services near you, press 1\. For your saved car services, press 2\. For Uber, press 3\. To add a car service, press 4\. To go back, press star\.$/);
    r = await c.press('1');
    assert.match(r.text, /Taxis and car services near Lakewood\. Press a number anytime to call one\. 1\. Heimish Car Service/);
    r = await c.press('*');
    assert.match(r.text, /^Call a car or taxi\./, 'star goes back to the car menu');
    c = await login(srv);
    r = await c.sayWords('call me a Jewish taxi');
    assert.match(r.text, /Taxis and car services near Lakewood\. Press a number anytime to call one\. 1\. Heimish Car Service/);
    assert.doesNotMatch(r.text, /Jewish/, 'Jewish ones come first without saying so');
  }, { ...HOME, DIALDESK_CONNECT: 'on' });
});
