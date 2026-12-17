'use strict';
// Family Activities & Outings: the curated part.
//
// DIRECTORIES: frum family trip guides, with the areas they cover. The
// phone reads their names for the area and can email the links. Nothing
// here is a claim about a place: they are where to look.
//
// PLACES: frum-tested outings with notes copied from one of those guides
// (kosher food on site, a sukkah on Chol HaMoed, separate swimming...).
// Each entry must carry the page it came from. Its address, phone number
// and distance are never stored here: they come live from Google Maps.
// Leave a field empty ('') when the page does not say it. Add entries only
// from a page you have read.
//   { name, q: 'Google Maps search', lat, lng, type: 'indoor'|'outdoor'|'',
//     cost: 'free'|'paid'|'', ages: 'little'|'teens'|'all'|'',
//     notes: ['kosher food on site'], src: 'Mekomos', url: 'https://...' }

// Area centers (city level) and how far each reaches, in miles.
const AREAS = {
  tristate: { lat: 40.75, lng: -74.0, mi: 160 },
  florida: { lat: 26.5, lng: -80.6, mi: 300 },
  europe: { lat: 48.5, lng: 6.0, mi: 1400 },
  israel: { lat: 31.6, lng: 35.0, mi: 200 },
  jerusalem: { lat: 31.77, lng: 35.21, mi: 40 },
};

const DIRECTORIES = [
  { name: 'Been There Done That Trips', url: 'https://beentheredonethattrips.com', areas: ['tristate'], covers: 'outdoor trips, indoor play places, water fun, hikes, animal attractions, scenic drives, free trips and frum deals' },
  { name: 'Mekomos', url: 'https://www.mekomos.com/chol-hamoed', areas: ['tristate'], covers: 'family-tested activities marked indoor or outdoor, rainy day, ages, kosher food on site and sukkah notes' },
  { name: 'Trippo Hippo', url: 'https://trippohippo.com', areas: ['tristate'], covers: 'frum family trips by distance, kind, age and price, with nearby kosher food and shuls' },
  { name: 'Kvation', url: 'https://kvation.com', areas: ['tristate', 'florida', 'israel'], covers: 'Catskills, Monsey, New Jersey, Florida and Israel guides, with shul distance and tznius notes' },
  { name: 'Kosher.com', url: 'https://www.kosher.com', areas: ['tristate'], covers: 'seasonal Chol HaMoed and indoor and outdoor trip roundups' },
  { name: 'YeahThatsKosher', url: 'https://www.yeahthatskosher.com', areas: ['florida', 'europe', 'world'], covers: 'kosher city guides around the world' },
  { name: 'goKosher Europe', url: 'https://www.gokosher.com/en/kosher-europe-holidays', areas: ['europe'], covers: 'kosher holidays in London, Paris, Antwerp, Rome, Prague, Budapest, Vienna and the Alps' },
  { name: 'Kosher Culinary Travel', url: 'https://kosherculinarytravel.com/europe/', areas: ['europe'], covers: 'kosher travel in Italy, the Alps and Central and Eastern Europe' },
  { name: 'Fun In Jerusalem', url: 'https://www.funinjerusalem.com', areas: ['jerusalem'], covers: 'family activities, workshops, tours and kids outings in Jerusalem' },
  { name: 'iTravelJerusalem', url: 'https://www.itraveljerusalem.com', areas: ['jerusalem'], covers: 'museums, parks, zoos and amusement parks in Jerusalem' },
  { name: 'goKosher', url: 'https://www.gokosher.com', areas: ['world'], covers: 'kosher hotels, rentals, tours, cruises and restaurants in over 50 countries' },
  { name: 'MyJewishListings', url: 'https://www.myjewishlistings.com', areas: ['world'], covers: 'kosher vacations, cruises and Yom Tov programs worldwide' },
  { name: 'Kosher Travelers', url: 'https://koshertravelers.com/travel-style/family-vacations/', areas: ['world'], covers: 'kosher family vacations in Europe, Israel, Panama, South Africa, Japan, Australia and more' },
  { name: 'Kesher Tours', url: 'https://keshertours.com/blog', areas: ['world'], covers: 'kosher tours to Iceland, Costa Rica, Japan, Tanzania, Morocco and Italy' },
  { name: 'Gil Travel', url: 'https://www.giltravel.com', areas: ['world'], covers: 'Jewish heritage family trips' },
];

