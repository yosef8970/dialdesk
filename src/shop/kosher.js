'use strict';
// Kosher only, for food. This is a hard rule, not a setting:
//   - For a food item, only kosher products are shown, picked or ordered.
//     Everything else is dropped before any choice is made.
//   - Order: checked Jewish kosher brands, other checked kosher brands, the
//     owner's own brands, then products whose store listing says kosher
//     ("OU", "Glatt Kosher", "Cholov Yisroel", ...). "Kosher salt", "kosher
//     dill" and "kosher style" name a kind of food, not a hechsher, so they
//     do not count.
//   - When no brand was asked for and checked brands are found, only the
//     checked brands are used for prices and orders.
//   - The owner can add more brands they trust (with a kosher symbol they
//     accept) on the shopping website. Nothing here can be turned off.
// Each brand in BRANDS was checked on its own website or its kosher
// certifier's website (see `src`). Never add a brand without that.

// { name, jewish: a kosher food company, meat: sells kosher meat or
//   poultry, src: where it was checked }
const BRANDS = [
  // Kosher meat and poultry companies
  { name: 'Empire Kosher', alias: ['Empire'], needs: /kosher/i, jewish: true, meat: true, src: 'https://www.empirekosher.com/kashrut' },
  { name: "Jack's Gourmet", jewish: true, meat: true, src: 'https://www.jacksgourmet.com/pages/certificate-of-kosher' },
  { name: 'KOL Foods', jewish: true, meat: true, src: 'https://kolfoods.com/certifications-and-shechita/' },
  { name: 'Grow & Behold', alias: ['Grow and Behold'], jewish: true, meat: true, src: 'https://www.growandbehold.com/kashrut' },
  { name: 'Alle', jewish: true, meat: true, src: 'https://www.alleprocessing.com/' },
  { name: 'Meal Mart', alias: ['MealMart'], jewish: true, meat: true, src: 'https://oukosher.org/blog/articles/pas-yisroel-list/' },
  { name: 'Abeles & Heymann', alias: ['Abeles and Heymann'], jewish: true, meat: true, src: 'https://oukosher.org/btus/2017/03/29/keeping-kosher-hot-dog-processing-religious-undertaking-abeles-heymann/' },
  // Kosher dairy
  { name: 'Natural & Kosher', alias: ['Natural and Kosher'], jewish: true, src: 'https://naturalandkosher.com/about-us/' },
  { name: 'Mehadrin', jewish: true, src: 'https://www.mehadrin.com/product/plain-greek-yogurt-6-oz/' },
  // Kosher pantry
  { name: 'Manischewitz', jewish: true, src: 'https://manischewitz.com/our-story/' },
  { name: 'Kedem', jewish: true, src: 'https://www.kayco.com/product/kedem-organic-grape-juice/' },
  { name: 'Gefen', jewish: true, src: 'https://www.kayco.com/brands/gefen/' },
  { name: 'Haddar', jewish: true, src: 'https://www.kayco.com/product/haddar-baking-powder/' },
  { name: 'Tuscanini', jewish: true, src: 'https://www.kayco.com/product/tuscanini-spaghetti/' },
  { name: 'Shibolim', jewish: true, src: 'https://www.kayco.com/product/shibolim-ww-matzo/' },
  { name: 'Kemach', jewish: true, src: 'http://www.kemach.com/aboutus.html' },
  { name: 'Paskesz', jewish: true, src: 'https://paskesz.com/product-category/candy/' },
  { name: 'Pereg', jewish: true, src: 'https://www.pereg-gourmet.com/pages/about-us' },
  { name: 'Yehuda', needs: /matz/i, jewish: true, src: 'https://www.yehudamatzos.com/passover-matzos-products.html' },
  { name: 'Tabatchnick', jewish: true, src: 'https://www.tabatchnick.com/about-us' },
];
// Left out on purpose until checked on their own sites: brands whose
// kosher status was not confirmed, or only for some products.

