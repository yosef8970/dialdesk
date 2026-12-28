'use strict';
// Updates the Cloudflare Worker that puts the website on the owner's domain
// (src/worker-code.js), for .github/workflows/deploy.yml. Changes only the
// Worker's code: its routes, domain and settings stay as they are.
// Needs CLOUDFLARE_API_TOKEN (Workers Scripts: Edit) and CLOUDFLARE_ACCOUNT_ID.
//   node scripts/deploy-worker.js <twilio domain> [worker name]
//     saves the Worker that was live (WORKER_SAVE, a file) first, then
//     puts up the new one.
//   node scripts/deploy-worker.js rollback <saved file> [worker name]
//     puts the saved Worker back (when the live check fails afterwards).
const fs = require('fs');
const { workerCode } = require('../src/worker-code');

const API = (account, name) => `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${encodeURIComponent(name)}`;

async function put({ fetchImpl, token, account, name, code }) {
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ main_module: 'worker.js' })], { type: 'application/json' }));
  fd.append('worker.js', new Blob([code], { type: 'application/javascript+module' }), 'worker.js');
  const r = await fetchImpl(`${API(account, name)}/content`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(`Cloudflare said ${r.status}: ${(j.errors || []).map((e) => e.message).join('; ')}`);
}

// The code that is live now, so it can be put back.
async function current({ fetchImpl, token, account, name }) {
  const r = await fetchImpl(`${API(account, name)}/content/v2`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`could not save the live Worker first (Cloudflare said ${r.status})`);
  const code = await r.text();
  if (!code || code.length < 100) throw new Error('could not save the live Worker first (it came back empty)');
  return code;
}

