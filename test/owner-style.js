'use strict';
// Owner-style sentences, made from templates (owner, Dec 28: "do thousands and
// thousands of tests, every single type of weird interesting question").
// Each case: [sentence, check(result) -> true when right, group].
const PRAY = [['mincha', 'm'], ['maariv', 'a'], ['shacharis', 's'], ['minyan', 'n'], ['minyonim', 'n'], ['minyans', 'n'], ['minyanim', 'n'], ['mincha minyan', 'm'], ['maariv minyan', 'a']];
const TOWNS = ['lakewood', 'monsey', 'jackson', 'toms river', 'passaic', 'teaneck', 'boro park', 'williamsburg', 'flatbush', 'crown heights', 'spring valley', 'new square', 'kiryas joel', 'monroe', 'baltimore', 'detroit', 'silver spring', 'far rockaway', 'five towns', 'staten island'];
const MINYAN_T = [
  'what time is {p} in {t}', 'when is the next {p} in {t}', 'is there still a {p} in {t} today', 'are there still being any {p} in {t} today',
  '{p} in {t} tonight', 'where can i daven {p} in {t}', 'any {p} left in {t}', 'can you tell me when is {p} in {t}', 'i need a {p} in {t}',
  'next {p} in {t}', 'what time is the next {p} in {t} today', 'do you know what time {p} is in {t}', 'find me a {p} in {t}', 'is there a late {p} in {t}',
  'um what time is {p} in {t}', 'when is {p} in {t} tomorrow', 'where is there a {p} in {t} right now',
];
const ZMAN = [['shkia', /shkia|sunset/], ['sunset', /shkia|sunset/], ['candle lighting', /candle/], ['plag', /plag/], ['sof zman krias shema', /shema|shma/], ['chatzos', /chatzos/], ['alos', /alos/], ['neitz', /neitz|sunrise/], ['tzeis', /tzeis/]];
const ZMAN_T = ['what time is {z} in {t}', 'when is {z} in {t} today', '{z} in {t}', 'what time is {z} in {t} this friday', 'when is {z} in {t} tomorrow', 'can you tell me {z} in {t}'];
const ITEMS = ['scotch tape', 'paper towels', 'bubble wrap', 'garbage bags', 'aluminum foil', 'batteries', 'dish soap', 'tissues', 'diapers', 'baby wipes', 'laundry detergent', 'plastic cups', 'paper plates', 'packing tape', 'light bulbs'];
const PURPOSE = ['to tape boxes', 'for packing', 'for the kitchen', 'for shabbos', 'for moving', 'for the office', 'to wrap gifts', 'for a party', 'for pesach'];
const SHOP_T = ['i need {i} {u}', '{i} {u}', 'get me {i} {u}', 'order {i} {u}', 'i want to buy {i} {u}', 'i need {i}', 'order {i}', 'add {i} to my list', 'how much is {i}', 'where can i get {i} cheapest'];
const STORES = ['shoprite', 'cvs', 'walgreens', 'target', 'costco', 'home depot', 'evergreen', 'aisle 9'];
const STORE_T = ['what time does {s} close', 'is {s} open now', 'what time does {s} open tomorrow', 'call {s}', "what is {s}'s phone number", 'what is the phone number for {s}', 'directions to {s}', 'how far is {s}', 'can you tell me what time {s} closes tonight', 'is {s} open on sunday'];
const PERSON_T = ["what is moshe klein's phone number", "what's dovid testman's number", 'what is the phone number of jane cohen', "do you have avi stern's number", "what is mendy goldberg's cell number"];

