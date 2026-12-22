'use strict';
// "It doesn't pronounce them professionally" (the minyan menu, December
// 22): Hebrew and Yiddish words get their sounds. Every sound symbol must be
// in Amazon Polly's en-US table, or Twilio skips the whole sentence.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/twiml');

// Amazon Polly en-US IPA symbols (docs.aws.amazon.com/polly, ph-table-english-us).
const OK = ['tʃ', 'dʒ', 'aɪ', 'aʊ', 'eɪ', 'oʊ', 'ɔɪ', 'b', 'd', 'ð', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'ŋ', 'p', 'ɹ', 's', 'ʃ', 't', 'θ', 'v', 'w', 'z', 'ʒ', 'ə', 'ɚ', 'æ', 'ɑ', 'ɝ', 'ɛ', 'i', 'ɪ', 'ɔ', 'u', 'ʊ', 'ʌ', 'ˈ', 'ˌ', '.'];
test('every sound uses only symbols Amazon Polly en-US knows', () => {
  for (const [w, ph] of Object.entries(T.SOUNDS)) {
    let rest = ph;
    while (rest.length) {
      const sym = OK.find((o) => rest.startsWith(o));
      assert.ok(sym, `${w}: "${rest}" starts with an unknown symbol`);
      rest = rest.slice(sym.length);
    }
  }
});

test('shul words are marked for the voice; other words and other voices are not', () => {
  const x = T.say('Mincha at Bais Medrash Ohr Chaim. Shacharis 7 a.m.');
  assert.match(x, /<phoneme alphabet="ipa" ph="ˈmɪn\.hə">Mincha<\/phoneme> at <phoneme alphabet="ipa" ph="beɪs">Bais<\/phoneme> <phoneme alphabet="ipa" ph="ˈmɛd\.ɹəʃ">Medrash<\/phoneme>/);
  assert.doesNotMatch(T.say('Mincha', { voice: 'woman' }), /phoneme/);
  assert.doesNotMatch(T.say('Lakewood, New Jersey'), /phoneme/);
  assert.match(T.say('Mincha', { rate: 0 }), /^<Say voice="Polly\.Joanna-Neural"><prosody rate="75%"><phoneme/);
  // Escaped text stays escaped; a word inside another word is left alone.
  assert.match(T.say('Bais & Ohr <b>'), /&amp; <phoneme[^>]*>Ohr<\/phoneme> &lt;b&gt;/);
  assert.doesNotMatch(T.say('Shulman Road'), /phoneme/);
});