const FOOD = /\b(food|foods|milk|eggs?|bread|butter|cheese|yogh?urt|cream|juice|water|seltzer|soda|coffee|tea|sugar|salt|pepper|flour|rice|pasta|spaghetti|noodles?|cereal|oat(meal|s)?|honey|jam|jelly|peanut|ketchup|mustard|mayo(nnaise)?|oil|vinegar|sauce|soup|beans|tuna|sardines?|salmon|fish|gefilte|herring|crackers?|cookies?|chips|pretzels?|snacks?|nuts|almonds?|chocolate|candy|gum|popcorn|granola|bars?|fruit|vegetables?|potato(es)?|onions?|garlic|lettuce|carrots?|cucumbers?|tomato(es)?|peppers?|bananas?|apples?|oranges?|lemons?|grapes?|berries|strawberries|matz[oa]h?s?|challah|wine|grape juice|kugel|babka|rugelach|cake|cakes|pie|pizza|bagels?|muffins?|pancakes?|waffles?|frozen|spices?|seasoning|cinnamon|vanilla|baking|yeast|margarine|spread|hummus|tahini|olives?|pickles?|dressing|marshmallows?|gelatin|jello|pudding|ice cream|sorbet|formula|baby food|vitamins?|gummies|protein|shake)\b/i;
const MEAT = /\b(meat|beef|chicken|turkey|poultry|hot ?dogs?|franks?|frankfurters?|salami|pastrami|corned beef|deli|cold cuts|steak|ground|burgers?|hamburgers?|lamb|veal|duck|brisket|sausages?|liver|schnitzel|nuggets|wings|cutlets?|bologna|pepperoni|jerky|ribs|roast|drumsticks?|thighs?|breasts?)\b/i;
// Clearly not food, even if a word above appears (pet food is left out of
// this rule; so are "oil filter" and "bar soap").
const NOT_FOOD = /\b((?<!hot )dogs?|cats?|pets?|birds?|puppy|kitten|litter|soap|shampoo|detergent|filter|motor|engine|candle|lotion|paint|towels?|tissue|diapers?|batter(y|ies)|bulbs?)\b/i;

// The store listing itself says kosher.
const STYLE = /\bkosher[\s-]*(salt|dill|style|spears?|pickles?|chips)\b|\b(not|non)[\s-]*kosher\b/gi;
const SAYS = /\b(kosher|glatt|par(e)?ve|(cholov|chalav|chalav) (yisroel|yisrael|israel)|pas yisroel|star[\s-]?k|kof[\s-]?k)\b/i;
const MARK = /\b(OU|O-U|OU-D|OU-P|OK Kosher|cRc|CRC Kosher)\b/;
function saysKosher(r) {
  const t = [r && (r.t || r.title), r && (r.b || r.brand)].filter(Boolean).join(' ');
  if (/\b(not|non)[\s-]*kosher\b/i.test(t)) return false;
  const left = t.replace(STYLE, ' ');
  return SAYS.test(left) || MARK.test(left);
}

const norm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();

function isMeat(text) { return MEAT.test(String(text || '')) && !NOT_FOOD.test(String(text || '')); }
function isFoodText(text) { const t = String(text || ''); return (FOOD.test(t) || MEAT.test(t)) && !NOT_FOOD.test(t); }

// Is this list item food? By its name, or (for names we do not know, like
// "Bamba") by most of the store results looking like food.
function isFood(item, rows = []) {
  const name = [item && item.name, item && item.details].filter(Boolean).join(' ');
  if (NOT_FOOD.test(name)) return false;
  if (isFoodText(name)) return true;
  const titles = (rows || []).map((r) => r.t || r.title || '').filter(Boolean);
  if (!titles.length) return false;
  return titles.filter(isFoodText).length * 2 >= titles.length;
}

// All kosher brands: the checked list, then the owner's own.
function allBrands(own = []) {
  const mine = (own || []).map((n) => ({ name: String(n).trim().slice(0, 30), meat: true, own: true })).filter((b) => b.name.length >= 2);
  const seen = new Set();
  return [...BRANDS, ...mine].filter((b) => { const k = norm(b.name); if (!k || seen.has(k)) return false; seen.add(k); return true; });
}

// The kosher brand of one store result, or null. The brand field must be
// the brand, or the title must START with it ("Empire Kosher Chicken ...").
function brandOfRow(r, own = []) {
  const b = norm(r.b || r.brand);
  const t = norm(r.t || r.title);
  for (const k of allBrands(own)) {
    for (const name of [k.name, ...(k.alias || [])]) {
      const n = norm(name);
      if (!n) continue;
      const hit = (b && (b === n || b.startsWith(n + ' '))) || t === n || t.startsWith(n + ' ');
      if (hit && (!k.needs || k.needs.test(String(r.t || r.title || '') + ' ' + String(r.b || r.brand || '')))) return k;
    }
  }
  return null;
}

// Keeps only kosher results for a food item. Non-food items pass unchanged.
// kb: 1 checked Jewish brand, 2 other checked brand, 3 the owner's own,
// 4 the listing says kosher. Kept rows are sorted by kb.
function kosherRows(item, rows, own = []) {
  const list = (rows || []).filter(Boolean);
  if (!isFood(item, list)) return { food: false, rows: list };
  const meat = isMeat([item && item.name, item && item.details].filter(Boolean).join(' '));
  const out = [];
  for (const r of list) {
    const k = brandOfRow(r, own);
    if (k && (!meat || k.meat)) out.push({ ...r, b: k.name, kb: k.own ? 3 : k.jewish ? 1 : 2 });
    else if (saysKosher(r)) out.push({ ...r, kb: 4 });
  }
  out.sort((a, b) => a.kb - b.kb);
  return { food: true, meat, rows: out };
}

module.exports = { BRANDS, isFood, isMeat, kosherRows, brandOfRow, allBrands, saysKosher, KV: 'k2|' };