const ALIAS = { 'kiryas joel': 'kiryas yoel' };
const inIt = (r, town) => [town, ALIAS[town]].filter(Boolean).some((w) => String(r.place || '').includes(w) || String(r.shul || '').includes(w));
// Other features, each with many ways of asking. [templates, expected do(s)]
const LEAD = ['', 'um ', 'can you tell me ', 'please ', 'i want to know ', 'hey ', 'ok '];
const FEATURE = [
  [['what is the weather tomorrow', 'is it going to rain today', 'how cold is it outside', 'what is the weather in monsey', 'will it snow this week', 'weather for shabbos'], ['weather']],
  [['read my email', 'any new emails', 'read my new emails', 'check my email', 'do i have any new mail'], ['email', 'mailq']],
  [['where is my package', 'when is my ups package coming', 'track my packages', 'did my amazon package come'], ['packages', 'mailq', 'orders']],
  [['directions to shoprite in lakewood', 'how do i get to monsey', 'directions to the post office', 'how far is newark airport'], ['directions', 'nearby']],
  [['call a taxi', 'i need a car service', 'get me a cab to the train station', 'i need a ride to the airport'], ['car']],
  [['flights from newark to miami', 'cheapest flight to israel', 'find me a flight to florida next week'], ['flights']],
  [['what is my bank balance', 'how much money do i have in checking', 'how much did i spend at shoprite last month'], ['balance', 'money']],
  [['read my shopping list', 'what is on my list'], ['list']],
  [['what is the parsha this week', 'what is the date today', 'what is the hebrew date'], ['today']],
  [['when is rosh chodesh', 'what day is chanukah', 'when is purim'], ['holiday', 'today']],
  [['what time is it'], ['clock']],
  [['what are the news', 'read me the news'], ['news']],
  [['gemach for a crib', 'where can i borrow a wheelchair', 'is there a gemach for wedding gowns'], ['gemach']],
  [['what time is candle lighting in lakewood this friday', 'when does shabbos start', 'havdalah time', 'shkia', 'plag hamincha in monsey', 'sof zman tefila', 'tzeis hakochavim', 'when is chatzos tonight'], ['zmanim']],
  [['mincha', 'maariv lakewood', 'minyan now', 'mincha at lutsk in lakewood', 'next minyan at the klausenburg shul', 'what time is maariv at bais medrash govoha', 'what time is shacharis at sons of israel in lakewood', 'what time is the next minyan in tzanz kloyzeburg', 'are there still being any minyonim in lakewood today', 'next minyan if st clisbury', 'list of minorama lakewood', 'any mignonan liquid still today'], ['minyan']],
  [['what are the hours of the post office', 'is the bank open today', 'find a pizza store near me', 'kosher restaurants in boro park', 'pharmacy in airmont', 'is there a bakery open near me', 'what time does the mikvah open'], ['nearby']],
  [['things to do with kids in lakewood', 'trips near monsey', 'where can i take the kids on chol hamoed'], ['outings']],
];
function minyanOk(town) { return (r) => r.do === 'minyan' && inIt(r, town); }
function cases() {
  const out = [];
  for (const [p] of PRAY) for (const t of TOWNS) for (const tp of MINYAN_T) {
    const s = tp.replace('{p}', p).replace('{t}', t);
    if (/^(i need a|find me a|is there a late|is there still a) (minyonim|minyans|minyanim)/.test(s)) continue;
    out.push([s, minyanOk(t), 'minyan in a town']);
  }
  for (const [z, re] of ZMAN) for (const t of TOWNS) for (const tp of ZMAN_T) out.push([tp.replace('{z}', z).replace('{t}', t), (r) => r.do === 'zmanim' && inIt(r, t), 'zman in a town']);
  for (const i of ITEMS) for (const tp of SHOP_T) for (const u of tp.includes('{u}') ? PURPOSE : ['']) {
    const s = tp.replace('{i}', i).replace(' {u}', u ? ' ' + u : '');
    out.push([s, (r) => ['shop', 'price', 'bestprice'].includes(r.do) && ((!r.item && /^(order|i need|get me) \S+$/.test(s)) || (r.item && r.item.includes(i.split(' ').pop()) && !/\b(to|for) /.test(r.item))), 'shopping item']);
  }
  for (const st of STORES) for (const tp of STORE_T) out.push([tp.replace('{s}', st), (r) => r.do !== 'ask' && r.do !== 'minyan' && r.do !== 'shop', 'store question']);
  for (const s of PERSON_T) out.push([s, (r) => r.do === 'find' && !/number/.test(r.name || ''), "a person's number"]);
  for (const [list, want] of FEATURE) for (const x of list) for (const l of LEAD) {
    if (l && /^(mincha|maariv|minyan now|shkia)$/.test(x)) continue;
    out.push([l + x, (r) => want.includes(r.do), `feature: ${want[0]}`]);
  }
  return out;
}
module.exports = { cases };
