'use strict';
// A store typed by its name on the website ("Bombas", "Home Depot") finds
// its own website, so nobody has to look up the address. In order:
//   1. a web address typed as it is (bombas.com);
//   2. a store Dialdesk already searches (Home Depot) is just checked;
//   3. a short list of well-known store websites;
//   4. Google (Places) for the store's own website, when the maps key is
//      there; then Google web results through SerpApi, when that key is.
// A found website is used only if its name matches the store's name, so a
// review site, a marketplace or a social page is never saved by mistake.
const { STORES, cleanDomain } = require('./plan');

const KNOWN = {
  bombas: 'bombas.com', zappos: 'zappos.com', ebay: 'ebay.com', etsy: 'etsy.com', cvs: 'cvs.com',
  walgreens: 'walgreens.com', samsclub: 'samsclub.com', bjs: 'bjs.com', bjswholesale: 'bjs.com',
  shoprite: 'shoprite.com', kroger: 'kroger.com', wholefoods: 'wholefoodsmarket.com', ikea: 'ikea.com',
  oldnavy: 'oldnavy.com', gap: 'gap.com', nike: 'nike.com', adidas: 'adidas.com', carters: 'carters.com',
  childrensplace: 'childrensplace.com', nordstrom: 'nordstrom.com', sephora: 'sephora.com', ulta: 'ulta.com',
  petco: 'petco.com', petsmart: 'petsmart.com', acehardware: 'acehardware.com', ace: 'acehardware.com',
  harborfreight: 'harborfreight.com', officedepot: 'officedepot.com', barnesandnoble: 'barnesandnoble.com',
  gamestop: 'gamestop.com', rei: 'rei.com', michaels: 'michaels.com', hobbylobby: 'hobbylobby.com',
  jcpenney: 'jcpenney.com', dickssportinggoods: 'dickssportinggoods.com', dicks: 'dickssportinggoods.com',
  overstock: 'overstock.com', uniqlo: 'uniqlo.com', hm: 'hm.com', zara: 'zara.com', adorama: 'adorama.com',
  dollartree: 'dollartree.com', dollargeneral: 'dollargeneral.com', autozone: 'autozone.com',
  advanceautoparts: 'advanceautoparts.com', vitacost: 'vitacost.com', iherb: 'iherb.com', boxed: 'boxed.com',
};
// Sites that list many stores, never a store's own website.
const NOT_A_STORE = /(^|\.)(facebook|instagram|twitter|x|youtube|tiktok|linkedin|pinterest|yelp|wikipedia|google|bing|reddit|tripadvisor|yellowpages|mapquest|bbb|amazon|walmart|ebay|etsy|groupon|retailmenot|trustpilot|apple|shopify)\.[a-z.]+$/;

const squash = (t) => String(t || '').toLowerCase().replace(/&/g, 'and').replace(/['’]/g, '').replace(/\b(the|store|stores|shop|online|website|inc|llc|co|company|official)\b/g, '').replace(/\.com\b/g, '').replace(/[^a-z0-9]/g, '');
const words = (t) => String(t || '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^(store|stores|shop|online|website|company|official)$/.test(w));

function hostOf(u) {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}
// Does this website belong to the store with this name?
function nameFits(host, name) {
  if (!host || NOT_A_STORE.test(host)) return false;
  const label = host.split('.').slice(0, -1).join('');
  const s = squash(name);
  if (!label || !s) return false;
  if (label.includes(s) || (s.length >= 4 && s.includes(label) && label.length >= 4)) return true;
  return words(name).some((w) => label.includes(w));
}

async function findStoreSite(name, { mapsKey = '', serpKey = '', fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  const typed = String(name || '').trim().slice(0, 80);
  if (!typed) return { domain: '' };
  const d = cleanDomain(typed);
  if (d) return { domain: d, how: 'typed' };
  const s = squash(typed);
  if (!s) return { domain: '' };
  const builtIn = Object.keys(STORES).find((k) => k === s || squash(STORES[k].name) === s);
  if (builtIn) return { store: builtIn, how: 'built-in' };
  if (KNOWN[s]) return { domain: KNOWN[s], how: 'known' };
  const timed = async (url, opt) => {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs);
    try { return await fetchImpl(url, { ...opt, signal: ac.signal }); } finally { clearTimeout(t); }
  };
  if (mapsKey) {
    try {
      const r = await timed('https://places.googleapis.com/v1/places:searchText', { method: 'POST',
        headers: { 'X-Goog-Api-Key': mapsKey, 'X-Goog-FieldMask': 'places.websiteUri,places.displayName', 'Content-Type': 'application/json' },
        body: JSON.stringify({ textQuery: typed, maxResultCount: 5, regionCode: 'US', languageCode: 'en' }) });
      if (r.ok) {
        for (const p of (await r.json()).places || []) {
          const h = hostOf(p.websiteUri);
          const dd = cleanDomain(h);
          if (dd && nameFits(h, typed)) return { domain: dd, how: 'maps' };
        }
      }
    } catch { /* try the web */ }
  }
  if (serpKey) {
    try {
      const u = new URL('https://serpapi.com/search.json');
      u.searchParams.set('engine', 'google'); u.searchParams.set('q', `${typed} official online store`); u.searchParams.set('gl', 'us'); u.searchParams.set('hl', 'en'); u.searchParams.set('api_key', serpKey);
      const r = await timed(u.toString(), {});
      if (r.ok) {
        for (const o of (await r.json()).organic_results || []) {
          const h = hostOf(o.link);
          const dd = cleanDomain(h);
          if (dd && nameFits(h, typed)) return { domain: dd, how: 'web' };
        }
      }
    } catch { /* not found */ }
  }
  return { domain: '' };
}

module.exports = { findStoreSite, nameFits, KNOWN };
