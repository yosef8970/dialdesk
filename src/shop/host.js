'use strict';
// THE ONE PLACE for the public website's address. Canonical links, Open Graph
// tags, JSON-LD, sitemap.xml, robots.txt, llms.txt and the IndexNow ping
// (scripts/indexnow.js) all read HOST from here. guide/index.html is plain
// HTML, so it spells the same address out; test/seo2.test.js fails if the two
// ever differ. To move the site to another domain, change HOST here and the
// guide's https://... links, then run `node scripts/sync-guide.js`.
const HOST = 'https://godialjet.com';

// IndexNow (Bing, Yandex and others): a public key, not a secret. The site
// serves it as a plain file at /<key>.txt so search engines can check that
// a ping really comes from the site's owner.
const INDEXNOW_KEY = '32dedab108b3aaa6fb515fc833c3b5e7';

module.exports = { HOST, INDEXNOW_KEY };
