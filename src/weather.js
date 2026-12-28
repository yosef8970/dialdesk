'use strict';
const { timed } = require('./net');
// Weather from the US National Weather Service (api.weather.gov): free, no
// key, no account. The caller types a ZIP code on the keypad (looked up
// offline in zips.js); an optional home location comes from configuration.
// Forecasts are cached for 15 minutes per location.

const CACHE_MS = 15 * 60 * 1000;
const UA = 'Dialjet private landline assistant';

class WeatherError extends Error {
  constructor(kind, status) {
    super(`weather ${kind} ${status}`);
    this.kind = kind;
    this.status = status;
  }
}

const MAX_CACHED = 50;

function validPoint(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  return Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && !(la === 0 && lo === 0) ? { la, lo } : null;
}

function createWeather({ lat, lon, placeName = '', fetchImpl = fetch, now = () => Date.now() } = {}) {
  fetchImpl = timed(fetchImpl);
  const homePt = validPoint(lat, lon);
  const home = homePt ? { lat: homePt.la, lon: homePt.lo, name: clean(placeName) || 'Home' } : null;
  const hourly = new Map(), extra = new Map(); // for full()
  const cache = new Map(); // "lat,lon" -> { at, periods }

  async function get(url) {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/geo+json' } });
    if (!res.ok) throw new WeatherError('api', res.status);
    return res.json();
  }

  async function forecast(latIn, lonIn) {
    const pt = validPoint(latIn, lonIn);
    if (!pt) throw new WeatherError('bad-location', 0);
    const key = `${pt.la.toFixed(4)},${pt.lo.toFixed(4)}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < CACHE_MS) return hit.periods;
    const point = await get(`https://api.weather.gov/points/${key}`);
    const fUrl = point?.properties?.forecast;
    if (typeof fUrl !== 'string' || !fUrl.startsWith('https://api.weather.gov/')) throw new WeatherError('no-forecast', 0);
    const fc = await get(fUrl);
    hourly.set(key, point.properties.forecastHourly);
    const list = (fc?.properties?.periods || []).slice(0, 14).map((p) => ({
      name: clean(p.name),
      temp: Number.isFinite(Number(p.temperature)) ? Number(p.temperature) : null,
      unit: p.temperatureUnit === 'C' ? 'Celsius' : 'degrees',
      text: clean(p.detailedForecast || p.shortForecast),
      short: clean(p.shortForecast), day: typeof p.isDaytime === 'boolean' ? p.isDaytime : null,
    })).filter((p) => p.name && p.text);
    if (!list.length) throw new WeatherError('empty', 0);
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
    cache.set(key, { at: now(), periods: list });
    return list;
  }

  // For My phone's Weather screen: the forecast, each hour of the next day
  // and any warnings. Hours and warnings may be missing; the rest still shows.
  async function full(latIn, lonIn) {
    const periods = await forecast(latIn, lonIn);
    const key = `${Number(latIn).toFixed(4)},${Number(lonIn).toFixed(4)}`;
    const hit = extra.get(key);
    if (hit && now() - hit.at < CACHE_MS) return { periods, ...hit.v };
    const h = hourly.get(key);
    const [a, b] = await Promise.all([
      typeof h === 'string' && h.startsWith('https://api.weather.gov/') ? get(h).catch(() => null) : null,
      get(`https://api.weather.gov/alerts/active?point=${key}`).catch(() => null),
    ]);
    const num = (v) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null);
    const v = {
      hours: (a?.properties?.periods || []).filter((p) => num(p.temperature) !== null && Date.parse(p.endTime || p.startTime) > now()).slice(0, 24).map((p) => ({ at: Date.parse(p.startTime) || 0, temp: num(p.temperature), text: clean(p.shortForecast), day: p.isDaytime !== false, wind: clean(`${p.windSpeed || ''} ${p.windDirection || ''}`), rain: num(p.probabilityOfPrecipitation?.value) || 0, humid: num(p.relativeHumidity?.value) })),
      alerts: (Array.isArray(b?.features) ? b.features : []).slice(0, 3).map((x) => ({ name: clean(x?.properties?.event), text: String(x?.properties?.description || '').replace(/[<>]/g, '').slice(0, 1200) })).filter((x) => x.name),
    };
    if (extra.size >= MAX_CACHED) extra.delete(extra.keys().next().value);
    extra.set(key, { at: now(), v });
    return { periods, ...v };
  }

  // Home forecast (kept for the settings page and older callers).
  async function periods() {
    if (!home) throw new WeatherError('no-home', 0);
    return forecast(home.lat, home.lon);
  }

  return { forecast, full, periods, home, placeName: home ? home.name : '' };
}

function clean(s) {
  return String(s || '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/[^\p{L}\p{N} .,:;%'/()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
}

function speakPeriod(p) {
  return `${p.name}: ${p.text.replace(/[.\s]+$/, '')}`;
}

module.exports = { createWeather, speakPeriod, WeatherError, CACHE_MS };
