'use strict';
// Always UTC, as on Twilio: see src/zmanim.js.
if (process.env.TZ !== 'UTC') process.env.TZ = 'UTC';
const { timed } = require('./net');
// Wires configuration into the call flow. Used by both the Twilio Function
// (functions/voice.protected.js) and the standalone server (server.js).

const { createIvr } = require('./ivr');
const { makeGmail } = require('./gmail');
const { summarize } = require('./summarize');
const { createMaps } = require('./maps');
const { createGoogleMaps, cached } = require('./providers/google-maps');
const { createWeather } = require('./weather');
const { createSyncStore } = require('./shop/store');
const { createZinc } = require('./shop/zinc');
const { createShop } = require('./shop/shop');
const { makeClient, createMatcher, createAssistant } = require('./shop/ai');
const { createShopPhone } = require('./shop/phone');
const { createUpcLookup } = require('./shop/upc');

function parseJson(v, fallback) {
  try { return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}

function configFromEnv(env) {
  const cfg = {
    baseUrl: String(env.DIALDESK_BASE_URL || '').replace(/\/$/, ''),
    // Dialjet's own start sound (owner, 6d), served by Twilio itself; off with DIALDESK_CHIME=off.
    waitUrl: /^off$/i.test(String(env.DIALDESK_WAIT_SOUND || '')) || !/^[a-z0-9.-]+\.twil\.io$/i.test(String(env.DOMAIN_NAME || '')) ? '' : `https://${env.DOMAIN_NAME}/wait.wav`,
    chimeUrl: /^off$/i.test(String(env.DIALDESK_CHIME || '')) || !/^[a-z0-9.-]+\.twil\.io$/i.test(String(env.DOMAIN_NAME || '')) ? '' : `https://${env.DOMAIN_NAME}/chime.wav`,
    sessionSecret: env.DIALDESK_SESSION_SECRET || '',
    pinHash: env.DIALDESK_PIN_HASH || '',
    voice: env.DIALDESK_VOICE || 'Polly.Joanna-Neural',
    hebrewVoice: env.DIALDESK_HEBREW_VOICE || undefined,
    defaultRate: Number(env.DIALDESK_RATE ?? 2),
    speech: env.DIALDESK_SPEECH === 'on', // paid Twilio feature: off unless approved
    favoriteSenders: parseJson(env.DIALDESK_FAVORITE_SENDERS, []),
    places: parseJson(env.DIALDESK_SAVED_PLACES, []),
    cars: parseJson(env.DIALDESK_CARS, []),
    agents: parseJson(env.DIALDESK_AGENTS, []),
    newsFeeds: parseJson(env.DIALDESK_NEWS, []),
    stocks: parseJson(env.DIALDESK_STOCKS, []),
    off: parseJson(env.DIALDESK_OFF, []),
    investPhone: String(env.DIALDESK_INVEST_PHONE || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''),
    investName: String(env.DIALDESK_INVEST_NAME || '').slice(0, 40),
    mailTo: parseJson(env.DIALDESK_MAIL_TO, []),
    faxTo: parseJson(env.DIALDESK_FAX_TO, []),
    mailLimit: Number(env.DIALDESK_MAIL_LIMIT) > 0 ? Number(env.DIALDESK_MAIL_LIMIT) : 5,
    homeLat: env.DIALDESK_WEATHER_LAT ? Number(env.DIALDESK_WEATHER_LAT) : NaN,
    // Hebrew words (Part E): Ashkenazi or Sephardi, and the owner's fixes.
    pron: env.DIALDESK_PRON === 'sephardi' ? 'sephardi' : 'ashkenazi',
    pronFixes: (() => { try { const x = JSON.parse(env.DIALDESK_PRON_FIXES || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } })(),
    homeLng: env.DIALDESK_WEATHER_LON ? Number(env.DIALDESK_WEATHER_LON) : NaN,
    homeName: env.DIALDESK_WEATHER_PLACE || '',
    bankName: env.DIALDESK_BANK_NAME || '',
    payees: parseJson(env.DIALDESK_PAYEES, []),
    payLimit: Number(env.DIALDESK_PAY_LIMIT) > 0 ? Math.min(5000, Number(env.DIALDESK_PAY_LIMIT)) : 500,
    mailFolders: parseJson(env.DIALDESK_MAIL_FOLDERS, null),
    // Connecting the caller to another number (a store) costs
    // about 2 cents a minute on Twilio (both call legs): off unless set to "on".
    // On unless the owner turns it off in Twilio (DIALDESK_CONNECT=off). The
    // website's Settings switch is the everyday control (src/settings.js).
    // Older installs had no such setting: missing means on (LESSONS.md).
    connect: env.DIALDESK_CONNECT !== 'off',
    banks: parseJson(env.DIALDESK_BANKS, null),
    geltNumber: String(env.DIALDESK_GELT_NUMBER || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''),
    // PIN entry ends by itself after this many digits (pound still works).
    pinLength: /^(6|7|8|9|10|11|12)$/.test(String(env.DIALDESK_PIN_LENGTH || '')) ? Number(env.DIALDESK_PIN_LENGTH) : undefined,
    callerId: /^\+1\d{10}$/.test(String(env.DIALDESK_CALLER_ID || '')) ? env.DIALDESK_CALLER_ID : undefined,
    // Security (src/security.js): the kill switch, the caller allowlist and a
    // separate confirmation PIN (if not set, the main PIN confirms).
    kill: /^(1|on|true|yes)$/i.test(String(env.DIALDESK_KILL || '')),
    // How long the phone keeps the website's Security box (tests use 0).
    // Star twice within this time goes to the main menu (0 turns it off).
    starTwiceMs: /^\d+$/.test(String(env.DIALDESK_STAR_TWICE_MS || '')) ? Number(env.DIALDESK_STAR_TWICE_MS) : 2500,
    secCacheMs: /^\d+$/.test(String(env.DIALDESK_SEC_CACHE_MS || '')) ? Number(env.DIALDESK_SEC_CACHE_MS) : 15000,
    allowCallers: require('./security').parseAllow(env.DIALDESK_ALLOWED_CALLERS || ''),
    trustedCallers: require('./security').parseAllow(env.DIALDESK_TRUSTED_CALLERS || ''),
    stepUpHash: require('./session').parsePinHash(env.DIALDESK_STEPUP_HASH) ? env.DIALDESK_STEPUP_HASH : '',
    // Live people: company support lines, banks, Gelt, payment lines, agents,
    // carriers and the invest line are not connected unless this is "on".
    liveAgents: env.DIALDESK_LIVE_AGENTS !== 'off',
    concierge: env.DIALDESK_CONCIERGE === 'on',
  };
  const problems = [];
  if (!/^https:\/\//.test(cfg.baseUrl)) problems.push('DIALDESK_BASE_URL must be an https URL');
  if (cfg.sessionSecret.length < 32) problems.push('DIALDESK_SESSION_SECRET must be at least 32 characters');
  if (!require('./session').parsePinHash(cfg.pinHash)) problems.push('DIALDESK_PIN_HASH missing or malformed (use scripts/hash-pin.js)');
  return { cfg, problems };
}

function createApp(env, { fetchImpl = fetch, log = defaultLog, now, store = null, client = null, prep } = {}) {
  const { cfg, problems } = configFromEnv(env);
  if (problems.length) throw new Error('Dialjet is not configured: ' + problems.join('; '));
  // No outside request runs past the phone request's deadline (see net.js).
  // Google Maps, the weather service and Gmail also get 4.5 seconds each.
  fetchImpl = timed(fetchImpl, Infinity);

  const gmail = env.GMAIL_CLIENT_ID && env.GMAIL_REFRESH_TOKEN
    ? makeGmail({ clientId: env.GMAIL_CLIENT_ID, clientSecret: env.GMAIL_CLIENT_SECRET, refreshToken: env.GMAIL_REFRESH_TOKEN, fetchImpl })
    : env.DIALDESK_MAIL_URL && env.DIALDESK_MAIL_SECRET
      ? require('./mailscript').makeScriptMail({ url: env.DIALDESK_MAIL_URL, secret: env.DIALDESK_MAIL_SECRET, fetchImpl })
      : notConnected();

  const directions = env.GOOGLE_MAPS_KEY
    ? createMaps({ provider: cached(createGoogleMaps({ apiKey: String(env.GOOGLE_MAPS_KEY).trim(), fetchImpl })), places: cfg.places, log, now })
    : null;

  const weather = createWeather({ lat: env.DIALDESK_WEATHER_LAT, lon: env.DIALDESK_WEATHER_LON, placeName: env.DIALDESK_WEATHER_PLACE, fetchImpl, now });

  const shopping = createShopping(env, { fetchImpl, log, now, store, client });

  return createIvr({
    config: cfg,
    prep: prep !== undefined ? prep : require('./prep').makePrep({ domain: env.DOMAIN_NAME, authToken: env.AUTH_TOKEN }),
    shopPhone: shopping && createShopPhone({ ...shopping, speech: env.DIALDESK_SHOP_SPEECH !== 'off', directions, log, community: (shopping.store || store) ? async (name) => { const cp = require('./commprices'); return cp.speak(await cp.find(shopping.store || store, name)); } : null }),
    gmail,
    directions,
    weather,
    summarize: (m) => summarize(m, { apiKey: env.ANTHROPIC_API_KEY, fetchImpl }),
    // The assistant also looks in Dialjet's own lists (papers, prices, directory, gemachs, shuls).
    ask: (q, o) => require('./ask').ask(q, { apiKey: env.ANTHROPIC_API_KEY, serpKey: env.SERPAPI_API_KEY, fetchImpl, store: (shopping && shopping.store) || store, lat: Number(env.DIALDESK_WEATHER_LAT), lng: Number(env.DIALDESK_WEATHER_LON), ...o }),
    findChat: (name, o) => require('./ask').findChatPage(name, { apiKey: env.ANTHROPIC_API_KEY, serpKey: env.SERPAPI_API_KEY, fetchImpl, ...o }),
    webTaxis: env.SERPAPI_API_KEY ? (place, o) => require('./ask').webTaxis(place, { apiKey: env.ANTHROPIC_API_KEY, serpKey: env.SERPAPI_API_KEY, fetchImpl, ...o }) : null,
    osmShuls: env.DIALDESK_NO_OSM ? null : (lat, lng, r, o) => require('./shuldb').osmShuls(lat, lng, r, { fetchImpl, ...o }),
    noShulList: env.DIALDESK_NO_SHUL_LIST === '1',
    findShulSite: env.SERPAPI_API_KEY ? (name, town) => require('./minyanweb').findShulSite(name, town, { serpKey: env.SERPAPI_API_KEY, fetchImpl }) : null,
    searchArea: env.SERPAPI_API_KEY ? (place, o) => require('./minyanweb').searchArea(place, { serpKey: env.SERPAPI_API_KEY, apiKey: env.ANTHROPIC_API_KEY || '', fetchImpl, ...o }) : null,
    scanPages: (urls, o) => require('./minyanweb').scanPages(urls, { fetchImpl, ...o }),
    writeLetter: (said, o = {}) => require('./letter').writeLetter(said, { apiKey: env.ANTHROPIC_API_KEY, fetchImpl, email: !!o.email, toName: o.toName || '' }),
    describe: (a) => require('./describe').describeAttachment(a, { apiKey: env.ANTHROPIC_API_KEY, fetchImpl }),
    // Money questions in your own words: Claude plans the search, Dialjet counts.
    planMoney: (q, ctx, o) => require('./connectors/plaid/askmoney').plan(q, ctx, { apiKey: env.ANTHROPIC_API_KEY || '', fetchImpl, model: env.DIALDESK_MONEY_MODEL || undefined, ...o }),
    store: (shopping && shopping.store) || null,
    plaid: require('./connectors/plaid').fromEnv(env, fetchImpl),
    plaidMode: require('./connectors/plaid').plaidMode(env).mode,
    vaultOn: !!env.DIALDESK_MASTER_KEY,
    sitesOn: env.DIALDESK_TIER2 !== 'off' && !!env.DIALDESK_MASTER_KEY && !!(env.DIALDESK_GITHUB_TOKEN && env.DIALDESK_CHAT_REPO),
    webchat: env.DIALDESK_GITHUB_TOKEN && env.DIALDESK_CHAT_REPO ? { token: env.DIALDESK_GITHUB_TOKEN, repo: env.DIALDESK_CHAT_REPO, fetchImpl } : null,
    fax: require('./fax').createFax({ apiKey: env.TELNYX_API_KEY, fetchImpl }),
    flights: require('./flights').createFlights({ apiKey: env.SERPAPI_API_KEY, fetchImpl, store: (shopping && shopping.store) || null, log, now }),
    postMail: require('./postmail').createPostMail({ apiKey: env.POSTGRID_API_KEY, fetchImpl }),
    today: require('./today').createToday({ fetchImpl, store: (shopping && shopping.store) || null, now, log }),
    tracker: require('./track').createTracker({ apiKey: env.SHIP24_API_KEY || '', fetchImpl, store: (shopping && shopping.store) || null, now, log, limit: Number(env.DIALDESK_TRACK_LIMIT) > 0 ? Number(env.DIALDESK_TRACK_LIMIT) : 10 }),
    hasAi: !!env.ANTHROPIC_API_KEY,
    understand: (speech) => require('./intent').understand(speech, { apiKey: env.ANTHROPIC_API_KEY || '', fetchImpl, log, cache: true }),
    log,
    now,
  });
}

// Shopping list in Twilio Sync, prices and orders through Zinc, Claude
// for matching and the assistant. Limits are fixed here (in cents) and can
// only be changed in the Twilio settings.
function createShopping(env, { fetchImpl = fetch, log = defaultLog, now, store = null, client = null } = {}) {
  const st = store || createSyncStore({ accountSid: env.ACCOUNT_SID, authToken: env.AUTH_TOKEN, service: env.DIALDESK_SYNC_SERVICE || 'default', fetchImpl });
  if (!st) return null;
  const zinc = createZinc({ apiKey: env.ZINC_API_KEY, fetchImpl });
  const ai = makeClient({ apiKey: env.ANTHROPIC_API_KEY, client, fetchImpl });
  const limits = {
    perOrder: clampCents(env.DIALDESK_ORDER_LIMIT, 15000),
    perMonth: clampCents(env.DIALDESK_MONTH_LIMIT, 30000),
  };
  let shop = null;
  const onCost = (c) => shop && shop.addAiCost(c).catch(() => {});
  const matcher = createMatcher({ client: ai, onCost });
  shop = createShop({ store: st, zinc, matcher, upcLookup: createUpcLookup({ fetchImpl }), log, now, limits });
  const assistant = createAssistant({ client: ai, shop, store: st, model: env.DIALDESK_ASSISTANT_MODEL || 'claude-haiku-5-5', log, now, aiCapCents: clampCents(env.DIALDESK_AI_LIMIT, 2000) });
  // My phone's own Shopping app: its own cart, stores and address. What was
  // spent and ordered is one record, so the spending limits hold for both.
  const own = (k) => (k === 'list' || k.startsWith('price:') ? 'ph-shop-' + k : k);
  const cart = createShop({ store: { ...st, get: (k) => st.get(own(k)), set: (k, ...r) => st.set(own(k), ...r), del: (k) => st.del(own(k)),
    all: async (x = '') => Object.fromEntries(Object.entries(await st.all(own(x))).map(([k, v]) => [k.replace(/^ph-shop-/, ''), v])) }, zinc, matcher, upcLookup: createUpcLookup({ fetchImpl }), log, now, limits });
  return { shop, cart, assistant, store: st };
}

// The phone line with the website's settings applied. Settings are read
// from Sync at most every 15 seconds; the call flow is rebuilt when they change.
function createLiveApp(env, opts = {}) {
  const { applySettings } = require('./settings');
  const { applySecrets } = require('./secrets');
  const store = vaultStore(env, opts.store || createSyncStore({ accountSid: env.ACCOUNT_SID, authToken: env.AUTH_TOKEN, service: env.DIALDESK_SYNC_SERVICE || 'default', fetchImpl: opts.fetchImpl || fetch }));
  const now = opts.now || (() => Date.now());
  let app = null, key = null, checked = -Infinity, saved = null, sec = null;
  return {
    async handle(params) {
      if (store && now() - checked > 15000) {
        try { [saved, sec] = await Promise.all([store.get('settings'), store.get('secrets')]); } catch { /* keep the last settings */ }
        checked = now();
      }
      const k = JSON.stringify([saved || null, sec || null]);
      if (!app || k !== key) { app = createApp(applySecrets(applySettings(env, saved), sec), { ...opts, store }); key = k; }
      return app.handle(params);
    },
    // The greeting with the last settings seen (voice, speed), or null
    // before the first call has loaded them.
    first: () => (app && app.first ? app.first() : null),
    warm: () => { if (app && app.warm) app.warm(); },
  };
}

// The shopping-list website (functions/shop.js).
function createWebApp(env, opts = {}) {
  const { createWeb } = require('./shop/web');
  const { cfg, problems } = configFromEnv(env);
  if (problems.length) throw new Error('Dialjet is not configured');
  const shopping = createShopping(env, opts);
  if (!shopping) throw Object.assign(new Error('no store'), { kind: 'no-store' });
  return createWeb({ shop: shopping.shop, cart: shopping.cart, store: shopping.store, secret: cfg.sessionSecret, pinHash: cfg.pinHash, base: cfg.baseUrl, env, log: opts.log || defaultLog, now: opts.now, fetchImpl: opts.fetchImpl || fetch });
}

// The website, rebuilt when keys are connected on it.
function createLiveWebApp(env, opts = {}) {
  const { applySecrets } = require('./secrets');
  const { COOKIE, SESSION_MS, PAGE_JS_HASH, CSP } = require('./shop/web');
  const store = vaultStore(env, opts.store || createSyncStore({ accountSid: env.ACCOUNT_SID, authToken: env.AUTH_TOKEN, service: env.DIALDESK_SYNC_SERVICE || 'default', fetchImpl: opts.fetchImpl || fetch }));
  let web = null, key = null;
  return {
    COOKIE, SESSION_MS, PAGE_JS_HASH, CSP,
    async handle(req) {
      let sec = null;
      try { sec = store ? await store.get('secrets') : null; } catch { /* use what we had */ }
      // The free timer for traffic calls (src/tripwatch.js). No sign-in:
      // it only checks the saved trip, and does nothing without one.
      if (req.params && (req.params.p === 'chatjob' || req.params.p === 'chatsync')) {
        if (!store) return { status: 404, body: '{}' };
        try { return await require('./webchat').runnerRequest(req.params, { store, log: opts.log || defaultLog }); } catch { return { status: 500, body: '{}' }; }
      }
      // The login helper (src/sites.js): signed by its own key, no sign-in.
      if (req.params && (req.params.p === 'sitejob' || req.params.p === 'siteres')) {
        if (!store || env.DIALDESK_TIER2 === 'off') return { status: 404, body: '{}' };
        try { return await require('./sites').runnerRequest(req.params, { store, log: opts.log || defaultLog }); } catch { return { status: 500, body: '{}' }; }
      }
      if (req.params && req.params.p === 'tick') {
        // Reminder calls (src/reminders.js), checked by the Cloudflare timer.
        // Only a request with the Worker's own proof hears when to come back.
        const e1 = applySecrets(env, sec);
        const rem = async () => {
          if (!store) return { r: 'off' };
          const gmail = () => (e1.GMAIL_CLIENT_ID && e1.GMAIL_REFRESH_TOKEN ? require('./gmail').makeGmail({ clientId: e1.GMAIL_CLIENT_ID, clientSecret: e1.GMAIL_CLIENT_SECRET, refreshToken: e1.GMAIL_REFRESH_TOKEN, fetchImpl: opts.fetchImpl || fetch })
            : e1.DIALDESK_MAIL_URL && e1.DIALDESK_MAIL_SECRET ? require('./mailscript').makeScriptMail({ url: e1.DIALDESK_MAIL_URL, secret: e1.DIALDESK_MAIL_SECRET, fetchImpl: opts.fetchImpl || fetch }) : null);
          try { return await require('./reminders').tick({ env: e1, store, gmail, fetchImpl: opts.fetchImpl || fetch, now: opts.now, log: opts.log || defaultLog }); } catch (e) { (opts.log || defaultLog)('reminder-check', { kind: e.kind || 'error' }); return { r: 'error' }; }
        };
        const trip = async () => {
          try { return await require('./tripwatch').createTripWatch({ env: e1, store, fetchImpl: opts.fetchImpl || fetch, now: opts.now, log: opts.log || defaultLog }).tick(); } catch (e) { (opts.log || defaultLog)('trip-check', { kind: e.kind || 'error' }); return 'error'; }
        };
        // Call backs the owner asked for (src/callback.js, owner R1).
        const back = async () => {
          try { return await require('./callback').due({ env: e1, store, fetchImpl: opts.fetchImpl || fetch, now: opts.now, log: opts.log || defaultLog }); } catch (e) { (opts.log || defaultLog)('call-back', { kind: e.kind || 'error' }); return 'error'; }
        };
        if (req.params.r === '1') {
          // Every 10 minutes: traffic calls and call backs can't wait for the
          // hourly check (a trip is only looked at from 30 minutes before
          // leaving). Each reads one small item and stops when nothing is
          // waiting. Skipped when the reminders took long: Twilio stops a
          // request after 10 seconds, and the next look is minutes away.
          const began = Date.now();
          const x = await rem();
          if (Date.now() - began < 3000) { await trip(); if (Date.now() - began < 5000) await back(); }
          return { status: 200, body: req.timer && x.soon ? 'soon' : 'ok' };
        }
        await rem();
        const r = await trip();
        // Alert calls (src/alertcalls.js): nothing unless the owner turned them on.
        let ac = 'error';
        try {
          const e2 = applySecrets(env, sec); const fi = opts.fetchImpl || fetch;
          const gmail = e2.GMAIL_CLIENT_ID && e2.GMAIL_REFRESH_TOKEN ? require('./gmail').makeGmail({ clientId: e2.GMAIL_CLIENT_ID, clientSecret: e2.GMAIL_CLIENT_SECRET, refreshToken: e2.GMAIL_REFRESH_TOKEN, fetchImpl: fi })
            : e2.DIALDESK_MAIL_URL && e2.DIALDESK_MAIL_SECRET ? require('./mailscript').makeScriptMail({ url: e2.DIALDESK_MAIL_URL, secret: e2.DIALDESK_MAIL_SECRET, fetchImpl: fi }) : null;
          const home = Number.isFinite(Number(e2.DIALDESK_WEATHER_LAT)) && Number.isFinite(Number(e2.DIALDESK_WEATHER_LON)) && e2.DIALDESK_WEATHER_LAT ? { lat: Number(e2.DIALDESK_WEATHER_LAT), lng: Number(e2.DIALDESK_WEATHER_LON) } : undefined;
          ac = await require('./alertcalls').check({ env: e2, store, gmail, fetchImpl: fi, now: opts.now, log: opts.log || defaultLog, home });
        } catch (e) { (opts.log || defaultLog)('alert-call', { kind: e.kind || 'error' }); }
        const cb = await back();
        (opts.log || defaultLog)('tick', { r, ac, cb });
        return { status: 200, body: r };
      }
      const k = JSON.stringify(sec || null);
      if (!web || k !== key) { web = createWebApp(applySecrets(env, sec), { ...opts, store }); key = k; }
      return web.handle(req);
    },
  };
}

// Keys connected on the website ("secrets") are kept encrypted when
// DIALDESK_MASTER_KEY is set (src/connectors/vault.js). Without it, as before.
function vaultStore(env, store) {
  const { localKeyring, sealedStore } = require('./connectors/vault');
  const ring = localKeyring(env.DIALDESK_MASTER_KEY);
  if (!store || !ring) return store;
  // Not audited per read: the phone line reloads keys every 15 seconds.
  return sealedStore(store, ring, {
    sealedKeys: ['secrets', 'banks', 'banktx', 'bankinv', 'bankliab', 'moneyset', 'budget', 'sites', 'sitefacts', 'alertcall', 'otp', 'remset', 'ph-health', 'ph-wallet', 'ph-drafts', 'ph-mailset', 'ph-wear', ...require('./families').KEYS, ...require('./shop/phonehelp').KEYS],
    onUnreadable: (k, kind) => {
      defaultLog('secret-unreadable', { key: k, kind });
      require('./connectors/audit').createAudit({ store }).record('secret-unreadable', { key: k }).catch(() => {});
    },
  });
}

function clampCents(v, fallback) {
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : fallback;
}

function notConnected() {
  const err = () => Object.assign(new Error('gmail not connected'), { kind: 'not-connected', status: 0 });
  return { list: async () => { throw err(); }, get: async () => { throw err(); } };
}

// Logs carry event names and counts only: never PINs, tokens, phone numbers,
// email addresses or message contents.
function defaultLog(event, fields) {
  const safe = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && /^[a-z0-9_-]{1,40}$/i.test(v))) safe[k] = v;
  }
  console.log(JSON.stringify({ dialdesk: event, ...safe }));
}

module.exports = { createApp, createLiveApp, createWebApp, createLiveWebApp, configFromEnv, defaultLog, createShopping, visitorOf: require('./shop/visitor').visitorOf, isTimer: require('./shop/visitor').isTimer };