// Keys that cannot work: exit code 3, so the workflow leaves the Worker
// alone and does not roll back the phone line for it.
class KeysError extends Error {}
// The demo's visitor key, from the Twilio settings (so the Worker and the
// site use the same one). Empty when it is not there.
async function visitorKeyFromTwilio(env, fetchImpl) {
  const { TWILIO_API_KEY: key, TWILIO_API_SECRET: secret } = env;
  if (!key || !secret) return '';
  const API = 'https://serverless.twilio.com/v1';
  const get = async (u) => { const r = await fetchImpl(u, { headers: { authorization: 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64') } }); if (!r.ok) throw new Error('twilio ' + r.status); return r.json(); };
  try {
    const svc = (await get(`${API}/Services?PageSize=50`)).services.find((x) => x.unique_name === (env.DIALDESK_SERVICE || 'dialdesk'));
    if (!svc) return '';
    const envs = (await get(`${API}/Services/${svc.sid}/Environments`)).environments;
    const e = envs.find((x) => x.unique_name === 'production') || envs[0];
    if (!e) return '';
    const vars = (await get(`${API}/Services/${svc.sid}/Environments/${e.sid}/Variables?PageSize=100`)).variables || [];
    const v = vars.find((x) => x.key === 'DIALDESK_VISITOR_KEY');
    return v && /^[0-9a-f]{32,128}$/i.test(String(v.value || '')) ? String(v.value) : '';
  } catch { return ''; }
}

async function main(argv, env, fetchImpl = globalThis.fetch) {
  // Copied keys often carry a space or a line break.
  const token = String(env.CLOUDFLARE_API_TOKEN || '').trim();
  const account = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim().toLowerCase();
  if (!token) throw new KeysError('CLOUDFLARE_API_TOKEN is empty on GitHub\'s Secrets page');
  if (!/^[0-9a-f]{32}$/.test(account)) throw new KeysError(`CLOUDFLARE_ACCOUNT_ID on GitHub's Secrets page is not a Cloudflare account ID (it should be 32 letters and numbers, 0-9 and a-f; this one has ${account.length} characters${/[^0-9a-f]/.test(account) ? ' and other characters' : ''})`);
  if (argv[0] === 'rollback') {
    const file = argv[1]; const name = argv[2] || 'mydialdesk';
    const code = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (!code) throw new Error('no saved Worker to put back');
    await put({ fetchImpl, token, account, name, code });
    return 'worker rolled back';
  }
  const base = 'https://' + String(argv[0] || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const name = argv[1] || 'mydialdesk';
  if (!/^https:\/\/[a-z0-9-]+\.twil\.io$/.test(base)) throw new Error('the Twilio address is needed');
  let live;
  try { live = await current({ fetchImpl, token, account, name }); } catch (e) {
    // 401 or 403: the token cannot read the Worker, so nothing is changed.
    if (/said (400|401|403|404)\b/.test(e.message)) throw new KeysError(`${e.message}; check that the Cloudflare token has "Workers Scripts: Edit" and the Worker is named ${name}`);
    throw e;
  }
  if (env.WORKER_SAVE) fs.writeFileSync(env.WORKER_SAVE, live);
  const vk = String(env.DIALDESK_VISITOR_KEY || '').trim() || await visitorKeyFromTwilio(env, fetchImpl);
  // WORKER_MOVED: "old.com,www.old.com>new.com": page visits to the old
  // addresses move to the same page on the new one (Dialjet, Part 0).
  const moved = {};
  const [olds, to] = String(env.WORKER_MOVED || '').split('>');
  if (to) for (const h of olds.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) moved[h] = to.trim().toLowerCase();
  await put({ fetchImpl, token, account, name, code: workerCode(base, vk, { moved }) });
  const notes = await attachDomains({ fetchImpl, token, account, name, hosts: String(env.WORKER_DOMAINS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean) });
  notes.push(await setTimer({ fetchImpl, token, account, name }));
  return ['worker updated', ...notes].join('\n');
}

// The free timer for reminder calls: every 10 minutes (Cloudflare's free
// plan allows 5 timers). Any timer already there stays. Never fails the
// deploy: without it, reminders are only checked every few hours.
const TIMER = '*/10 * * * *';
async function setTimer({ fetchImpl, token, account, name }) {
  const url = `${API(account, name)}/schedules`;
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const why = 'reminder calls will be late until it is on. Give the Cloudflare token "Workers Scripts: Edit".';
  try {
    const r = await fetchImpl(url, { headers });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return `timer: could not be read (Cloudflare said ${r.status}); ${why}`;
    const have = ((j.result && j.result.schedules) || []).map((x) => ({ cron: String(x.cron) }));
    if (have.some((x) => x.cron === TIMER)) return 'timer: already on';
    const w = await fetchImpl(url, { method: 'PUT', headers, body: JSON.stringify([...have, { cron: TIMER }]) });
    return w.ok ? 'timer: turned on, every 10 minutes' : `timer: could not be turned on (Cloudflare said ${w.status}); ${why}`;
  } catch { return `timer: Cloudflare did not answer; ${why}`; }
}

// The new address (owner, Part 0: godialjet.com and www.godialjet.com) on
// the same Worker, as Cloudflare "custom domains". Only for a domain that
// is in this Cloudflare account; any other is skipped without a word, so
// other people's copies are never touched. A token that may not do it
// changes nothing and says exactly which permission to add. Never fails
// the deploy.
async function attachDomains({ fetchImpl, token, account, name, hosts }) {
  const out = [];
  if (!hosts.length) return out;
  const cf = async (path, opt = {}) => {
    const r = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, { ...opt, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(opt.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok && j.success !== false, status: r.status, j };
  };
  let have;
  try { have = await cf(`/accounts/${account}/workers/domains?service=${encodeURIComponent(name)}`); } catch { return ['domains: Cloudflare did not answer; nothing changed']; }
  if (!have.ok) return [`domains: the token cannot read the Worker's domains (Cloudflare said ${have.status}). To let the deploy add them, give the token "Account > Workers Scripts > Edit" and, for the zone, "Zone > Workers Routes > Edit", "Zone > DNS > Edit" and "Zone > Zone > Read".`];
  const on = new Set((have.j.result || []).map((d) => String(d.hostname || '').toLowerCase()));
  for (const host of hosts) {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) continue;
    if (on.has(host)) { out.push(`domains: ${host} is already on the Worker`); continue; }
    const zoneName = host.split('.').slice(-2).join('.');
    const z = await cf(`/zones?name=${encodeURIComponent(zoneName)}&account.id=${account}`).catch(() => null);
    if (!z || !z.ok) { out.push(`domains: could not look up ${zoneName} (Cloudflare said ${z ? z.status : 'nothing'}). Give the token "Zone > Zone > Read" for ${zoneName}.`); continue; }
    const zone = (z.j.result || [])[0];
    if (!zone) { out.push(`domains: ${zoneName} is not in this Cloudflare account, or the token cannot see it. Add ${zoneName} to Cloudflare (Add a domain), and give the token "Zone > Zone > Read" and "Zone > Workers Routes > Edit" for it.`); continue; }
    const r = await cf(`/accounts/${account}/workers/domains`, { method: 'PUT', body: JSON.stringify({ hostname: host, service: name, zone_id: zone.id, environment: 'production' }) }).catch(() => null);
    if (r && r.ok) out.push(`domains: added ${host}`);
    else out.push(`domains: could not add ${host} (Cloudflare said ${r ? r.status : 'nothing'}: ${r && r.j && r.j.errors ? r.j.errors.map((e) => e.message).join('; ').slice(0, 200) : ''}). Give the token "Zone > Workers Routes > Edit" and "Zone > DNS > Edit" for ${zoneName}.`);
  }
  return out;
}

if (require.main === module) {
  main(process.argv.slice(2), process.env).then((m) => console.log(m)).catch((e) => { console.error(e.message); process.exit(e instanceof KeysError ? 3 : 1); });
}
module.exports = { main, KeysError, attachDomains, setTimer, TIMER };
