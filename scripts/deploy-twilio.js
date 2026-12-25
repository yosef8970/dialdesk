'use strict';
// Deploys Dialjet to the owner's Twilio Functions service (tester list 6,
// item 4), for .github/workflows/deploy.yml. Uploads functions/*.js and the
// bundle (assets/dialdesk.private.js, from scripts/build-twilio.js) and the
// public picture files, keeps the live build's npm dependencies, builds, and
// makes the build live. Prints the build that was live before, for a
// rollback. Prints no keys.
//
//   node scripts/deploy-twilio.js            build and deploy
//   node scripts/deploy-twilio.js rollback B make build B live again
//
// Needs TWILIO_ACCOUNT_SID, TWILIO_API_KEY and TWILIO_API_SECRET (a Twilio
// API key made for GitHub). Optional DIALDESK_SERVICE (default "dialdesk").
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { TWILIO_ACCOUNT_SID: AC, TWILIO_API_KEY: KEY, TWILIO_API_SECRET: SECRET } = process.env;
const SERVICE = process.env.DIALDESK_SERVICE || 'dialdesk';
const API = 'https://serverless.twilio.com/v1';
const UP = 'https://serverless-upload.twilio.com/v1';

const auth = () => 'Basic ' + Buffer.from(`${KEY}:${SECRET}`).toString('base64');
async function call(method, url, body) {
  const init = { method, headers: { authorization: auth() } };
  if (body instanceof FormData) init.body = body;
  else if (body) { init.body = new URLSearchParams(body); }
  const r = await fetch(url, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Twilio said ${r.status} for ${method} ${url.replace(/\/(ZS|ZE|ZH|ZN|ZB|ZV|AC|PN)[0-9a-f]{32}/g, '/$1…')}: ${j.message || ''}`);
  return j;
}
const output = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };

// The files Twilio serves: [path, visibility, local file, content type].
const FUNCTIONS = [['/voice', 'protected', 'functions/voice.protected.js'], ['/shop', 'public', 'functions/shop.js']];
const ASSETS = [
  ['/dialdesk.js', 'private', 'assets/dialdesk.private.js', 'application/javascript'],
  ['/og-image.png', 'public', 'guide/og-image.png', 'image/png'],
  ['/favicon.svg', 'public', 'guide/favicon.svg', 'image/svg+xml'],
  ['/site-icon.ico', 'public', 'guide/favicon.ico', 'image/x-icon'],
  ['/apple-touch-icon.png', 'public', 'guide/apple-touch-icon.png', 'image/png'],
  ['/logo-512.png', 'public', 'guide/logo-512.png', 'image/png'],
  ['/logo-192.png', 'public', 'guide/logo-192.png', 'image/png'],
  ['/logo-32.png', 'public', 'guide/logo-32.png', 'image/png'],
  ['/logo-16.png', 'public', 'guide/logo-16.png', 'image/png'],
  ['/site.webmanifest', 'public', 'guide/site.webmanifest', 'application/manifest+json'],
  // Played by Twilio when Dialjet itself fails (owner, 7a): a kind line, not Twilio's error.
  ['/fallback.xml', 'public', 'guide/fallback.xml', 'text/xml'],
  // Dialjet's own two-note sound at the start of each call (owner, 6d).
  ['/chime.wav', 'public', 'guide/chime.wav', 'audio/wav'],
  ['/wait.wav', 'public', 'guide/wait.wav', 'audio/wav'],
];

// The number that rings Dialjet gets the fallback line (owner, 7a, C4).
// Only numbers whose voice address is this service's /voice are touched,
// and only their fallback. Never prints a phone number.
const CORE = 'https://api.twilio.com/2010-04-01';
async function setFallback(domain) {
  const want = `https://${domain}/fallback.xml`;
  const list = (await call('GET', `${CORE}/Accounts/${AC}/IncomingPhoneNumbers.json?PageSize=50`)).incoming_phone_numbers || [];
  const ours = (n) => { try { const u = new URL(String(n.voice_url || '')); return [domain, 'godialjet.com', 'www.godialjet.com', 'mydialdesk.com', 'www.mydialdesk.com'].includes(u.hostname) && /^\/voice\b/.test(u.pathname); } catch { return false; } };
  const mine = list.filter(ours);
  let changed = 0;
  for (const n of mine) {
    if (n.voice_fallback_url === want && String(n.voice_fallback_method).toUpperCase() === 'GET') continue;
    await call('POST', `${CORE}/Accounts/${AC}/IncomingPhoneNumbers/${n.sid}.json`, { VoiceFallbackUrl: want, VoiceFallbackMethod: 'GET' });
    changed++;
  }
  // Checked again after the change.
  const again = ((await call('GET', `${CORE}/Accounts/${AC}/IncomingPhoneNumbers.json?PageSize=50`)).incoming_phone_numbers || []).filter(ours);
  const ok = again.length > 0 && again.every((n) => n.voice_fallback_url === want);
  console.log(`fallback: ${ok ? 'ok' : 'not set'} (${again.length} number${again.length === 1 ? '' : 's'}, ${changed} changed)`);
}

async function find() {
  const svc = (await call('GET', `${API}/Services?PageSize=50`)).services.find((s) => s.unique_name === SERVICE);
  if (!svc) throw new Error(`No Twilio Functions service named "${SERVICE}"`);
  const envs = (await call('GET', `${API}/Services/${svc.sid}/Environments`)).environments;
  const env = envs.find((e) => e.unique_name === 'production') || envs[0];
  if (!env) throw new Error('The service has no environment');
  return { svc: svc.sid, env };
}

async function waitBuild(svc, b) {
  for (let i = 0; i < 60; i++) {
    const st = (await call('GET', `${API}/Services/${svc}/Builds/${b}/Status`)).status;
    if (st === 'completed') return;
    if (st === 'failed') throw new Error('The Twilio build failed');
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error('The Twilio build took too long');
}

async function live(svc, env, build) {
  await call('POST', `${API}/Services/${svc}/Environments/${env.sid}/Deployments`, { BuildSid: build });
}

async function deploy() {
  const { svc, env } = await find();
  const before = env.build_sid;
  if (!before) throw new Error('Nothing is live yet: deploy the first time by hand (README)');
  output('previous', before);
  output('domain', env.domain_name);
  console.log('live before:', before);
  const old = await call('GET', `${API}/Services/${svc}/Builds/${before}`);
  // Every path Twilio serves must still be there after the deploy.
  const have = new Set([...FUNCTIONS, ...ASSETS].map((x) => x[0]));
  for (const x of [...old.function_versions, ...old.asset_versions]) if (!have.has(x.path)) throw new Error(`The live build has ${x.path}, which this deploy does not know`);
  const fnBy = new Map(old.function_versions.map((x) => [x.path, x.function_sid]));
  const asBy = new Map(old.asset_versions.map((x) => [x.path, x.asset_sid]));
  const fv = [];
  for (const [p, vis, file] of FUNCTIONS) {
    const sid = fnBy.get(p);
    if (!sid) throw new Error(`No Twilio function for ${p}`);
    const fd = new FormData();
    fd.append('Path', p); fd.append('Visibility', vis);
    fd.append('Content', new Blob([fs.readFileSync(path.join(root, file))], { type: 'application/javascript' }), path.basename(file));
    fv.push((await call('POST', `${UP}/Services/${svc}/Functions/${sid}/Versions`, fd)).sid);
  }
  const av = [];
  for (const [p, vis, file, type] of ASSETS) {
    let sid = asBy.get(p);
    // A file added since the last deploy (like the logo sizes): make its asset first.
    if (!sid) {
      sid = (await call('POST', `${API}/Services/${svc}/Assets`, { FriendlyName: p.replace(/^\//, '') })).sid;
      console.log('new asset:', p);
    }
    const fd = new FormData();
    fd.append('Path', p); fd.append('Visibility', vis);
    fd.append('Content', new Blob([fs.readFileSync(path.join(root, file))], { type }), path.basename(file));
    av.push((await call('POST', `${UP}/Services/${svc}/Assets/${sid}/Versions`, fd)).sid);
  }
  const body = new URLSearchParams();
  for (const x of fv) body.append('FunctionVersions', x);
  for (const x of av) body.append('AssetVersions', x);
  body.append('Dependencies', JSON.stringify(old.dependencies));
  if (old.runtime) body.append('Runtime', old.runtime);
  const r = await fetch(`${API}/Services/${svc}/Builds`, { method: 'POST', headers: { authorization: auth() }, body });
  const b = await r.json();
  if (!r.ok) throw new Error(`Twilio did not start the build: ${b.message || r.status}`);
  await waitBuild(svc, b.sid);
  await live(svc, env, b.sid);
  output('build', b.sid);
  console.log('deployed:', b.sid);
  // The fallback never stops a deploy: a warning only.
  try { await setFallback(env.domain_name); } catch (e) { console.log('fallback: not set (' + String(e.message || e).replace(/\+?\d{10,}/g, '…').slice(0, 120) + ')'); }
}

async function rollback(build) {
  if (!/^ZB[0-9a-f]{32}$/.test(String(build))) throw new Error('rollback needs the previous build');
  const { svc, env } = await find();
  await live(svc, env, build);
  console.log('rolled back to:', build);
}

if (!AC || !KEY || !SECRET) { console.error('TWILIO_ACCOUNT_SID, TWILIO_API_KEY and TWILIO_API_SECRET are needed'); process.exit(1); }
// "domain": only tells the daily health check where the line is (7b).
async function domainOnly() { const { env } = await find(); output('domain', env.domain_name); console.log('domain: found'); }
(process.argv[2] === 'rollback' ? rollback(process.argv[3]) : process.argv[2] === 'domain' ? domainOnly() : deploy()).catch((e) => { console.error(String(e.message || e)); process.exit(1); });
