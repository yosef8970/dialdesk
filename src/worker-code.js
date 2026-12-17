'use strict';
// The free Cloudflare Worker that puts the website on the owner's own
// domain. It only passes pages to and from the Twilio site, and changes the
// Twilio address in links to the owner's domain. It keeps nothing.
function workerCode(twilioBase) {
  return `// My Dialdesk on my own web address. Paste this in a Cloudflare Worker.
const SITE = '${twilioBase}';
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const mine = url.origin;
    // Files for search engines and AI tools.
    const FILES = { '/robots.txt': ['robots', 'text/plain'], '/sitemap.xml': ['sitemap', 'application/xml'], '/llms.txt': ['llms', 'text/plain'] };
    const file = FILES[url.pathname];
    // The picture shown when the site is shared.
    if (url.pathname === '/og-image.png') {
      const r = await fetch(SITE + '/og-image.png');
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
    }
    if (file) {
      const r = await fetch(SITE + '/shop?p=' + file[0]);
      return new Response(await r.text(), { status: r.status, headers: { 'content-type': file[1] + '; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    }
    // Short public pages that answer common questions.
    const PAGES = { '/gmail-on-a-kosher-phone': 'gmail', '/landline': 'landline', '/how-it-works': 'how' };
    // The home page and /guide show the public guide; /shop is my private site.
    const guide = url.pathname === '/' || url.pathname === '/guide';
    const pg = PAGES[url.pathname];
    if (!guide && !pg && url.pathname !== '/shop') return new Response('Not found', { status: 404 });
    const res = await fetch(SITE + (pg ? '/shop?p=' + pg : guide ? '/shop?p=guide' : url.pathname + url.search), {
      method: request.method,
      headers: request.headers,
      body: request.method === 'POST' ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    });
    const headers = new Headers(res.headers);
    const loc = headers.get('location');
    if (loc) headers.set('location', loc.split(SITE).join(mine));
    if (!(headers.get('content-type') || '').includes('text/html')) return new Response(res.body, { status: res.status, headers });
    const text = (await res.text()).split(SITE).join(mine);
    headers.delete('content-length');
    return new Response(text, { status: res.status, headers });
  },
};
`;
}
module.exports = { workerCode };