// Checked December 17, 2026: each name, cost and note below was read on the
// page in url. Gemini's suggested list was a starting point only; places
// whose page could not be opened, or whose details did not match, were left
// out (Holland Ridge Farms, Palisades Center, AMNH, Everglades Safari Park,
// the Natural History and Science Museums, London Zoo, Kew, Tower of David).
const BTDT = 'Been There Done That Trips';
const P = (name, q, lat, lng, type, cost, notes, src, url, ages = '') => ({ name, q, lat, lng, type, cost, ages, notes, src, url });
const PLACES = [
  // Lakewood and the Jersey Shore
  P('Sky Zone Lakewood', 'Sky Zone Trampoline Park Lakewood NJ', 40.0589, -74.1945, 'indoor', 'paid', [], 'the Sky Zone website', 'https://www.skyzone.com/lakewood/'),
  P('Ocean County Park', 'Ocean County Park Lakewood NJ', 40.0931, -74.1835, 'outdoor', 'free', [], BTDT, 'https://beentheredonethattrips.com/ocean-county-park-lakewood-nj/'),
  P('Bernard J. Cooke Memorial Park', 'Bernard J. Cooke Memorial Park Brick NJ', 40.0964, -74.1464, 'outdoor', 'free', [], BTDT, 'https://beentheredonethattrips.com/bernard-j-cooke-memorial-park-brick-township-nj/'),
  P('Deep Cut Gardens', 'Deep Cut Gardens Middletown NJ', 40.3906, -74.1286, 'outdoor', '', [], 'Monmouth County Parks', 'https://www.monmouthcountyparks.com/page.aspx?ID=2518'),
  // Catskills
  P('The Kartrite Indoor Waterpark', 'Kartrite Resort Indoor Waterpark Monticello NY', 41.6747, -74.6485, 'indoor', 'paid', ['no outside food in the waterpark', 'since December 1, 2026, a 10 dollar parking fee on each ticket'], 'the Kartrite website', 'https://www.thekartrite.com/tickets-passes/splash-pass/'),
  P('Family Fun Farm', 'Family Fun Farm Monticello NY', 41.7034, -74.7067, 'outdoor', 'paid', ['open June to August, and it reopens on Chol HaMoed Sukkos'], 'the Family Fun Farm website', 'https://familyfunfarm.com/seasons-rates/'),
  P('De Hoyos Memorial Park', 'De Hoyos Memorial Park Monticello NY', 41.6551, -74.7028, 'outdoor', 'free', [], BTDT, 'https://beentheredonethattrips.com/riverfront-park-springfield-ma-2/'),
  P('Morningside Park', 'Morningside Park Hurleyville NY', 41.7494, -74.6523, 'outdoor', 'free', [], BTDT, 'https://beentheredonethattrips.com/morningside-park-hurleyville-ny/'),
  P("Dutchman's Landing Park", "Dutchman's Landing Park Catskill NY", 42.2119, -73.8561, 'outdoor', 'free', [], BTDT, 'https://beentheredonethattrips.com/dutchmans-landing-park-catskill-ny-2/'),
  // Monsey and Rockland
  P('Manny Weldler Park, also called Viola Park', 'Manny Weldler Park Monsey NY', 41.1293, -74.078, 'outdoor', 'free', ['no food on site, so bring your own', 'no cooking fires or grills', 'no Mincha minyan there'], 'Mekomos', 'https://mekomos.com/places/manny-weldler-park-viola-park-monsey'),
  P('Eugene Levy Memorial Park', 'Eugene Levy Memorial Park Pomona NY', 41.1658, -74.0335, 'outdoor', 'free', ['no food on site, so bring your own', 'no Mincha minyan there'], 'Mekomos', 'https://mekomos.com/places/eugene-levy-memorial-park-pomona'),
  P('Kakiat Park', 'Kakiat Park Montebello NY', 41.1457, -74.1124, 'outdoor', 'free', [], BTDT, 'https://beentheredonethattrips.com/kakiat-park-montebello-ny/'),
  P('Bear Mountain State Park', 'Bear Mountain State Park NY', 41.293, -74.0001, 'outdoor', '', ['the small zoo there has no charge'], BTDT, 'https://beentheredonethattrips.com/bear-mountain-state-park-bear-mountain-ny/'),
  // New York City
  P('Intrepid Museum', 'Intrepid Museum New York', 40.7649, -74.0008, 'both', 'paid', [], 'the Intrepid Museum website', 'https://intrepidmuseum.org/plan-your-visit/visitor-information/tickets'),
  P('Brooklyn Bridge Park, Pier 6', 'Brooklyn Bridge Park Pier 6', 40.6927, -74.0016, 'outdoor', 'free', [], 'the Brooklyn Bridge Park website', 'https://brooklynbridgepark.org/places-to-see/pier-6/'),
  P('Bronx Zoo', 'Bronx Zoo', 40.8501, -73.8767, 'both', 'paid', [], 'the Bronx Zoo website', 'https://bronxzoo.com/plan-your-visit/hours-and-rates'),
  P('Beat The Bomb Brooklyn', 'Beat The Bomb Brooklyn', 40.7031, -73.9839, 'indoor', 'paid', ['ages 6 and up; the paint and foam games are 8 and up'], 'the Beat The Bomb website', 'https://www.beatthebomb.com/locations/brooklyn'),
  // Miami
  P('Zoo Miami', 'Zoo Miami', 25.6095, -80.3964, 'outdoor', 'paid', [], 'the Zoo Miami website', 'https://shop.zoomiami.org/mainstore?vid=0'),
  P('Frost Museum of Science', 'Frost Museum of Science Miami', 25.7853, -80.1879, 'indoor', 'paid', [], 'the Frost Science website', 'https://www.frostscience.org/plan-your-day/'),
  P('Flamingo Gardens', 'Flamingo Gardens Davie FL', 26.0742, -80.3133, 'outdoor', 'paid', [], 'the Flamingo Gardens website', 'https://flamingogardens.org/visit/'),
  P('Oleta River State Park', 'Oleta River State Park', 25.9134, -80.1299, 'outdoor', '', [], 'the North Miami Beach city website', 'https://www.citynmb.com/facilities/facility/details/Oleta-River-State-Park-15'),
  // London
  P('Jewish Museum London', 'Jewish Museum London JW3', 51.551, -0.1848, 'indoor', '', ['on the top floor of JW3, on Finchley Road'], 'the Jewish Museum London website', 'https://jewishmuseum.org.uk/about-us/where-to-find-us/'),
  P("Coram's Fields", "Coram's Fields London", 51.5243, -0.1204, 'outdoor', '', [], "the Coram's Fields website", 'https://coramsfields.org/contact/'),
  // Jerusalem
  P('Jerusalem Biblical Zoo', 'Jerusalem Biblical Zoo', 31.746, 35.1774, 'outdoor', 'paid', [], 'Kids Fun Places', 'https://kidsfunplaces.com/listing/jerusalem-biblical-zoo'),
  P('City of David', 'Ir David Jerusalem City of David', 31.7748, 35.2355, 'both', 'paid', [], 'iTravelJerusalem', 'https://www.itraveljerusalem.com/attraction/city-of-david-jerusalem'),
  P('The Israel Museum', 'Israel Museum Jerusalem', 31.7721, 35.2041, 'both', 'paid', [], 'the Israel Museum website', 'https://www.imj.org.il/en/node/1249261'),
  P('Gazelle Valley Park', 'Gazelle Valley Park Jerusalem', 31.7589, 35.1989, 'outdoor', 'free', [], 'Nature Israel', 'https://natureisrael.org/gazelle-valley/'),
];

module.exports = { AREAS, DIRECTORIES, PLACES };
