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
// Leave a field empty ('') when the guide does not say it. Empty for now:
// add entries only from a page you have read.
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

const PLACES = [];

module.exports = { AREAS, DIRECTORIES, PLACES };
