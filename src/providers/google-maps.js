'use strict';
const { timed } = require('../net');
// Google Maps provider: Routes API (directions with live traffic), Places API
// (New) for search and business details, Geocoding API for addresses.
// Runs only when GOOGLE_MAPS_KEY is set. Approved by the owner on
// 2026-12-15; personal use stays inside Google's free monthly amounts.
// Results are cached in memory so stepping through them does not repeat calls.

const TRAVEL = { driving: 'DRIVE', walking: 'WALK', transit: 'TRANSIT', bicycling: 'BICYCLE' };
const DETAIL_FIELDS = 'id,displayName,formattedAddress,shortFormattedAddress,location,nationalPhoneNumber,rating,userRatingCount,currentOpeningHours,regularOpeningHours,primaryTypeDisplayName,businessStatus,websiteUri';

class MapsError extends Error {
  constructor(kind, status) {
    super(`maps ${kind} ${status}`);
    this.kind = kind;
    this.status = status;
  }
}

function createGoogleMaps({ apiKey, fetchImpl = fetch, region = 'us' }) {
  fetchImpl = timed(fetchImpl);
  async function call(url, { method = 'GET', fields, body } = {}) {
    const headers = { 'X-Goog-Api-Key': apiKey };
    if (fields) headers['X-Goog-FieldMask'] = fields;
    if (body) headers['Content-Type'] = 'application/json';
    const r = await fetchImpl(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new MapsError('api', r.status);
    return r.json();
  }

  async function geocode(text) {
    const u = `https://maps.googleapis.com/maps/api/geocode/json?region=${region}&address=${encodeURIComponent(text)}&key=${encodeURIComponent(apiKey)}`;
    const r = await fetchImpl(u);
    if (!r.ok) throw new MapsError('geocode', r.status);
    const j = await r.json();
    return (j.results || []).map((x) => ({ label: x.formatted_address, lat: x.geometry?.location?.lat, lng: x.geometry?.location?.lng }));
  }

  // Text search returning place ids only (the cheapest field set).
  async function search(text, { lat, lng, radius = 8000, byDistance = false, max = 5 } = {}) {
    const body = { textQuery: String(text).slice(0, 120), maxResultCount: max, regionCode: region.toUpperCase(), languageCode: 'en' };
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius } };
      if (byDistance) body.rankPreference = 'DISTANCE';
    }
    const j = await call('https://places.googleapis.com/v1/places:searchText', { method: 'POST', fields: 'places.id', body });
    return (j.places || []).map((p) => p.id).filter((id) => /^[A-Za-z0-9_-]{10,300}$/.test(id));
  }

  // Text search with names, addresses and places, a few pages of 20, with
  // no details call for each one (for long lists, like every shul in a
  // town). [{ id, name, address, short, lat, lng, kind }]
  // into: an array to fill as pages come, so a caller that stops waiting
  // still has the pages already read.
  async function searchLite(text, { lat, lng, radius = 15000, pages = 3, into = null } = {}) {
    const out = into || [];
    let token = '';
    for (let i = 0; i < pages; i++) {
      const body = { textQuery: String(text).slice(0, 120), pageSize: 20, regionCode: region.toUpperCase(), languageCode: 'en' };
      if (Number.isFinite(lat) && Number.isFinite(lng)) body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: Math.min(50000, radius) } };
      if (token) body.pageToken = token;
      const j = await call('https://places.googleapis.com/v1/places:searchText', { method: 'POST', fields: 'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryTypeDisplayName,places.businessStatus,nextPageToken', body });
      for (const p of j.places || []) {
        if (p.businessStatus === 'CLOSED_PERMANENTLY' || !/^[A-Za-z0-9_-]{10,300}$/.test(p.id || '')) continue;
        out.push({ id: p.id, name: p.displayName?.text || '', address: p.formattedAddress || '', short: p.shortFormattedAddress || '', lat: p.location?.latitude, lng: p.location?.longitude, kind: p.primaryTypeDisplayName?.text || '' });
      }
      token = j.nextPageToken || '';
      if (!token) break;
    }
    return out;
  }

  async function details(id) {
    if (!/^[A-Za-z0-9_-]{10,300}$/.test(String(id))) throw new MapsError('bad-id', 0);
    const p = await call(`https://places.googleapis.com/v1/places/${id}?languageCode=en`, { fields: DETAIL_FIELDS });
    const hours = p.currentOpeningHours || p.regularOpeningHours || {};
    return {
      id: p.id,
      name: p.displayName?.text || 'Unnamed place',
      address: p.formattedAddress || '',
      short: p.shortFormattedAddress || p.formattedAddress || '',
      lat: p.location?.latitude,
      lng: p.location?.longitude,
      phone: p.nationalPhoneNumber || '',
      rating: Number.isFinite(p.rating) ? p.rating : null,
      ratings: p.userRatingCount || 0,
      kind: p.primaryTypeDisplayName?.text || '',
      openNow: typeof p.currentOpeningHours?.openNow === 'boolean' ? p.currentOpeningHours.openNow : null,
      week: Array.isArray(hours.weekdayDescriptions) ? hours.weekdayDescriptions : [],
      website: p.websiteUri || '',
      closed: p.businessStatus === 'CLOSED_PERMANENTLY' || p.businessStatus === 'CLOSED_TEMPORARILY',
    };
  }

  // leaveAt (ms): a future start time, for traffic and buses at that time.
  async function route(from, to, mode, leaveAt) {
    const drive = (TRAVEL[mode] || 'DRIVE') === 'DRIVE';
    // from may be { lat, lng }: a point along a saved trip (trip alerts).
    const at = (x) => (x && typeof x === 'object' ? { location: { latLng: { latitude: x.lat, longitude: x.lng } } } : { address: x });
    const body = {
      origin: at(from),
      destination: { address: to },
      travelMode: TRAVEL[mode] || 'DRIVE',
      units: 'IMPERIAL',
      languageCode: 'en-US',
    };
    if (drive) body.routingPreference = 'TRAFFIC_AWARE';
    if (Number.isFinite(leaveAt) && leaveAt > 0) body.departureTime = new Date(leaveAt).toISOString();
    const j = await call('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      fields: 'routes.distanceMeters,routes.duration,routes.staticDuration,routes.description,routes.legs.steps.navigationInstruction,routes.legs.steps.transitDetails,routes.legs.steps.staticDuration,routes.legs.steps.startLocation',
      body,
    });
    const rt = (j.routes || [])[0];
    if (!rt) return null;
    const steps = [];
    const stepSecs = [];
    const stepLocs = [];
    let firstRide = null;
    const mark = (st) => {
      stepSecs.push(seconds(st.staticDuration) || 0);
      const ll = st.startLocation?.latLng;
      stepLocs.push(ll && Number.isFinite(ll.latitude) ? [Math.round(ll.latitude * 1e5) / 1e5, Math.round(ll.longitude * 1e5) / 1e5] : null);
    };
    for (const leg of rt.legs || []) {
      for (const st of leg.steps || []) {
        const td = st.transitDetails;
        if (td) {
          const line = td.transitLine?.nameShort || td.transitLine?.name || 'the transit line';
          const kind = td.transitLine?.vehicle?.name?.text || '';
          const from2 = td.stopDetails?.departureStop?.name || 'the stop';
          if (!firstRide) firstRide = { line, kind, stop: from2, at: td.stopDetails?.departureTime || null };
          mark(st);
          steps.push(`Take the ${line}${kind ? ' ' + kind.toLowerCase() : ''} toward ${td.headsign || 'its last stop'} from ${from2}, and get off at ${td.stopDetails?.arrivalStop?.name || 'your stop'} after ${td.stopCount || 'several'} stops.`);
        } else if (st.navigationInstruction?.instructions) {
          mark(st);
          steps.push(st.navigationInstruction.instructions.replace(/\n/g, '. '));
        }
      }
    }
    const sec = seconds(rt.duration);
    const usual = seconds(rt.staticDuration);
    return {
      distance: miles(rt.distanceMeters),
      duration: minutes(rt.duration),
      seconds: sec,
      extraTrafficMin: drive && usual ? Math.round((sec - usual) / 60) : null,
      via: String(rt.description || '').slice(0, 80),
      firstRide,
      steps,
      stepSecs,
      stepLocs,
    };
  }

  // Address suggestions, forgiving of small mistakes ("Reno Lane" finds
  // "Rena Lane"). Returns the suggested addresses as text.
  async function autocomplete(text, { lat, lng, radius = 50000 } = {}) {
    const body = { input: String(text).slice(0, 200), includedRegionCodes: [region], languageCode: 'en' };
    if (Number.isFinite(lat) && Number.isFinite(lng)) body.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius } };
    const j = await call('https://places.googleapis.com/v1/places:autocomplete', { method: 'POST', body });
    return (j.suggestions || []).map((x) => x.placePrediction || {}).filter((x) => x.text && x.text.text)
      .map((x) => ({ text: x.text.text, id: /^[A-Za-z0-9_-]{10,300}$/.test(x.placeId || '') ? x.placeId : '' })).slice(0, 3);
  }

  return { geocode, search, searchLite, details, route, autocomplete };
}

