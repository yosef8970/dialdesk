'use strict';
// Standalone HTTPS-behind-proxy server (e.g. Render) for the same call flow.
// Validates X-Twilio-Signature on every request before doing anything.
const http = require('http');
const { createApp, createLiveApp } = require('./src/app');
const { validate } = require('./src/twilio-signature');
const { createAdmin } = require('./src/admin');

function createServer(env, opts = {}) {
  // opts.live: the same as the live line, the website's saved settings apply.
  const app = opts.live ? createLiveApp(env, opts) : createApp(env, opts);
  const base = String(env.DIALDESK_BASE_URL).replace(/\/$/, '');
  const admin = createAdmin(env, opts);
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'GET' && u.pathname === '/health') { res.writeHead(200); return res.end('ok'); }
    if (u.pathname.startsWith('/settings')) {
      if (req.method === 'GET') return admin.handle(req, res, u, '');
      let b = '';
      req.on('data', (c) => { b += c; if (b.length > 8 * 1024) req.destroy(); });
      req.on('end', () => admin.handle(req, res, u, b));
      return;
    }
    if (req.method !== 'POST' || u.pathname !== '/voice') { res.writeHead(404); return res.end(); }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 64 * 1024) req.destroy(); });
    req.on('end', async () => {
      const params = Object.fromEntries(new URLSearchParams(body));
      const fullUrl = base + u.pathname + u.search;
      if (!validate(env.TWILIO_AUTH_TOKEN, req.headers['x-twilio-signature'], fullUrl, params)) {
        console.log(JSON.stringify({ dialdesk: 'reject', reason: 'signature' }));
        res.writeHead(403); return res.end();
      }
      const xml = await app.handle({ ...params, t: u.searchParams.get('t') || undefined, p: u.searchParams.get('p') || undefined });
      res.writeHead(200, { 'Content-Type': 'text/xml' });
      res.end(xml);
    });
  });
}

if (require.main === module) {
  createServer(process.env).listen(Number(process.env.PORT || 8080));
}

module.exports = { createServer };
