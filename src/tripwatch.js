'use strict';
const { timed } = require('./net');
// Traffic calls for a saved driving trip (maps key 8, then 3 in the trip).
// The free Cloudflare timer (src/worker-code.js) opens /shop?p=tick&r=1
// every 10 minutes. Each tick does nothing unless a trip has traffic calls
// on. (GitHub's own timer runs only every few hours: too late for a trip.)
// Then, at most every 8 minutes:
//   - before leaving (up to 30 minutes ahead): once, is the trip now 10 or
//     more minutes longer than planned? If so, call: maybe leave earlier.
//   - while driving: guess where the driver is from the time since leaving
//     (or the step they last confirmed, if further), ask Google for the
//     route from there with live traffic, and call if the arrival is now
//     10 or more minutes later than planned (or than the last call said).
// At most 2 calls a trip and 10 a month (about 2 cents each). The call only
// speaks; new directions wait in the trip for the next time they call in.
// Logs hold no places or phone numbers.

const { createGoogleMaps } = require('./providers/google-maps');
const { clean } = require('./maps');

const TRIP_KEY = 'trip';
const TRIP_NEW = 'tripnew';
const TRIP_WATCH = 'tripw';
const TRIP_TTL = 3 * 24 * 3600;
const EVERY_MS = 8 * 60000;
const LATE_MS = 10 * 60000;
const PRE_MS = 30 * 60000;
const MAX_TRIP_CALLS = 2;
const MAX_MONTH_CALLS = 10;
const TZ = 'America/New_York';

