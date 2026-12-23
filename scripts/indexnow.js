#!/usr/bin/env node
'use strict';
// Part G4: after a deploy, tell IndexNow (Bing, Yandex, Seznam and others)
// that every page in sitemap.xml may have changed, so they look again soon.
//
//   node scripts/indexnow.js
//
// The site's address and the public IndexNow key come from src/shop/host.js.
// The site serves the key as a plain file at /<key>.txt (the Worker passes it
// to /shop?p=indexnow). The ping is sent only if that file answers with the
// key, so a site that cannot prove it owns the key is never pinged.
//
// This never fails a deploy: every problem is printed as a warning and the
// script exits 0. Tests call run() with a fake fetch, so no test uses the
// network.

const { HOST, INDEXNOW_KEY } = require('../src/shop/host');
const ENDPOINT = 'https://api.indexnow.org/indexnow';

// The addresses to ping: every <loc> in the sitemap the site serves.
function sitemapUrls() {
  const { SITEMAP } = require('../src/shop/seo');
  return [...SITEMAP.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}

function payload() {
  return {
    host: new URL(HOST).host,
    key: INDEXNOW_KEY,
    keyLocation: `${HOST}/${INDEXNOW_KEY}.txt`,
    urlList: sitemapUrls(),
  };
}

async function run({ fetch = globalThis.fetch, log = console.log, timeoutMs = 15000 } = {}) {
  try {
    const body = payload();
    const signal = () => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined);
    // 1. The key file must be live on the site first.
    const k = await fetch(body.keyLocation + '?check=' + Date.now(), { signal: signal() });
    const text = k.ok ? String(await k.text()).trim() : '';
    if (text !== INDEXNOW_KEY) {
      log(`::warning::IndexNow not pinged: ${body.keyLocation} does not serve the key yet (HTTP ${k.status}).`);
      return { ok: false, reason: 'no-key-file' };
    }
    // 2. One ping with every address in the sitemap.
    const r = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: signal(),
    });
    // 200 and 202 both mean "received".
    if (r.status === 200 || r.status === 202) {
      log(`IndexNow pinged with ${body.urlList.length} addresses (HTTP ${r.status}).`);
      return { ok: true, status: r.status, count: body.urlList.length };
    }
    log(`::warning::IndexNow answered HTTP ${r.status}; nothing else to do.`);
    return { ok: false, reason: 'http', status: r.status };
  } catch (e) {
    log(`::warning::IndexNow not pinged: ${e && e.message ? e.message : e}`);
    return { ok: false, reason: 'error' };
  }
}

module.exports = { run, payload, sitemapUrls, ENDPOINT };

if (require.main === module) run().finally(() => process.exit(0));
