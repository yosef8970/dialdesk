'use strict';
// Card numbers: Dialdesk never takes them. hasCard() finds a card-like
// number (13 to 19 digits, spaces or dashes allowed, spoken digit words
// too, passing the Luhn check) so the text is dropped: not stored, not
// sent anywhere, not repeated.

const CARD_SAY = "For your safety, Dialdesk never takes card numbers. Please don't say them on the phone.";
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

function hasCard(text) {
  if (!text) return false;
  // Spoken digit words become digits ("four one one one ..." -> "4111").
  const t = String(text).toLowerCase().replace(/\b(zero|oh|o|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => WORDS[w]);
  // Runs of digits joined by spaces, dashes or dots.
  for (const m of t.matchAll(/\d(?:[\d \-.]*\d)?/g)) {
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && luhn(d)) return true;
  }
  return false;
}

module.exports = { hasCard, luhn, CARD_SAY, CARD_TYPE };
