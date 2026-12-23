'use strict';
// Hebrew and Yiddish words in English text: how the English voice says
// them, the short forms it opens up first, and the words the speech
// recognizer should expect (Gather hints). Used by src/twiml.js.
//
// Each entry: { word, ipa (Ashkenazi, the default), ipaSephardi (only when
// a Sephardi caller says it differently), hints (other spellings people
// say or type) }. A word of two or more words ("plag hamincha") has one
// sound per word, split by spaces.
// Only English sound symbols from Amazon Polly's en-US table are used: one
// it does not know makes Twilio skip the whole sentence
// (test/pronounce.test.js and test/hebrew-words.test.js check each one).
// "r" below is written as r and turned into Amazon's ɹ. The "ch" of Chaim
// and Mincha is said as an h, the closest English sound.
// Words whose sound is not certain are left out (the owner checks by ear
// and adds them under Settings, Pronunciation on the private website).

const RAW = [
  // Shuls, prayers and zmanim (the first list, from src/twiml.js).
  ['bais', 'beɪs'], ['beis', 'beɪs', 'beɪt'], ['medrash', 'ˈmɛd.rəʃ'], ['hamedrash', 'hɑˈmɛd.rəʃ'], ['yisroel', 'ˈjɪs.rɔɪ.əl', 'jɪs.rɑˈɛl'],
  ['kehillas', 'kəˈhɪ.ləs', 'kə.hiˈlɑt'], ['kehilas', 'kəˈhɪ.ləs', 'kə.hiˈlɑt'], ['tiferes', 'ˈtɪ.fə.rəs', 'tiˈfɛ.rɛt'], ['ahavas', 'ɑˈhɑ.vəs', 'ɑ.hɑˈvɑt'],
  ['agudas', 'ɑˈgʊ.dəs', 'ɑ.guˈdɑt'], ['anshei', 'ˈɑn.ʃeɪ'], ['toras', 'ˈtɔɪ.rəs', 'toʊˈrɑt'], ['emes', 'ˈɛ.məs', 'ɛˈmɛt'], ['shaarei', 'ˈʃɑ.ə.reɪ'],
  ['kneses', 'ˈknɛ.səs'], ['adas', 'ˈɑ.dəs'], ['bnei', 'bəˈneɪ'], ['ohr', 'ɔr'], ['chabad', 'hʌˈbɑd'], ['chaim', 'ˈhaɪ.ɪm', 'hɑˈjim'], ['chayim', 'ˈhaɪ.ɪm', 'hɑˈjim'],
  ['shul', 'ʃʊl'], ['shuls', 'ʃʊlz'], ['shacharis', 'ˈʃɑ.hə.rɪs', 'ʃɑ.hɑˈrit'], ['mincha', 'ˈmɪn.hə', 'minˈhɑ'], ['maariv', 'ˈmɑ.ə.rɪv'], ['kollel', 'koʊˈleɪl'],
  ['minyan', 'ˈmɪn.jən'], ['minyanim', 'ˌmɪn.jɑˈnim'], ['shtiebel', 'ˈʃti.bəl'], ['shtiebels', 'ˈʃti.bəlz'], ['yeshiva', 'jəˈʃi.və'],
  ['sefard', 'səˈfɑrd'], ['ashkenaz', 'ˈɑʃ.kə.nɑz'], ['zmanim', 'zmɑˈnim'], ['satmar', 'ˈsɑt.mɑr'], ['bobov', 'ˈbɔ.bɔv'],
  ['belz', 'bɛlts'], ['vizhnitz', 'ˈvɪʒ.nɪts', null, ['Viznitz']], ['viznitz', 'ˈvɪʒ.nɪts'], ['skver', 'skvɪr'], ['spinka', 'ˈspɪŋ.kə'], ['karlin', 'ˈkɑr.lɪn'],
  ['munkatch', 'ˈmʊn.kɑtʃ'], ['klausenburg', 'ˈklaʊ.zən.bʊrg'], ['pupa', 'ˈpʊ.pɑ'], ['sheiris', 'ˈʃeɪ.rɪs'], ['shearis', 'ˈʃeɪ.rɪs'],
  ['chesed', 'ˈhɛ.səd', 'ˈhɛ.sɛd'], ['yosef', 'ˈjoʊ.səf', 'joʊˈsɛf'], ['ohel', 'ˈoʊ.həl'], ['tefilla', 'tə.fɪˈlɑ'], ['tefillah', 'tə.fɪˈlɑ'],
  ['netz', 'nɛts'], ['shkia', 'ʃkiˈjɑ'], ['shkiah', 'ʃkiˈjɑ'], ['mussaf', 'ˈmʊ.səf', 'muˈsɑf'], ['daven', 'ˈdɑ.vən'], ['davening', 'ˈdɑ.və.nɪŋ'],

  // Zmanim and tefillah.
  ['alos', 'ˈɑ.ləs', 'ɑˈloʊt'], ['neitz', 'neɪts', 'nɛts'], ['chatzos', 'ˈhɑ.tsəs', 'hɑˈtsoʊt'], ['tzeis', 'tseɪs', 'tsɛt'],
  ['plag hamincha', 'plɑg hɑˈmɪn.hə', 'plɑg hɑ.minˈhɑ'], ['sof zman', 'soʊf zmɑn'], ['krias shema', 'kriˈjɑs ʃəˈmɑ', 'kriˈjɑt ʃəˈmɑ'],
  ['mincha gedola', 'ˈmɪn.hə gəˈdoʊ.lə', 'minˈhɑ gə.doʊˈlɑ'], ['mincha ketana', 'ˈmɪn.hə kəˈtɑ.nə', 'minˈhɑ kə.tɑˈnɑ'],
  ['vasikin', 'vɑˈsi.kɪn'], ['rabbeinu tam', 'rɑˈbeɪ.nu tɑm'], ['shema', 'ʃəˈmɑ'],

  // Months.
  ['tishrei', 'ˈtɪʃ.reɪ', 'tiʃˈreɪ'], ['cheshvan', 'ˈhɛʃ.vən', 'hɛʃˈvɑn'], ['kislev', 'ˈkɪs.ləv', 'kisˈlɛv'], ['teves', 'ˈteɪ.vəs'], ['tevet', 'ˈteɪ.vɛt'],
  ['shvat', 'ʃvɑt'], ['adar rishon', 'ˈɑ.dɑr riˈʃoʊn', 'ɑˈdɑr riˈʃoʊn'], ['adar sheni', 'ˈɑ.dɑr ʃeɪˈni', 'ɑˈdɑr ʃeɪˈni'], ['adar', 'ˈɑ.dɑr', 'ɑˈdɑr'],
  ['aleph', 'ˈɑ.ləf'], ['nissan', 'ˈnɪ.sən', 'niˈsɑn'], ['iyar', 'ˈi.jɑr', 'iˈjɑr'], ['sivan', 'ˈsɪ.vən', 'siˈvɑn'], ['tammuz', 'ˈtɑ.mʊz', 'tɑˈmuz'],
  ['elul', 'ˈɛ.lʊl', 'ɛˈlul'],

  // Shabbos and Yom Tov.
  ['shabbos', 'ˈʃɑ.bəs', 'ʃɑˈbɑt'], ['shabbat', 'ʃɑˈbɑt'], ['motzei', 'ˈmoʊ.tseɪ'], ['erev', 'ˈɛ.rəv', 'ˈɛ.rɛv'], ['havdalah', 'hɑvˈdɑ.lə', 'hɑv.dɑˈlɑ'],
  ['kiddush', 'ˈkɪ.dɪʃ', 'kiˈduʃ'], ['sukkos', 'ˈsʊ.kəs', 'suˈkoʊt'], ['shavuos', 'ʃəˈvu.əs', 'ʃɑ.vuˈoʊt'], ['pesach', 'ˈpeɪ.sɑh', 'ˈpɛ.sɑh'],
  ['chanukah', 'ˈhɑ.nə.kə', 'hɑ.nuˈkɑ'], ['chanukkah', 'ˈhɑ.nə.kə', 'hɑ.nuˈkɑ'], ['purim', 'ˈpʊ.rɪm', 'puˈrim'], ['selichos', 'səˈli.həs', 'sə.liˈhoʊt'],
  ['rosh chodesh', 'roʊʃ ˈhoʊ.dəʃ', 'roʊʃ ˈhoʊ.dɛʃ'], ['simchas torah', 'ˈsɪm.həs ˈtoʊ.rə', 'sim.hɑt toʊˈrɑ'], ['shemini atzeres', 'ʃəˈmi.ni ɑˈtsɛ.rəs', 'ʃə.miˈni ɑ.tsɛˈrɛt'],
  ['megillah', 'məˈgɪ.lə', 'mə.giˈlɑ'], ['hoshana rabbah', 'hoʊˈʃɑ.nə ˈrɑ.bə'], ["tisha b'av", 'ˈtɪ.ʃə ˈbɑv'],

  // Parsha names (the spellings src/zmanim.js uses).
  ['bereishis', 'bəˈreɪ.ʃɪs', 'bə.reɪˈʃit'], ['noach', 'ˈnoʊ.ɑh'], ['lech lecha', 'lɛh ləˈhɑ'], ['vayeira', 'vɑˈjeɪ.rə'], ['chayei sarah', 'ˈhɑ.jeɪ ˈsɑ.rə'],
  ['toldos', 'ˈtɔl.dəs', 'toʊlˈdoʊt'], ['vayeitzei', 'vɑˈjeɪ.tseɪ'], ['vayishlach', 'vɑˈjɪʃ.lɑh'], ['vayeishev', 'vɑˈjeɪ.ʃəv'], ['mikeitz', 'mɪˈkeɪts'],
  ['vayigash', 'vɑˈji.gɑʃ'], ['vayechi', 'vɑˈjɛ.hi'], ['shemos', 'ʃmoʊs', 'ʃəˈmoʊt'], ["va'eira", 'vɑˈeɪ.rə'], ['beshalach', 'bəˈʃɑ.lɑh'], ['yisro', 'ˈjɪs.roʊ'],
  ['mishpatim', 'mɪʃˈpɑ.tɪm', 'miʃ.pɑˈtim'], ['terumah', 'təˈru.mə'], ['tetzaveh', 'təˈtsɑ.və'], ['ki sisa', 'ki ˈsɪ.sə'], ['vayakhel', 'vɑˈjɑk.hɛl'],
  ['pekudei', 'pəˈku.deɪ'], ['vayikra', 'vɑˈjɪk.rə'], ['tzav', 'tsɑv'], ['shemini', 'ʃəˈmi.ni'], ['tazria', 'tɑzˈri.jə'], ['metzora', 'məˈtsoʊ.rə'],
  ['acharei mos', 'ɑˈhɑ.reɪ moʊs'], ['kedoshim', 'kəˈdoʊ.ʃɪm', 'kə.doʊˈʃim'], ['emor', 'ɛˈmɔr'], ['behar', 'bəˈhɑr'], ['bechukosai', 'bə.hʊˈkoʊ.saɪ'],
  ['bamidbar', 'bəˈmɪd.bɑr'], ['shelach', 'ʃəˈlɑh'], ['korach', 'ˈkoʊ.rɑh'], ['chukas', 'ˈhʊ.kəs', 'huˈkɑt'], ['balak', 'ˈbɑ.lɑk'], ['pinchas', 'ˈpɪn.həs'],
  ['mattos', 'ˈmɑ.təs', 'mɑˈtoʊt'], ['devarim', 'dəˈvɑ.rɪm', 'də.vɑˈrim'], ['eikev', 'ˈeɪ.kəv'], ["re'eh", 'rəˈeɪ'], ['ki seitzei', 'ki ˈseɪ.tseɪ'], ['ki savo', 'ki sɑˈvoʊ'],
  ['vayeilech', 'vɑˈjeɪ.ləh'],

  // Shul words and Chassidish groups.
  ['agudath', 'ɑˈgʊ.dəs', 'ɑ.guˈdɑt'], ['khal', 'kɑl'], ['breslov', 'ˈbrɛs.lɔv'], ['stolin', 'ˈstoʊ.lɪn'], ['karlin stolin', 'ˈkɑr.lɪn ˈstoʊ.lɪn'], ['tzedakah', 'tsəˈdɑ.kə', 'tsə.dɑˈkɑ'],
  ['magen avraham', 'ˈmɑ.gən ˈɑv.rə.həm', 'mɑˈgɛn ɑv.rɑˈhɑm'], ['gra', 'grɑ'],

  // Common names.
  ['yakov', 'ˈjɑ.kəv'], ['yaakov', 'ˈjɑ.kəv', 'jɑ.ɑˈkoʊv'], ['mendy', 'ˈmɛn.di'], ['menachem', 'məˈnɑ.həm', 'mə.nɑˈhɛm'], ['shloime', 'ˈʃlɔɪ.mə'],
  ['yitzchok', 'ˈjɪts.hɔk', 'jitsˈhɑk'], ['moshe', 'ˈmoʊ.ʃə', 'moʊˈʃɛ'], ['dovid', 'ˈdoʊ.vɪd', 'dɑˈvid'], ['rivka', 'ˈrɪv.kə', 'rivˈkɑ'], ['chana', 'ˈhɑ.nə', 'hɑˈnɑ'],
  ['leah', 'ˈleɪ.ə'], ['shaindy', 'ˈʃeɪn.di'], ['reb', 'rɛb'],
];

