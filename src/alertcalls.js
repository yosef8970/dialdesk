'use strict';
// Alert calls (December 22, the owner's request): Dialjet can ring the
// owner's own phone for the alerts they choose, like a Zelle payment, a
// bank alert, a bill that is due, or a card payment the accounts will not
// cover. Off until the owner turns it on and types the number to call, on
// the website or by phone (Alerts, then 8).
//
// The free timer (/shop?p=tick, a scheduled GitHub Action, about every
// hour) runs check(). It:
//   - reads new alert emails (the same check as the phone's Alerts menu),
//     at most every 30 minutes, and only from senders that passed the email
//     checks (never a look-alike or unchecked sender);
//   - for money warnings, uses only bank data Dialjet already has from your
//     last call or website visit (less than 3 days old): it never asks the
//     banks itself, so it costs no bank calls;
//   - calls once per alert, at most 3 calls a day and 10 a month (shared
//     with traffic calls; 20 for every kind together), never 10 PM to 8 AM, and never on Shabbos or
//     Yom Tov (from an hour before candle lighting to after nightfall);
//     a call that has to wait is made later, if the alert is still new.
// Each call is about 2 cents. The call only speaks; it asks nothing and
// takes no keys. Logs hold no phone numbers, names or amounts.

const crypto = require('crypto');
const alertsLib = require('./connectors/alerts');

const KEY = 'alertcall';
const SENT_KEY = 'alertcallsent';
const MAX_DAY = 3;
const MAX_MONTH = 10;
// Every call Dialjet places by itself, together: alerts, traffic, call
// backs and reminders (owner's rule: 20 attempts a month).
const MAX_ALL = 20;
const MAIL_EVERY_MS = 30 * 60000;
const NEW_MS = 2 * 86400000;
const BANK_FRESH_MS = 3 * 86400000;
const TZ = 'America/New_York';
// What can ring: the email alert kinds, and money warnings.
const KINDS = [...alertsLib.KINDS, 'money'];
const KIND_SAY = { ...alertsLib.KIND_SAY, money: 'Money warnings: a card payment your accounts will not cover, or a low balance' };
// Lakewood, New Jersey, when no home is set: for Shabbos and Yom Tov times.
const HOME = { lat: 40.0821, lng: -74.2097 };

async function settings(store) {
  const v = (store && await store.get(KEY).catch(() => null)) || {};
  return {
    on: v.on === true,
    to: /^\+1\d{10}$/.test(v.to || '') ? v.to : '',
    from: /^\+1\d{10}$/.test(v.from || '') ? v.from : '',
    kinds: (Array.isArray(v.kinds) ? v.kinds : []).filter((k) => KINDS.includes(k)),
  };
}
async function save(store, s) {
  const out = { on: !!s.on, to: s.to || '', from: s.from || '', kinds: [...new Set(s.kinds || [])].filter((k) => KINDS.includes(k)), t: Date.now() };
  await store.set(KEY, out);
  return out;
}
// "732 555 0100", "(732) 555-0100", "+1 732..." to +17325550100; '' if not a US number.
function usNumber(v) {
  const d = String(v || '').replace(/\D/g, '');
  const ten = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? `+1${ten}` : '';
}
const said4 = (n) => String(n || '').slice(-4).split('').join(' ');

// ---------- when a call may ring ----------
// The home's own time zone (offline lookup from its place, as zmanim does),
// so "never 10 PM to 8 AM" means the caller's night, wherever home is.
function tzOfHome(home = HOME) {
  try { return require('./zmanim').tzOf(home.lat, home.lng) || TZ; } catch { return TZ; }
}
function localHour(ms, tz = TZ) { return Number(new Date(ms).toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: tz })) % 24; }
function quiet(ms, home = HOME) { const h = localHour(ms, tzOfHome(home)); return h >= 22 || h < 8; }
// Shabbos or Yom Tov now, or starting within the hour (candle lighting is
// before sunset), until after nightfall.
function restDay(ms, home = HOME) {
  try {
    const z = require('./zmanim');
    const today = z.dayInfo(home.lat, home.lng, ms, 0);
    const tomorrow = z.dayInfo(home.lat, home.lng, ms, 1);
    if ((today.shabbos || today.yomTov) && !(Number.isFinite(today.t.tzeis) && ms > today.t.tzeis + 15 * 60000)) return true;
    if ((tomorrow.shabbos || tomorrow.yomTov) && Number.isFinite(today.t.shkia) && ms > today.t.shkia - 80 * 60000) return true;
    return false;
  } catch { return new Date(ms).toLocaleString('en-US', { weekday: 'short', timeZone: tzOfHome(home) }) === 'Sat'; }
}

