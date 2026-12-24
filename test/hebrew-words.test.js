'use strict';
// Part E: Hebrew and Yiddish words said right, short forms opened up,
// pauses around clock times, speech hints on every speech Gather, the
// "That word was wrong" list and the owner's fixes.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/twiml');
const HW = require('../src/hebrew-words');
const settingsLib = require('../src/settings');

// Amazon Polly en-US IPA symbols (docs.aws.amazon.com/polly, ph-table-english-us).
const OK = ['tʃ', 'dʒ', 'aɪ', 'aʊ', 'eɪ', 'oʊ', 'ɔɪ', 'b', 'd', 'ð', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'ŋ', 'p', 'ɹ', 's', 'ʃ', 't', 'θ', 'v', 'w', 'z', 'ʒ', 'ə', 'ɚ', 'æ', 'ɑ', 'ɝ', 'ɛ', 'i', 'ɪ', 'ɔ', 'u', 'ʊ', 'ʌ', 'ˈ', 'ˌ', '.'];
const okIpa = (ph) => {
  let rest = ph;
  while (rest.length) {
    const sym = OK.find((o) => rest.startsWith(o));
    if (!sym) return false;
    rest = rest.slice(sym.length);
  }
  return true;
};
const xmlOk = (x) => {
  // Every tag closes, no stray < or & in text.
  const stack = [];
  for (const m of x.matchAll(/<(\/?)([A-Za-z]+)[^>]*?(\/?)>/g)) {
    if (m[3]) continue;
    if (m[1]) assert.strictEqual(stack.pop(), m[2], `tags out of order in ${x}`);
    else stack.push(m[2]);
  }
  assert.deepStrictEqual(stack, [], `unclosed tags in ${x}`);
  assert.doesNotMatch(x.replace(/<[^>]*>/g, ''), /[<>]|&(?!amp;|lt;|gt;|quot;|apos;)/, `bad text in ${x}`);
};

test('every word has sounds Amazon Polly knows, one per word, in both dialects', () => {
  assert.ok(HW.WORDS.length >= 160, `only ${HW.WORDS.length} words`);
  const seen = new Set();
  for (const w of HW.WORDS) {
    assert.ok(!seen.has(w.word), `${w.word} twice`);
    seen.add(w.word);
    for (const ph of [w.ipa, w.ipaSephardi].filter(Boolean)) {
      assert.strictEqual(ph.split(' ').length, w.word.split(' ').length, `${w.word}: one sound per word`);
      for (const p of ph.split(' ')) assert.ok(okIpa(p), `${w.word}: "${p}" has a symbol Polly does not know`);
    }
  }
});

