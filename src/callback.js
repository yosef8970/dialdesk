'use strict';
// Call backs (owner, R1): when a job is still running at the end of a
// wait (the login helper checking website accounts), Dialjet offers to call
// back when the answer is ready. The owner's rules:
//   - always offered, never just done: the caller presses 1 to ask for it;
//   - only the owner's own number, the one saved for alert calls;
//   - at most 1 call back per job;
//   - never between 11 PM and 7 AM, and not on Shabbos or Yom Tov (the
//     call waits, if the job is still new);
//   - shared with alert calls' monthly limit (10 a month), about 2 cents each.
// The free timer (/shop?p=tick&r=1, every 10 minutes) runs due(). The call
// only says the answer is ready; it reads no amounts and takes no keys.
// Logs hold no phone numbers.

const alertcalls = require('./alertcalls');

const KEY = 'callbacks';
const KEEP_MS = 6 * 3600e3;
const TZ = 'America/New_York';

function localHour(ms) { return Number(new Date(ms).toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: TZ })) % 24; }
// 11 PM to 7 AM: no call back (owner, R1).
function lateNight(ms) { const h = localHour(ms); return h >= 23 || h < 7; }

// The number a call back would ring, or '' when none is saved.
async function ownNumber(store) {
  if (!store) return '';
  const s = await alertcalls.settings(store).catch(() => null);
  return s && s.to ? s.to : '';
}

async function list(store) {
  const v = (store && await store.get(KEY).catch(() => null)) || {};
  return Array.isArray(v.jobs) ? v.jobs : [];
}

// The caller pressed 1. job: { id, kind: 'site', ids, since, what }.
// One per job id: asking twice changes nothing.
async function ask(store, job, now = Date.now()) {
  const to = await ownNumber(store);
  if (!to) return { ok: false, why: 'no-number' };
  const jobs = (await list(store)).filter((j) => now - Number(j.at || 0) < KEEP_MS);
  if (jobs.some((j) => j.id === job.id)) return { ok: true, again: true };
  jobs.push({ id: String(job.id), kind: job.kind, ids: (job.ids || []).slice(0, 20), since: Number(job.since) || now, what: String(job.what || '').slice(0, 60), at: now, called: false });
  await store.set(KEY, { jobs: jobs.slice(-10) }, 24 * 3600);
  return { ok: true };
}

// Is a job's answer ready? Login helper: every site has a newer result.
async function ready(job, store) {
  if (job.kind === 'site') {
    const f = await require('./sites').facts(store).catch(() => ({}));
    return job.ids.length > 0 && job.ids.every((id) => f[id] && Number(f[id].t) >= job.since);
  }
  return false;
}

// One timer tick: call back for at most one ready job.
async function due({ env, store, fetchImpl = fetch, now = () => Date.now(), log = () => {}, home, place }) {
  if (!store) return 'off';
  const t = now();
  const all = await list(store);
  const jobs = all.filter((j) => t - Number(j.at || 0) < KEEP_MS);
  const save = () => store.set(KEY, { jobs }, 24 * 3600).catch(() => {});
  const open = jobs.filter((j) => !j.called);
  if (!open.length) { if (jobs.length !== all.length) await save(); return 'none'; }
  let job = null;
  for (const j of open) if (await ready(j, store)) { job = j; break; }
  if (!job) { if (jobs.length !== all.length) await save(); return 'waiting'; }
  if (lateNight(t)) return 'late';
  if (alertcalls.restDay(t, home)) return 'shabbos';
  const month = alertcalls.monthKey(t);
  const used = Number(await store.get(month).catch(() => 0)) || 0;
  if (used >= alertcalls.MAX_MONTH) { job.called = true; await save(); log('call-back', { step: 'month-limit' }); return 'month-limit'; }
  const set = await alertcalls.settings(store);
  if (!set.to || !env.ACCOUNT_SID || !env.AUTH_TOKEN) return 'no-line';
  const text = `The answer you asked for is ready: ${job.what || 'your website accounts'}. Call Dialjet to hear it.`;
  // Marked first, so a slow or failed call is never made twice.
  job.called = true; await save();
  const ok = await (place || placeCall)({ env, fetchImpl, to: set.to, from: set.from, text, voice: env.DIALDESK_VOICE || 'Polly.Joanna-Neural' }).catch(() => false);
  log('call-back', { step: 'call', ok, kind: job.kind });
  if (ok) await store.set(month, used + 1, 40 * 24 * 3600).catch(() => {});
  return ok ? 'called' : 'not-called';
}

function xml(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
async function placeCall({ env, fetchImpl, to, from, text, voice }) {
  let line = from;
  if (!line) {
    const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${env.ACCOUNT_SID}/IncomingPhoneNumbers.json?PageSize=5`, { headers: { Authorization: 'Basic ' + Buffer.from(`${env.ACCOUNT_SID}:${env.AUTH_TOKEN}`).toString('base64') } });
    const j = res && res.ok ? await res.json() : {};
    const n = (j.incoming_phone_numbers || []).find((x) => x && /^\+1\d{10}$/.test(x.phone_number || ''));
    line = n ? n.phone_number : '';
  }
  if (!line) return false;
  const twiml = `<Response><Pause length="1"/><Say voice="${xml(voice)}">This is Dialjet calling you back. ${xml(text)}</Say><Pause length="1"/><Say voice="${xml(voice)}">Again. ${xml(text)} Goodbye.</Say></Response>`;
  const body = new URLSearchParams({ To: to, From: line, Twiml: twiml, Timeout: '30' });
  const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${env.ACCOUNT_SID}/Calls.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${env.ACCOUNT_SID}:${env.AUTH_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  return Boolean(res && res.ok);
}

module.exports = { KEY, ask, due, ownNumber, lateNight, list };
