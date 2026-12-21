'use strict';
// The free Cloudflare Worker that puts the website on the owner's own
// domain. It only passes pages to and from the Twilio site, and changes the
// Twilio address in links to the owner's domain. It keeps nothing.
function workerCode(twilioBase) {
  return `// My Dialdesk on my own web address. Paste this in a Cloudflare Worker.
const SITE = '${twilioBase}';
// A friendly page for an address that does not exist.
const NOT_FOUND = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page not found | Dialdesk</title><style>:root{color-scheme:light dark}body{margin:0;font:18px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;background:light-dark(#fff,#141416);color:light-dark(#18181b,#f1f1f3)}main{max-width:640px;margin:0 auto;padding:clamp(32px,8vw,96px) max(5vw,16px)}h1{font-size:clamp(30px,6vw,44px);line-height:1.1;margin:0 0 12px}p{color:light-dark(#55555c,#b4b4bc)}ul{list-style:none;padding:0;margin:24px 0 0;display:grid;gap:10px}a{display:inline-block;color:light-dark(#1f6fd1,#7db3ff);font-weight:600;padding:6px 0}.b{background:#b3121c;color:#fff;text-decoration:none;border-radius:10px;padding:12px 20px}</style></head><body><main><h1>This page doesn&#39;t exist</h1><p>The address may be mistyped, or the page has moved.</p><ul><li><a class="b" href="/">Go to the homepage</a></li><li><a href="/how-it-works">How Dialdesk works</a></li><li><a href="/#steps">Set up your own Dialdesk</a></li></ul></main></body></html>';
// Safe headers on every page and file.
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'strict-transport-security': 'max-age=31536000' };
// Public pages kept at Cloudflare's edge: fresh for 5 minutes, then served at
// once while a new copy loads in the background (kept up to a day). Only
// these exact public addresses, only plain GET with no ?query (or only
// tracking names like ?ref= or ?utm_source=), never /shop, never a form,
// and never a page that sets a cookie.
const PUBLIC = new Set(['/', '/guide', '/how-it-works', '/gmail-on-a-kosher-phone', '/landline', '/llms.txt', '/sitemap.xml', '/robots.txt']);
const FRESH_S = 300;
const KEEP_S = 86400;
const BROWSER = 'public, max-age=' + FRESH_S + ', stale-while-revalidate=' + KEEP_S;
async function edge(request, url, ctx) {
  const cache = caches.default;
  const key = new Request(url.origin + url.pathname);
  const load = async () => {
    // A plain request: no cookies or sign-in go to the private site.
    const res = await handle(new Request(key.url, { headers: { 'user-agent': request.headers.get('user-agent') || '' } }));
    if (res.status === 200 && !res.headers.has('set-cookie')) {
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
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const m = request.method;
    if (m !== 'GET' && m !== 'HEAD' && m !== 'POST') return new Response('Method not allowed', { status: 405, headers: { ...TEXT, allow: 'GET, HEAD, POST' } });
    const clean = cleanPath(url.pathname);
    if (clean !== url.pathname && (PUBLIC.has(clean) || clean === '/shop')) return new Response(null, { status: 301, headers: { location: url.origin + clean + url.search, ...SAFE } });
    // The PIN is typed only in the sign-in form (sent in the form body),
    // never in the address, where the browser would keep it in its history.
    if (url.pathname === '/shop' && (url.searchParams.has('pin') || url.searchParams.has('PIN'))) return new Response('Please sign in with the form on your Dialdesk website. Your PIN never goes in the address.', { status: 400, headers: TEXT });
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
    const FILES = { '/robots.txt': ['robots', 'text/plain'], '/sitemap.xml': ['sitemap', 'application/xml'], '/llms.txt': ['llms', 'text/plain'] };
    const file = FILES[url.pathname];
    // The share picture and the site icons.
    const PICS = { '/og-image.png': 'image/png', '/favicon.ico': 'image/x-icon', '/favicon.svg': 'image/svg+xml', '/apple-touch-icon.png': 'image/png' };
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
    const PAGES = { '/gmail-on-a-kosher-phone': 'gmail', '/landline': 'landline', '/how-it-works': 'how' };
    // The home page and /guide show the public guide; /shop is my private site.
    const guide = url.pathname === '/' || url.pathname === '/guide';
    const pg = PAGES[url.pathname];
    if (!guide && !pg && url.pathname !== '/shop') return new Response(NOT_FOUND, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=600', ...SAFE } });
    // A form sent to a public page goes to the private site as it is, so
    // the page name is never given twice (in the link and in the form).
    const post = request.method === 'POST';
    const res = await fetch(SITE + (post ? '/shop' : pg ? '/shop?p=' + pg : guide ? '/shop?p=guide' : url.pathname + url.search), {
      method: request.method,
      headers: request.headers,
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