function seconds(d) {
  return parseInt(String(d || '0').replace('s', ''), 10) || 0;
}

function miles(m) {
  const mi = (Number(m) || 0) / 1609.344;
  return mi < 0.2 ? `${Math.round(mi * 5280 / 50) * 50} feet` : `${mi.toFixed(mi < 10 ? 1 : 0)} miles`;
}

function minutes(d) {
  const m = Math.max(1, Math.round(seconds(d) / 60));
  return m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${Math.floor(m / 60)} hour${m >= 120 ? 's' : ''} ${m % 60} minutes`;
}

// In-memory cache for every lookup (30 minutes, at most 200 entries).
function cached(provider, ttlMs = 30 * 60 * 1000, max = 200, now = () => Date.now()) {
  const m = new Map();
  function wrap(name) {
    return async (...args) => {
      const k = name + '|' + JSON.stringify(args);
      const hit = m.get(k);
      if (hit && hit.exp > now()) return hit.v;
      const v = await provider[name](...args);
      if (v !== null && v !== undefined) {
        m.set(k, { v, exp: now() + ttlMs });
        if (m.size > max) m.delete(m.keys().next().value);
      }
      return v;
    };
  }
  const out = {};
  for (const name of ['geocode', 'search', 'details', 'route', 'autocomplete']) if (provider[name]) out[name] = wrap(name);
  return out;
}

module.exports = { createGoogleMaps, cached, miles, minutes, MapsError };
