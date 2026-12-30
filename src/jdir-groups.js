'use strict';
// The groups of the Jewish directory in My phone (src/shop/phonedir.js), and
// how a listing's printed heading (or, with no heading, its name) is put in
// one. Used by scripts/build-data.js; the first match wins.
const GROUPS = [
  ['food', 'Food stores', 'shopping_basket', '#3c6e2f', /supermarket|grocer|food store|fruit|produce|fish\b|butcher|meats?\b|wine|liquor|nuts|candy|chocolate|dairy|food market|health services\/food/],
  ['eat', 'Restaurants and bakeries', 'restaurant', '#a34a16', /restaurant|takeout|take-out|cafe\b|caf[eé]|pizza|bakery|bakeries|\bbake|deli\b|grill|sushi|bagel|coffee|ice cream|donut|falafel|shawarma|catering|caterer|desserts?/],
  ['cloth', 'Clothing and shoes', 'checkroom', '#a0427c', /cloth|wear\b|shoes?\b|footwear|hats?\b|hosiery|suits?\b|shirts?\b|dress|gown|uniform|apparel|fashion|tailor|seamstress|alteration|coats?\b|linens? & lace|kids ?wear|childrenswear/],
  ['sheitel', 'Sheitels and hair', 'person_add', '#8c3b6b', /sheitel|wigs?\b|\bhair|barber|tichel|snood/],
  ['simcha', 'Simchas and halls', 'cake', '#6b44ad', /simcha|wedding|halls?\b|party|\btents?\b|photograph|video ?prod|music|band\b|studio|orchestra|florist|flowers?|balloons?|invitations?|events?\b|decor(ator|ations)|badchan|singer/],
  ['judaica', 'Judaica and seforim', 'menu_book', '#4b3fa0', /judaica|sofer|seforim|sforim|sefarim|\bbooks?\b|stam\b|tefillin|mezuz|esrog|talis|tallis|tzitzis/],
  ['baby', 'Baby and children', 'groups', '#2c62a0', /baby|babies|toys?\b|juvenile|kinder|daycare|day care|playgroup|childcare|child care|babysit|strollers?/],
  ['school', 'Schools and camps', 'school', '#34476b', /schools?\b|yeshiva|cheder|talmud torah|camps?\b|tutor|education|seminary|chinuch|learning|kollel|bais yaakov|driving instruction|driving school|lessons?\b/],
  ['health', 'Doctors and health', 'medication', '#a82450', /medical|doctor|physician|dentist|dental|orthodont|pharmac|therap|optic|optom|ophthal|eyewear|vision|pediatric|clinic|health|counsel|nutrition|chiropract|podiatr|hearing|psycholog|social work|dr\b|m\.?d\b|home care|homecare|wellness|vitamins/],
  ['chesed', 'Chesed and gemachs', 'volunteer_activism', '#1f6b6b', /gemach|gmach|tzedaka|tzedokah|chesed|bikur cholim|hachnosas|hatzol|hatzal|shomrim|chaverim|organi[sz]ation|charit|keren\b|foundation|fund\b/],
  ['shul', 'Shuls and mikvaos', 'synagogue', '#8a5a12', /\bshuls?\b|synagogue|congregation|\bcong\b|bais medrash|beis medrash|mikv/],
  ['home', 'Home and furniture', 'home', '#7a52b8', /furniture|linens?|carpet|floor|tiles?\b|kitchen|closet|cabinet|blinds?\b|shades?\b|curtain|drap|mattress|bedding|lighting|housewares?|home decor|interior|glass|mirror|picture frame|appliances?|upholster|marble|granite|countertop/],
  ['fix', 'Builders and repairs', 'bolt', '#4a4f57', /construct|repair|plumb|electric(?!al goods)|contract(or|ing)|paint|roof|hvac|air condition|heating|heat\b|locksmith|handyman|pest|extermin|landscap|lawn|snow|paving|masonry|window|doors?\b|garage door|gutter|siding|build(er|ing)|architect|clean(ers|ing)|cleaner|maid|rubbish|dumpster|moving|movers?\b|carpentry|woodwork|hardware|lumber|swimming pool|water damage|mold|sewer|septic|insulation|renovat|remodel|tools?\b/],
  ['car', 'Cars and rides', 'directions_car', '#2f6fc4', /automobile|\bauto|car service|car leasing|leas(e|ing)|taxi|limo|\bcars?\b|motors?\b|tires?\b|collision|body shop|\btow(s|ing)?\b|parking|bus(es)?\b|transport|van\b|vans\b|chevrolet|toyota|honda|nissan|ford\b/],
  ['travel', 'Travel and hotels', 'flight', '#24729b', /travel|hotel|motel|suites|inn\b|vacation|airline|airport|flights?|passport|attraction|sightseeing|villa|bungalow|resort|tours?\b/],
  ['money', 'Money, law and insurance', 'account_balance', '#22577a', /accountant|accounting|\bcpa\b|tax\b|taxes|\bbanks?\b|mortgage|loans?\b|insurance|lawyer|attorney|law\b|legal|financ|funding|capital|payroll|bookkeep|credit|merchant|esq\b|title agency|abstract/],
  ['estate', 'Homes to buy or rent', 'location_on', '#1f6b4f', /real ?estate|realt(y|or)|apartment|property|properties|management|(?<!phone |chair |car |cars |tent )rentals?\b/],
  ['office', 'Computers, printing and offices', 'print', '#3f4148', /computer|software|web ?site|internet|cellular|cell ?phones?|phones?\b|wireless|electronic|camera|security|alarm|print|graphic|advertis|marketing|signs?\b|copy|office|stationery|shipping|delivery|packag|fax|design|technolog|\btech\b|data\b|solutions|staffing|employment|consult/],
  ['gift', 'Gifts, jewelry and more stores', 'redeem', '#8a4a12', /gift|jewel|watch|diamond|gold|silver|department|discount|variety|store\b|stores\b|shop\b|shoppe|cosmetic|skin care|make-?up|perfume|nails?\b|spa\b|crafts?|fabric|yarn|sewing|bargain|outlet|plaza|mall/],
  ['news', 'Newspapers and city offices', 'article', '#5b5e66', /newspaper|magazine|public service|gov|agenc(y|ies)|police|post office|library|village|town(ship)? of|city of|department of|court|hotline/],
  ['fun', 'Trips and sports', 'local_gas_station', '#3c6e2f', /entertain|gym\b|sports?|fitness|exercise|karate|swim|bowling|trampoline|playground|amusement|zoo|farm|bikes?\b|bicycle/],
  ['other', 'More listings', 'sell', '#5b6b7a', null],
];
// Not in this directory: subjects a family phone does not list.
const SKIP = /electrolysis|laser hair|obstet|gyn(a)?ec|childbirth|labor coach|midwi|doula|lactation|birth|fertil|breast|maternity|lingerie|intimat|undergarment|swim ?wear|entertainers/i;
const group = (type, name) => {
  const t = String(type || '').toLowerCase(), n = String(name || '').toLowerCase();
  const by = (x) => GROUPS.find((g) => g[4] && g[4].test(x));
  return (t && !/^\d*$/.test(t) && !/^other\b/.test(t) && by(t)) || by(n) || GROUPS[GROUPS.length - 1];
};
const AREAS = [['', 'Everywhere'], ['lkwd', 'Lakewood'], ['mnsy', 'Monsey and upstate'], ['bkln', 'Brooklyn'], ['more', 'Other places']];
const area = (a) => (/lakewood|jackson|howell|toms river|freehold/i.test(a) && !/monsey/i.test(a) ? 'lkwd' : /monsey|spring valley|airmont|pomona|new city|monroe|nanuet|suffern|kiryas|upstate|chester|nyack|poconos/i.test(a) ? 'mnsy' : /brooklyn|boro park|flatbush|midwood|williamsburg|crown heights/i.test(a) ? 'bkln' : 'more');
module.exports = { GROUPS, SKIP, AREAS, group, area };