function clock(ms) {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
}
function xml(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function monthKey(ms) {
  const d = new Date(ms);
  return `alertcalls:${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Which step the driver is probably on, t seconds after leaving.
function guessStep(trip, elapsedSec) {
  const secs = Array.isArray(trip.secs) ? trip.secs : [];
  const total = secs.reduce((a, b) => a + (b || 0), 0);
  let k = 0;
  if (total > 0) {
    const scale = trip.sec > 0 ? trip.sec / total : 1; // traffic makes every step a bit longer
    let sum = 0;
    while (k < secs.length - 1 && sum + (secs[k] || 0) * scale <= elapsedSec) { sum += (secs[k] || 0) * scale; k++; }
  }
  return Math.max(k, Math.min(trip.j || 0, secs.length - 1));
}

function createTripWatch({ env, store, fetchImpl = fetch, now = () => Date.now(), log = () => {} }) {
  fetchImpl = timed(fetchImpl);
  const key = String(env.GOOGLE_MAPS_KEY || '').trim();
  const maps = key ? createGoogleMaps({ apiKey: key, fetchImpl }) : null;
  const voice = env.DIALDESK_VOICE || 'Polly.Joanna-Neural';

  async function placeCall(trip, text) {
    const month = monthKey(now());
    const used = Number(await store.get(month).catch(() => 0)) || 0;
    if (used >= MAX_MONTH_CALLS) { log('trip-alert', { step: 'month-limit' }); return false; }
    if (!env.ACCOUNT_SID || !env.AUTH_TOKEN) { log('trip-alert', { step: 'no-twilio' }); return false; }
    const say = `This is Dialjet with a traffic call. ${text}`;
    const twiml = `<Response><Pause length="1"/><Say voice="${xml(voice)}">${xml(say)}</Say><Pause length="1"/><Say voice="${xml(voice)}">Again. ${xml(text)} Goodbye.</Say></Response>`;
    const body = new URLSearchParams({ To: trip.ph, From: trip.ln, Twiml: twiml, Timeout: '30' });
    const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${env.ACCOUNT_SID}/Calls.json`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${env.ACCOUNT_SID}:${env.AUTH_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    log('trip-alert', { step: 'call', ok: Boolean(res && res.ok), status: res ? res.status : 0 });
    if (!res || !res.ok) return false;
    await store.set(month, used + 1, 40 * 24 * 3600);
    return true;
  }

  async function tick() {
    if (!store || !maps) return 'off';
    const trip = await store.get(TRIP_KEY).catch(() => null);
    if (!trip || !trip.al || !trip.ph || !trip.ln || !trip.dq || trip.m !== 'driving') return 'none';
    const t = now();
    const w = (await store.get(TRIP_WATCH).catch(() => null)) || {};
    if (w.ck && t - w.ck < EVERY_MS) return 'wait';
    if ((w.na || 0) >= MAX_TRIP_CALLS) return 'done';
    const t0 = trip.lv ? trip.lv * 60000 : trip.at;
    const planned = t0 + (trip.sec || 0) * 1000;

    // Before leaving: one check, up to 30 minutes ahead.
    if (t < t0) {
      if (t0 - t > PRE_MS || w.pre) return 'early';
      await store.set(TRIP_WATCH, { ...w, ck: t, pre: 1 }, TRIP_TTL);
      const r = await maps.route(trip.fq, trip.dq, 'driving', t0);
      if (!r || !r.seconds) return 'no-route';
      const late = (r.seconds - (trip.sec || 0)) * 1000;
      log('trip-check', { when: 'before', lateMin: Math.round(late / 60000) });
      if (late < LATE_MS) return 'ok';
      const mins = Math.round(late / 60000);
      const ok = await placeCall(trip, `Traffic got heavier for your trip to ${trip.to}. If you leave at ${clock(t0)}, you would now arrive around ${clock(t0 + r.seconds * 1000)}, about ${mins} minutes later than planned. You may want to leave earlier.`);
      if (ok) await store.set(TRIP_WATCH, { ...w, ck: t, pre: 1, na: (w.na || 0) + 1, ae: t0 + r.seconds * 1000 }, TRIP_TTL);
      return ok ? 'called' : 'not-called';
    }

    // The trip should be over by now.
    if (t > t0 + ((trip.sec || 0) * 1.5 + 1800) * 1000) return 'over';
    const k = guessStep(trip, (t - t0) / 1000);
    const steps = Array.isArray(trip.steps) ? trip.steps.length : 0;
    if (k >= steps - 1) return 'near';
    const at = Array.isArray(trip.loc) && trip.loc[k];
    if (!at) return 'no-place';
    await store.set(TRIP_WATCH, { ...w, ck: t }, TRIP_TTL);
    const r = await maps.route({ lat: at[0], lng: at[1] }, trip.dq, 'driving');
    if (!r || !r.seconds) return 'no-route';
    const eta = t + r.seconds * 1000;
    const base = Math.max(planned, w.ae || 0);
    log('trip-check', { when: 'driving', step: k, lateMin: Math.round((eta - planned) / 60000) });
    if (eta - base < LATE_MS) return 'ok';
    const via = clean(r.via || '');
    const changed = via && via !== trip.via;
    if (changed && r.steps && r.steps.length) {
      await store.set(TRIP_NEW, { steps: r.steps.slice(0, 80).map((x) => clean(x)), secs: (r.stepSecs || []).slice(0, 80), loc: (r.stepLocs || []).slice(0, 80), via }, TRIP_TTL);
    }
    const mins = Math.round((eta - planned) / 60000);
    const text = `Traffic changed on your trip to ${trip.to}. You would now arrive around ${clock(eta)}, about ${mins} minutes later than planned.` +
      (changed ? ` A different way is now faster, mostly on ${via}. Call Dialjet when it is safe, and press 7 to switch to the new directions.` : ' The way to go is the same.');
    const ok = await placeCall(trip, text);
    if (ok) await store.set(TRIP_WATCH, { ...w, ck: t, na: (w.na || 0) + 1, ae: eta }, TRIP_TTL);
    return ok ? 'called' : 'not-called';
  }

  return { tick };
}

module.exports = { createTripWatch, guessStep };
