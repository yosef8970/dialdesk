'use strict';
// After a deploy (tester list 6, item 4): the public homepage on the owner's
// domain, and one test call path through the try-it phone on the Twilio
// site (made-up data, nothing real is reached, no Twilio charge). Exits 1
// on any problem.
//   node scripts/check-live.js <twilio domain> [public site, default https://godialjet.com]
const TW = 'https://' + String(process.argv[2] || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const SITE = (process.argv[3] || 'https://godialjet.com').replace(/\/$/, '');
const news = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'whatsnew.json'), 'utf8'));

async function get(url, init) {
  for (let i = 0; i < 4; i++) {
    try {
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000);
      const r = await fetch(url, { ...init, signal: ac.signal, headers: { 'user-agent': 'dialjet-deploy-check', ...(init && init.headers) } });
      clearTimeout(t);
      if (r.status < 500) return r;
    } catch { /* try again */ }
    await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
  }
  throw new Error(`${url} did not answer`);
}
const fail = (m) => { throw new Error(m); };

async function tryCall(body) {
  const r = await get(`${TW}/shop`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ a: 'try', ...body }) });
  if (r.status !== 200) fail(`the test call answered ${r.status}`);
  return r.json();
}

(async () => {
  // The homepage, past the edge copy (a ?query is never kept at the edge).
  // The old address moves page visits to the new one (Dialjet, Part 0). If
  // the new address is not connected yet, that is a warning, not a failure:
  // the page itself is then checked on the Twilio site.
  const q = `/?deploycheck=${Date.now()}`;
  let r = await get(`${SITE}${q}`, { redirect: 'manual' });
  let where = SITE;
  if (r.status === 301 || r.status === 302) {
    const to = String(r.headers.get('location') || '');
    if (!/^https:\/\/godialjet\.com\//.test(to)) fail(`${SITE}/ moves to an unexpected address: ${to.slice(0, 80)}`);
    console.log('old address: moves to godialjet.com');
    try { r = await get(to); where = 'https://godialjet.com'; } catch { r = null; }
    if (!r || r.status !== 200) { console.log('::warning::godialjet.com did not answer yet; checking the page on the Twilio site'); r = await get(`${TW}/shop?p=guide&deploycheck=${Date.now()}`); where = TW; }
  }
  let html = await r.text();
  if (r.status !== 200 || !/<title>[^<]*Dial(jet|desk)/.test(html)) fail(`${where}/ answered ${r.status} without the homepage`);
  const newest = news[0].text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (!html.includes(newest)) fail(`${SITE}/ does not show the newest What's new line yet`);
  console.log('homepage: ok');
  r = await get(`${TW}/shop?p=guide`);
  if (r.status !== 200) fail(`the Twilio site answered ${r.status}`);
  // A test call: the greeting, the demo PIN, then 1 opens email.
  let c = await tryCall({});
  if (!/Enter your PIN/.test(c.say || '')) fail('the test call did not ask for the PIN');
  c = await tryCall({ id: c.id, next: c.next, digits: '123456' });
  if (!/welcome to Dial ?(jet|desk)/i.test(c.say || '')) fail('the test call did not accept the demo PIN');
  c = await tryCall({ id: c.id, next: c.next, digits: '1' });
  if (!/email|Rivka|message/i.test(c.say || '')) fail('the test call did not open email');
  console.log('test call: ok');
  // The version that answers the phone is this commit, with today's data (owner, Dec 28).
  const want = String(process.env.GITHUB_SHA || '').slice(0, 7);
  r = await get(`${TW}/shop?p=version&deploycheck=${Date.now()}`);
  const v = r.status === 200 ? JSON.parse(await r.text()) : {};
  if (want && v.commit !== want) fail(`the live line runs ${v.commit || 'an unknown version'}, not ${want}`);
  if (!(v.stores >= 9000 && v.shuls >= 4000 && v.trips >= 400)) fail(`the live line has too little data: ${JSON.stringify(v)}`);
  console.log(`live version: ${v.commit} built ${v.built}, ${v.stores} stores, ${v.shuls} shuls, ${v.trips} trips, ${v.workMincha} workplace Mincha`);
})().catch((e) => { console.error('live check failed:', e.message); process.exit(1); });