const amazon = (s) => (s ? s.replace(/r/g, 'ɹ') : s);
const WORDS = RAW.map(([word, ipa, ipaSephardi, hints]) => ({ word, ipa: amazon(ipa), ...(ipaSephardi ? { ipaSephardi: amazon(ipaSephardi) } : {}), hints: hints || [] }));

// Short forms opened up before the voice reads a line (longest first).
// cs: only in exactly this case. cap: only before a capital letter or a
// space and a capital ("R' Moshe", "R'Moshe").
const SHORT = [
  { from: 'B"M', to: 'Beis Medrash' }, { from: "B''M", to: 'Beis Medrash' }, { from: 'BM', to: 'Beis Medrash', cs: true },
  { from: "K'hal", to: 'Khal' }, { from: 'Cong.', to: 'Congregation' }, { from: 'm"a', to: 'Magen Avraham' }, { from: 'gr"a', to: 'Gra' },
  { from: "R'", to: 'Reb', cs: true, cap: true },
].sort((a, b) => b.from.length - a.from.length);
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SHORT_RE = new RegExp(`(?<![A-Za-z])(?:${SHORT.map((s) => reEsc(s.from) + (/[A-Za-z]$/.test(s.from) ? '(?![A-Za-z])' : '')).join('|')})`, 'gi');
// Hebrew years: 5787 is said "fifty-seven eighty-seven" (not inside a
// phone number, ZIP code or longer number).
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function twoDigits(n) {
  if (n < 10) return `oh ${ONES[n]}`;
  if (n < 20) return TEENS[n - 10];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}