// ---------- what to say ----------
const idOf = (t) => crypto.createHash('sha256').update(String(t)).digest('base64url').slice(0, 12);
function xml(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

// New email alerts of the chosen kinds, from checked senders only.
function mailAlerts(items, kinds, nowMs) {
  return (items || []).filter((x) => x && kinds.includes(x.k) && !x.u && !x.w && x.s && nowMs - Number(x.d || 0) < NEW_MS)
    .map((x) => ({ id: `m${idOf(`${x.k}|${x.d}|${x.s}`)}`, kind: x.k, text: x.s, d: Number(x.d) || 0 }));
}
// Money warnings from the bank data Dialjet already has (no bank calls).
async function moneyAlerts(store, nowMs) {
  const plaidLib = require('./connectors/plaid');
  const moneyLib = require('./connectors/plaid/money');
  const cardLib = require('./connectors/plaid/cards');
  const b = await plaidLib.savedBanks(store, nowMs);
  if (!b.cache || !Array.isArray(b.cache.nums) || nowMs - Number(b.cache.t || 0) > BANK_FRESH_MS) return [];
  const [txs, set, al, liab] = await Promise.all([
    moneyLib.loadTx(store).catch(() => []),
    moneyLib.settings(store).catch(() => ({ ...moneyLib.DEFAULTS })),
    alertsLib.savedAlerts(store).catch(() => ({ items: [] })),
    store.get(cardLib.LIAB_KEY).catch(() => null),
  ]);
  const today = moneyLib.todayIso(nowMs);
  const cards = cardLib.cardList({ nums: b.cache.nums, liab: (liab && Array.isArray(liab.cards)) ? liab.cards : [], bills: moneyLib.emailBills(al.items, nowMs), sites: [], txs, today });
  const warn = cardLib.cardWarnings({ nums: b.cache.nums, cards, txs, today });
  // The low balance warning too (not big charges: those are in the past).
  const low = moneyLib.warnings(set, b.cache.nums, [], nowMs, [], []).filter((w) => / is low: /.test(w));
  // Once a day each: the same words tomorrow ring again only if still true.
  return warn.concat(low).map((w) => ({ id: `w${idOf(`${today}|${w}`)}`, kind: 'money', text: w, d: nowMs }));
}

// ---------- the call ----------
async function placeCall({ env, fetchImpl, to, from, text, voice }) {
  const say = `This is Dialjet with an alert. ${text}`;
  const twiml = `<Response><Pause length="1"/><Say voice="${xml(voice)}">${xml(say)}</Say><Pause length="1"/><Say voice="${xml(voice)}">Again. ${xml(text)} For more, call Dialjet. Goodbye.</Say></Response>`;
  const body = new URLSearchParams({ To: to, From: from, Twiml: twiml, Timeout: '30' });
  const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${env.ACCOUNT_SID}/Calls.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${env.ACCOUNT_SID}:${env.AUTH_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  return Boolean(res && res.ok);
}
async function ourLine(env, fetchImpl) {
  const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${env.ACCOUNT_SID}/IncomingPhoneNumbers.json?PageSize=5`, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${env.ACCOUNT_SID}:${env.AUTH_TOKEN}`).toString('base64') },
  });
  if (!res || !res.ok) return '';
  const j = await res.json();
  const n = (j.incoming_phone_numbers || []).find((x) => x && x.capabilities && x.capabilities.voice && /^\+1\d{10}$/.test(x.phone_number || ''));
  return n ? n.phone_number : '';
}
function monthKey(ms) { const d = new Date(ms); return `alertcalls:${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; }

const remKey = (ms) => `remcalls:${new Date(ms).toISOString().slice(0, 7)}`;
async function usedAll(store, ms) {
  const [a, r] = await Promise.all([monthKey(ms), remKey(ms)].map((k) => store.get(k)));
  return { alerts: Number(a) || 0, reminders: Number(r) || 0, all: (Number(a) || 0) + (Number(r) || 0) };
}
// Counts one call before it is placed. False when a limit is reached, or
// when the count cannot be read or saved: then nothing rings.
async function take(store, ms, { reminder = false, max = MAX_MONTH } = {}) {
  try {
    const u = await usedAll(store, ms), n = reminder ? u.reminders : u.alerts;
    if (u.all >= MAX_ALL || n >= max) return false;
    await store.set(reminder ? remKey(ms) : monthKey(ms), n + 1, 40 * 24 * 3600);
    return true;
  } catch { return false; }
}

// One check: returns what it did, for the log.
async function check({ env, store, gmail, fetchImpl = fetch, now = () => Date.now(), log = () => {}, home }) {
  if (!store) return 'off';
  const set = await settings(store);
  if (!set.on || !set.to || !set.kinds.length) return 'off';
  const t = now();
  const sent = (await store.get(SENT_KEY).catch(() => null)) || {};
  const ids = Array.isArray(sent.ids) ? sent.ids : [];
  // New alert emails, at most every 30 minutes.
  const mailKinds = set.kinds.filter((k) => k !== 'money');
  if (gmail && mailKinds.length && t - Number(sent.mail || 0) > MAIL_EVERY_MS) {
    try { await alertsLib.refreshAlerts({ gmail, store, now, deadline: Date.now() + 7000, log }); } catch (e) { log('alert-call', { step: 'mail', kind: e.kind || 'error' }); }
    sent.mail = t;
  }
  const al = await alertsLib.savedAlerts(store).catch(() => ({ items: [] }));
  let todo = mailAlerts(al.items, mailKinds, t);
  if (set.kinds.includes('money')) { try { todo = todo.concat(await moneyAlerts(store, t)); } catch (e) { log('alert-call', { step: 'money', kind: e.kind || 'error' }); } }
  todo = todo.filter((a) => !ids.includes(a.id)).sort((a, b) => a.d - b.d);
  const done = async (r) => { await store.set(SENT_KEY, { ...sent, ids: ids.slice(-200) }, 40 * 24 * 3600).catch(() => {}); return r; };
  if (!todo.length) return done('none');
  if (quiet(t, home)) return done('quiet-hours');
  if (restDay(t, home)) return done('shabbos');
  const day = new Date(t).toLocaleDateString('en-CA', { timeZone: tzOfHome(home) });
  const today = sent.day === day ? Number(sent.n || 0) : 0;
  if (today >= MAX_DAY) return done('day-limit');
  if (!env.ACCOUNT_SID || !env.AUTH_TOKEN) { log('alert-call', { step: 'no-line' }); return done('no-line'); }
  // The number the call comes from: Dialjet's own line.
  if (!set.from) {
    set.from = await ourLine(env, fetchImpl).catch(() => '');
    if (!set.from) { log('alert-call', { step: 'no-line' }); return done('no-line'); }
    await save(store, set).catch(() => {});
  }
  if (!(await take(store, t))) return done('month-limit');
  // One call says up to 3 alerts, oldest first.
  const now3 = todo.slice(0, 3);
  const text = now3.length === 1 ? now3[0].text : now3.map((a, i) => `Alert ${i + 1} of ${now3.length}. ${a.text}`).join(' ');
  const ok = await placeCall({ env, fetchImpl, to: set.to, from: set.from, text, voice: env.DIALDESK_VOICE || 'Polly.Joanna-Neural' }).catch(() => false);
  log('alert-call', { step: 'call', ok, n: now3.length, kinds: [...new Set(now3.map((a) => a.kind))] });
  if (!ok) return done('not-called');
  ids.push(...now3.map((a) => a.id));
  Object.assign(sent, { day, n: today + 1 });
  return done('called');
}

module.exports = { KEY, SENT_KEY, KINDS, KIND_SAY, MAX_DAY, MAX_MONTH, MAX_ALL, take, usedAll, settings, save, usNumber, said4, quiet, restDay, mailAlerts, moneyAlerts, check, monthKey, ourLine };
