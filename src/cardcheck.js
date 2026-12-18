'use strict';
// Card numbers: Dialdesk never takes them. hasCard() finds a card-like
// number (13 to 19 digits, spaces or dashes allowed, spoken digit words
// too, passing the Luhn check) so the text is dropped: not stored, not
// sent anywhere, not repeated.

const CARD_SAY = "For your safety, Dialdesk never takes card numbers. Please don't say them on the phone.";
const SSN_SAY = "For your safety, Dialdesk never takes Social Security numbers. Please don't say them on the phone.";
const CARD_TYPE = 'For your safety, Dialdesk never takes card numbers. Nothing was saved.';

const WORDS = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };

function luhn(d) {
  let sum = 0; let dbl = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n; dbl = !dbl;
  }
  return sum % 10 === 0;
}

// Spoken digit words become digits ("four one one one ..." -> "4 1 1 1").
const digitWords = (text) => String(text).toLowerCase().replace(/\b(zero|oh|o|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => WORDS[w]);

function hasCard(text) {
  if (!text) return false;
  const t = digitWords(text);
  // Runs of digits joined by spaces, dashes or dots. A card can be part of
  // a longer run ("call 2 4111 1111 1111 1111"), so every stretch of whole
  // groups in the run is checked, not only the whole run.
  for (const m of t.matchAll(/\d(?:[\d \-.]*\d)?/g)) {
    const groups = m[0].split(/[ \-.]+/).filter(Boolean);
    for (let i = 0; i < groups.length; i++) {
      let d = '';
      for (let j = i; j < groups.length && d.length < 19; j++) {
        d += groups[j];
        if (d.length >= 13 && d.length <= 19 && luhn(d)) return true;
      }
    }
    const all = m[0].replace(/\D/g, '');
    if (all.length >= 13 && all.length <= 19 && luhn(all)) return true;
  }
  return false;
}

// Social Security numbers: 9 digits said as 123-45-6789, 123 45 6789 or
// 123456789 (spoken digit words too). A 10-digit phone number or a ZIP+4
// (12345-6789) is not one.
function hasSSN(text) {
  if (!text) return false;
  const t = digitWords(text);
  for (const m of t.matchAll(/\d(?:[\d \-.]*\d)?/g)) {
    const run = m[0];
    const d = run.replace(/\D/g, '');
    if (d.length !== 9 || /^\d{5}[ -]\d{4}$/.test(run.trim())) continue;
    if (/^(000|666|9)/.test(d) || d.slice(3, 5) === '00' || d.slice(5) === '0000') continue;
    return true;
  }
  return false;
}

module.exports = { hasCard, hasSSN, luhn, CARD_SAY, CARD_TYPE, SSN_SAY };
