'use strict';
// The free Cloudflare Worker that puts the website on the owner's own
// domain. It only passes pages to and from the Twilio site, and changes the
// Twilio address in links to the owner's domain. It keeps nothing.
// More public pages ({ '/path': 'page name' }), from src/shop/pages.js.
function extraPages() {
  try { const x = require('./shop/pages').PUBLIC_PAGES; return x && typeof x === 'object' ? x : {}; } catch { return {}; }
}
// moved: { 'old.host': 'new.host' }, only for the owner's own Worker
// (scripts/deploy-worker.js, WORKER_MOVED); the copy on the Connections
// page has none.
function workerCode(twilioBase, visitorKey = '', { moved = {} } = {}) {
  const MOVED_HOSTS = {};
  for (const [a, b] of Object.entries(moved || {})) if (/^[a-z0-9.-]+$/.test(a) && /^[a-z0-9.-]+$/.test(b)) MOVED_HOSTS[a] = b;
  const EXTRA = extraPages();
  const EXTRA_PUBLIC = Object.keys(EXTRA).filter((k) => /^\/[a-z0-9-]+$/.test(k) && /^[a-z0-9-]+$/.test(EXTRA[k]));
  const vk = /^[0-9a-f]{32,128}$/.test(String(visitorKey)) ? visitorKey : '';
  return `// My Dialjet on my own web address. Paste this in a Cloudflare Worker.
const SITE = '${twilioBase}';
// Signs each visitor's address for the try-it phone's per-visitor limit
// (an HMAC, so the address cannot be faked straight to Twilio).
const VISITOR_KEY = '${vk}';
async function visitorProof(ip) {
  if (!VISITOR_KEY || !ip) return '';
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(VISITOR_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode('dd-visitor:' + ip)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}
// The timer for reminder calls (free; a Cron Trigger every 10 minutes set
// by scripts/deploy-worker.js). When something is due soon it looks again
// each minute. Once an hour it also runs the slower checks.
async function timerProof() {
  if (!VISITOR_KEY) return '';
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(VISITOR_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode('dd-timer')));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}
async function timer(at) {
  const proof = await timerProof();
  const look = async (q) => {
    try { const r = await fetch(SITE + '/shop?p=tick' + q, { headers: proof ? { 'x-dd-timer': proof } : {} }); return (await r.text()).slice(0, 20); } catch { return 'error'; }
  };
  const start = Date.now();
  let said = await look('&r=1');
  for (let i = 1; i < 10 && (said === 'soon' || said === 'error'); i++) {
    await new Promise((ok) => setTimeout(ok, Math.max(0, start + i * 60000 - Date.now())));
    said = await look('&r=1');
  }
  if (new Date(at).getUTCMinutes() < 10) await look('');
}
// A friendly page for an address that does not exist.
const NOT_FOUND = ${JSON.stringify(require('./shop/pages').notFound())};
// Safe headers on every page and file.
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'strict-transport-security': 'max-age=31536000' };
// Public pages kept at Cloudflare's edge: fresh for 5 minutes, then served at
// once while a new copy loads in the background (kept up to a day). Only
// these exact public addresses, only plain GET with no ?query (or only
// tracking names like ?ref= or ?utm_source=), never /shop, never a form,
// and never a page that sets a cookie.
const PUBLIC = new Set(['/', '/guide', '/how-it-works', '/gmail-on-a-kosher-phone', '/landline', '/llms.txt', '/sitemap.xml', '/robots.txt', ...${JSON.stringify(EXTRA_PUBLIC)}]);
const EXTRA_PAGES = new Set(${JSON.stringify(EXTRA_PUBLIC)});
const FRESH_S = 300;
const KEEP_S = 86400;
const BROWSER = 'public, max-age=' + FRESH_S + ', stale-while-revalidate=' + KEEP_S;
async function edge(request, url, ctx) {
  const cache = caches.default;
  const key = new Request(url.origin + url.pathname);
  const load = async () => {
    // A plain request: no cookies or sign-in go to the private site.
    const res = await handle(new Request(key.url, { headers: { 'user-agent': request.headers.get('user-agent') || '' } }));
    // A 301 (only /guide, which moved to /) is kept too.
    if ((res.status === 200 || res.status === 301) && !res.headers.has('set-cookie')) {
      const keep = new Response(res.clone().body, res);
      keep.headers.set('cache-control', 'public, max-age=' + KEEP_S);
      keep.headers.set('x-edge-saved', String(Date.now()));
      ctx.waitUntil(cache.put(key, keep));
    }
    return res;
  };
  let res = await cache.match(key);
  let how = 'hit';
  if (res) {
    if (Date.now() - Number(res.headers.get('x-edge-saved') || 0) > FRESH_S * 1000) { how = 'stale'; ctx.waitUntil(load().catch(() => null)); }
  } else { how = 'miss'; res = await load(); }
  const out = new Response(res.body, res);
  out.headers.delete('x-edge-saved');
  out.headers.set('x-edge-cache', how);
  if (res.status === 200) out.headers.set('cache-control', BROWSER);
  return out;
}
// Names that links from other sites add (Product Hunt, Facebook, Google
// ads, email campaigns). They change nothing on the page.
const TRACKING = /^(utm_[a-z0-9_]+|ref|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i;
function onlyTracking(url) {
  for (const k of url.searchParams.keys()) if (!TRACKING.test(k)) return false;
  return true;
}
// /Landline, /landline/ and /index.html go to the one clean address.
function cleanPath(path) {
  const p = path.toLowerCase().replace(/[/]+$/, '') || '/';
  return p === '/index.html' ? '/' : p;
}
const TEXT = { 'content-type': 'text/plain; charset=utf-8', ...SAFE };
// The old name's addresses moved to the new one (owner, Part 0). A plain page visit to an old
// address moves to the same address on the new one. Forms (POST) are
// served where they are, so nothing that posts to the old address breaks. Other people's own copies of this site
// get no move rules (MOVED is empty unless the deploy sets WORKER_MOVED).
const MOVED = ${JSON.stringify(MOVED_HOSTS)};
function movedTo(url, method) {
  const to = MOVED[url.hostname.toLowerCase()];
  if (!to || (method !== 'GET' && method !== 'HEAD')) return null;
  // Every page visit moves, with its path and query (owner, Part 8), but
  // robots.txt stays so search engines can still read the old site's.
  if (url.pathname.toLowerCase() === '/robots.txt') return null;
  // Machine pages (the timer, the chat and login helpers) are served where
  // they are, so a helper or timer still set to the old address keeps working.
  if (/^(tick|chatjob|chatsync|sitejob|siteres)$/.test(url.searchParams.get('p') || '')) return null;
  return 'https://' + to + url.pathname + url.search;
}
export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(timer(event.scheduledTime)); },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const m = request.method;
    if (m !== 'GET' && m !== 'HEAD' && m !== 'POST') return new Response('Method not allowed', { status: 405, headers: { ...TEXT, allow: 'GET, HEAD, POST' } });
    const moved = movedTo(url, m);
    if (moved) return new Response(null, { status: 301, headers: { location: moved, 'cache-control': 'public, max-age=86400', ...SAFE } });
    const clean = cleanPath(url.pathname);
    // /guide moved to the homepage (one hop, even from /Guide/).
    if (clean !== url.pathname && (PUBLIC.has(clean) || clean === '/shop')) return new Response(null, { status: 301, headers: { location: url.origin + (clean === '/guide' ? '/' : clean) + url.search, ...SAFE } });
    // The PIN is typed only in the sign-in form (sent in the form body),
    // never in the address, where the browser would keep it in its history.
    if (url.pathname === '/shop' && (url.searchParams.has('pin') || url.searchParams.has('PIN'))) return new Response('Please sign in with the form on your Dialjet website. Your PIN never goes in the address.', { status: 400, headers: TEXT });
    // A form sent to a public page just shows that page.
    if (m === 'POST' && PUBLIC.has(url.pathname)) return handle(new Request(url.origin + url.pathname, { headers: { 'user-agent': request.headers.get('user-agent') || '' } }));
    if ((m === 'GET' || m === 'HEAD') && (!url.search || onlyTracking(url)) && PUBLIC.has(url.pathname)) return edge(request, url, ctx);
    return handle(request);
  },
};
async function handle(request) {
    const url = new URL(request.url);
    const mine = url.origin;
    // Files for search engines and AI tools.
    const FILES = { '/robots.txt': ['robots', 'text/plain'], '/sitemap.xml': ['sitemap', 'application/xml'], '/llms.txt': ['llms', 'text/plain'], '/${require('./shop/host').INDEXNOW_KEY}.txt': ['indexnow', 'text/plain'] };
    const file = FILES[url.pathname];
    // The share picture and the site icons.
    const PICS = { '/og-image.png': 'image/png', '/favicon.ico': 'image/x-icon', '/favicon.svg': 'image/svg+xml', '/apple-touch-icon.png': 'image/png', '/logo-512.png': 'image/png', '/logo-192.png': 'image/png', '/logo-32.png': 'image/png', '/logo-16.png': 'image/png', '/site.webmanifest': 'application/manifest+json' };
    if (PICS[url.pathname]) {
      // Twilio keeps the name /favicon.ico for itself, so the icon is stored as /site-icon.ico.
      const r = await fetch(SITE + (url.pathname === '/favicon.ico' ? '/site-icon.ico' : url.pathname));
      return new Response(r.body, { status: r.status, headers: { 'content-type': PICS[url.pathname], 'cache-control': 'public, max-age=86400', ...SAFE } });
    }
    if (file) {
      const r = await fetch(SITE + '/shop?p=' + file[0]);
      return new Response(await r.text(), { status: r.status, headers: { 'content-type': file[1] + '; charset=utf-8', 'cache-control': 'public, max-age=3600', ...SAFE } });
    }
    // Short public pages that answer common questions.
    const PAGES = { '/gmail-on-a-kosher-phone': 'gmail', '/landline': 'landline', '/how-it-works': 'how', ...${JSON.stringify(Object.fromEntries(EXTRA_PUBLIC.map((k) => [k, EXTRA[k]])))} };
    // /guide moved to the home page for good. (The Twilio site's own
    // /shop?p=guide still shows the guide.)
    if (url.pathname === '/guide') return new Response(null, { status: 301, headers: { ...SAFE, location: url.origin + '/' + url.search, 'cache-control': 'public, max-age=86400' } });
    // The home page shows the public guide; /shop is my private site.
    const guide = url.pathname === '/';
    const pg = PAGES[url.pathname];
    if (!guide && !pg && url.pathname !== '/shop') return new Response(NOT_FOUND, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=600', ...SAFE } });
    // A form sent to a public page goes to the private site as it is, so
    // the page name is never given twice (in the link and in the form).
    const post = request.method === 'POST';
    // The visitor's address, so the try-it phone can limit each visitor (it
    // is only hashed, never kept).
    const fwd = new Headers(request.headers);
    const vip = request.headers.get('cf-connecting-ip') || '';
    fwd.set('x-dd-visitor', vip);
    const vproof = await visitorProof(vip);
    if (vproof) fwd.set('x-dd-proof', vproof); else fwd.delete('x-dd-proof');
    const res = await fetch(SITE + (post ? '/shop' : pg ? '/shop?p=' + pg : guide ? '/shop?p=guide' : url.pathname + url.search), {
      method: request.method,
      headers: fwd,
      body: request.method === 'POST' ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    });
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(SAFE)) headers.set(k, v);
    const loc = headers.get('location');
    if (loc) headers.set('location', loc.split(SITE).join(mine));
    if (!(headers.get('content-type') || '').includes('text/html')) return new Response(res.body, { status: res.status, headers });
    const text = (await res.text()).split(SITE).join(mine);
    headers.delete('content-length');
    return new Response(text, { status: res.status, headers });
}
`;
}
module.exports = { workerCode };
