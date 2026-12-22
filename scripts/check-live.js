'use strict';
// After a deploy (tester list 6, item 4): the public homepage on the owner's
// domain, and one test call path through the try-it phone on the Twilio
// site (made-up data, nothing real is reached, no Twilio charge). Exits 1
// on any problem.
//   node scripts/check-live.js <twilio domain> [public site, default https://mydialdesk.com]
const TW = 'https://' + String(process.argv[2] || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const SITE = (process.argv[3] || 'https://mydialdesk.com').replace(/\/$/, '');
const news = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'whatsnew.json'), 'utf8'));

async function get(url, init) {
  for (let i = 0; i < 4; i++) {
    try {
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000);
      const r = await fetch(url, { ...init, signal: ac.signal, headers: { 'user-agent': 'dialdesk-deploy-check', ...(init && init.headers) } });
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
  let r = await get(`${SITE}/?deploycheck=${Date.now()}`);
  let html = await r.text();
  if (r.status !== 200 || !/<title>[^<]*Dialdesk/.test(html)) fail(`${SITE}/ answered ${r.status} without the Dialdesk homepage`);
  const newest = news[0].text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (!html.includes(newest)) fail(`${SITE}/ does not show the newest What's new line yet`);
  console.log('homepage: ok');
  r = await get(`${TW}/shop?p=guide`);
  if (r.status !== 200) fail(`the Twilio site answered ${r.status}`);
  // A test call: the greeting, the demo PIN, then 1 opens email.
  let c = await tryCall({});
  if (!/Enter your PIN/.test(c.say || '')) fail('the test call did not ask for the PIN');
  c = await tryCall({ id: c.id, next: c.next, digits: '123456' });
  if (!/welcome to Dialdesk/i.test(c.say || '')) fail('the test call did not accept the demo PIN');
  c = await tryCall({ id: c.id, next: c.next, digits: '1' });
  if (!/email|Rivka|message/i.test(c.say || '')) fail('the test call did not open email');
  console.log('test call: ok');
})().catch((e) => { console.error('live check failed:', e.message); process.exit(1); });