const YEAR_RE = /(?<![\d\-.(/$#])(?<!\d[\s)])(?<!\)\s)\b(5[78]\d\d)\b(?![\d\-)/]|\s\d)/g;
function sayYear(y) {
  const n = Number(y);
  return n % 100 === 0 ? `${twoDigits(Math.floor(n / 100))} hundred` : `${twoDigits(Math.floor(n / 100))} ${twoDigits(n % 100)}`;
}

// Raw text in, raw text out, with short forms opened up.
function expand(text) {
  return String(text ?? '')
    // Hebrew geresh and gershayim between Latin letters (B״M, R׳) are
    // plain quote marks, so the line is not sent to the Hebrew voice.
    .replace(/(?<=[A-Za-z])[\u05F3\u2019](?=[A-Za-z\s]|$)/g, "'").replace(/(?<=[A-Za-z])[\u05F4\u201D](?=[A-Za-z])/g, '"')
    .replace(SHORT_RE, (m, at, all) => {
      const s = SHORT.find((x) => x.from.toLowerCase() === m.toLowerCase());
      if (!s || (s.cs && m !== s.from)) return m;
      if (s.cap && !/^\s?[A-Z]/.test(all.slice(at + m.length))) return m;
      return s.cap ? s.to + (/^\s/.test(all.slice(at + m.length)) ? '' : ' ') : s.to;
    })
    .replace(YEAR_RE, (y) => sayYear(y));
}

// Speech hints for every speech Gather: the words and their other
// spellings (Twilio: up to 500 entries of up to 100 characters).
const HINTS = [...new Set(WORDS.flatMap((w) => [w.word, ...w.hints]).map((h) => h.replace(/'/g, '').replace(/\b[a-z]/g, (c) => c.toUpperCase())))];

// "That word was wrong" (E6). The phone saves the last line it read, the
// time and the dialect in the owner's own Twilio Sync, under this key.
// Nothing is sent anywhere else. Long numbers are blanked out first, so a
// code or account number never sits in the list.
const REPORTS_KEY = 'pron-reports';
const MAX_REPORTS = 30;
const blank = (t) => String(t ?? '').replace(/<[^>]*>/g, ' ').replace(/\d[\d\s\-().]{5,}\d/g, (m) => (m.replace(/\D/g, '').length >= 5 ? '[number]' : m)).replace(/\s+/g, ' ').trim().slice(0, 300);
async function loadReports(store) {
  const v = await store.get(REPORTS_KEY).catch(() => null);
  return v && Array.isArray(v.list) ? v.list : [];
}
async function reportWord(store, { line, at, dialect } = {}) {
  const text = blank(line);
  if (!text) return false;
  const list = await loadReports(store);
  list.unshift({ line: text, at: Number.isFinite(Number(at)) ? Number(at) : Date.now(), dialect: dialect === 'sephardi' ? 'sephardi' : 'ashkenazi' });
  // Stored as an object: Sync will not keep a bare list.
  await store.set(REPORTS_KEY, { list: list.slice(0, MAX_REPORTS) });
  return true;
}
async function clearReport(store, i) {
  const list = await loadReports(store);
  if (i === 'all') list.length = 0; else if (Number.isInteger(i) && i >= 0) list.splice(i, 1);
  await store.set(REPORTS_KEY, { list });
}

// Owner fixes from the private website: a word and how to say it, in
// plain letters ("Shloime" said "Shloy meh"). Read with SSML <sub>.
function cleanFix(x) {
  if (!x) return null;
  const word = String(x.word || '').replace(/[^A-Za-z' \-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const sayAs = String(x.sayAs || '').replace(/[^A-Za-z' \-,.]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return word.length >= 2 && sayAs ? { word, sayAs } : null;
}

// Words for one dialect, plus the owner's fixes, as one longest-first
// pattern. Built once per dialect and fix list.
const cache = new Map();
function matcher(dialect, fixes) {
  const key = (dialect === 'sephardi' ? 's' : 'a') + JSON.stringify(fixes || []);
  if (cache.has(key)) return cache.get(key);
  const map = new Map();
  for (const w of WORDS) map.set(w.word, { ipa: (dialect === 'sephardi' && w.ipaSephardi) || w.ipa });
  for (const f of (fixes || []).map(cleanFix).filter(Boolean)) map.set(f.word.toLowerCase(), { sayAs: f.sayAs });
  const keys = [...map.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![A-Za-z'])(?:${keys.map((k) => reEsc(k).replace(/ /g, '\\s+')).join('|')})(?![A-Za-z])`, 'gi');
  const m = { re, map };
  if (cache.size > 20) cache.clear();
  cache.set(key, m);
  return m;
}

// Hidden test path (E7): what the owner hears to check the sounds by ear.
// 20 shul names that are hard to say, today's zmanim for the place and the
// Hebrew date. The names are only sound samples, not real listings.
const TEST_SHULS = [
  'Kehillas Yaakov', 'Agudath Yisroel', 'Tiferes Yisroel', 'Adas Yereim', "B\"M Ohr Chaim", "K'hal Adas Yeshurun", 'Viznitz', 'Breslov',
  'Karlin Stolin', 'Skver', 'Pupa', 'Bobov', 'Satmar', 'Belz', 'Spinka', 'Munkatch', 'Klausenburg', 'Ahavas Chesed', 'Bais Medrash Toras Emes', "Cong. Shaarei Tefillah",
];
function testScript({ lat, lng, nowMs = Date.now() } = {}) {
  const z = require('./zmanim');
  const shuls = `Twenty shul names: ${TEST_SHULS.join(', ')}.`;
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return `${shuls} No home place is set, so there are no zmanim.`;
  const info = z.dayInfo(Number(lat), Number(lng), nowMs);
  return `${shuls} Today is ${info.hebrew}. ${z.sayZmanim(info)}`;
}

module.exports = { WORDS, SHORT, HINTS, REPORTS_KEY, MAX_REPORTS, expand, sayYear, matcher, cleanFix, reportWord, loadReports, clearReport, blank, TEST_SHULS, testScript };
