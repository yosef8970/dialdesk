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

async function main(argv, env, fetchImpl = globalThis.fetch) {
  const token = env.CLOUDFLARE_API_TOKEN; const account = String(env.CLOUDFLARE_ACCOUNT_ID || '');
  if (!token || !/^[0-9a-f]{32}$/.test(account)) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed');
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
  if (env.WORKER_SAVE) fs.writeFileSync(env.WORKER_SAVE, await current({ fetchImpl, token, account, name }));
  await put({ fetchImpl, token, account, name, code: workerCode(base, env.DIALDESK_VISITOR_KEY || '') });
  return 'worker updated';
}

if (require.main === module) {
  main(process.argv.slice(2), process.env).then((m) => console.log(m)).catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { main };
