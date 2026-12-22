'use strict';
// Parsha names are said the Ashkenazi way, like "Shabbos" and "Teves".
const test = require('node:test');
const assert = require('node:assert/strict');
const Z = require('../src/zmanim');

const SEPHARDI = /\b(Bereshit|Toldot|Shemot|Yitro|Ki Tisa|Achrei Mot|Bechukotai|Chukat|Matot|Vaetchanan|Ki Teitzei|Ki Tavo|Ha'azinu|Shmini|Beha'alotcha|Sh'lach|Vezot)\b/;

test('every parsha hebcal knows has an Ashkenazi name', () => {
  const { parshiot } = require('@hebcal/core');
  assert.equal(parshiot.length, 53);
  for (const p of parshiot) assert.ok(Z.PARSHA_ASHK[p.replace(/[’‘]/g, "'")], p);
  assert.equal(Object.keys(Z.PARSHA_ASHK).length, 54);
  for (const [s, a] of [['Shemot', 'Shemos'], ['Yitro', 'Yisro'], ['Ki Tisa', 'Ki Sisa'], ['Achrei Mot', 'Acharei Mos'], ['Bechukotai', 'Bechukosai'], ['Vaetchanan', "Va'eschanan"], ['Ki Teitzei', 'Ki Seitzei'], ['Ki Tavo', 'Ki Savo'], ["Ha'azinu", 'Haazinu'], ['Bereshit', 'Bereishis'], ['Toldot', 'Toldos'], ['Shmini', 'Shemini'], ["Beha'alotcha", 'Behaaloscha'], ["Sh'lach", 'Shelach']]) assert.equal(Z.parshaName(s), a);
});

test('a whole year of Shabbosos, in and out of Israel: Ashkenazi names, doubles joined', () => {
  const said = new Set();
  for (const il of [false, true]) {
    for (let d = 0; d < 400; d += 7) {
      const t = Date.parse('2027-01-01T17:00:00Z') + d * 86400000;
      const s = Z.parshaOf(t, 'America/New_York', il);
      assert.doesNotMatch(s, SEPHARDI, s);
      said.add(s);
    }
  }
  const all = [...said].join(' ');
  for (const n of ['Shemos', 'Yisro', 'Ki Sisa', 'Bereishis', 'Haazinu']) assert.match(all, new RegExp(`Parshas ${n}\\.`));
  assert.match(all, /Parshas Chukas-Balak\.|Parshas Mattos-Masei\./);
  assert.match(all, /Parshas Nitzavim-Vayeilech\./); // 5787 is a leap year, so Vayakhel and Pekudei are apart
});
