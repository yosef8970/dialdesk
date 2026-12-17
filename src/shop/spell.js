'use strict';
// Spelling help for the shopping list. Finds the word the person most
// likely meant ("papr towls" -> "paper towels", "brawnie" -> "Brawny"),
// so the phone and the website can ASK "Did you mean ...?" before using it.
// Nothing is changed without the person saying yes.

// Common words in grocery and household items. Words that are not here
// are left alone unless they are very close to one of these.
const WORDS = `
paper towels towel toilet tissue tissues napkins napkin plates plate cups cup forks spoons knives bowls
foil aluminum plastic wrap bags bag trash garbage ziploc sandwich freezer storage containers
dish soap detergent laundry liquid pods powder bleach softener fabric sheets dryer stain remover
cleaner wipes disinfecting spray glass floor all purpose sponges sponge scrub brush gloves
shampoo conditioner body wash hand lotion deodorant toothpaste toothbrush toothpicks dishwasher toothbrushes floss mouthwash
razors razor shaving cream cotton balls swabs bandages vitamins tylenol advil ibuprofen acetaminophen
diapers wipes baby formula food bottles pacifier pullups training pants
milk eggs bread butter cheese yogurt cream sour juice orange apple grape water seltzer soda coffee tea
sugar salt pepper flour rice pasta spaghetti noodles cereal oatmeal oats honey jam jelly peanut
ketchup mustard mayonnaise mayo oil olive vegetable canola vinegar sauce tomato soup beans tuna
chicken beef meat fish salmon turkey hot dogs crackers cookies chips pretzels snacks nuts almonds
chocolate candy gum popcorn granola bars fruit fresh frozen vegetables potatoes onions garlic
lettuce carrots cucumbers tomatoes peppers bananas apples oranges lemons grapes berries strawberries
batteries light bulbs bulb candles matches lighter tape glue pens pencils printer ink envelopes
stamps shoes socks shirts pants underwear pajamas hat gloves coat jacket
cat dog litter treats pet
pack count rolls roll ounce ounces oz lb pound pounds gallon gallons quart liter liters size large
small medium extra jumbo mega family double triple regular original unscented scented sensitive
white whole wheat grain free gluten sugar organic kosher low fat skim lite light
`.split(/\s+/).filter(Boolean);
const VOCAB = new Set(WORDS);

// Optimal string alignment distance: letters added, dropped, changed or
// swapped with the next one each count 1.
function distance(a, b) {
  a = String(a); b = String(b);
  if (a === b) return 0;
  const m = a.length; const n = b.length;
  if (!m) return n; if (!n) return m;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}

const undouble = (w) => w.replace(/(.)\1+/g, '$1').replace(/ies$/, 'ys');
const allowed = (len) => (len <= 3 ? 0 : len <= 5 ? 1 : len <= 9 ? 2 : 3);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// The closest of the given choices to a word, or '' if none is close.
function closest(word, choices) {
  const w = norm(word);
  if (!w) return '';
  let best = ''; let bd = Infinity;
  for (const c of choices) {
    const n = norm(c);
    if (!n) continue;
    if (n === w) return c;
    const dd = Math.min(distance(w, n), distance(undouble(w), undouble(n)));
    // A first letter that differs is a weaker match: allow only 1.
    const max = w[0] === n[0] ? allowed(Math.max(w.length, n.length)) : Math.min(1, allowed(w.length));
    if (dd <= max && dd < bd) { bd = dd; best = c; }
  }
  return best;
}

// Fixes a typed or spoken item name word by word. Returns
// { text, changed } where text is the fixed name.
function fixItem(name) {
  const raw = String(name || '').trim();
  const parts = raw.split(/\s+/);
  let changed = false;
  // Two words that make one known word ("tooth past" -> "toothpaste").
  for (let i = 0; i + 1 < parts.length; i++) {
    const a = parts[i].toLowerCase(); const b = parts[i + 1].toLowerCase();
    if (VOCAB.has(a) || VOCAB.has(b) || a.length < 3 || b.length < 3) continue;
    const c = closest(a + b, WORDS);
    if (c && c.length >= 7) { parts.splice(i, 2, c); changed = true; }
  }
  const out = parts.map((p) => {
    const w = p.toLowerCase().replace(/[^a-z]/g, '');
    if (w.length < 4 || VOCAB.has(w) || /\d/.test(p)) return p;
    // Plural or singular of a known word is fine.
    if (VOCAB.has(w.replace(/e?s$/, '')) || VOCAB.has(w + 's')) return p;
    const c = closest(w, WORDS);
    if (!c || c === w) return p;
    changed = true;
    return /^[A-Z]/.test(p) ? c[0].toUpperCase() + c.slice(1) : c;
  });
  return { text: out.join(' '), changed };
}

// Matches a typed or spoken brand to the brands the stores sell.
// Returns { brand, exact } or null.
function matchBrand(said, brands) {
  const w = norm(said).replace(/\b(brand|please|the|name)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return null;
  const list = (brands || []).filter(Boolean);
  const same = list.find((b) => norm(b) === w);
  if (same) return { brand: same, exact: true };
  const joined = w.replace(/ /g, '');
  const glued = list.find((b) => norm(b).replace(/ /g, '') === joined);
  if (glued) return { brand: glued, exact: true };
  const starts = list.find((b) => norm(b).startsWith(w + ' ') || w.startsWith(norm(b) + ' '));
  if (starts) return { brand: starts, exact: false };
  const c = closest(joined, list.map((b) => norm(b).replace(/ /g, '')));
  if (c) return { brand: list.find((b) => norm(b).replace(/ /g, '') === c), exact: false };
  return null;
}

// Matches a spoken or typed size ("twelve rolls", "12 roll") to the list.
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, sixteen: 16, eighteen: 18, twenty: 20, twenty_four: 24, thirty: 30, thirty_two: 32, forty: 40, forty_eight: 48, fifty: 50, sixty: 60, sixty_four: 64, hundred: 100 };
function matchSize(said, sizes) {
  let w = norm(said).replace(/\b(twenty|thirty|forty|sixty) (four|two|eight)\b/g, '$1_$2');
  w = w.replace(/\b[a-z_]+\b/g, (x) => (NUM[x] ? String(NUM[x]) : x)).replace(/\b(pack|size|of|a|the|please)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return null;
  const num = (w.match(/\d+(\.\d+)?/) || [])[0];
  const list = (sizes || []).filter(Boolean);
  const same = list.find((s) => norm(s) === w || norm(s).replace(/s$/, '') === w.replace(/s$/, ''));
  if (same) return { size: same, exact: true };
  if (num) {
    const withNum = list.filter((s) => (norm(s).match(/\d+(\.\d+)?/) || [])[0] === num);
    if (withNum.length === 1) return { size: withNum[0], exact: false };
    const unit = w.replace(num, '').trim();
    if (withNum.length && unit) {
      const c = closest(unit, withNum.map((s) => norm(s).replace(num, '').trim()));
      if (c) return { size: withNum.find((s) => norm(s).replace(num, '').trim() === c), exact: false };
    }
  }
  return null;
}

module.exports = { distance, closest, fixItem, matchBrand, matchSize, WORDS };