test('each list word gets its tag, in a sentence, in both dialects', () => {
  for (const dialect of ['ashkenazi', 'sephardi']) {
    for (const w of HW.WORDS) {
      const spoken = w.word.replace(/\b[a-z]/g, (c) => c.toUpperCase());
      const x = T.say(`We go to ${spoken} today.`, { dialect });
      const ph = ((dialect === 'sephardi' && w.ipaSephardi) || w.ipa).split(' ');
      for (const [i, part] of spoken.split(' ').entries()) {
        const esc = part.replace(/'/g, '&apos;');
        assert.ok(x.includes(`<phoneme alphabet="ipa" ph="${ph[i]}">${esc}</phoneme>`), `${dialect} ${w.word}: ${x}`);
      }
      xmlOk(x);
    }
  }
  assert.match(T.say('Shabbos'), /ph="ˈʃɑ\.bəs"/);
  assert.match(T.say('Shabbos', { dialect: 'sephardi' }), /ph="ʃɑˈbɑt"/);
});

test('the longest match wins', () => {
  // "Plag hamincha" is one entry; "Mincha gedola" beats "Mincha".
  assert.match(T.say('Plag hamincha'), /ph="plɑg">Plag<\/phoneme> <phoneme alphabet="ipa" ph="hɑˈmɪn\.hə">hamincha/);
  assert.match(T.say('Mincha gedola is at noon'), /ph="gəˈdoʊ\.lə">gedola/);
  assert.match(T.say('Adar Sheni'), /ph="ʃeɪˈni">Sheni/);
  // "Rabbeinu Tam" only as a pair: "Tam" alone is left to the voice.
  assert.match(T.say('Rabbeinu Tam'), /ph="tɑm">Tam/);
  assert.doesNotMatch(T.say('Tam O Shanter Road'), /phoneme/);
  // Short forms: B"M before BM.
  assert.strictEqual(HW.expand('B"M Ohr and BM Yosef'), 'Beis Medrash Ohr and Beis Medrash Yosef');
});

test('short forms are opened up before speaking', () => {
  const cases = [
    ["R' Moshe and R'Dovid", 'Reb Moshe and Reb Dovid'],
    ['Cong. Ahavas Yisroel', 'Congregation Ahavas Yisroel'],
    ["K'hal Adas Yeshurun", 'Khal Adas Yeshurun'],
    ['Shkia (m"a) and gr"a', 'Shkia (Magen Avraham) and Gra'],
    ['13 Teves 5787', '13 Teves fifty-seven eighty-seven'],
    ['5800', 'fifty-eight hundred'],
    ['5805', 'fifty-eight oh five'],
    ['B״M Belz', 'Beis Medrash Belz'],
  ];
  for (const [a, b] of cases) assert.strictEqual(HW.expand(a), b);
  // Left alone: phone numbers, ZIP codes, addresses with long numbers,
  // lower-case bm, the R' of a word and English "Cong".
  for (const a of ['Call 845-555-5787', '57870', 'Exit bm', "OUR' house", '(845) 5787', '$5787']) assert.strictEqual(HW.expand(a), a);
});

test('escaping never breaks TwiML', () => {
  const nasty = ['Bais & Ohr <b>', 'Mincha "at" 5 & <Say>', "R' <Moshe>", 'B"M </Say><Hangup/>', 'Tiferes&Ohr', 'Cong. & K\'hal', '<phoneme ph="x">Mincha</phoneme>', 'Shabbos 1:30 P M & 2:30 P M <x>'];
  for (const n of nasty) {
    for (const opts of [{}, { dialect: 'sephardi' }, { rate: 0 }, { fixes: [{ word: 'Ohr', sayAs: 'Oar "x" <y>' }] }]) {
      const x = T.say(n, opts);
      xmlOk(x);
      assert.doesNotMatch(x, /<Hangup|<b>|<Moshe>|<x>/);
    }
  }
  // The owner's fixes are cleaned: letters only.
  assert.deepStrictEqual(HW.cleanFix({ word: 'Shloime<>', sayAs: 'Shloy "meh"' }), { word: 'Shloime', sayAs: 'Shloy meh' });
  assert.match(T.say('Shloime', { fixes: [{ word: 'Shloime', sayAs: 'Shloy meh' }] }), /<sub alias="Shloy meh">Shloime<\/sub>/);
  // Basic voices take no SSML at all.
  assert.doesNotMatch(T.say('Mincha 1 P M, 2 P M', { voice: 'woman' }), /<phoneme|<break/);
});

test('a short pause around clock times in a list; none for one time', () => {
  const x = T.say('Mincha at 1:30 P M, 2:15 P M and 7 P M.');
  assert.strictEqual((x.match(/<break time="300ms"\/>/g) || []).length, 6);
  assert.match(x, /<break time="300ms"\/>1:30 P M<break time="300ms"\/>/);
  assert.doesNotMatch(T.say('Mincha is at 1:30 P M.'), /<break/);
});

test('every Polly line stays under 3,000 characters', () => {
  const long = Array.from({ length: 120 }, (_, i) => `Kehillas Yaakov Mincha ${i % 12 + 1}:15 P M`).join('. ');
  const x = T.say(long);
  const says = [...x.matchAll(/<Say[^>]*>([\s\S]*?)<\/Say>/g)];
  assert.ok(says.length > 1);
  for (const s of says) assert.ok(s[1].length <= T.MAX_LINE, `line of ${s[1].length}`);
  xmlOk(x);
  // Nothing is lost.
  assert.strictEqual(says.map((s) => s[1].replace(/<[^>]*>/g, '')).join('').replace(/\s/g, ''), long.replace(/\s/g, ''));
});

test('minyan and zmanim speech Gathers have the Hebrew hints; others only their own; keypad-only ones none', () => {
  const plain = T.gather('x', { input: 'dtmf speech', hints: 'Main Street Pharmacy' });
  assert.doesNotMatch(plain, /Shabbos/, 'no Hebrew words on unrelated screens (tester S3)');
  assert.match(plain, /speechModel="deepgram_nova-3"/);
  assert.doesNotMatch(plain, /speechTimeout="auto"/);
  const g = T.gather('x', { input: 'dtmf speech', hints: 'Main Street Pharmacy,Mincha', hebrew: true });
  const hints = g.match(/hints="([^"]*)"/)[1].split(',');
  assert.strictEqual(hints[0], 'Main Street Pharmacy');
  for (const w of ['Mincha', 'Shabbos', 'Bobov', 'Karlin Stolin', 'Plag Hamincha', 'Rabbeinu Tam', 'Shkia', 'Chatzos']) assert.ok(hints.includes(w), w);
  assert.strictEqual(hints.filter((h) => h.toLowerCase() === 'mincha').length, 1);
  // Deepgram nova-3 takes a short keyterm list: never more than 60.
  assert.ok(hints.length <= 60 && hints.every((h) => h.length <= 100 && !/'/.test(h)), hints.length);
  const many = T.gather('x', { input: 'dtmf speech', hints: Array.from({ length: 90 }, (_, i) => 'Shul number ' + i).join(','), hebrew: true }).match(/hints="([^"]*)"/)[1].split(',');
  assert.ok(many.length <= 60 && many.includes('Mincha'), 'a long list of shul names still leaves room for the prayer words');
  assert.ok(T.gather('x', { input: 'speech', hebrew: true }).includes('Shabbos'));
  assert.doesNotMatch(T.gather('x', { input: 'dtmf' }), /hints=/);
});

const memStore = () => {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null), set: async (k, v) => { m.set(k, v); } };
};

