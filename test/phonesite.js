'use strict';
// One pretend website with My phone, its stores and an email account (the
// owner's mail script, new or old), for test/phonenew.test.js.
const crypto = require('crypto');
const { createLiveWebApp } = require('../src/app');
const { createMemoryStore } = require('../src/shop/store');
const { hashPin } = require('../src/session');

const NOW = Date.parse('2027-01-04T15:00:00Z'); // a Monday, 10 in the morning
const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
const MAIL = [
  { id: 'aaaa1111', from: 'Avi Cohen <avi@example.com>', subject: 'Your <b>order</b> and the papers', date: NOW - 3600000, plain: 'Please look at the file. <script>x</script> The school needs it by Tuesday.', attachments: ['Form.pdf', 'party.jpg'], unread: true, to: 'me@example.com, Moshe Levy <moshe@example.com>', cc: 'office@example.com', star: false, count: 3, inbox: true },
  { id: 'bbbb2222', from: 'Evergreen <news@evergreen.example>', subject: 'Your login code', date: NOW - 7200000, plain: 'Your verification code is 482913. Do not share it.', attachments: [], unread: false, to: 'me@example.com', cc: '', star: true, count: 1, inbox: true },
  { id: 'cccc3333', from: 'Orange and Rockland <bills@power.example>', subject: 'Your bill is ready', date: NOW - 90000000, plain: 'Amount due: $184.20 by January 15.', attachments: [], unread: false, to: 'me@example.com', cc: '', star: false, count: 1, inbox: true },
];
function site({ old = false, mail = true, env = {}, route = {} } = {}) {
  const store = createMemoryStore(), sent = [], asked = [], now = { t: NOW };
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    asked.push(u);
    if (route[u.hostname]) return json(route[u.hostname](u, init));
    if (u.hostname === 'api.zinc.com') {
      if (u.pathname === '/search') return json({ status: 'completed', results: [['walmart', 599], ['target', 649]].map(([r, p]) => ({ url: `https://www.${r}.com/p/1`, retailer: r, title: 'Bounty Paper Towels 6 Rolls', price: p, available: true, brand: 'Bounty', stars: 4.6, num_reviews: 12850 })) });
      if (u.pathname === '/wallet/me') return json({ spendable_balance: 0, balance: 0, order_fee_cents: 100 });
    }
    if (u.hostname === 'script.google.com') {
      const q = init.method === 'POST' ? new URLSearchParams(init.body) : u.searchParams, op = q.get('op'), m = MAIL.find((x) => x.id === q.get('id'));
      if (op === 'list') return json({ ids: MAIL.map((x) => x.id), more: false, q: asked.q = q.get('q') });
      if (op === 'get') { const x = { ...m }; if (old) for (const k of ['to', 'cc', 'star', 'count', 'inbox']) delete x[k]; return json(x); }
      if (op === 'att') return json({ name: 'Form.pdf', type: 'application/pdf', size: 10, data: 'JVBERi0=' });
      if (old && !['reply', 'fwd', 'send', 'send2'].includes(op)) return json({ error: 'op' });
      if (op === 'thread') return json({ msgs: [{ id: 'aaaa0000', from: 'Me <me@example.com>', date: NOW - 9e6, plain: 'Did you send it?' }, { id: m.id, from: m.from, date: m.date, plain: m.plain }] });
      sent.push(Object.fromEntries(q));
      return json({ ok: true });
    }
    return json({}, 404);
  };
  const e = { DIALDESK_BASE_URL: 'https://dd.example', DIALDESK_SESSION_SECRET: crypto.randomBytes(32).toString('hex'), DIALDESK_PIN_HASH: hashPin('48291573'), ...(mail ? { DIALDESK_MAIL_URL: 'https://script.google.com/macros/s/x/exec', DIALDESK_MAIL_SECRET: 's' } : {}), ...env };
  const web = createLiveWebApp(e, { store, fetchImpl, client: null, log: () => {}, now: () => now.t });
  const s = { store, sent, asked, now, cookie: '', k: '' };
  s.full = async (params) => { const o = await web.handle({ params: { p: 'apps', k: s.k, ...params }, cookie: s.cookie }); if (o.setCookie) s.cookie = o.setCookie; s.k = (o.body.match(/name="k" value="([^"]+)"/) || [])[1] || s.k; return o.body; };
  s.go = async (params) => { const b = await s.full(params), m = b.match(/<section class="myph[\s\S]*?<\/section>/); return m ? m[0] : b; };
  s.login = () => s.go({ a: 'login', pin: '48291573' });
  return s;
}
const signed = async (o) => { const s = site(o); await s.login(); return s; };
module.exports = { site, signed, NOW, MAIL };
