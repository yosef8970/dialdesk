'use strict';
// Live package tracking from the carrier, through Ship24 (ship24.com), which
// reads U P S, U S P S, FedEx, D H L, Amazon and 1,500 other carriers. The
// owner connects a free Ship24 key on the website (Connections page); the free
// plan covers 10 packages a month, so Dialdesk counts each new tracking
// number and stops at the limit. A result is kept 2 hours.

const MONTH_KEY = (d) => 'trk-used:' + new Date(d).toISOString().slice(0, 7);

function titleCase(s) {
  return String(s || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Us|Usa)$/, '').replace(/,\s*$/, '').replace(/\b([A-Z][a-z]),/g, (m, st) => st.toUpperCase() + ',').trim();
}
// "SECAUCUS, NJ, US" -> "Secaucus, N J"; "Kearny NJ 07032" -> "Kearny, N J".
function sayPlace(loc) {
  let t = String(loc || '').replace(/\b\d{5}(-\d{4})?\b/g, '').replace(/,?\s*(US|USA|United States)\s*$/i, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/,?\s+([A-Z]{2})$/i, (m, st) => `, ${st.toUpperCase()}`);
  const m = t.match(/^(.*?),\s*([A-Z]{2})$/);
  if (m) return `${titleCase(m[1])}, ${m[2].split('').join(' ')}`;
  return titleCase(t);
}

const MILESTONE = {
  pending: 'Waiting for the carrier to receive it',
  info_received: 'The carrier has the label but not the package yet',
  in_transit: 'On its way',
  out_for_delivery: 'Out for delivery',
  failed_attempt: 'They tried to deliver it, but could not',
  available_for_pickup: 'Waiting for you to pick it up',
  delivered: 'Delivered',
  exception: 'There is a problem with this delivery',
};

function createTracker({ apiKey = '', fetchImpl = globalThis.fetch, store = null, now = () => Date.now(), limit = 10, log = () => {} } = {}) {
  if (!apiKey) return null;
  async function usedSet() {
    const v = store ? await store.get(MONTH_KEY(now())).catch(() => null) : null;
    return Array.isArray(v) ? v : (v && Array.isArray(v._v) ? v._v : []);
  }
  // Returns { ok, milestone, say, where, at, eta, carrier } or { ok:false, why }.
  async function track(number, { timeoutMs = 6500 } = {}) {
    const n = String(number || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (n.length < 8) return { ok: false, why: 'short' };
    if (store) {
      const c = await store.get('trk:' + n).catch(() => null);
      if (c && c.at && now() - c.at < 2 * 3600 * 1000) return c.r;
    }
    const used = await usedSet();
    if (!used.includes(n) && used.length >= limit) return { ok: false, why: 'limit', limit };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    let j;
    try {
      const r = await fetchImpl('https://api.ship24.com/public/v1/trackers/track', {
        method: 'POST', signal: ctrl.signal,
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ trackingNumber: n }),
      });
      if (r.status === 401 || r.status === 403) return { ok: false, why: 'key' };
      if (r.status === 402 || r.status === 429) return { ok: false, why: 'limit', limit };
      if (!r.ok) return { ok: false, why: 'down', status: r.status };
      j = await r.json();
    } catch (e) {
      return { ok: false, why: e.name === 'AbortError' ? 'slow' : 'down' };
    } finally { clearTimeout(t); }
    if (store && !used.includes(n)) await store.set(MONTH_KEY(now()), [...used, n].slice(-200), 40 * 24 * 3600).catch(() => {});
    const tr = (((j || {}).data || {}).trackings || [])[0] || {};
    const sh = tr.shipment || {};
    const events = (tr.events || []).filter((e) => e && (e.status || e.location)).sort((a, b) => Date.parse(b.occurrenceDatetime || b.datetime || 0) - Date.parse(a.occurrenceDatetime || a.datetime || 0));
    const last = events[0] || null;
    const ms = sh.statusMilestone || (last && last.statusMilestone) || '';
    const out = {
      ok: !!(last || ms),
      milestone: ms,
      say: MILESTONE[ms] || '',
      status: last ? String(last.status || '').replace(/\s+/g, ' ').slice(0, 160) : '',
      where: last ? sayPlace(last.location) : '',
      at: last ? (last.occurrenceDatetime || last.datetime || '') : '',
      eta: ((sh.delivery || {}).estimatedDeliveryDate) || '',
      carrier: last ? String(last.courierCode || '') : '',
      events: events.length,
    };
    if (!out.ok) out.why = 'none';
    log('track', { ok: out.ok, ms: out.milestone || '-' });
    if (store) await store.set('trk:' + n, { at: now(), r: out }, 3 * 3600).catch(() => {});
    return out;
  }
  async function left() { return Math.max(0, limit - (await usedSet()).length); }
  return { track, left, limit };
}

// "Tuesday at 3 40 P M" in the package's own local time (the carrier's
// time stamps are local to where the scan happened).
function sayWhen(iso, nowMs = Date.now()) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const days = Math.round((Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), new Date(nowMs).getUTCDate()) - d.getTime()) / 86400000);
  const day = days === 0 ? 'today' : days === 1 ? 'yesterday' : days === -1 ? 'tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  if (!m[4] || (m[4] === '00' && m[5] === '00')) return day;
  let h = +m[4]; const ap = h >= 12 ? 'P M' : 'A M'; h = h % 12 || 12;
  return `${day} at ${h}${m[5] !== '00' ? ' ' + m[5] : ''} ${ap}`;
}

function speakLive(r, carrierName = '', nowMs = Date.now()) {
  if (!r || !r.ok) return '';
  const head = r.say || r.status || 'There is an update';
  const detail = r.status && r.say && r.status.toLowerCase() !== r.say.toLowerCase() ? ` The carrier says: ${r.status}.` : '';
  const where = r.where ? ` ${r.milestone === 'delivered' ? 'In' : 'Last seen in'} ${r.where}` : '';
  const when = r.at ? `${where ? ',' : ' Last update'} ${sayWhen(r.at, nowMs)}` : '';
  const eta = r.eta && r.milestone !== 'delivered' ? ` Expected ${sayWhen(r.eta, nowMs).replace(/ at .*/, '')}.` : '';
  return `Live from ${carrierName || 'the carrier'}: ${head}.${detail}${where || when ? where + when + '.' : ''}${eta}`;
}

module.exports = { createTracker, speakLive, sayPlace, sayWhen, MILESTONE };