test('"That word was wrong" saves the line, the time and the dialect (no long numbers)', async () => {
  const store = memStore();
  assert.strictEqual(await HW.reportWord(store, { line: 'Mincha at <phoneme ph="x">Tiferes</phoneme> Yisroel, call 845 555 1234', at: 1000, dialect: 'sephardi' }), true);
  await HW.reportWord(store, { line: 'Shloime', at: 2000 });
  const saved = store.m.get(HW.REPORTS_KEY);
  assert.ok(saved && Array.isArray(saved.list), 'stored as an object, not a bare list');
  assert.deepStrictEqual(saved.list[1], { line: 'Mincha at Tiferes Yisroel, call [number]', at: 1000, dialect: 'sephardi' });
  assert.deepStrictEqual(saved.list[0], { line: 'Shloime', at: 2000, dialect: 'ashkenazi' });
  assert.strictEqual(await HW.reportWord(store, { line: '' }), false);
  for (let i = 0; i < 40; i++) await HW.reportWord(store, { line: `Line ${i}` });
  assert.strictEqual((await HW.loadReports(store)).length, HW.MAX_REPORTS);
  await HW.clearReport(store, 0);
  assert.strictEqual((await HW.loadReports(store))[0].line, 'Line 38');
  await HW.clearReport(store, 'all');
  assert.deepStrictEqual(await HW.loadReports(store), []);
});

test('settings: Ashkenazi by default, Sephardi when chosen, fixes kept and passed to the call', () => {
  assert.strictEqual(settingsLib.clean({}).pron, 'ashkenazi');
  assert.strictEqual(settingsLib.clean({ pron: 'sephardi' }).pron, 'sephardi');
  assert.strictEqual(settingsLib.clean({ pron: 'klingon' }).pron, 'ashkenazi');
  assert.strictEqual(settingsLib.fromForm({ pron: 'sephardi' }).pron, 'sephardi');
  const env = settingsLib.applySettings({}, { pron: 'sephardi', pronFixes: [{ word: 'Shloime', sayAs: 'Shloy meh' }, { word: '<', sayAs: '' }] });
  assert.strictEqual(env.DIALDESK_PRON, 'sephardi');
  assert.deepStrictEqual(JSON.parse(env.DIALDESK_PRON_FIXES), [{ word: 'Shloime', sayAs: 'Shloy meh' }]);
});

