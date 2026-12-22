'use strict';
// Updates the Cloudflare Worker that puts the website on the owner's domain
// (src/worker-code.js), for .github/workflows/deploy.yml. Changes only the
// Worker's code: its routes, domain and settings stay as they are.
// Needs CLOUDFLARE_API_TOKEN (Workers Scripts: Edit) and CLOUDFLARE_ACCOUNT_ID.
//   node scripts/deploy-worker.js <twilio domain> [worker name, default mydialdesk]
const { workerCode } = require('../src/worker-code');
const { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT } = process.env;
const base = 'https://' + String(process.argv[2] || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const name = process.argv[3] || 'mydialdesk';
(async () => {
  if (!TOKEN || !/^[0-9a-f]{32}$/.test(String(ACCOUNT || ''))) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed');
  if (!/^https:\/\/[a-z0-9-]+\.twil\.io$/.test(base)) throw new Error('the Twilio address is needed');
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ main_module: 'worker.js' })], { type: 'application/json' }));
  fd.append('worker.js', new Blob([workerCode(base)], { type: 'application/javascript+module' }), 'worker.js');
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/${encodeURIComponent(name)}/content`, { method: 'PUT', headers: { authorization: `Bearer ${TOKEN}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(`Cloudflare said ${r.status}: ${(j.errors || []).map((e) => e.message).join('; ')}`);
  console.log('worker updated');
})().catch((e) => { console.error(e.message); process.exit(1); });
