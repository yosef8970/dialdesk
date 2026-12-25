'use strict';
// Saying back what was heard (MENUS.md, "Heard"). The phone's speech
// recognizer gives a confidence from 0 to 1 with each answer. Dialjet:
//   sure       -> says it back and goes on ("I heard ShopRite.")
//   not sure   -> asks: "Did you say ShopRite? Press 1 for yes, 2 for no."
//   no idea    -> asks again, a different way each time
//   a long sentence it is not sure of -> a short summary and the question.
// A "no" is remembered for the call, so the same wrong word is never offered
// again. After 2 misses it offers the keypad; after 3, star or the main menu.
// Nothing is done before an answer it is sure of, or a 1 for yes.

// Re-tuned for the new speech model (tester S4, Dec 23): real phone calls
// often give 0.4 to 0.7 when the words are right, so an answer is used at
// once unless the confidence is really low. Sending, paying, calling and
// ordering always ask before they happen, on their own screens.
const SURE = 0.2;
const MAYBE = 0.08; // below this: asked again
const LONG = 12; // words

// What the caller was saying, by screen: the word used when saying it back.
const KIND = {
  // The welcome ("How may I help") and "say what you want".
  main: 'request', say: 'request',
  pfsay: 'name', // Calls: call a business / find a number
  sr: 'company', // reach a company
  wc: 'company', // a company's chat
  balbk: 'bank',
  balst: 'store',
  sh: 'item', shns: 'item', shno: 'item', shv: 'item',
  // Getting around: screen and step (maps.js keeps its step in d).
  'dir:dirto': 'place', 'dir:what': 'place', 'dir:pick': 'place',
  mncity: 'shul or city', mnsay: 'shul or city', mn: 'shul or city', mnp: 'shul or city', mnwc: 'city',
  search: 'name', // Email: emails from someone
};

const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean);
const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// sure | maybe | unsure | long. No confidence sent (keys, the demo, some
// speech models) counts as sure: the words are all there is to go on.
function tier(text, conf) {
  const n = words(text).length;
  if (!n) return 'unsure';
  const c = conf === undefined || conf === null || conf === '' ? NaN : Number(conf);
  // Some speech models send 0 when they give no confidence at all.
  if (Number.isNaN(c) || c === 0) return 'sure';
  if (c < MAYBE) return 'unsure';
  if (c < SURE) return n > LONG ? 'long' : 'maybe';
  return 'sure';
}

// The first words of a long sentence, for "I heard: ...".
function summary(text, max = 8) {
  const w = words(text);
  return w.length > max ? `${w.slice(0, max).join(' ')} and so on` : w.join(' ');
}

const rejected = (text, list) => (list || []).some((x) => norm(x) === norm(text));
const remember = (text, list) => [...(list || []), String(text || '').slice(0, 60)].slice(-3);

function sayBack(text) { return `I heard ${String(text).trim().replace(/[.?!]+$/, '')}. `; }

function askYesNo(text, t = 'maybe') {
  const what = t === 'long' ? `I heard: ${summary(text)}. Is that right?` : `Did you say ${String(text).trim().replace(/[.?!]+$/, '')}?`;
  return `${what} Say yes or no, or press 1 for yes, 2 for no.`;
}

// Asking again: shorter or different each time.
function again(miss, kind = 'it', canType = false) {
  // At the welcome: a request is said in a few words, or a key is pressed.
  if (kind === 'request') {
    if (miss <= 1) return 'Sorry, say it again.';
    if (miss >= 3) return 'I am having trouble understanding. To hear the menu, press 0. Or press a key, like 1 for email.';
    return 'Sorry, I still didn\'t get that. Press a key: email 1, getting around 2, shopping 3, calls 4, today 5, minyan 6, money 7. For help, press 0.';
  }
  // Never asked to spell (tester S4); a caller who spells is heard anyway.
  if (miss <= 1) return 'Sorry, say it again.';
  if (miss >= 3) return 'I am having trouble understanding. To go back, press star. To hear the keys, press 0.';
  return `Sorry, I still didn't get the ${kind}.${canType ? ' You can also type it on the keypad.' : ''} To hear the keys, press 0. To go back, press star.`;
}

// After a "no": never the same word again.
function afterNo(text, kind = 'it') {
  if (kind === 'request') return 'Sorry about that. Please say what you need again, a different way, in a few words.';
  return `Sorry about that. I will not use ${String(text).trim().replace(/[.?!]+$/, '')}. Please say the ${kind} again.`;
}

function sameAgain(text) {
  return `I heard ${String(text).trim().replace(/[.?!]+$/, '')} again, and you said that is not right. Please say it another way, or press star to go back.`;
}

// The word for what this screen listens for, or '' when it does not ask.
const kindOf = (s) => (s && (KIND[`${s.s}:${s.d}`] || (s.s !== 'dir' && KIND[s.s]))) || '';

module.exports = { kindOf, tier, summary, rejected, remember, sayBack, askYesNo, again, afterNo, sameAgain, KIND, SURE, MAYBE, LONG };
