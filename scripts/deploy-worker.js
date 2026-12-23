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
  await put({ fetchImpl, token, account, name, code: workerCode(base, vk) });
  return 'worker updated';
}

if (require.main === module) {
  main(process.argv.slice(2), process.env).then((m) => console.log(m)).catch((e) => { console.error(e.message); process.exit(e instanceof KeysError ? 3 : 1); });
}
module.exports = { main, KeysError };