test('hidden test path: 20 tricky shul names, today\'s zmanim and the Hebrew date', () => {
  const t = HW.testScript({ lat: 41.1, lng: -74.05, nowMs: Date.UTC(2026, 11, 23, 15) });
  assert.strictEqual(HW.TEST_SHULS.length, 20);
  for (const s of HW.TEST_SHULS) assert.ok(t.includes(s), s);
  assert.match(t, /Today is \d+\w* of Teves, 5787\./);
  assert.match(t, /alos, \d+:\d\d A M/);
  assert.match(t, /tzeis, \d+:\d\d P M/);
  const x = T.say(t);
  xmlOk(x);
  assert.match(x, /fifty-seven eighty-seven/);
  assert.match(x, /Beis<\/phoneme> <phoneme[^>]*>Medrash<\/phoneme> <phoneme[^>]*>Ohr/);
  assert.match(x, /<break time="300ms"\/>/);
  for (const s of x.matchAll(/<Say[^>]*>([\s\S]*?)<\/Say>/g)) assert.ok(s[1].length <= T.MAX_LINE);
  assert.match(HW.testScript({}), /no zmanim/);
});

test('no paid voices: only the voices already in use', () => {
  const x = T.say('Mincha בית מדרש Shabbos');
  const voices = [...x.matchAll(/voice="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual([...new Set(voices)].sort(), ['Google.he-IL-Wavenet-A', 'Polly.Joanna-Neural']);
});

test('website: Settings, Pronunciation lists reported lines and saves a fix', async () => {
  const crypto = require('crypto');
  const { createWebApp } = require('../src/app');
  const { createMemoryStore } = require('../src/shop/store');
  const { hashPin } = require('../src/session');
  const PIN = '48291573';
  const store = createMemoryStore();
  const env = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin(PIN) };
  const web = createWebApp(env, { store, fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), client: null, log: () => {} });
  let cookie = '';
  const post = async (params) => {
    const out = await web.handle({ params, cookie });
    if (out.setCookie) cookie = out.setCookie;
    return { ...out, k: (out.body.match(/name="k" value="([^"]+)"/) || [])[1] };
  };
  let r = await post({ a: 'login', pin: PIN });
  await HW.reportWord(store, { line: 'Mincha at Kehillas & Shloime', at: Date.UTC(2026, 11, 23, 15), dialect: 'ashkenazi' });
  r = await post({ p: 'features' });
  assert.match(r.body, /<h2>Pronunciation<\/h2>/);
  assert.match(r.body, /"Mincha at Kehillas &amp; Shloime"/);
  assert.match(r.body, /<select name="pron">/);
  r = await post({ a: 'pronfix', k: r.k, p: 'features', word: 'Shloime', sayAs: 'Shloy meh', report: '0' });
  assert.match(r.body, /Saved\. Your next call says Shloime as &quot;Shloy meh&quot;/);
  assert.deepStrictEqual(settingsLib.clean(await store.get('settings')).pronFixes, [{ word: 'Shloime', sayAs: 'Shloy meh' }]);
  assert.deepStrictEqual(await HW.loadReports(store), [], 'the fixed report leaves the list');
  r = await post({ a: 'settings', part: 'off,connect,shopSpeech,speech,voice,rate,pron', k: r.k, p: 'features', pron: 'sephardi', voice: 'Polly.Joanna-Neural', rate: '2' });
  const s = settingsLib.clean(await store.get('settings'));
  assert.strictEqual(s.pron, 'sephardi');
  assert.strictEqual(s.pronFixes.length, 1, 'saving the Features page keeps the fixes');
  r = await post({ a: 'pronfix', k: r.k, p: 'features', drop: '0' });
  assert.deepStrictEqual(settingsLib.clean(await store.get('settings')).pronFixes, []);
});
