'use strict';
// The shopping-list website (Twilio Function /shop). Sign in with the
// Dialjet PIN; 5 wrong tries lock that visitor out for 15 minutes. Edit the list, pick
// stores, see the best price, and place the order (after seeing the total).
// Every form posts a hidden "a" (action) and a CSRF token tied to the
// sign-in cookie. Pages are plain HTML, no scripts.

const decency = require('../decency');
const crypto = require('crypto');
const session = require('../session');
const { money, storeName, STORES, cleanDomain } = require('./plan');
const { validAddress, label } = require('./shop');
const { fixItem } = require('./spell');
const { hasCard, CARD_TYPE } = require('../cardcheck');
const kosher = require('./kosher');
const settingsLib = require('../settings');
const appsLib = require('./apps');
const myPhone = require('./myphone');

const { SECTIONS } = require('./sections');
const PAGES = { ...Object.fromEntries(SECTIONS.flatMap((x) => x.tabs)), guide: 'Guide' };
// Old page names, from links and bookmarks.
const OLD_PAGE = { services: 'cars', settings: 'features' };
const SECTION_OF = Object.fromEntries(SECTIONS.flatMap((x) => x.tabs.map(([t]) => [t, x])));
const AFTER = { appadd: 'apps', appdel: 'apps', appback: 'apps', pin4set: 'security', vmset: 'messages', vmdel: 'messages', actclear: 'activity', gmup: 'gemachs', gmsave: 'gemachs', gmdel: 'gemachs', gmadd: 'gemachs', accounts: 'alerts', alertsnow: 'alerts', banklink: 'accounts', bankdone: 'accounts', banktest: 'accounts', bankdel: 'accounts', bankfix: 'accounts', bankcheck: 'accounts', moneyset: 'accounts', budplan: 'accounts', budset: 'accounts', budmove: 'accounts', budrule: 'accounts', budruledel: 'accounts', budroll: 'accounts', sitekeys: 'sites', siteadd: 'sites', sitedel: 'sites', sitecheck: 'sites', sitetest: 'sites', siteon: 'sites', security: 'security', add: 'list', item: 'list', kosher: 'list', price: 'price', order: 'price', stores: 'orders', address: 'orders', settings: 'features', aikey: 'connect', 'zinc-start': 'connect', 'zinc-check': 'connect', 'mail-url': 'connect', folders: 'email', payees: 'money', cars: 'cars', agents: 'money', taxizip: 'cars', taxiadd: 'cars', mailto: 'letters', faxto: 'letters', bookdel: 'book', pgkey: 'connect', faxkey: 'connect', ghchat: 'connect', serpkey: 'connect' };
// "Show me" pictures for the Connect boxes: a simple drawing of the page with an arrow on the button.
function showMe(url, rows, target) {
  const r = rows.map((x) => `<div class="sf">${x}</div>`).join('');
  return `<details class="show"><summary>Show me</summary><div class="shot"><div class="sbar"><i></i><i></i><i></i><span>${url}</span></div><div class="sbody">${r}<span class="ta"><b class="tgt">${target}</b><span class="arw">◀ click here</span></span></div></div><p class="muted">A simple picture. The real page may look a little different.</p></details>`;
}
// Several pictures under one "Show me" button.
const showOne = (...parts) => parts.join('').split('</details><details class="show"><summary>Show me</summary>').join('');
const SHOW = {
  1: showOne(showMe('platform.claude.com › API keys', ['API keys', 'Name: Dialjet'], 'Create Key') + showMe('platform.claude.com › API keys', ['Your new key: sk-ant-••••••'], 'Copy')),
  3: showMe('script.google.com › Dialjet email', ['Code.gs  (paste the code here, then 💾 save)'], 'Deploy  →  New deployment') + showMe('script.google.com › New deployment', ['⚙ Select type: Web app', 'Who has access: Anyone'], 'Deploy') + showMe('script.google.com › Deployment', ['Web app URL: https://script.google.com/macros/s/•••/exec'], 'Copy'),
  4: showMe('dashboard.postgrid.com › Settings › API Keys', ['Test key: test_sk_••••', 'Live key: live_sk_••••'], 'Copy (live key)'),
  5: showMe('portal.telnyx.com › Programmable Fax', ['App name: Dialjet', 'Webhook URL: https://your-website/shop'], 'Add new app') + showMe('portal.telnyx.com › API Keys', ['Your API keys'], 'Create API Key'),
  6: showMe('github.com › Settings › Fine-grained tokens › New', ['Token name: Dialjet chat', 'Repository access: Only select repositories', 'Permissions → Actions: Read and write'], 'Generate token'),
  7: showMe('dash.cloudflare.com › Workers &amp; Pages › Create', ['Name: mydialjet', 'Start with Hello World!'], 'Deploy') + showMe('dash.cloudflare.com › mydialjet › Settings', ['Domains &amp; Routes', '+ Add → Custom domain'], 'Add domain'),
  8: showMe('serpapi.com/manage-api-key', ['Your Private API Key: ••••••••'], 'Copy'),
  9: showMe('dashboard.ship24.com › Subscriptions', ['Tracking API &amp; Webhook (Per-shipment)', 'Shipments per month: 10 shipments', 'FREE: $0'], 'Get started') + showMe('dashboard.ship24.com › Subscribe', ['Tracking API - Free', 'Due now: $0.00'], 'Confirm and start free') + showMe('dashboard.ship24.com › Developers › API Keys', ['Default  ••••••••••••'], 'Copy'),
};
function addShowMe(html) {
  return html.split('<section class="card"><h2>').map((part) => {
    const n = (part.match(/^(\d)\./) || [])[1];
    return n && SHOW[n] && part.includes('</ol>') ? part.replace('</ol>', '</ol>' + SHOW[n]) : part;
  }).join('<section class="card"><h2>');
}

const PHONE_KEYS = [['1', 'Email, packages and letters: 1 new emails (press a number anytime to open one, 7 newer, 8 older), 2 write an email (say it, hear it back, 6 add an attachment: a file from an email you got, or a document you say, sent as a P D F; then choose who gets it), 3 your packages (on a package: 2 where it is right now, 6 call the carrier, 7 the full tracking number; in the list, 7 to type any tracking number), 4 find emails from someone, 5 your folders, 6 send a letter by mail or fax, 7 continue where you left off, 8 account alerts (Zelle, bank and card, bills and autopay, orders, travel; choose them under Email and packages, Account alerts). In an email: 1 summary, 2 hear it all, 3 next, 0 more choices (4 previous, 5 repeat, 6 reply by voice, 7 forward, 8 attachment)'], ['2', 'Getting around: 1 directions (say the place or address; 1 your saved trip, 2 start from somewhere other than home; by car, bus or walking, with live traffic; save a trip and get a call if traffic changes), 2 places nearby (say what you are looking for, or 1 for the list: kosher food, groceries and bakeries, shuls, urgent care, gas and parking, hotels; 2 trips, outings and things to do, with the nearest kosher food and shul), 3 call a car or taxi (1 taxis and car services near you, Jewish car services first, 2 your saved car services, 3 Uber, 4 add one; for a car service with a booking page, press 2 on it to book on its website: you always pay the driver, and it books only after you press 1), 4 flights (cheapest first, then be connected to the airline or email yourself the details)'], ['3', 'Shopping: say what you need for its best price (the same item at each store, per box when pack sizes differ), then 1 add it or 2 order it now. Or 1 place a new order (1 say the item, 2 type a barcode, 3 order from your list), 2 my list (1 hear it, 2 add an item, 3 remove an item, 4 order everything), 3 my orders and packages (1 where an order is, 2 cancel: Dialjet cannot cancel by itself, so it offers to call the store\'s customer service, 3 packages from your email), 4 stores and settings (1 which stores I compare; change them on this page). Stores near you are in Getting around, places nearby.'], ['4', 'Calls and contacts: 1 call a business (say its name; Dialjet asks you to press 1 before it calls), 2 find a business phone number (say its name and town; each number found can be called with one key), 3 reach a company without logging in: say its name, then 1 its no-login chat, 2 its own support line (menu steps read first), 3 a support email from your Gmail, 4 how to ask for a callback, 5 the number slowly; after a call, 1 or 2 says if you reached a person, 3 types a better number (a tip under Calls and contacts, Companies), 4 your address book (mailing addresses, emails and fax numbers; 3 to hear a phone number you saved in My phone)'], ['5', 'Today: 1 weather at home (7 for another ZIP code), 2 markets and dollar rates (then 1 to say any stock, 2 to connect to your invest-by-phone line), 3 your calendar, 4 your to-do list, 5 your notes (the same ones as in My phone on this website)'], ['6', 'Minyan and zmanim: near home, or say a shul or a city. 1 the next minyan, 2 Shacharis, 3 Mincha, 4 Maariv, 5 zmanim for today. A shul name: one match reads its minyan times, address, phone and nusach; in several cities it asks which city. A city: it asks which shul. On a shul: 1 zmanim, 2 address and phone slowly, 3 directions, 4 call, 5 next, 6 all its times, 7 email it. 0 for help and more choices, like a ZIP code'], ['7', 'Money: 1 balances (after you link a bank under Money, Banks and budget; your confirmation PIN is asked first): your totals and warnings, then 1 every account, 2 one bank, from a numbered list, 3 by type (checking, savings, certificates of deposit, investments, credit cards). 2 spending and recent activity: 1 this month\'s spending by category (0 for more, like last month or by card), 2 recent activity (money that came in, pending, biggest charges, find a charge by amount), 3 spending at one store, 4 ask a question about your money in your own words. 3 bills and budget: 1 bills coming up (then 1 charges that come back each month), 2 your budget by category (what is left, move money, make a plan, past months, your own categories), 3 credit cards, what you owe and when it is due, with warnings, 4 your accounts on websites, like the electric bill (the login helper reads them; it never pays). 4 pay someone through your bank\'s own phone line: you finish it yourself; Dialjet never moves money'], ['0', 'Help (star always goes back; star twice goes to the main menu). Or just talk at the main menu: ask any question, or say what you want done, like Mincha near home. Talk back and forth like a chat, with no key to press; the conversation is erased when you go back, or within 10 minutes after you hang up.']];
const COOKIE = 'dd_shop';
// The page's only script, allowed by its hash in the Content-Security-Policy
// (functions/shop.js). It adds Copy buttons to code boxes and sends a form
// as soon as something is pasted into a box marked data-go.
// The login helper's script: makes its key and locks each password in the
// owner's browser (src/sites.js). Nothing it locks is sent unlocked.
const LOGIN_JS = "(function(){var C=window.crypto&&window.crypto.subtle;function b64(buf){var s='',a=new Uint8Array(buf);for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s);}function unb64(t){var s=atob(t),a=new Uint8Array(s.length);for(var i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a;}\ndocument.querySelectorAll('form[data-lk=keys]').forEach(function(f){var g=f.querySelector('#lkgen');if(!g)return;g.onclick=function(){if(!C){alert('This browser cannot make the key. Please use a current Chrome, Edge or Firefox.');return;}g.disabled=true;Promise.all([C.generateKey({name:'RSA-OAEP',modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']),C.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])]).then(function(k){return Promise.all([C.exportKey('spki',k[0].publicKey),C.exportKey('spki',k[1].publicKey),C.exportKey('pkcs8',k[0].privateKey),C.exportKey('pkcs8',k[1].privateKey)]);}).then(function(x){f.querySelector('[name=enc]').value=b64(x[0]);f.querySelector('[name=sig]').value=b64(x[1]);f.querySelector('#lkout').value=btoa(JSON.stringify({e:b64(x[2]),s:b64(x[3])}));f.querySelector('#lkbox').hidden=false;g.hidden=true;}).catch(function(){g.disabled=false;alert('The key was not made. Please try again.');});};var cp=f.querySelector('#lkcopy');if(cp)cp.onclick=function(){var t=f.querySelector('#lkout');var no=function(){t.select();cp.textContent='Select and copy (Ctrl+C)';};try{navigator.clipboard.writeText(t.value).then(function(){cp.textContent='Copied \\u2713';},no);}catch(e){no();}};});\ndocument.querySelectorAll('form[data-lk=add]').forEach(function(f){f.addEventListener('submit',function(e){e.preventDefault();var m=f.querySelector('.lkmsg'),u=f.querySelector('.lku'),p=f.querySelector('.lkp'),h;try{var x=new URL(f.querySelector('[name=url]').value.trim());if(x.protocol!=='https:')throw 0;h=x.hostname;}catch(_){m.textContent='The sign-in page must start with https://';return;}if(!C||!window.TextEncoder){m.textContent='This browser cannot lock the password, so nothing was sent.';return;}var iv=crypto.getRandomValues(new Uint8Array(12)),data=new TextEncoder().encode(JSON.stringify({u:u.value,p:p.value,h:h}));m.textContent='Locking...';Promise.all([C.importKey('spki',unb64(f.getAttribute('data-pub')),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']),C.generateKey({name:'AES-GCM',length:256},true,['encrypt'])]).then(function(k){return Promise.all([C.encrypt({name:'AES-GCM',iv:iv},k[1],data),C.exportKey('raw',k[1]).then(function(r){return C.encrypt({name:'RSA-OAEP'},k[0],r);})]);}).then(function(r){f.querySelector('[name=ct]').value=btoa(JSON.stringify({v:1,k:b64(r[1]),iv:b64(iv),d:b64(r[0])}));u.value='';p.value='';f.submit();}).catch(function(){m.textContent='The password was not locked, so nothing was sent.';});});});})();";
const PAGE_JS = "document.querySelectorAll('input[data-find]').forEach(function(i){i.addEventListener('input',function(){var g=document.getElementById(i.getAttribute('data-find')),n=document.getElementById(g.id+'-none'),q=i.value.trim().toLowerCase(),c=0;g.querySelectorAll('li[data-name]').forEach(function(l){l.hidden=l.getAttribute('data-name').indexOf(q)<0;if(!l.hidden)c++;});n.hidden=c>0;});});" + require('./myphone-js') + "document.querySelectorAll('.side details').forEach(function(d){if(window.innerWidth>860)d.open=true;});document.querySelectorAll('textarea.code').forEach(function(t){var b=document.createElement('button');b.type='button';b.className='big';b.textContent='Copy the code';b.onclick=function(){var no=function(){t.select();b.textContent='Select and copy (Ctrl+C)';};try{navigator.clipboard.writeText(t.value).then(function(){b.textContent='Copied \\u2713 Now paste it (Ctrl+V)';},no);}catch(e){no();}};t.parentNode.insertBefore(b,t);});document.querySelectorAll('input[data-csv]').forEach(function(i){i.addEventListener('change',function(){var f=i.files&&i.files[0];if(!f)return;var r=new FileReader();r.onload=function(){var t=document.getElementById(i.getAttribute('data-csv'));if(t)t.value=r.result;};r.readAsText(f);});});document.querySelectorAll('input[data-go]').forEach(function(i){i.addEventListener('paste',function(){setTimeout(function(){if(i.value.trim().length>20){i.form.requestSubmit();}},150);});});document.querySelectorAll('select[data-by]').forEach(function(b){var m=JSON.parse(b.getAttribute('data-by'));var z=b.form.querySelector('select[name=details]');if(!z)return;var all=JSON.parse(z.getAttribute('data-all')||'[]');function f(){var l=m[b.value.toLowerCase()];l=(l&&l.length)?l:all;var v=z.value;z.innerHTML='';var o=document.createElement('option');o.value='';o.textContent='Any size';z.appendChild(o);l.forEach(function(x){var q=document.createElement('option');q.textContent=x;if(x===v)q.selected=true;z.appendChild(q);});var c=b.form.querySelector('.zc');if(c)c.textContent='('+l.length+' found'+(b.value?' for '+b.value:'')+')';}b.addEventListener('change',f);});" + LOGIN_JS;
const jsHash = (js) => "'sha256-" + require('crypto').createHash('sha256').update(js).digest('base64') + "'";
// The guide page's own script is allowed by its hash too.
const GUIDE_JS = (require('./guide').match(/<script>([\s\S]*?)<\/script>/) || [])[1] || '';
// On the bare web address, show just the domain in the address bar.
const CLEAN_URL_JS = "if(location.pathname==='/shop'&&!location.search){history.replaceState(null,'','/'+location.hash);}";
const PAGE_JS_HASH = jsHash(PAGE_JS) + (GUIDE_JS ? ' ' + jsHash(GUIDE_JS) : '') + ' ' + jsHash(CLEAN_URL_JS) + require('./phoneapps-js').scripts.map((x) => ' ' + jsHash(x)).join('');
// The pages' security rule. img-src 'self' lets the site icon and share
// picture load; without it browsers block the tab icon.
const CSP = `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src ${PAGE_JS_HASH}; connect-src 'self'; media-src https://api.twilio.com blob:; form-action 'self'; base-uri 'none'`;
const SESSION_MS = 60 * 60 * 1000;

// What the assistant is told when it is asked from My phone.
const PHONE_ABOUT = `The question was typed on the owner's private Dialjet website, in My phone, by someone with a computer and a regular phone but no smartphone. Never tell them to install a phone app: give a way that works by computer, regular phone, mail or in person. My phone has these apps: ${require('./myphone').APPS.map((a) => a.name).join(', ')}. Name one of them when it does the job.`;
function createWeb({ shop, cart = null, store, secret, pinHash, base = '', env = {}, now = () => Date.now(), log = () => {}, fetchImpl = fetch }) {
  const { scriptCode } = require('../mailscript');
  const { lookupZip } = require('../zips');
  const secretsLib = require('../secrets');
  const postmailLib = require('../postmail');
  const { workerCode } = require('../worker-code');
  const alertsLib = require('../connectors/alerts');
  const auditLog = require('../connectors/audit').createAudit({ store, now });
  const moneyLib = require('../connectors/plaid/money');
  const budgetLib = require('../connectors/plaid/budget');
const sitesLib = require('../sites');
const plaidLib = require('../connectors/plaid');
const acctLib = require('../connectors/plaid/accounts');
  const plaidMode = plaidLib.plaidMode(env);
  const plaid = plaidLib.fromEnv(env, fetchImpl);
  // The email connection the phone uses (read-only here).
  const mailClient = () => (env.GMAIL_CLIENT_ID && env.GMAIL_REFRESH_TOKEN
    ? require('../gmail').makeGmail({ clientId: env.GMAIL_CLIENT_ID, clientSecret: env.GMAIL_CLIENT_SECRET, refreshToken: env.GMAIL_REFRESH_TOKEN, fetchImpl })
    : env.DIALDESK_MAIL_URL && env.DIALDESK_MAIL_SECRET ? require('../mailscript').makeScriptMail({ url: env.DIALDESK_MAIL_URL, secret: env.DIALDESK_MAIL_SECRET, fetchImpl }) : null);
  let pricing = null; // the price search in progress (see pricePage)
  // The try-it phone: only on the public site, where DIALDESK_DEMO=on.
  const DEMO_ON = env.DIALDESK_DEMO === 'on';
  let demo = null; // the website's try-a-call phone (see src/demo.js)
  const getSecrets = async () => (await store.get('secrets')) || {};
  const putSecret = async (k, v) => { const s0 = await getSecrets(); s0[k] = v; await store.set('secrets', s0); };
  const timed = async (url, init = {}, ms = 6000) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { return await fetchImpl(url, { ...init, signal: c.signal }); } finally { clearTimeout(t); } };
  const sign = (p) => crypto.createHmac('sha256', secret).update('shop|' + p).digest('base64url');
  const makeCookie = () => { const p = String(now() + SESSION_MS) + '.' + crypto.randomBytes(8).toString('hex'); return `${p}.${sign(p)}`; };
  function valid(c) {
    if (!c) return null;
    const i = c.lastIndexOf('.');
    const p = c.slice(0, i), mac = c.slice(i + 1);
    const want = sign(p);
    if (!mac || mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
    return Number(p.split('.')[0]) > now() ? p : null;
  }
  // What the My phone apps may use (src/shop/phoneapps.js).
  async function phoneCtx() {
    const sec = await getSecrets().catch(() => ({}));
    const aiKey = env.ANTHROPIC_API_KEY || (secretsLib.valid('anthropicKey', sec.anthropicKey) ? sec.anthropicKey : '');
    const serpKey = env.SERPAPI_API_KEY || (secretsLib.valid('serpKey', sec.serpKey) ? sec.serpKey : '');
    const st = settingsLib.clean((await store.get('settings').catch(() => null)) || {});
    const z = st.homeZip && lookupZip(st.homeZip);
    return {
      store, now, log, mail: mailClient(), cart, wear: () => require('../dtw').load({ fetchImpl, now }), sealed: !!env.DIALDESK_MASTER_KEY,
      today: require('../today').createToday({ fetchImpl, store, now, log }),
      trusted: String(env.DIALDESK_TRUSTED_CALLERS || ''),
      ring: () => require('../reminders').test({ env, store, fetchImpl, now, log }),
      ask: aiKey ? (q, history = []) => require('../ask').ask(q, { history, apiKey: aiKey, serpKey, fetchImpl, place: z ? `${z.city} ${z.state}` : '', now: now(), timeoutMs: 8000, about: PHONE_ABOUT, store, lat: z ? z.lat : undefined, lng: z ? (z.lng != null ? z.lng : z.lon) : undefined }) : null,
      // Davening times from a shul's own website, or from around a town
      // (src/minyanweb.js), for the Shuls app. Only when the owner presses.
      minyan: {
        canFind: !!serpKey,
        async site(name, town, url) {
          const MW = require('../minyanweb'); let u = String(url || '');
          const gk = String(env.GOOGLE_MAPS_KEY || '').trim();
          if (!u && serpKey) u = await MW.findShulSite(name, town, { serpKey, fetchImpl }).catch(() => '');
          if (!u && gk) {
            const g = require('../providers/google-maps').createGoogleMaps({ apiKey: gk, fetchImpl }), l = await g.searchLite(`${name} shul ${town}`, { lat: z ? z.lat : 40.7, lng: z ? z.lon : -74, radius: 50000, pages: 1 }).catch(() => []);
            const w = require('../localdata').norm(name).split(' ').filter((x) => x.length > 3 && !/^(congregation|beis|bais|beth|medrash|khal|kahal|shul)$/.test(x)), hit = (l || []).find((x) => w.length && w.every((y) => require('../localdata').norm(x.name).includes(y)));
            const d = hit ? await g.details(hit.id).catch(() => null) : null; u = (d && d.website) || '';
          }
          if (!u || require('../decency').badName(u.replace(/[^a-z0-9]+/gi, ' '))) return null;
          const r = await MW.scanPages([u], { fetchImpl, ms: 4200 }).catch(() => ({}));
          return { url: u, times: r[u] ? r[u].times : [] };
        },
        async area(place) {
          const MW = require('../minyanweb'); if (!serpKey) return null;
          const r = await MW.searchArea(place, { serpKey, fetchImpl, timeoutMs: 5000 }), sites = r.places.filter((x) => x.website).slice(0, 10);
          const got = await MW.scanPages(sites.map((x) => x.website), { fetchImpl, ms: 4000 }).catch(() => ({}));
          return r.places.map((x) => ({ name: x.name, addr: x.address, phone: x.phone, url: x.website, times: (x.website && got[x.website] && got[x.website].times) || [] }));
        },
      },
      bank: {
        ready: !!plaid && !!env.DIALDESK_MASTER_KEY,
        why: plaid ? 'Encryption is off, so no bank can be linked.' : plaidMode.why === 'live-not-approved' ? 'Bank linking is waiting for approval, so it is off for now.' : 'Bank linking is not set up on this website yet.',
        act,
        async read() {
          if ((await plaidLib.savedBanks(store, now())).pend.length) await Promise.race([plaidLib.finishLinks({ plaid, store, now, log }), new Promise((ok) => setTimeout(ok, 5000))]).catch(() => null);
          const b = await plaidLib.savedBanks(store, now());
          return { banks: b.items.filter((x) => x.mode === plaid.mode), pending: b.pending, nums: (b.cache && Array.isArray(b.cache.nums) && b.cache.nums) || [], at: b.cache ? b.cache.at || b.cache.t : 0, txs: (await moneyLib.loadTx(store).catch(() => [])) || [], test: plaid.mode === 'sandbox' };
        },
      },
    };
  }
  const csrf = (p) => sign('csrf|' + p).slice(0, 24);

  async function handle({ params: raw = {}, cookie = '', posted, visitor = '' }) {
    // A name given twice (in the link and in the form) arrives as a list:
    // the first value counts. No form field here is meant to repeat.
    const params = {};
    for (const [n, v] of Object.entries(raw || {})) params[n] = Array.isArray(v) ? (v.length ? v[0] : '') : v;
    const sess = valid(cookie);
    const a = String(params.a || '');
    // The how-to guide is a public page: no PIN, nothing private on it.
    if (!a && ['robots', 'sitemap', 'llms', 'indexnow'].includes(String(params.p || ''))) {
      const seo = require('./seo');
      return { status: 200, body: { robots: seo.ROBOTS, sitemap: seo.SITEMAP, llms: seo.LLMS, indexnow: seo.INDEXNOW_KEY }[params.p] };
    }
    // Which version answers the phone (owner, Dec 28): the commit, its date
    // and the data counts in this copy. Public, nothing private in it.
    if (String(params.p || '') === 'version' && !a) {
      const V = require('../version'); const cnt = (f, k) => { try { const d = require('../' + f); return (k ? d[k] : d).length; } catch { return 0; } };
      return { status: 200, body: JSON.stringify({ commit: V.commit || '', built: V.built || '', stores: cnt('community-data', 'stores'), workMincha: cnt('community-data', 'work'), shuls: cnt('shuls-data', 'rows'), trips: cnt('trips-data') }) };
    }
    if (String(params.p || '') === 'guide' && !a) return guidePage(undefined, DEMO_ON);
    // "Try a call" on the public guide: a sealed-off Dialjet with made-up
    // data (src/demo.js). No PIN or sign-in; nothing private is reachable.
    if (a === 'try') {
      if (!DEMO_ON) return { status: 404, type: 'application/json', body: '{}' };
      if (posted === false) return { status: 405, type: 'application/json', body: '{}' };
      demo = demo || require('../demo').createDemo({ now });
      const r = await demo.step({ id: params.id, next: params.next, digits: params.digits, speech: params.speech, visitor });
      return { status: r.status, type: 'application/json', body: JSON.stringify(r.body) };
    }
    if (!a && Object.prototype.hasOwnProperty.call(require('./pages').PAGES, String(params.p || ''))) return { status: 200, body: require('./pages').render(String(params.p)) };
    // The bare web address always shows the public guide, even to a signed-in
    // owner; the owner's own page is behind the link at its top.
    if (!a && !params.p) return guidePage(base, DEMO_ON);
    // The PIN comes only from the sign-in form's body, never from the web
    // address (where the browser would keep it in its history).
    if (a === 'login' && posted === false) return page(loginForm('Please sign in with this form. Your PIN never goes in the web address.'));
    if (a === 'login') return login(params, visitor);
    if (!sess) return page(loginForm());
    if (a && params.k !== csrf(sess)) return page(loginForm('Please sign in again.'));
    const k = csrf(sess);
    let msg = '';
    try {
      msg = await act(a, params);
    } catch (e) {
      log('web-error', { kind: e.kind || 'internal' });
      msg = 'Something went wrong. Please try again.';
    }
    if (a === 'logout') return { ...(await page(loginForm('Signed out.'))), clearCookie: true };
    const want = OLD_PAGE[String(params.p || '')] || String(params.p || '');
    const pg = PAGES[want] ? want : (AFTER[a] || (/^ph[a-z]+$/.test(a) ? 'apps' : 'home'));
    return page(await main(k, msg, pg, params));
  }

  // Wrong PINs count for each visitor (a keyed hash of the address, never
  // the address), so a stranger cannot lock the owner out. 20 in an hour
  // from everyone together also stop sign-in for an hour, except where the
  // owner signed in during the last 90 days.
  const WRONG = 5, WRONG_MS = 15 * 60000, ALL_WRONG = 20, HOUR_MS = 3600000, KNOWN_MS = 90 * 86400000;
  async function login(params, visitor = '') {
    const mineKey = 'web-lock:' + sign('visitor|' + visitor).replace(/[^\w-]/g, '').slice(0, 20);
    const [m, e] = await Promise.all([store.get(mineKey), store.get('web-lock:all')]);
    const t = now(), mine = m || {}, all = e || {};
    const known = t - Number(mine.ok || 0) < KNOWN_MS;
    if (Number(mine.until) > t) return page(loginForm('Too many tries. Wait 15 minutes. Your phone line still works.'));
    if (!known && Number(all.until) > t) return page(loginForm('Too many tries. Wait an hour. Your phone line still works.'));
    if (session.checkPin(String(params.pin || '').replace(/\D/g, ''), pinHash)) {
      await store.set(mineKey, { n: 0, until: 0, ok: t }, KNOWN_MS / 1000);
      log('web-login', { ok: true });
      const c = makeCookie();
      return { ...(await page(await main(csrf(c.slice(0, c.lastIndexOf('.'))), 'Signed in.', 'home'))), setCookie: c };
    }
    const n = (Number(mine.n) || 0) + 1;
    await store.set(mineKey, { ...(n >= WRONG ? { n: 0, until: t + WRONG_MS } : { n, until: 0 }), ...(known ? { ok: mine.ok } : {}) }, known ? KNOWN_MS / 1000 : 24 * 3600);
    if (!known) {
      const f = (Array.isArray(all.f) ? all.f : []).filter((x) => t - x < HOUR_MS).concat(t);
      await store.set('web-lock:all', f.length >= ALL_WRONG ? { f: [], until: t + HOUR_MS } : { f, until: 0 }, 2 * 3600);
    }
    log('web-login', { ok: false });
    return page(loginForm('That PIN is not right.'));
  }
  async function act(a, p) {
    // A card number typed into any shopping form is never saved or sent.
    if (['add', 'item', 'kosher'].includes(a) && ['name', 'brand', 'brand2', 'details', 'details2', 'mine'].some((f) => hasCard(p[f]))) {
      log('card-refused', {});
      return CARD_TYPE;
    }
    if (/^ph[a-z]+$/.test(a)) return myPhone.act(a, p, await phoneCtx());
    switch (a) {
      case 'accounts': {
        // One-time setup: which account alerts the phone reads, and the
        // off switch for all account features (src/connectors).
        const on = alertsLib.KINDS.filter((x) => p['al_' + x] === 'on');
        const off = p.alloff === 'on';
        const old = (await store.get('accounts')) || {};
        // Your own bank's email address (domain), so its alerts are trusted.
        const { ownerDomain } = require('../connectors/alerts/parse');
        let senders = Array.isArray(old.senders) ? old.senders.filter((x) => x && ownerDomain(x.d)) : [];
        senders = senders.filter((x) => p['sd_' + x.d.replace(/\W/g, '_')] !== 'on');
        const nd = ownerDomain(p.sdomain);
        if (nd && !senders.some((x) => x.d === nd) && senders.length < 10) senders.push({ d: nd, n: String(p.sname || '').replace(/[<>"]/g, '').trim().slice(0, 30) || nd });
        await store.set('accounts', { on, off, setupAt: old.setupAt || now(), senders });
        if (String(p.sdomain || '').trim() && !nd) return 'That email domain does not look right. Type it like mybank.com.';
        auditLog.record('accounts-saved', { n: on.length, off });
        log('web-settings', { what: 'accounts', n: on.length });
        if (off) return 'Saved. All account features are turned off on the phone.';
        return on.length ? 'Saved. On your next call press 1, then 8, or just say "did I get a Zelle".' : 'Saved. No account alerts are turned on.';
      }
      case 'banklink': case 'bankdone': case 'banktest': case 'bankdel': case 'bankfix': case 'bankinv': case 'bankcheck': {
        // Phase 3: read-only bank balances through Plaid (sandbox until the
        // owner approves). Tokens go only into the encrypted vault.
        if (!plaid) return 'Bank linking is not set up yet.';
        if (!env.DIALDESK_MASTER_KEY) return 'Turn on encryption first: bank links are saved only encrypted.';
        try {
          if (a === 'banklink') {
            const r = await plaidLib.savedBanks(store, now());
            if (r.items.length >= plaidLib.MAX_ITEMS) return `You already have ${plaidLib.MAX_ITEMS} banks linked, the most allowed.`;
            // A bank finished in an earlier Plaid window is added first, so
            // opening a new window never loses it.
            await plaidLib.finishLinks({ plaid, store, now, log }).catch(() => null);
            const lt = await plaid.linkToken('dialdesk-owner');
            if (!lt.url) return 'Plaid did not give a link page. Please try again later.';
            const r2 = await plaidLib.savedBanks(store, now());
            r2.pend = r2.pend.concat([{ lt: lt.linkToken, url: lt.url, t: now(), mode: plaid.mode }]);
            await store.set(plaidLib.BANKS_KEY, plaidLib.fitBanks({ items: r2.items, cache: r2.cache, pend: r2.pend, tries: r2.tries }));
            auditLog.record('bank-link-start', {});
            return 'Step 1 is ready below: click "Open Plaid to link your bank".';
          }
          if (a === 'bankdone') {
            const r = await plaidLib.savedBanks(store, now());
            if (!r.pend.length) return 'That link page expired. Click "Link a bank" again.';
            const out = await plaidLib.finishLinks({ plaid, store, now, log });
            if (out.added.length) {
              auditLog.record('bank-linked', { n: out.added.length });
              log('web-settings', { what: 'bank-linked', n: out.added.length });
            }
            const bad = out.failed.length ? ` Not linked: ${out.failed.map((x) => `${x.name} (${plaidLib.trySay(x.code)})`).join(' ')}` : '';
            if (out.added.length) return `Linked: ${out.added.join(', ')}.${bad} On your next call press 7, then 1, or just say "what's my balance". To add another bank, click "Link a bank" again.`;
            if (bad) return bad.trim();
            return 'No new bank came back from Plaid yet. If the Plaid window is still open, finish there, then click "I finished linking" again. What happened to each try is listed below.';
          }
          if (a === 'banktest') {
            if (plaid.mode !== 'sandbox') return 'Test banks are only in test mode.';
            const t = await plaid.sandboxToken();
            await plaidLib.addBank({ plaid, store, publicToken: t.publicToken, name: t.name, now });
            auditLog.record('bank-linked', { test: true });
            return 'A test bank was linked (fake money). On the phone press 7, then 1.';
          }
          if (a === 'bankfix' || a === 'bankinv') {
            // Sign in to the same bank again (Plaid update mode): no new link is
            // used. bankinv also asks the owner, in Plaid's window, to allow
            // reading investments (what an account like Robinhood holds).
            const r = await plaidLib.savedBanks(store, now());
            const it = r.items.find((x) => x.id === String(p.id || ''));
            if (!it) return 'That bank is not linked anymore.';
            // Sign in again: no extra products, only the bank's link. Allow:
            // only what this bank offers (a card issuer has no investments).
            let extras = [];
            if (a === 'bankinv') {
              const prods = (await plaidLib.bankProducts({ plaid, store, items: [it], now, log }))[it.id];
              const known = plaidLib.extrasFor(prods);
              extras = known || plaidLib.EXTRAS.slice();
              if (known && !known.length) return `${it.name || 'This bank'} does not offer investments or card statements through Plaid, so there is nothing more to allow.`;
            }
            const lt = await plaidLib.updateLink({ plaid, userId: 'dialdesk-owner', item: it, extras, log });
            if (!lt.url) return 'Plaid did not give a sign-in page. Please try again later.';
            const dropNote = lt.dropped.length ? `${it.name || 'This bank'} does not offer ${plaidLib.extrasSay(lt.dropped)} through Plaid, so Plaid will only ask you to sign in again. ` : '';
            r.pend = r.pend.concat([{ lt: lt.linkToken, url: lt.url, t: now(), mode: plaid.mode, fix: it.id, name: String(it.name || '').slice(0, 60) }]);
            await store.set(plaidLib.BANKS_KEY, plaidLib.fitBanks({ items: r.items, cache: r.cache, pend: r.pend, tries: r.tries }));
            auditLog.record('bank-relogin-start', {});
            return `${dropNote}Step 1 is ready below: click "Open Plaid to sign in to ${it.name || 'your bank'} again".`;
          }
          if (a === 'bankdel') {
            const ok = await plaidLib.removeBank({ plaid, store, id: String(p.id || ''), now });
            if (ok) auditLog.record('bank-unlinked', {});
            return ok ? 'Unlinked. Dialjet no longer has access to that bank.' : 'That bank was already unlinked.';
          }
          const r = await plaidLib.bankSummary({ plaid, store, now, log, force: true });
          return r.linked ? `Checked ${r.banks || 1} bank${r.banks === 1 ? '' : 's'}: ${r.accounts.length} account${r.accounts.length === 1 ? '' : 's'}.${r.slow && r.slow.length ? ` ${plaidLib.slowSay(r)}` : ''}` : 'No bank is linked yet.';
        } catch (e) {
          log('bank-error', plaidLib.errorLog(e));
          return plaidLib.errorSay(e);
        }
      }
      case 'sitekeys': case 'siteadd': case 'sitedel': case 'sitecheck': case 'sitetest': case 'siteon': {
        if (env.DIALDESK_TIER2 === 'off') return 'The login helper is turned off.';
        if (!env.DIALDESK_MASTER_KEY) return 'Turn on encryption first.';
        if (a === 'sitekeys') {
          if (!(await sitesLib.setKeys(store, String(p.enc || ''), String(p.sig || '')))) return 'The key was not made. Please use a current Chrome, Edge or Firefox and try again.';
          auditLog.record('site-key-made', {});
          return 'Saved. Now click "Test the key".';
        }
        if (a === 'siteadd') {
          const r = await sitesLib.addSite(store, { name: p.name, url: p.url, read: p.read, ct: p.ct, id: p.id ? String(p.id) : undefined, anyway: p.anyway === '1' });
          if (!r.ok && r.why === 'big') return sitesLib.bigStoreSay(r.store);
          if (!r.ok) return ({ 'no-key': 'Make the helper\'s key first.', gone: 'That website was removed. Add it again below.', full: `You already have ${sitesLib.MAX_SITES} websites.`, name: 'Please type a name to say.', url: 'The sign-in page must start with https://.', read: 'The page to read must start with https://.', locked: 'The password was not locked, so nothing was saved. Please use a current Chrome, Edge or Firefox.' })[r.why] || 'Not saved.';
          auditLog.record('site-added', {});
          if (p.id) return 'Saved again and locked. Daily checks of it are back on. Click "Check now" to try it (about 2 minutes), then reload this page.';
          return 'Saved and locked. Click "Check now" to try it (about 2 minutes), then reload this page.';
        }
        if (a === 'sitedel') { const ok = await sitesLib.removeSite(store, String(p.id || '')); if (ok) auditLog.record('site-removed', {}); return ok ? 'Removed. Its locked password is deleted.' : 'Already removed.'; }
        if (a === 'siteon') { await sitesLib.setOn(store, p.on === 'on'); auditLog.record('site-onoff', {}); return p.on === 'on' ? 'The login helper is on.' : 'The login helper is off. Nothing is checked until you turn it on.'; }
        if (!env.DIALDESK_GITHUB_TOKEN || !env.DIALDESK_CHAT_REPO) return 'Connect the website chat first, on the Connections page.';
        const v = await sitesLib.load(store);
        if (a === 'sitecheck' && !v.on) return 'The login helper is off.';
        // A password the website refused is never tried again (banks lock
        // the account after a few), until the owner saves it again.
        const fx = await sitesLib.facts(store);
        const asked = a === 'sitetest' ? [] : v.list.filter((x) => !p.id || x.id === p.id);
        const ids = asked.filter((x) => !sitesLib.wrongPw(fx[x.id])).map((x) => x.id);
        if (a === 'sitecheck' && !ids.length) return asked.length === 1 ? `The website did not accept the password for ${asked[0].name} last time, so it is not tried again. Save it again below with the right user name and password.` : 'Nothing to check: the websites left did not accept their passwords last time. Save them again below.';
        try {
          const r = await sitesLib.startCheck({ store, token: env.DIALDESK_GITHUB_TOKEN, repo: env.DIALDESK_CHAT_REPO, base, ids, fetchImpl, jid: a === 'sitetest' ? 'test' : undefined });
          if (!r.ok) return r.status === 404 ? 'GitHub did not find the helper in your repository yet.' : 'GitHub did not start the helper. Please try again in a minute.';
        } catch { return 'GitHub did not answer. Please try again in a minute.'; }
        auditLog.record('site-check', {});
        return a === 'sitetest' ? 'Testing. Wait one minute, then reload this page.' : 'Checking. It takes about 2 minutes. Then reload this page.';
      }
      // Plaid's card statements (statement balance and due date) with real
      // banks: off until the owner turns it on, since Plaid may charge.
      case 'liabset': {
        await moneyLib.setFlag(store, 'liab', p.on === '1');
        auditLog.record('money-setting', { liab: p.on === '1' });
        return p.on === '1' ? 'Card statements are on. If a bank asks, click "Allow card statements" next to it. On the phone: press ' + require('../menumap').shortKeys('bills') + ', then 3.' : 'Card statements are off. Due dates now come only from card emails and past payments.';
      }
      case 'moneyset': {
        // Budget and warnings for the bank pages (whole dollars; 0 is off).
        const out = [];
        for (const w of ['budget', 'low', 'big']) {
          const v = String(p[w] ?? '').replace(/[$,\s]/g, '');
          if (v === '') continue;
          if (!/^\d{1,7}$/.test(v)) return 'Please type whole dollars only, like 2500.';
          await moneyLib.setOne(store, w, Number(v));
          out.push(w);
        }
        auditLog.record('money-setting', { n: out.length });
        return `Saved. On the phone, press ${require('../menumap').shortKeys('bills')}, then 2 to hear your budget.`;
      }
      // The budget by category (December 21). Only the plan's numbers change:
      // no money moves anywhere.
      case 'budplan': case 'budset': case 'budmove': case 'budrule': case 'budruledel': case 'budroll': case 'budmerge': case 'budmergedel': case 'budskip': case 'budmonth': case 'budreset': {
        const bg = await budgetLib.load(store);
        const whole = (v) => { const t = String(v ?? '').replace(/[$,\s]/g, ''); return t === '' ? null : /^\d{1,7}$/.test(t) ? Number(t) : NaN; };
        if (a === 'budplan') {
          const txs = budgetLib.withRules(await moneyLib.loadTx(store).catch(() => []), bg);
          const sg = budgetLib.suggest(txs, now());
          if (!Object.keys(sg.plan).length) return 'There is not enough spending yet to make a plan. Banks send charges over the first days after linking; please try again in a few days.';
          const ms = await moneyLib.settings(store).catch(() => ({ budget: 0 }));
          bg.plan = p.fit && ms.budget ? budgetLib.fitTo(sg.plan, ms.budget) : sg.plan;
          await budgetLib.save(store, bg, now());
          auditLog.record('money-setting', { which: 'plan' });
          return `Saved a plan of ${Math.round(budgetLib.sumOf(bg.plan) / 100).toLocaleString('en-US')} dollars a month, from ${sg.months ? `your last ${sg.months === 1 ? 'full month' : `${sg.months} full months`}` : 'this month so far'}. Change any amount below.`;
        }
        if (a === 'budset') {
          for (const [k] of moneyLib.CATS) {
            const v = whole(p[`c_${k}`]);
            if (v === null) continue;
            if (Number.isNaN(v)) return 'Please type whole dollars only, like 400.';
            if (v) bg.plan[k] = v * 100; else delete bg.plan[k];
          }
          const pct = whole(p.alertpct);
          if (pct !== null && !Number.isNaN(pct)) bg.alertPct = Math.min(100, pct);
          await budgetLib.save(store, bg, now());
          auditLog.record('money-setting', { which: 'categories' });
          return `Saved. Your plan is ${Math.round(budgetLib.sumOf(bg.plan) / 100).toLocaleString('en-US')} dollars a month.`;
        }
        if (a === 'budmove') {
          const v = whole(p.amt);
          if (!v) return 'Please type the dollars to move, like 50.';
          const f2 = String(p.from || ''); const to = String(p.to || '');
          if (f2 === to) return 'Please pick two different categories.';
          const txs = budgetLib.withRules(await moneyLib.loadTx(store).catch(() => []), bg);
          const row = budgetLib.status(bg, txs, now()).rows.find((r) => r.k === f2);
          if (!row || row.left < v * 100) return `${moneyLib.KIND_NAME[f2] ? moneyLib.KIND_NAME[f2].replace(/^./, (c) => c.toUpperCase()) : 'That category'} has only ${Math.max(0, Math.round((row ? row.left : 0) / 100)).toLocaleString('en-US')} dollars left this month.`;
          try { await budgetLib.move(store, bg, f2, to, v * 100, now()); } catch { return 'Please pick two categories.'; }
          auditLog.record('money-setting', { which: 'move' });
          return `Moved ${v.toLocaleString('en-US')} dollars from ${moneyLib.KIND_NAME[f2]} to ${moneyLib.KIND_NAME[to]} in this month's plan. No money moved between your accounts.`;
        }
        if (a === 'budrule') {
          const nm = String(p.store || '').replace(/[^\p{L}\p{N} '&.-]/gu, '').trim().slice(0, 40);
          if (!nm) return 'Please type the store\'s name.';
          try { await budgetLib.addRule(store, bg, nm, String(p.cat || ''), now()); } catch (e) { return e.kind === 'full' ? `You already have ${budgetLib.MAX_RULES} store rules.` : 'Please pick a category.'; }
          return `Saved. Every charge at ${nm} now counts as ${moneyLib.KIND_NAME[p.cat]}, past ones too.`;
        }
        if (a === 'budruledel') { delete bg.rules[String(p.key || '')]; await budgetLib.save(store, bg, now()); return 'Removed.'; }
        // Your own categories and past months (December 22).
        const NM = (k) => moneyLib.KIND_NAME[k] || 'that category';
        if (a === 'budmerge') {
          const f2 = String(p.from || ''); const to = String(p.to || '');
          if (f2 === to) return 'Please pick two different categories.';
          try { await budgetLib.setMerge(store, bg, f2, to, now()); } catch { return 'Please pick two categories.'; }
          auditLog.record('money-setting', { which: 'merge' });
          return `Saved. ${NM(f2).replace(/^./, (c) => c.toUpperCase())} now counts as ${NM(to)}, past months too.`;
        }
        if (a === 'budmergedel') { try { await budgetLib.setMerge(store, bg, String(p.from || ''), null, now()); } catch { return 'Please pick a category.'; } return 'Removed.'; }
        if (a === 'budskip') {
          let on;
          try { on = await budgetLib.toggleSkip(store, bg, String(p.cat || ''), now()); } catch { return 'Please pick a category.'; }
          auditLog.record('money-setting', { which: 'skip' });
          return on ? `${NM(p.cat).replace(/^./, (c) => c.toUpperCase())} is left out of the budget. It still shows in spending.` : `${NM(p.cat).replace(/^./, (c) => c.toUpperCase())} is back in the budget.`;
        }
        if (a === 'budmonth') {
          const ym = String(p.ym || '');
          if (!/^\d{4}-\d{2}$/.test(ym) || ym >= budgetLib.ymOf(moneyLib.todayIso(now()))) return 'Please pick a past month.';
          let n = 0;
          for (const [k] of moneyLib.CATS) {
            if (p[`m_${k}`] === undefined) continue;
            const v = whole(p[`m_${k}`]);
            if (Number.isNaN(v)) return 'Please type whole dollars, like 300.';
            if (v === null) continue;
            await budgetLib.setMonthCat(store, bg, ym, k, v * 100, now());
            n++;
          }
          auditLog.record('money-setting', { which: 'past-month' });
          return n ? `Saved the plan for ${moneyLib.monthNameOf(ym)}. Other months did not change.` : 'Nothing changed.';
        }
        if (a === 'budreset') { await budgetLib.resetOwn(store, bg, now()); auditLog.record('money-setting', { which: 'own-reset' }); return 'Your categories are back the way the banks sort them.'; }
        bg.roll = !bg.roll; await budgetLib.save(store, bg, now());
        return bg.roll ? 'Money left in a category now goes on to next month.' : 'Each month now starts with just the plan.';
      }
      case 'pin4set': {
        // Owner, 6e: sign in from a trusted number with the last 4 digits.
        // Off by default; turning it on needs the full PIN.
        if (p.on !== '1') { await store.set('pin4', { on: 0 }); auditLog.record('pin4-off', {}); return 'Short PIN is off. Every call needs your full PIN.'; }
        const full = String(p.pin || '').replace(/\D/g, '');
        if (!session.checkPin(full, pinHash)) return 'That is not your PIN. Nothing was changed.';
        const sec = (await store.get('security')) || {};
        if (!(sec.trusted || []).length) return 'First save your trusted numbers above. Nothing was changed.';
        await store.set('pin4', { on: 1, h: session.hashPin(full.slice(-4)) });
        auditLog.record('pin4-on', {});
        return 'Short PIN is on for your trusted numbers.';
      }
      case 'vmset': {
        const VM = require('../voicemail');
        const b = await VM.box(store);
        const email = String(p.email || '').trim();
        if (email && !/^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) return 'That email address does not look right.';
        await VM.save(store, { ...b, on: p.on === '1', email });
        await store.set('recap', { on: p.recap === '1' ? 1 : 0 });
        auditLog.record('voicemail-setting', { on: p.on === '1' });
        return `Saved. Messages from other callers: ${p.on === '1' ? 'on' : 'off'}. Email notes after a call: ${p.recap === '1' ? (email ? 'on' : 'on, once you add your email address') : 'off'}.`;
      }
      case 'vmdel': {
        await require('../voicemail').remove(store, String(p.id || '').slice(0, 40));
        return 'The message was deleted.';
      }
      case 'actclear': {
        await require('../activity').clear(store, now());
        auditLog.record('activity-cleared', {});
        return 'Your call log was deleted.';
      }
      // The owner's private gemach list (D4): only in his own storage.
      case 'gmup': {
        const G = require('../gemach');
        const rows = G.parse(String(p.csv || ''));
        if (!rows.length) return 'Nothing was loaded. Please choose your file again (a CSV with Name, Category, What it is, Phone(s) and Area columns), or paste it in the box.';
        const old = p.mode === 'add' ? (await G.load(store)).items : [];
        const n = await G.save(store, [...old, ...rows].slice(0, 2000), { note: String(p.note || '').slice(0, 200) || undefined, now: now() });
        auditLog.record('gemachs-loaded', { n });
        return `Saved. Your list has ${n} gemachs and hotlines.`;
      }
      case 'gmsave': case 'gmadd': case 'gmdel': {
        const G = require('../gemach');
        const { items } = await G.load(store);
        const i = Number(p.i);
        const row = { n: String(p.gn || '').trim().slice(0, 80), c: String(p.gc || '').trim().slice(0, 40), w: String(p.gw || '').trim().slice(0, 160), p: String(p.gp || '').trim().slice(0, 160), a: String(p.ga || '').trim().slice(0, 60) };
        if (a !== 'gmdel' && (!row.n || !G.phones(row.p).length)) return 'Please type a name and a 10-digit phone number, like (732) 555-0100.';
        if (a === 'gmadd') items.push(row);
        else if (!(i >= 0 && i < items.length)) return 'That entry was not found. Please reload the page.';
        else if (a === 'gmdel') items.splice(i, 1);
        else items[i] = row;
        await G.save(store, items, { now: now() });
        return a === 'gmdel' ? 'Deleted.' : a === 'gmadd' ? 'Added.' : 'Saved.';
      }
      case 'emerset': {
        const E = require('../emergency');
        const v = {};
        for (const [k, name] of E.LINES) {
          const raw = String(p[`en_${k}`] || '').trim();
          if (!raw) continue;
          if (!E.usNumber(raw)) return `Please type the 10-digit ${name} number, like 732 555 0100.`;
          if (!(p[`eo_${k}`] === 'on' || p[`eo_${k}`] === '1')) return `Please tick "I checked this number" for ${name}.`;
          v[k] = { n: raw, ok: true };
        }
        const out = await E.save(store, v);
        auditLog.record('emergency-lines', { n: Object.keys(out).length });
        return Object.keys(out).length ? `Saved ${Object.keys(out).length} local emergency line${Object.keys(out).length === 1 ? '' : 's'}.` : 'Saved. No local emergency lines.';
      }
      case 'callsset': {
        const callsLib = require('../alertcalls');
        const c = await callsLib.settings(store);
        const on = p.con === 'on' || p.con === '1';
        const to = callsLib.usNumber(p.cto);
        if (on && !to) return 'Please type your 10-digit phone number, like 732 555 0100.';
        const kinds = callsLib.KINDS.filter((k) => p[`ck_${k}`] === 'on' || p[`ck_${k}`] === '1');
        if (on && !kinds.length) return 'Please choose at least one kind of alert to ring your phone.';
        await callsLib.save(store, { ...c, on, to: to || c.to, kinds });
        auditLog.record('alert-calls', { on });
        return on ? `Saved. Alert calls are turned on, for ${kinds.length} kind${kinds.length === 1 ? '' : 's'} of alert.` : 'Saved. Alert calls are turned off.';
      }
      case 'alertsnow': {
        const gm = mailClient();
        if (!gm) return 'Connect your email first (Connections page, box 2).';
        try {
          const r = await alertsLib.refreshAlerts({ gmail: gm, store, now, deadline: Date.now() + 7000, log });
          return `Checked ${r.read} new email${r.read === 1 ? '' : 's'}. ${r.found} alert${r.found === 1 ? '' : 's'} saved in all.`;
        } catch (e) {
          return 'Email was slow to answer. Please try again in a minute.';
        }
      }
      case 'add': {
        // Spelling: ask "Did you mean ...?" before using a misspelled name.
        const typed = String(p.name || '').trim();
        if (typed && !p.keep && !String(p.barcode || '').replace(/\D/g, '')) {
          const fx = fixItem(typed);
          if (fx.changed) {
            await store.set('spell-ask', { raw: typed.slice(0, 60), fixed: fx.text.slice(0, 60), qty: Math.max(1, Math.min(99, Number(p.qty) || 1)), find: p.find ? 1 : 0, brand: String(p.brand2 || p.brand || '').slice(0, 30), details: String(p.details2 || p.details || '').slice(0, 60) }, 3600);
            return `Did you mean "${fx.text}"? Please choose below.`;
          }
        }
        await store.del('spell-ask');
        if (p.find) {
          const name = String(p.name || '').trim();
          if (!name) return 'Type the item first, like paper towels, then press "Show brands and sizes".';
          const sg = await shop.suggest(name);
          await store.set('sugg-last', { ...sg, qty: Math.max(1, Math.min(99, Number(p.qty) || 1)) }, 3600);
          if (sg.kosher && !sg.brands.length) return `I found nothing kosher for ${sg.name} at your stores. Food is shown only if it is kosher. You can add a brand you trust under "Kosher brands" below.`;
          return sg.brands.length || sg.sizes.length ? `Pick a brand and size for ${sg.name} below${sg.kosher ? ' (kosher only)' : ' (most popular brands first)'}, then press "Add to list".` : `I could not find brands for ${sg.name} right now. You can still type them and add it.`;
        }
        p = { ...p, brand: String(p.brand2 || '').trim() || p.brand, details: String(p.details2 || '').trim() || p.details };
        await store.del('sugg-last');
        const bc = String(p.barcode || '').replace(/\D/g, '');
        if (bc) {
          const r = await shop.addBarcode(bc, p.qty);
          if (r.ok && (p.brand || p.details)) await shop.changeItem(r.item.id, { ...(p.brand ? { brand: p.brand } : {}), ...(p.details ? { details: p.details } : {}) });
          if (!r.ok) return r.why === 'blocked' ? 'That item is not allowed.' : r.why === 'barcode-check' ? 'That barcode number does not look right. Check the numbers and try again.' : r.why === 'full' ? 'The list is full.' : 'A barcode number has 12 numbers (8 on small items). Check it and try again.';
          return r.found ? `Added ${label(r.item)} (from the barcode${r.fixed ? '; I filled in the small end numbers' : ''}).` : 'Added. I could not find the name for that barcode, so stores will be searched by its number.';
        }
        const r = await shop.addItem(p.name, p.qty, { brand: p.brand, details: p.details });
        return r.ok ? `Added ${label(r.item)}.` : r.why === 'blocked' ? 'That item is not allowed.' : r.why === 'full' ? 'The list is full.' : 'Type an item name or a barcode number.';
      }
      case 'item': {
        if (p.remove) { await shop.changeItem(p.id, { remove: true }); return 'Removed.'; }
        await shop.changeItem(p.id, { qty: p.qty, skip: p.skip === 'on', store: p.store || null, brand: p.brand || '', details: p.details || '' });
        return 'Saved.';
      }
      case 'stores': {
        const l = await shop.getList();
        // A store's name is enough: its website is found (tester list 8).
        const typed = String(p.newstore || '').trim();
        let add = cleanDomain(typed);
        let found = '';
        let builtIn = '';
        if (typed && !add) {
          const f = await require('./storesite').findStoreSite(typed, { mapsKey: env.GOOGLE_MAPS_KEY || '', serpKey: env.SERPAPI_API_KEY || '', fetchImpl }).catch(() => ({ domain: '' }));
          if (f.store) builtIn = f.store;
          else if (f.domain) { add = f.domain; found = f.domain; }
          else return `I could not find the website for ${esc(typed.slice(0, 40))}. Type its web address instead, like bombas.com`;
        }
        let extra = l.extraStores.filter((d) => p['s_' + d] === 'on');
        if (add && !extra.includes(add)) {
          if (extra.length >= 3) return 'You can add up to 3 store websites. Uncheck one first.';
          extra = [...extra, add];
        }
        l.extraStores = extra;
        const chosen = [...Object.keys(STORES).filter((r) => p['s_' + r] === 'on' || r === builtIn), ...extra];
        l.stores = chosen.length ? chosen : l.stores;
        l.avoid = [];
        await shop.saveList(l);
        if (builtIn) return `${esc(STORES[builtIn].name)} is one of the stores Dialjet searches; it is checked now. Stores saved.`;
        return found ? `Found ${esc(typed.slice(0, 40))}: ${esc(found)}. Stores saved.` : 'Stores saved.';
      }
      case 'kosher': {
        const l = await shop.getList();
        const list = String(p.mine || '').split(/[\n,]+/).map((x) => x.replace(/[^\p{L}\p{N} '&.-]/gu, '').trim().slice(0, 30)).filter((x) => x.length >= 2);
        l.kosherBrands = [...new Set(list)].slice(0, 30);
        await shop.saveList(l);
        return l.kosherBrands.length ? `Saved ${l.kosherBrands.length} brand${l.kosherBrands.length === 1 ? '' : 's'} of your own.` : 'Saved. Only the checked kosher brands are used.';
      }
      case 'address': {
        const l = await shop.getList();
        const a2 = { first: clip(p.first), last: clip(p.last), line1: clip(p.line1), line2: clip(p.line2), city: clip(p.city), state: clip(p.state).toUpperCase().slice(0, 2), zip: clip(p.zip).slice(0, 10), phone: clip(p.phone).replace(/[^\d]/g, '').slice(-10) };
        if (!validAddress(a2)) return 'Please fill in every address line (apartment is optional), a 5 digit ZIP and a 10 digit phone.';
        l.address = a2;
        const t = Number(p.tax);
        if (Number.isFinite(t) && t >= 0 && t <= 15) l.taxRate = t;
        await shop.saveList(l);
        return 'Address saved.';
      }
      case 'order': {
        const r = await shop.placeOrder(Number(p.total), 'web-' + p.total + '-' + String(p.k).slice(0, 8));
        if (r.ok) return `Order sent: ${r.placed.map((o) => `${o.name} ${money(o.total)}`).join(', ')}.` + (r.failed.length ? ' Some stores failed.' : '') + (r.unsure.length ? ' One store did not answer, so that order may have gone through. Please check at zinc.com before ordering it again.' : '');
        if (r.why === 'unsure') return 'The store did not answer, so your order may have gone through. Dialjet will not send it again. Please check your orders at zinc.com. If it is not there, remove the item and add it again.';
        return r.why === 'changed' ? 'Prices changed. Check the new total, then order again.' : `Not ordered (${r.why}).`;
      }
      // Part E6: Settings, Pronunciation (on the Features page). Save how
      // to say a word; take a report off the list.
      case 'pronfix': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        const fix = require('../hebrew-words').cleanFix({ word: p.word, sayAs: p.sayAs });
        if (p.drop !== undefined && p.drop !== '') {
          const n = Number(p.drop);
          await store.set('settings', { ...old, pronFixes: old.pronFixes.filter((_, i) => i !== n) });
          return 'Fix removed.';
        }
        if (!fix) return 'Type the word and how to say it (letters only).';
        const rest = old.pronFixes.filter((x) => x.word.toLowerCase() !== fix.word.toLowerCase());
        await store.set('settings', { ...old, pronFixes: [fix, ...rest].slice(0, 40) });
        if (p.report !== undefined && p.report !== '') await require('../hebrew-words').clearReport(store, Number(p.report));
        log('web-pronfix', {});
        return `Saved. Your next call says ${fix.word} as "${fix.sayAs}".`;
      }
      case 'pronclear': {
        await require('../hebrew-words').clearReport(store, p.which === 'all' ? 'all' : Number(p.which));
        return 'Report removed.';
      }
      case 'settings': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        // Each page saves only its own settings (the "part" list).
        const got = settingsLib.fromForm(p);
        const part = String(p.part || '').split(',').filter((x) => Object.prototype.hasOwnProperty.call(settingsLib.DEFAULTS, x));
        await store.set('settings', part.length ? { ...old, ...Object.fromEntries(part.map((x) => [x, got[x]])) } : { ...got, payees: old.payees, payLimit: old.payLimit, folders: old.folders, cars: old.cars, agents: old.agents, mailTo: old.mailTo, faxTo: old.faxTo, pronFixes: old.pronFixes });
        log('web-settings', {});
        return 'Settings saved. Your next call uses them.';
      }
      case 'security': {
        // The Security box on Settings: caller list and the pause switch.
        // The caller list only blocks calls to the phone line; this website
        // still works, so a mistake can always be fixed here.
        const old = (await store.get('security')) || {};
        const raw = String(p.allow || '').trim();
        const nums = raw ? raw.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean) : [];
        const bad = nums.filter((x) => !/^\d{10}$/.test(x.replace(/\D/g, '').replace(/^1(\d{10})$/, '$1')));
        if (bad.length) return 'Each caller number needs 10 digits, like 7325551234. Nothing was saved.';
        const allow = [...new Set(nums.map((x) => x.replace(/\D/g, '').replace(/^1(\d{10})$/, '$1')))].slice(0, 6);
        if (allow.length && p.mine !== 'on') return 'Nothing was saved. Check the box that says your own landline is in the list, so you do not lock yourself out.';
        const tRaw = String(p.trusted || '').trim();
        const tNums = tRaw ? tRaw.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean) : [];
        const tFix = (x) => x.replace(/\D/g, '').replace(/^1(\d{10})$/, '$1');
        if (tNums.some((x) => !/^\d{10}$/.test(tFix(x)))) return 'Each trusted number needs 10 digits, like 7325551234. Nothing was saved.';
        const trusted = [...new Set(tNums.map(tFix))].slice(0, 6);
        const paused = p.paused === 'on';
        await store.set('security', { allow, trusted, paused, t: now() });
        if (String(old.trusted || '') !== String(trusted)) auditLog.record('trusted-saved', { n: trusted.length });
        if (String(old.allow || '') !== String(allow)) auditLog.record('caller-list-saved', { n: allow.length });
        if (!!old.paused !== paused) auditLog.record(paused ? 'line-paused' : 'line-resumed', {});
        log('web-settings', { what: 'security', n: allow.length, paused });
        return `Saved. Trusted numbers: ${trusted.length}. Caller list ${allow.length ? `ON (${allow.length} number${allow.length === 1 ? '' : 's'})` : 'OFF'}. Phone line ${paused ? 'PAUSED' : 'ON'}.`;
      }
      case 'folders': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        const on = settingsLib.FOLDER_PRESETS.filter((x) => p['f_' + x.id] === 'on').map((x) => x.id);
        const custom = [0, 1, 2, 3].map((i) => ({ name: p['cn' + i], words: p['cw' + i] })).filter((c) => String(c.name || '').trim() && String(c.words || '').trim());
        const half = [0, 1, 2, 3].find((i) => !!String(p['cn' + i] || '').trim() !== !!String(p['cw' + i] || '').trim());
        if (half !== undefined) return 'Each folder of your own needs a name and some words or senders.';
        if (on.length + custom.length > settingsLib.MAX_FOLDERS) return `The phone has keys 1 to 9, so choose at most ${settingsLib.MAX_FOLDERS} folders. You chose ${on.length + custom.length}.`;
        if (!on.length && !custom.length) return 'Choose at least one folder.';
        await store.set('settings', { ...old, folders: { on, custom } });
        log('web-settings', { what: 'folders' });
        return 'Folders saved. Your next call uses them (Email, then 3).';
      }
      case 'payees': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        const rows = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ name: String(p['pn' + i] || '').trim(), to: String(p['pt' + i] || '').trim(), via: p['pv' + i] }));
        const bad = rows.find((r) => (r.name || r.to) && !settingsLib.cleanPayee(r));
        if (bad) return `Check ${bad.name || 'a row'}: it needs a name and a 10-digit phone number or an email address.`;
        const payees = rows.map(settingsLib.cleanPayee).filter(Boolean);
        const lim = Number(p.payLimit);
        await store.set('settings', { ...old, payees, payLimit: Number.isFinite(lim) && lim >= 1 ? Math.min(5000, Math.round(lim)) : old.payLimit });
        log('web-settings', { what: 'payees', n: payees.length });
        return 'Saved. On your next call press 7, then 2, then 1.';
      }
      case 'cars': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        const rows = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ name: String(p['cn' + i] || '').trim(), number: String(p['cp' + i] || '').trim() }));
        const bad = rows.find((r) => (r.name || r.number) && !settingsLib.cleanCar(r));
        if (bad) return `Check ${bad.name || 'a row'}: it needs a name and a 10-digit phone number.`;
        const keepSite = (r) => { const o = old.cars.find((c) => c.number === String(r.number).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')); return o && o.website ? { ...r, website: o.website } : r; };
        await store.set('settings', { ...old, cars: rows.map(keepSite).map(settingsLib.cleanCar).filter(Boolean) });
        log('web-settings', { what: 'cars' });
        return `Saved. On your next call press ${require('../menumap').shortKeys('car')}.`;
      }
      case 'agents': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        const rows = [0, 1, 2, 3, 4, 5].map((i) => ({ name: String(p['gn' + i] || '').trim(), number: String(p['gp' + i] || '').trim() }));
        const bad = rows.find((r) => (r.name || r.number) && !settingsLib.cleanCar(r));
        if (bad) return `Check ${bad.name || 'a row'}: it needs a name and a 10-digit phone number.`;
        await store.set('settings', { ...old, agents: rows.map(settingsLib.cleanCar).filter(Boolean) });
        log('web-settings', { what: 'agents' });
        return 'Saved. On your next call press 7, then 3.';
      }
      case 'taxizip': {
        const zip = String(p.zip || '').trim();
        const z = /^\d{5}$/.test(zip) && lookupZip(zip);
        if (!z) return 'Please type a 5-digit ZIP code.';
        await store.set('taxi-zip', zip);
        const list = await taxisNear(zip, true);
        return list === null ? 'Finding car services needs Google Maps (Connections page).' : list.length ? `Found ${list.length} car services near ${zip}.` : `I found no well rated car services near ${zip}.`;
      }
      case 'srclear': {
        await store.set('srtips', { tips: [] });
        log('web-settings', { what: 'support-tips-cleared' });
        return 'Tips cleared.';
      }
      // The App Center (src/shop/apps.js): this owner's own list.
      case 'appadd': return appsLib.add(store, p);
      case 'appdel': return appsLib.remove(store, String(p.id || ''));
      case 'appback': return appsLib.restore(store);
      case 'taxiadd': {
        const list = (await taxisNear(String(p.zip || ''), false)) || [];
        const pick = list.filter((t, i) => p['t' + i] === 'on');
        if (!pick.length) return 'Check at least one car service to add.';
        const old = settingsLib.clean((await store.get('settings')) || {});
        const cars = [...old.cars];
        for (const t of pick) if (!cars.some((c) => c.number === t.number) && cars.length < 7) cars.push({ name: t.name.slice(0, 30), number: t.number, website: t.website || '' });
        await store.set('settings', { ...old, cars: cars.map(settingsLib.cleanCar).filter(Boolean) });
        log('web-settings', { what: 'cars-found', n: pick.length });
        return `Added. You have ${cars.length} car service${cars.length === 1 ? '' : 's'} on the phone (press ${require('../menumap').shortKeys('car')}).`;
      }
      case 'mailto': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        const rows = [0, 1, 2, 3, 4, 5].map((i) => ({ name: p['mn' + i], line1: p['ma' + i], line2: p['mb' + i], city: p['mc' + i], state: p['ms' + i], zip: p['mz' + i] }));
        const filled = rows.filter((r) => Object.values(r).some((v) => String(v || '').trim()));
        const bad = filled.find((r) => !postmailLib.cleanMailAddress(r));
        if (bad) return `Check ${String(bad.name || '').trim() || 'a row'}: it needs a name, street, city, a 2-letter state like NJ, and a 5-digit ZIP code.`;
        await store.set('settings', { ...old, mailTo: filled.map(postmailLib.cleanMailAddress) });
        log('web-settings', { what: 'mailto', n: filled.length });
        return 'Saved. On your next call press 1, then 6.';
      }
      case 'bookdel': {
        const book = (await store.get('book').catch(() => null)) || [];
        const keep = (Array.isArray(book) ? book : []).filter((x, i) => !p['bd' + i]);
        await store.set('book', keep);
        log('web-settings', { what: 'book-remove', n: book.length - keep.length });
        return book.length === keep.length ? 'Nothing was removed.' : 'Removed.';
      }
      case 'faxto': {
        const old = settingsLib.clean((await store.get('settings')) || {});
        const rows = [0, 1, 2, 3, 4, 5].map((i) => ({ name: String(p['fn' + i] || '').trim(), number: String(p['fp' + i] || '').trim() }));
        const bad = rows.find((r) => (r.name || r.number) && !settingsLib.cleanCar(r));
        if (bad) return `Check ${bad.name || 'a row'}: it needs a name and a 10-digit fax number.`;
        await store.set('settings', { ...old, faxTo: rows.map(settingsLib.cleanCar).filter(Boolean) });
        log('web-settings', { what: 'faxto' });
        return 'Saved. On your next call press 1, then 6, then 1 to say a letter, and choose fax.';
      }
      case 'faxkey': {
        const key = String(p.faxkey || '').trim();
        if (!secretsLib.valid('telnyxKey', key)) return 'That does not look like a Telnyx key. It starts with KEY. Copy it again.';
        const fx = require('../fax').createFax({ apiKey: key, fetchImpl: (u, i) => timed(u, i) });
        try { await fx.setup(); } catch (e) {
          if (e.why === 'app') return 'Telnyx took the key, but there is no Fax Application yet. Do step 3 on this page, then paste the key again.';
          if (e.why === 'number') return 'Telnyx took the key, but no number is on your Fax Application. Do step 4 on this page, then paste the key again.';
          return e.status === 401 || e.status === 403 ? 'Telnyx did not accept that key. Copy it again.' : 'Could not check the key right now. Try again in a minute.';
        }
        await putSecret('telnyxKey', key);
        log('web-connect', { what: 'fax' });
        return 'Faxing is connected. Each fax still needs you to press 1 on the phone.';
      }
      case 'serpkey': {
        const key = String(p.serpkey || '').trim().toLowerCase();
        if (!secretsLib.valid('serpKey', key)) return 'That does not look like a SerpApi key. It is 64 letters and numbers. Copy it again.';
        try {
          const r = await timed('https://serpapi.com/account.json?api_key=' + encodeURIComponent(key), {});
          if (r.status === 401 || r.status === 403) return 'SerpApi did not accept that key. Copy it again.';
          if (!r.ok) return 'Could not check the key right now. Try again in a minute.';
        } catch { return 'Could not check the key right now. Try again in a minute.'; }
        await putSecret('serpKey', key);
        log('web-connect', { what: 'flights' });
        return `Flights are connected. On the phone: press ${require('../menumap').shortKeys('flights')}.`;
      }
      case 'ship24key': {
        const key = String(p.ship24key || '').trim();
        if (!secretsLib.valid('ship24Key', key)) return 'That does not look like a Ship24 key. On the Ship24 API Keys page, click Copy, then paste it here again.';
        const r = await timed('https://api.ship24.com/public/v1/couriers', { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
        if (!r || !r.ok) return r && (r.status === 401 || r.status === 403) ? 'Ship24 did not accept that key. Copy it again.' : 'Could not check the key right now. Try again in a minute.';
        await putSecret('ship24Key', key);
        log('web-connect', { what: 'tracking' });
        return 'Live package tracking is connected. On the phone: press 1, then 3, choose a package, and press 2.';
      }
      case 'ghchat': {
        const key = String(p.ghkey || '').trim();
        const repo = String(p.ghrepo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/+$/, '');
        if (!secretsLib.valid('chatRepo', repo)) return 'Type the repository as name/repository, like yourname/dialjet-chat.';
        if (!secretsLib.valid('githubToken', key)) return 'That does not look like a GitHub key. It starts with github_pat_. Copy it again.';
        const r = await timed(`https://api.github.com/repos/${repo}/actions/workflows/chat.yml`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json', 'User-Agent': 'dialdesk' } }).catch(() => null);
        if (!r || !r.ok) return r && r.status === 404 ? 'GitHub could not find the chat file in that repository with this key. Check the repository name, and that the key is for that repository.' : r && (r.status === 401 || r.status === 403) ? 'GitHub did not accept that key. Copy it again.' : 'Could not check the key right now. Try again in a minute.';
        const s0 = await getSecrets(); s0.githubToken = key; s0.chatRepo = repo; await store.set('secrets', s0);
        log('web-connect', { what: 'webchat' });
        return `Website chat is connected. On the phone: press ${require('../menumap').shortKeys('company')}.`;
      }
      case 'pgkey': {
        const key = String(p.pgkey || '').trim();
        if (!secretsLib.valid('postgridKey', key)) return 'That does not look like a PostGrid key. It starts with live_sk_ or test_sk_. Copy it again.';
        const r = await timed('https://api.postgrid.com/print-mail/v1/letters?limit=1', { headers: { 'x-api-key': key } }).catch(() => null);
        if (!r || !r.ok) return r && (r.status === 401 || r.status === 403) ? 'PostGrid did not accept that key. Copy it again.' : 'Could not check the key right now. Try again in a minute.';
        await putSecret('postgridKey', key);
        log('web-connect', { what: 'postgrid', live: key.startsWith('live_') });
        return key.startsWith('live_') ? 'Mailing is connected. Each letter still needs you to press 1 on the phone.' : 'Mailing is connected in practice mode (test key): nothing is really mailed.';
      }
      case 'zdone': {
        const list = (await store.get('zelle-todo')) || [];
        const left = list.filter((x) => x.id !== String(p.zid || ''));
        if (left.length === list.length) return 'That one was already taken off the list.';
        await store.set('zelle-todo', left);
        log('web-settings', { what: 'zelle-done' });
        return 'Taken off your Zelle list.';
      }
      case 'aikey': {
        const key = String(p.aikey || '').trim();
        if (!secretsLib.valid('anthropicKey', key)) return 'That does not look like a Claude key. It starts with sk-ant-. Copy it again.';
        const r = await timed('https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } }).catch(() => null);
        if (!r || !r.ok) return r && (r.status === 401 || r.status === 403) ? 'Claude did not accept that key. Make a new one and try again.' : 'Could not check the key right now. Try again in a minute.';
        await putSecret('anthropicKey', key);
        log('web-connect', { what: 'ai' });
        return 'The AI is connected. Ask a question, email summaries, letters and the shopping assistant work on your next call.';
      }
      case 'zinc-start': {
        const r = await timed('https://api.zinc.com/device/code', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(/^zn_test_/.test(env.ZINC_API_KEY || '') ? { Authorization: 'Bearer ' + env.ZINC_API_KEY } : {}) }, body: JSON.stringify({ name: 'My Dialjet' }) }).catch(() => null);
        const j = r && r.ok ? await r.json().catch(() => null) : null;
        if (!j || !j.device_code || !/^https:\/\/app\.zinc\.com\//.test(j.verification_uri_complete || '')) return 'Could not start the connection right now. Try again in a minute.';
        await store.set('zinc-device', { dc: j.device_code, link: j.verification_uri_complete, code: j.user_code, until: now() + (j.expires_in || 900) * 1000 }, j.expires_in || 900);
        return 'Step 1 is below: open the link and click Allow.';
      }
      case 'zinc-check': {
        const d = await store.get('zinc-device');
        if (!d || d.until < now()) return 'The link expired. Press "Connect real orders" again.';
        const r = await timed('https://api.zinc.com/device/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device_code: d.dc }) }).catch(() => null);
        const j = r ? await r.json().catch(() => ({})) : {};
        const key = j.api_key || j.key;
        if (r && r.ok && secretsLib.valid('zincKey', key)) {
          await putSecret('zincKey', key);
          await store.del('zinc-device');
          log('web-connect', { what: 'orders' });
          return `Real orders are connected. Your Zinc wallet has ${dollars(Number(j.wallet_balance_cents) || 0)}. Add your delivery address below if you have not yet.`;
        }
        const code = (j.error && (j.error.code || j.error)) || j.code || '';
        if (code === 'access_denied') { await store.del('zinc-device'); return 'You clicked Deny, so nothing was connected.'; }
        if (code === 'expired_token') { await store.del('zinc-device'); return 'The link expired. Press "Connect real orders" again.'; }
        return 'Not approved yet. Open the link, click Allow, then press "I clicked Allow" again.';
      }
      case 'mail-url': {
        const u = String(p.mailurl || '').trim();
        const sec = await getSecrets();
        if (!secretsLib.valid('mailUrl', u)) return 'That is not the right link. It starts with https://script.google.com/macros/s/ and ends with /exec.';
        const r = await timed(u + '?op=ping&s=' + encodeURIComponent(sec.mailSecret || ''), { redirect: 'follow' }, 9000).catch(() => null);
        const j = r && r.ok ? await r.json().catch(() => null) : null;
        if (!j || !j.ok) return 'The link did not answer. Check that "Who has access" is "Anyone", and that you pasted the code from this page.';
        await putSecret('mailUrl', u);
        log('web-connect', { what: 'email' });
        return 'Email is connected. Press 1 on your next call.';
      }
      case 'price':
      case 'logout':
      case '':
        return '';
      default:
        return '';
    }
  }

  async function main(k, msg, pg, params = {}) {
    const l = await shop.getList();
    const f = (a, inner, cls = '', at = '') => `<form method="post" action="${base}/shop" class="${cls}"${at}><input type="hidden" name="a" value="${a}"><input type="hidden" name="k" value="${k}"><input type="hidden" name="p" value="${pg}">${inner}</form>`;
    const go = (to, text, cls = '') => `<a href="${base}/shop?p=${to}" class="${cls}">${text}</a>`;
    const sec = await getSecrets();
    // Read before the page body: the Connections page saves a new email code,
    // which overwrites the keys that could not be opened.
    const lost = typeof store.unreadable === 'function' ? store.unreadable() : [];
    const on = {
      ai: !!env.ANTHROPIC_API_KEY || secretsLib.valid('anthropicKey', sec.anthropicKey),
      orders: /^zn_live_/.test(env.ZINC_API_KEY || '') || secretsLib.valid('zincKey', sec.zincKey),
      mail: !!(env.GMAIL_REFRESH_TOKEN || env.DIALDESK_MAIL_URL || secretsLib.valid('mailUrl', sec.mailUrl)),
    };
    const off = new Set(settingsLib.clean((await store.get('settings').catch(() => null)) || {}).off);
    const here = SECTION_OF[pg] || SECTIONS[0];
    // The menu. Computer: a rail on the left. Phone: a bottom bar with
    // Home, Email, Lists, Money and More (a sheet with everything).
    const { icon } = require('./theme');
    const S = (id) => SECTIONS.find((x) => x.id === id);
    const offPill = (x) => (off.has(x.id) ? ' <span class="pill off">OFF</span>' : '');
    const dest = (x, label, to = x.tabs[0][0], keyed = false, mi = x.mi) => {
      const top = ['home', 'mail', 'shop', 'money'].includes(x.id);
      const cur = x === here && !(keyed && top) && !(x.id === 'money' && (pg === 'sites') !== (to === 'sites'));
      return `<li><a href="${base}/shop?p=${to}" class="ri"${cur ? ' aria-current="page"' : ''}>${icon(mi)}<span class="rl">${keyed ? `<span class="k">${x.key}</span> ` : ''}${esc(label)}${offPill(x)}</span></a></li>`;
    };
    const main = [[S('home'), 'Home'], [S('mail'), 'Email'], [S('shop'), 'Lists'], [S('money'), 'Money', 'accounts'], [S('money'), 'Accounts', 'sites', 'account_balance'], [S('apps'), 'My phone']];
    const list = `<ul>${main.map(([x, n, to, mi]) => dest(x, n, to, false, mi)).join('')}<li class="grp">Phone menu</li>${SECTIONS.filter((x) => x.key).map((x) => dest(x, x.name, undefined, true)).join('')}<li class="grp">Your account</li>${dest(S('connect'), 'Connect')}${dest(S('security'), 'Security')}${dest(S('features'), 'Settings')}<li class="grp">Help</li><li><a href="${base}/shop?p=guide" class="ri">${icon('help')}<span class="rl">Guide</span></a></li></ul>`;
    const nav = `<nav class="rail" aria-label="Menu">${list}</nav>`;
    const bottom = `<nav class="bnav" aria-label="Menu, short">${main.slice(0, 4).map(([x, n, to]) => `<a href="${base}/shop?p=${to || x.tabs[0][0]}"${x === here && pg !== 'sites' ? ' aria-current="page"' : ''}>${icon(x.mi)}<span>${n}</span></a>`).join('')}<details class="bmore"><summary>${icon('menu')}<span>More</span></summary><div class="bsheet">${list}</div></details></nav>`;
    const tabs = here.tabs.length > 1 ? `<nav class="tabs">${here.tabs.map(([t, n]) => (t === pg ? `<b>${esc(n)}</b>` : go(t, esc(n)))).join('')}</nav>` : '';
    const offNote = off.has(here.id) ? `<p class="warn">This part is turned off on the phone (key ${here.key} is left out of the menus). ${go('features', 'Turn it on')}</p>` : '';
    const banner = !on.orders && ['list', 'price', 'orders'].includes(pg) ? `<p class="warn">Practice mode: nothing is really bought yet. ${go('connect', 'Turn on real orders')}</p>` : '';
    let body = '';
    const sv = ['cars', 'support', 'letters', 'book', 'money'].includes(pg) ? await servicesParts(f) : null;
    const sf = await settingForms(f);
    if (pg === 'home') body = await homePage(l, on, go, off);
    else if (pg === 'list') body = await listPage(l, f, go);
    else if (pg === 'price') body = await pricePage(l, f, go);
    else if (pg === 'orders') body = await ordersPage(l, f);
    else if (pg === 'shopset') body = sf.shop;
    else if (pg === 'email') body = sf.senders + await foldersPage(f);
    else if (pg === 'alerts') body = await alertsPage(f, on);
    else if (pg === 'letters') body = sv.letters;
    else if (pg === 'cars') body = sv.cars;
    else if (pg === 'places') body = sf.places;
    else if (pg === 'book') body = sv.book;
    else if (pg === 'support') body = sv.support;
    else if (pg === 'today') body = sf.today + await todaySection();
    else if (pg === 'minyan') body = await minyanSection(f);
    else if (pg === 'money') body = sf.bank + await moneyPage(f) + sv.agents;
    else if (pg === 'accounts') body = await accountsPage(f, on);
    else if (pg === 'sites') body = await siteSection(f);
    else if (pg === 'apps') {
      const key = String(env.GOOGLE_MAPS_KEY || '').trim();
      body = await myPhone.view(params, { ...(await phoneCtx()), f, base, icon, msg, maps: key ? require('../providers/google-maps').createGoogleMaps({ apiKey: key, fetchImpl }) : null, weather: require('../weather').createWeather({ fetchImpl, now }) });
    }
    else if (pg === 'ask') body = sf.ask;
    else if (pg === 'features') body = sf.features + await pronSection(f); // Part E: Settings, Pronunciation
    else if (pg === 'gemachs') body = await gemachsPage(f);
    else if (pg === 'activity') body = await activityPage(f);
    else if (pg === 'messages') body = await messagesPage(f);
    else if (pg === 'security') body = await securityPage(f);
    else if (pg === 'connect') body = addShowMe(await connectSection(f, sec, on));
    const lostNote = lost.length ? `<p class="warn">Your saved keys can't be opened, because the master key changed. Please enter them again on the ${go('connect', 'Connections page')}.${lost.includes('banks') ? ' Bank links need to be linked again under Money, Banks and budget.' : ''}</p>` : '';
    const say = msg && pg !== 'apps' ? (/saved|added|removed|updated|deleted|turned (on|off)/i.test(msg) ? `<p class="msg snack" role="status">${esc(msg)}</p>` : `<p class="msg">${esc(msg)}</p>`) : '';
    return `<a class="skip" href="#main">Skip to main content</a><header class="pbar"><a class="mark" href="${base}/shop?p=home"><img class="logo" src="${base}/logo-192.png" width="32" height="32" alt=""><h1>My Dialjet</h1></a>${f('logout', '<button class="ghost small">Sign out</button>', 'out')}</header><div class="app">${nav}<main id="main">${here.id === 'home' || here.id === 'apps' ? '' : `<h2 class="sec">${here.id === 'ask' ? 'Assistant: just talk after your PIN' : `${here.key ? `Phone key ${here.key}: ` : ''}${esc(here.name)}`}</h2>`}${tabs}${say}${lostNote}${offNote}${banner}${body}${footNote()}</main></div>${bottom}`;
  }

  // ---------- Accounts: one-time setup, then everything by phone ----------
  const EVENT_SAY = { 'secret-unreadable': 'Saved keys could not be opened (the master key changed)', 'trusted-saved': 'Trusted numbers changed', 'caller-list-saved': 'Caller list changed', 'line-paused': 'Phone line paused', 'line-resumed': 'Phone line turned back on', 'bank-link-start': 'Bank linking started', 'bank-linked': 'Bank linked', 'bank-unlinked': 'Bank unlinked', 'auth-ok': 'Phone PIN correct', 'auth-fail': 'Wrong phone PIN', lockout: 'Phone line locked for a while (wrong PINs)', 'lockout-all': 'Phone PIN locked for everyone for 15 minutes', 'stepup-ok': 'Confirmation PIN correct', 'stepup-fail': 'Wrong confirmation PIN', 'stepup-cancel': 'Confirmation canceled', 'stepup-lockout': 'Confirming turned off for an hour (4 wrong PINs)', 'caller-not-allowed': 'A call from a number not on your list', 'connector-use': 'Alerts heard by phone', 'accounts-saved': 'Account alerts saved', 'site-key-made': 'Login helper key made', 'site-added': 'Website login added', 'site-removed': 'Website login removed', 'site-check': 'Login helper started', 'site-onoff': 'Login helper turned on or off', 'money-setting': 'Budget or warnings changed', 'alert-calls': 'Alert calls changed' };
  const etTime = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  async function alertsPage(f, on) {
    const a = await alertsLib.accountSettings(store);
    const saved = await alertsLib.savedAlerts(store);
    const count = (k) => saved.items.filter((x) => x.k === k).length;
    const boxes = alertsLib.KINDS.map((k) => `<label class="sw"><input type="checkbox" name="al_${k}"${a.on.includes(k) ? ' checked' : ''}> <b>${alertsLib.KIND_SAY[k]}</b> <span class="muted">${({ zelle: 'money you got or sent with Zelle (asks your PIN again first)', bank: 'charges, deposits, withdrawals and balance alerts (asks your PIN again first)', bills: 'bills ready, amounts due, autopay and payments received', orders: 'shipped, out for delivery, delivered', travel: 'flight delays, cancellations, gate changes, check-in' })[k]}</span></label>`).join('');
    return `<section class="card"><h2>Accounts and alerts: one-time setup</h2>
<p>Set this up once here. After that, everything is by phone: press <b>1</b> (Email), then <b>8</b> (Account alerts), or just say <i>"did I get a Zelle"</i>, <i>"bank alerts"</i>, <i>"autopay"</i> or <i>"is my flight delayed"</i>.</p>
<p class="muted">Dialjet reads the alert emails you already get, using the email connection you set up. It keeps only one short sentence per alert, like "You received 40 dollars from Sarah with Zelle", for 30 days. It never keeps the email, never reads security codes, passwords or full account numbers (only the last 4 digits), and never moves money. Reading alerts never signs in anywhere.</p>
${on.mail ? '' : '<p class="warn">Connect your email first (Connections page, box 2).</p>'}
${f('accounts', `${boxes}<hr><p><b>Your bank or company not known yet?</b> <span class="muted">Dialjet trusts alerts only from companies it knows (like Chase, Verizon, PayPal and Amazon), checked by Gmail. Add your own bank's email domain here, the part after the @ in its alert emails.</span></p>${a.senders.map((x) => `<label class="sw"><input type="checkbox" name="sd_${esc(x.d.replace(/\W/g, '_'))}"> Remove <b>${esc(x.n)}</b> (${esc(x.d)})</label>`).join('')}<label class="f">Email domain <input name="sdomain" placeholder="mybank.com" class="md" maxlength="60"></label><label class="f">Name to say <input name="sname" placeholder="My Bank" class="md" maxlength="30"></label><hr><label class="sw"><input type="checkbox" name="alloff"${a.off ? ' checked' : ''}> <b>Turn off all account features</b> <span class="muted">(the off switch: nothing about accounts is read on the phone)</span></label><button class="big">Save</button>`)}
</section>
<section class="card"><h2>Alerts found</h2><p>${alertsLib.KINDS.map((k) => `${alertsLib.KIND_SAY[k]}: ${count(k)}`).join(' · ')}</p><p class="muted">Last checked: ${saved.t ? etTime(saved.t) : 'not yet'}. Dialjet checks again when you ask on the phone (press 9 there).</p>${f('alertsnow', '<button class="ghost">Check my email for alerts now</button>')}</section>
${await callsCard(f)}
${await emergencyCard(f)}`;
  }
  // Alert calls (src/alertcalls.js): which alerts ring the owner's phone.
  async function emergencyCard(f) {
    const E = require('../emergency');
    const saved = await E.lines(store);
    const show = (n) => n ? `(${n.slice(2, 5)}) ${n.slice(5, 8)}-${n.slice(8)}` : '';
    const rows = E.LINES.map(([k, name]) => `<label class="f">${esc(name)} <input name="en_${k}" inputmode="tel" class="md" maxlength="20" placeholder="732 555 0100" value="${esc(show(saved[k] && saved[k].n))}"></label><label class="sw"><input type="checkbox" name="eo_${k}"${saved[k] ? ' checked' : ''}> I checked this ${esc(name)} number myself</label>`).join('');
    return `<section class="card"><h2>Emergency lines</h2>
<p>If you say "Hatzalah", "ambulance", "911", "police" or "fire" on any screen, Dialjet always says first: <b>If this is an emergency, hang up now and dial 9 1 1.</b></p>
<p>If you save your own local Hatzalah, Shomrim or Chaverim number here, Dialjet then offers "To be connected, press 1". Dialjet never looks up an emergency number by itself. Type only a number you checked, from your community's official list.</p>
${f('emerset', `${rows}<p><button>Save emergency lines</button></p>`)}
</section>`;
  }
  async function callsCard(f) {
    const callsLib = require('../alertcalls');
    const c = await callsLib.settings(store);
    const desc = { zelle: 'money you got or sent with Zelle', bank: 'bank and card alerts', bills: 'bills ready, amounts due, autopay', orders: 'shipped, out for delivery, delivered', travel: 'flight delays and changes', money: 'a card payment your accounts will not cover, an automatic payment from an account that is short, or a low balance (from the bank facts Dialjet already has; it never asks the banks just for this)' };
    const used = Number(await store.get(callsLib.monthKey(now())).catch(() => 0)) || 0;
    const boxes = callsLib.KINDS.map((k) => `<label class="sw"><input type="checkbox" name="ck_${k}"${c.kinds.includes(k) ? ' checked' : ''}> <b>${esc(k === 'money' ? 'Money warnings' : alertsLib.KIND_SAY[k])}</b> <span class="muted">${esc(desc[k] || '')}</span></label>`).join('');
    const shown = c.to ? `(${c.to.slice(2, 5)}) ${c.to.slice(5, 8)}-${c.to.slice(8)}` : '';
    return `<section class="card"><h2>Alert calls</h2>
<p>Dialjet can ring your phone for the alerts you choose. The call says the alert twice and hangs up. ${c.on ? `<b>On</b>, to ${esc(shown)}.` : '<b>Off.</b>'}</p>
<p class="muted">About 2 cents a call (Twilio). At most 3 calls a day and 10 a month (traffic calls count too; ${used} used this month), and ${callsLib.MAX_ALL} a month for every kind of call together, reminders included. Never 10 PM to 8 AM, and never on Shabbos or Yom Tov: a call that has to wait comes later, if the alert is still new. Dialjet looks for new alerts on a free timer that runs only every few hours, so a call can come several hours after the email. It is a reminder, not an instant alarm. Only alerts from senders that passed the email checks ring.</p>
${f('callsset', `<label class="sw"><input type="checkbox" name="con"${c.on ? ' checked' : ''}> <b>Turn alert calls on</b></label><label class="f">Your phone number to call <input name="cto" inputmode="tel" class="md" maxlength="20" placeholder="732 555 0100" value="${esc(shown)}"></label><p><b>Which alerts ring your phone</b></p>${boxes}<button class="big">Save</button>`)}
<p class="muted">By phone: Email, then 8 (Account alerts), then 8 again.</p></section>`;
  }
  // The owner's report of his own calls (V6a): what the phone heard in the
  // last 7 days. Only on this private page; the record is deleted after 30
  // days (src/turnlog.js).
  async function heardCard() {
    const T = require('../turnlog');
    const all30 = await T.list(store, 30, now());
    const r = T.report(all30.filter((x) => x.t >= now() - 7 * 864e5));
    const m30 = T.report(all30);
    // The monthly view (owner, V6): the whole 30 days the record keeps,
    // and how each speech recognizer did.
    const month = m30.turns ? `<p><b>Last 30 days:</b> ${m30.turns} spoken turns, understood ${Math.round((m30.understood / m30.turns) * 100)}%. Not understood ${m30.missed}: ${m30.heardWrong} heard badly, ${m30.understoodWrong} heard right but not understood.</p>` : '';
    const mrows = m30.models.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.n}</td><td>${x.understood}%</td><td>${x.sure == null ? '-' : x.sure + '%'}</td></tr>`).join('');
    const models = m30.models.length ? `<details><summary>Speech recognizers compared (30 days)</summary><table class="keys"><tr><th>Recognizer</th><th>Turns</th><th>Understood</th><th>How sure it was</th></tr>${mrows}</table><p class="muted">To compare another recognizer, change DIALDESK_SPEECH_MODEL in Twilio (for example deepgram_nova-2 or googlev2_telephony) for a week, then look here again. Prices can differ between recognizers: check Twilio's speech recognition price list before changing it.</p></details>` : '';
    if (!r.turns && !m30.turns) return '<section class="card"><h2>How well Dialjet understood you</h2><p>No spoken turns in the last 30 days yet.</p></section>';
    if (!r.turns) return `<section class="card"><h2>How well Dialjet understood you</h2><p>No spoken turns in the last 7 days.</p>${month}${models}</section>`;
    const pc = (x) => Math.round((x / r.turns) * 100);
    const rows = r.worst.map((x) => `<li>${esc(etTime(x.t))}, ${esc(x.s)}: "${esc(x.h)}"${x.c != null ? ` <span class="muted">(sure ${Math.round(x.c * 100)}%)</span>` : ''}</li>`).join('');
    // The weekly top 20 of what it missed (owner, Dec 30).
    const topRows = T.top(all30.filter((x) => x.t >= now() - 7 * 864e5), 20).map((x) => `<li>"${esc(x.h)}"${x.n > 1 ? ` <b>${x.n} times</b>` : ''}${x.wrong ? ' <span class="muted">(you said the answer was wrong)</span>' : ''}</li>`).join('');
    const sc = r.screens.filter((x) => x.miss).map((x) => `<li>${esc(x.s)}: ${x.miss} of ${x.n}</li>`).join('');
    return `<section class="card"><h2>How well Dialjet understood you</h2>
<p>Last 7 days: ${r.turns} spoken turns. Understood ${r.understood} (${pc(r.understood)}%). Not understood ${r.missed} (${pc(r.missed)}%): ${r.heardWrong} the phone heard badly (the words came out wrong), ${r.understoodWrong} heard clearly but Dialjet did not know what to do.</p>
${sc ? `<p><b>Screens with the most misses</b></p><ul>${sc}</ul>` : ''}
${topRows ? `<p><b>What it missed most this week</b></p><ol>${topRows}</ol><p class="muted">After a wrong answer, say "that's wrong" and it is added here.</p>` : ''}
${rows ? `<details><summary>The ${r.worst.length} turns Dialjet did not understand</summary><ul>${rows}</ul></details>` : ''}
${month}${models}
<p class="muted">Only your own calls. Kept 30 days, then deleted. Never kept while you say a message or type to a company's chat, and numbers are blanked.</p></section>`;
  }
  async function messagesPage(f) {
    const VM = require('../voicemail');
    const b = await VM.box(store);
    const rc = (await store.get('recap').catch(() => null)) || {};
    const rows = b.list.map((m) => `<tr><td>${esc(VM.when(m.at))}${m.heard ? '' : ' <b>New</b>'}</td><td>${m.from ? 'Ends in ' + esc(m.from) : 'Unknown'}</td><td>${m.secs} sec</td><td>${VM.okUrl(m.url) ? `<audio controls preload="none" src="${esc(m.url)}.mp3"></audio>` : ''}</td><td>${f('vmdel', `<input type="hidden" name="id" value="${esc(m.id)}"><button class="gho">Delete</button>`)}</td></tr>`).join('');
    return `<section class="card"><h2>Messages from other callers</h2>
<p>When this is on, someone who calls your Dialjet line and does not know your PIN hears "To leave a message, press star" after a wrong try. Up to 2 minutes are recorded. On your next call you hear "You have 1 new message"; say "my voicemail" to hear it. Your PIN and the lockout work exactly as before.</p>
<p class="muted">Cost: Twilio charges a small amount for each recorded minute and for keeping recordings (about a quarter of a cent a minute). There is no transcription, which would cost more. Deleting a message here takes it off your list.</p>
${f('vmset', `<label><input type="checkbox" name="on" value="1"${b.on ? ' checked' : ''}> Take messages from other callers</label><br><label>Your email address for Dialjet notices (optional): <input type="email" name="email" value="${esc(b.email)}" placeholder="you@example.com"></label><br><label><input type="checkbox" name="recap" value="1"${rc.on ? ' checked' : ''}> Email me a short note when a call places an order or sends an email, letter or fax (what was done and when, nothing more)</label><br><span class="muted">With an address saved, new messages are emailed to it too.</span><br><button>Save</button>`)}
${b.list.length ? `<table class="keys"><tr><th>When</th><th>From</th><th>Length</th><th>Listen</th><th></th></tr>${rows}</table>` : '<p class="muted">No messages.</p>'}</section>`;
  }
  // Calls by month (owner, monthly report): how many and how long.
  function monthsTable(calls) {
    const by = {};
    for (const c of calls) {
      const k = new Date(c.s).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', year: 'numeric' });
      const b = (by[k] = by[k] || { n: 0, secs: 0, signed: 0 });
      b.n++; b.secs += Math.max(0, Math.round((c.e - c.s) / 1000)); if ((c.d || []).includes('signin')) b.signed++;
    }
    const rows = Object.entries(by).map(([k, b]) => `<tr><td>${esc(k)}</td><td>${b.n}</td><td>${b.signed}</td><td>${Math.round(b.secs / 60)} min</td></tr>`).join('');
    return `<p><b>By month</b></p><table class="keys"><tr><th>Month</th><th>Calls</th><th>Signed in</th><th>Total time</th></tr>${rows}</table>`;
  }
  async function activityPage(f) {
    const A = require('../activity');
    const calls = await A.list(store, 90, now());
    const rows = calls.slice(0, 200).map((c) => { const x = A.say(c); return `<tr><td>${esc(require('../voicemail').when(c.s))}</td><td>${esc(x.len)}</td><td>${esc(x.did)}</td></tr>`; }).join('');
    return `<section class="card"><h2>Call log</h2>
<p>Each call to your Dialjet line: when, how long, and what was done. It never keeps what was said, email text, names, numbers, PINs or codes. Calls are kept for 90 days.</p>
${calls.length ? monthsTable(calls) : ''}
${calls.length ? `<table class="keys"><tr><th>When</th><th>Length</th><th>What was done</th></tr>${rows}</table>` : '<p class="muted">No calls yet.</p>'}
${calls.length ? f('actclear', '<button class="gho">Delete my call log</button>') : ''}</section>`;
  }
  async function gemachsPage(f) {
    const G = require('../gemach');
    const { items, note, t } = await G.load(store);
    const groups = {};
    items.forEach((x, i) => { (groups[x.c || 'Other'] = groups[x.c || 'Other'] || []).push([x, i]); });
    const fld = (nm, v, ph, cls = '') => `<input name="${nm}" value="${esc(v || '')}" placeholder="${ph}" class="${cls}">`;
    const row = ([x, i]) => `<li>${f('gmsave', `<input type="hidden" name="i" value="${i}">${fld('gn', x.n, 'Name')} ${fld('gw', x.w, 'What it lends or does', 'wide')} ${fld('gp', x.p, 'Phone(s)')} ${fld('ga', x.a, 'Area', 'md')} ${fld('gc', x.c, 'Category', 'md')} <button>Save</button>`, 'inl')}${f('gmdel', `<input type="hidden" name="i" value="${i}"><button class="gho">Delete</button>`, 'inl')}</li>`;
    const list = Object.entries(groups).sort((a, b) => b[1].length - a[1].length).map(([c, rows]) => `<details><summary><b>${esc(c)}</b> (${rows.length})</summary><ul class="plain">${rows.map(row).join('')}</ul></details>`).join('');
    const lkw = items.some((x) => /lakewood/i.test(x.a));
    return `<section class="card"><h2>Gemachs and hotlines</h2>
<p>Say on the phone <i>"gemach for a pack n play"</i>, <i>"bris pillow gemach in Lakewood"</i> or <i>"where can I borrow a wheelchair"</i>. Dialjet finds a gemach by the item or the gemach's name, never by a person's name, and reads one number at a time, the closest first. Say <i>"no answer"</i> or press 2 for the next one. Say <i>"shiur line"</i> for the phone shiurim in your list.</p>
<p class="muted">This list is private: it is kept only in your own Dialjet storage, never in the public code or the public website. Most numbers are volunteers' home phones, so Dialjet only reads them to you; it never dials them.</p>
<p>${items.length ? `<b>${items.length}</b> entries${t ? `, last changed ${esc(etTime(t))}` : ''}.` : 'Your list is empty.'}${note ? ` <span class="muted">${esc(note)}</span>` : ''}</p>
${lkw ? '<p class="muted">Note: in the Hakhel gemach list, Lakewood numbers had no area code, so 732 was added. If one does not work, try 848.</p>' : ''}
</section>
<section class="card"><h2>Load a list</h2>
<p>New here? Many communities print a gemach list, like the Hakhel gemach list. If you have one as a spreadsheet, save it as a CSV file (columns: Name, Category, What it is, Phone(s), Area), then load it below in one minute: <b>Choose your file</b>, then <b>Load the list</b>. You can also type your own entries.</p>
${f('gmup', `<p><label class="f">Choose your file (CSV) <input type="file" accept=".csv,text/csv" data-csv="gmcsv"></label></p><p><label class="f">Or paste it here <textarea name="csv" id="gmcsv" rows="4" class="wide" placeholder="Name,Category,What it is,Phone(s),Area"></textarea></label></p><p><label class="sw"><input type="radio" name="mode" value="replace" checked> Replace my list</label> <label class="sw"><input type="radio" name="mode" value="add"> Add to my list</label></p><p><button>Load the list</button></p>`)}
</section>
<section class="card"><h2>Add one</h2>
${f('gmadd', `${fld('gn', '', 'Name, like Pack n Play Gemach')} ${fld('gw', '', 'What it lends or does', 'wide')} ${fld('gp', '', 'Phone, like (732) 555-0100 x12')} ${fld('ga', '', 'Area, like Lakewood', 'md')} ${fld('gc', '', 'Category, like Baby', 'md')} <button>Add</button>`)}
</section>
${items.length ? `<section class="card"><h2>Your list</h2><p class="muted">Change a line and press Save, or press Delete.</p>${list}</section>` : ''}`;
  }
  async function accountsPage(f) { return bankSection(f); }
  async function securityPage(f) {
    const events = (await auditLog.list()).slice(0, 15);
    const stepUp = env.DIALDESK_STEPUP_HASH ? 'a separate confirmation PIN' : 'your main PIN, entered again';
    const allow = String(env.DIALDESK_ALLOWED_CALLERS || '').trim() ? 'on' : 'off (any number can try the PIN)';
    const p4 = (await store.get('pin4').catch(() => null)) || {};
    const pin4Card = `<section class="card"><h2>Short PIN from your own phones</h2>
<p>When this is on, a call from one of your trusted numbers can sign in with just the last 4 digits of your PIN, then pound. Your full PIN is still asked before anything is sent, ordered or paid, before money and the vault, and before settings change. It is ${p4.on ? '<b>on</b>' : '<b>off</b>'}.</p>
<p class="muted">Caller ID can be faked by someone who knows your number. That is why the full PIN stays for everything important.</p>
${f('pin4set', `<label><input type="checkbox" name="on" value="1"${p4.on ? ' checked' : ''}> Allow the short PIN from my trusted numbers</label><br><label>Your full PIN (to turn it on): <input type="password" name="pin" inputmode="numeric" autocomplete="off"></label><br><button>Save</button>`)}</section>`;
    return `${await securitySection(f)}
${pin4Card}
${await heardCard()}
<section class="card"><h2>Phone line safety</h2><ul>
<li>PIN: 3 wrong tries end the call and lock the line for 1, then 5, 15 and 60 minutes.</li>
<li>Before anything is sent or ordered, and before money alerts, Dialjet asks for ${stepUp}.</li>
<li>Saved keys are ${env.DIALDESK_MASTER_KEY ? '<b>encrypted</b>' : '<b>not encrypted yet</b>'}.</li>
<li>Caller list: ${allow}.</li>
<li>${env.DIALDESK_LIVE_AGENTS === 'off' ? 'Banks, Gelt, payment lines, carriers and company support lines are turned off.' : 'Banks, Gelt, payment lines, carriers and company support lines connect your call; Dialjet itself never moves money or takes card numbers.'}</li>
<li>Concierge and errand agents, like Shopasgo, are ${env.DIALDESK_CONCIERGE === 'on' ? 'on' : 'turned off'}.</li></ul></section>
<section class="card"><h2>Recent security events</h2>${events.length ? `<table>${events.map((e) => `<tr><td>${esc(etTime(e.t))}</td><td>${esc(EVENT_SAY[e.e] || e.e)}</td></tr>`).join('')}</table>` : '<p class="muted">None yet.</p>'}</section>`;
  }

  // Login helper (src/sites.js, runner/login-runner.js). The password is
  // locked in the owner's browser (PAGE_JS) before the form is sent.
  async function siteSection(f) {
    const head = '<section class="card"><h2>Login helper: your accounts on websites</h2>';
    if (env.DIALDESK_TIER2 === 'off') return `${head}<p class="muted">Turned off.</p></section>`;
    const repo = env.DIALDESK_CHAT_REPO || '';
    if (!env.DIALDESK_GITHUB_TOKEN || !repo) return `${head}<p class="muted">It runs in your private GitHub repository, like the website chat. Connect the website chat first, on the Connections page.</p></section>`;
    if (!env.DIALDESK_MASTER_KEY) return `${head}<p class="warn">Encryption is off, so no website login can be saved.</p></section>`;
    const v = await sitesLib.load(store);
    const fx = await sitesLib.facts(store);
    const what = `<p><b>What it is for:</b> bills with an amount due, like electric, gas, water, phone, internet, insurance and credit cards. It signs in, reads the amount due and the due date, and tells you on the phone.</p>
<p>A hidden browser in your private GitHub repository signs in to your accounts on websites, like the electric company, the phone company or your bank, and reads the amount due, the due date or the balance. Then on the phone: press <b>7</b>, then <b>4</b>, or say <i>"check my website accounts"</i>. It checks by itself once a day too. It also lists offer buttons ("Activate offer") and call-back buttons ("Request a call back") it sees: on the phone press <b>0</b> there to hear them, and it clicks one only when you choose it. It never pays, buys or moves money.</p>
<p class="warn"><b>About banks:</b> some banks flag or lock sign-ins that come from cloud computers like this helper's, and many banks' terms do not allow automated sign-ins. For bank balances, use Plaid instead (Money, Banks and budget): it is the bank-approved way. Use the login helper for utilities, the phone company and store accounts.</p>
<p class="muted">Your password is locked in this browser, on your computer, before it is sent. Dialjet keeps only the locked copy and cannot open it; only the helper can, with the key you save in GitHub. It types the password only on the website you gave. It only reads: it never pays, transfers or sends anything. If a website asks for a code or shows a robot check, it stops; you check that one yourself. No AI sees the page.</p>`;
    const gen = f('sitekeys', `<input type="hidden" name="enc"><input type="hidden" name="sig">
<p><button type="button" class="big" id="lkgen">Step 1: Make the helper's key</button></p>
<div id="lkbox" hidden><p><b>Step 2:</b> Copy this key. It is shown only once, and Dialjet never keeps it.</p><textarea id="lkout" class="code" rows="4" readonly aria-label="The helper key to copy"></textarea><p><button type="button" id="lkcopy">Copy the key</button></p>
<p><b>Step 3:</b> <a href="https://github.com/${esc(repo)}/settings/secrets/actions/new" target="_blank" rel="noreferrer">Open GitHub's new secret page</a>. In <b>Name</b> type <b>DIALDESK_LOGIN_KEY</b>. Click in <b>Secret</b> and paste (Ctrl+V). Click <b>Add secret</b>.</p>
<p><b>Step 4:</b> Come back here and click: <button>I saved it in GitHub</button></p></div>`, '', ' data-lk="keys"');
    if (!v.pub) return `${head}${what}${gen}</section>`;
    const key = v.keyOk ? '<p class="msg">The helper\'s key works.</p>' : `<p class="warn">Step 5: test that GitHub has the key. ${f('sitetest', '<button>Test the key</button>', 'inline')} Then wait one minute and reload this page.</p>`;
    // One form both adds a website and saves one again (with its id).
    const lockForm = (x) => f('siteadd', `<input type="hidden" name="ct">${x ? `<input type="hidden" name="id" value="${esc(x.id)}">` : ''}
<label class="f">Name to say on the phone <input name="name" maxlength="40" placeholder="PSE&amp;G" class="md" required${x ? ` value="${esc(x.name)}"` : ''}></label>
<label class="f">Its sign-in page (the address in the browser when you sign in) <input name="url" maxlength="300" placeholder="https://www.example.com/login" required${x ? ` value="${esc(x.url)}"` : ''}></label>
<label class="f">Page to read, if not the first page after signing in <span class="muted">(optional, like the billing page)</span> <input name="read" maxlength="300" placeholder="https://www.example.com/billing"${x && x.read ? ` value="${esc(x.read)}"` : ''}></label>
<label class="f">User name or email <input class="lku" autocomplete="off" required></label>
<label class="f">Password <input class="lkp" type="password" autocomplete="new-password" required></label>
<p class="muted">The user name and password have no name in this form, so they are never sent as they are. The page locks them first; without that, nothing is sent.</p>
${x ? '' : `<p class="warn"><b>Big stores:</b> Amazon, Walmart, Target, Best Buy and other big stores almost always block automatic sign-ins from servers, and they have no bill. Their orders come from your email instead (Email, then packages). <label><input type="checkbox" name="anyway" value="1"> Add it anyway</label></p>`}
<button class="big">${x ? 'Lock and save again' : 'Lock and save'}</button> <span class="lkmsg muted"></span>`, '', ` data-lk="add" data-pub="${esc(v.pub.enc)}"`);
    // One status per site, then one row of buttons: Check now, Change
    // password, Remove (owner, A7). The password form opens below the row.
    const one = (x) => {
      const r = fx[x.id];
      const nm = sitesLib.niceName(x.name);
      const said = sitesLib.siteSay(x, r, now()).replace(/ Daily checks of this one are paused until you update it on your website\./, '');
      const status = sitesLib.paused(r)
        ? `<p class="warn">${esc(said)}${sitesLib.wrongPw(r) ? ' Dialjet will not try that password again (banks lock an account after a few wrong tries).' : ''} Daily checks of this one are paused until you save it again here.</p>`
        : `<p class="muted">${esc(said)}</p>`;
      const btns = `<div class="siterow" style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start">${sitesLib.wrongPw(r) ? '' : f('sitecheck', `<input type="hidden" name="id" value="${esc(x.id)}"><button class="ghost small">Check now</button>`, 'inline')}<details class="sitechg"><summary class="btn ghost small" style="cursor:pointer;list-style:none">Change password</summary>${lockForm(x)}</details>${f('sitedel', `<input type="hidden" name="id" value="${esc(x.id)}"><button class="ghost small">Remove</button>`, 'inline')}</div>`;
      return `<li><b>${esc(nm)}</b> <span class="muted">${esc(new URL(x.url).hostname)}</span>${status}${btns}</li>`;
    };
    const list = v.list.length ? `<style>.sitechg[open]{flex-basis:100%;order:9}.sitechg>summary::-webkit-details-marker{display:none}</style><ul>${v.list.map(one).join('')}</ul>` : '<p class="muted">No website added yet.</p>';
    const add = v.list.length >= sitesLib.MAX_SITES ? '' : `<h3>Add a website</h3>${lockForm(null)}`;
    const sw = f('siteon', `<input type="hidden" name="on" value="${v.on ? 'off' : 'on'}"><button class="ghost">${v.on ? 'Turn the login helper off' : 'Turn the login helper on'}</button>`, 'inline');
    return `${head}${what}${key}${v.on ? '' : '<p class="warn">The login helper is turned off.</p>'}${list}${add}<p>${v.list.length ? f('sitecheck', '<button class="ghost">Check all now</button>', 'inline') : ''} ${sw}</p><details><summary>Start over with a new key</summary><p class="muted">This removes every saved website login. Then delete the old secret in GitHub and save the new one.</p>${gen}</details></section>`;
  }

  async function bankSection(f) {
    const stage = plaidMode.mode === 'sandbox' ? '<span class="pill">Test mode (Plaid sandbox): fake banks only, $0</span>'
      : plaidMode.mode === 'production' ? '<span class="pill on">Real banks (approved)</span>' : '<span class="pill off">OFF</span>';
    const head = `<section class="card"><h2>Bank balances by phone ${stage}</h2>`;
    if (!plaid) {
      const why = plaidMode.why === 'live-not-approved' ? 'Real-bank Plaid keys are in Twilio, but real banks are not approved yet, so this stays off.' : 'Not set up yet. Claude will send you the short steps when you are ready. For real banks, Claude makes a new Plaid team (so it gets Plaid\'s free Trial plan, up to 10 bank connections), does not apply for Production, and does not remove and re-link banks while fixing problems, because each re-link uses up one of the 10.';
      return `${head}<p class="muted">${why} Read-only: Dialjet can only hear balances and recent activity. It can never move money.</p></section>`;
    }
    if (!env.DIALDESK_MASTER_KEY) return `${head}<p class="warn">Encryption is off, so no bank can be linked.</p></section>`;
    const b = await plaidLib.savedBanks(store, now());
    const mine = b.items.filter((x) => x.mode === plaid.mode);
    const invBanks = new Set((b.cache && Array.isArray(b.cache.nums) ? b.cache.nums : []).filter((a) => acctLib.kindOf(a) === 'inv').map((a) => String(a.bk || '')));
    const cardBanks = new Set((b.cache && Array.isArray(b.cache.nums) ? b.cache.nums : []).filter((a) => acctLib.kindOf(a) === 'card').map((a) => String(a.bk || '')));
    const ms0 = await moneyLib.settings(store).catch(() => ({ liab: false }));
    const liabOn = plaid.mode === 'sandbox' || ms0.liab;
    // What each bank offers through Plaid (cached 30 days): "Allow
    // investments" only where the bank has them; card issuers get card
    // statements only (owner, A6).
    const offers = await Promise.race([plaidLib.bankProducts({ plaid, store, items: mine, now, log }), new Promise((res) => setTimeout(() => res({}), 4000))]).catch(() => ({}));
    const invBtn = (x) => { const nm = String(x.name || 'Your bank').slice(0, 30); const ex = plaidLib.extrasFor(offers[x.id]); const inv = ex ? ex.includes('investments') : invBanks.has(nm); const crd = liabOn && (ex ? ex.includes('liabilities') && cardBanks.has(nm) : cardBanks.has(nm)); return inv || crd ? ` ${f('bankinv', `<input type="hidden" name="id" value="${esc(x.id)}"><button class="ghost small">${inv && crd ? 'Allow investments and card statements' : inv ? 'Allow investments' : 'Allow card statements'}</button>`, 'inline')}` : ''; };
    const listOf = () => mine.length ? `<ul>${mine.map((x) => `<li><b>${esc(x.name)}</b> <span class="muted">linked ${esc(etTime(x.t))}</span>${invBtn(x)}${x.need === 'login' ? ` <span class="warn">needs you to sign in again</span> ${f('bankfix', `<input type="hidden" name="id" value="${esc(x.id)}"><button class="small">Sign in again</button>`, 'inline')}` : ''} ${f('bankdel', `<input type="hidden" name="id" value="${esc(x.id)}"><button class="ghost small">Unlink</button>`, 'inline')}</li>`).join('')}</ul>` : '<p class="muted">No bank linked yet.</p>';
    // Banks finished in Plaid are added as soon as this page opens (Plaid's
    // part lasts only 30 minutes), even if "I finished linking" was missed.
    let auto = '';
    if (b.pend.length) {
      const out = await Promise.race([plaidLib.finishLinks({ plaid, store, now, log }), new Promise((res) => setTimeout(() => res(null), 6000))]).catch(() => null);
      if (out && out.added.length) {
        auditLog.record('bank-linked', { n: out.added.length, auto: true });
        log('web-settings', { what: 'bank-linked', n: out.added.length, auto: 1 });
        auto = `<p class="msg">Just linked: ${esc(out.added.join(', '))}.</p>`;
      }
      if (out) { const nb = await plaidLib.savedBanks(store, now()); b.items = nb.items; b.tries = nb.tries; b.pend = nb.pend; b.pending = nb.pending; }
      mine.splice(0, mine.length, ...b.items.filter((x) => x.mode === plaid.mode));
    }
    const pend = b.pending && now() - b.pending.t < 6 * 3600 * 1000 ? `<ol><li><a href="${esc(b.pending.url)}" target="_blank" rel="noreferrer"><b>${b.pending.fix ? `Open Plaid to sign in to ${esc(b.pending.name || 'your bank')} again` : 'Open Plaid to link your bank'}</b></a>. Sign in to your bank in Plaid's window. Dialjet never sees your bank password or codes.${plaid.mode === 'sandbox' ? ' In test mode, pick First Platypus Bank and sign in with user_good and pass_good.' : ''}</li><li>When Plaid says you are done, come back and click:</li></ol>${f('bankdone', '<button class="big">I finished linking</button>')}` : '';
    const tryRows = (b.tries || []).filter((x) => x.code !== 'OK').slice(0, 8);
    const tries = tryRows.length ? `<details${(b.tries[0] && b.tries[0].code !== 'OK') ? ' open' : ''}><summary>Banks that did not link, and why (${tryRows.length})</summary><ul>${tryRows.map((x) => `<li><b>${esc(x.name || 'A bank')}</b>: ${esc(plaidLib.trySay(x.code))}</li>`).join('')}</ul><p class="muted">Link one bank at a time: after Plaid says it is done, come back here before opening Plaid again.</p></details>` : '';
    // The last check, grouped by kind: checking, savings, certificates of
    // deposit, investments, credit cards.
    const cn = b.cache && Array.isArray(b.cache.nums) ? b.cache.nums : [];
    const kindsIn = acctLib.KINDS.filter((k) => cn.some((a) => acctLib.kindOf(a) === k));
    const cache = cn.length ? `<p class="muted">Last check (${esc(etTime(b.cache.at || b.cache.t))}):</p>${kindsIn.map((k) => `<p><b>${esc(acctLib.typesSay(cn.filter((a) => acctLib.kindOf(a) === k)))}</b></p><ul>${cn.filter((a) => acctLib.kindOf(a) === k).map((a) => `<li>${esc(acctLib.lineSay(a))}</li>`).join('')}</ul>`).join('')}${kindsIn.length > 1 ? `<p><b>${esc(acctLib.typesSay(cn).replace(/^.*(?=Everything together)/, ''))}</b></p>` : ''}`
      : b.cache && b.cache.accounts && b.cache.accounts.length ? `<p class="muted">Last check (${esc(etTime(b.cache.at || b.cache.t))}):</p><ul>${b.cache.accounts.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const ms = await moneyLib.settings(store).catch(() => ({ ...moneyLib.DEFAULTS }));
    const dv = (c) => (c ? String(Math.round(c / 100)) : '0');
    const budget = mine.length ? await budgetSection(f, ms, dv) : '';
    return `${head}<p>On the phone: press <b>7</b>, then <b>1</b>, or say <i>"what's my balance"</i>, <i>"how much do I owe on my credit cards"</i>, <i>"how much is in my savings"</i>, <i>"how much did I spend this month"</i>, <i>"how much did I spend at ShopRite"</i>, <i>"how much did I spend on groceries"</i>, <i>"how much is left for groceries"</i>, <i>"move 50 dollars from restaurants to groceries"</i>, <i>"make a budget plan"</i> or <i>"what bills are due"</i>. It asks your confirmation PIN first.</p>
<p>Then: totals from all your banks and warnings first; 1 balances by type (checking, savings, certificates of deposit, investments, cards, or one bank by name), 2 bank by bank, 3 credit cards with statement balances and due dates (and warnings when the money will not be there in time), 4 spending (1 by category, last month, one store, last 3 months, this week, by card, on track, 9 one category like groceries or hardware), 6 recent activity (more, money that came in, pending, biggest charges, find a charge by amount, one store), 7 budget by category (1 each category and what is left, 2 move money between categories, 3 make a plan, 4 change one; 9 more: past months, your own categories, monthly total, warnings, rollover, the 50/30/20 check), 8 bills due (then 1 subscriptions and monthly charges), 9 ask any question about your money in your own words, 0 more (money in and out, every account, on track, paydays, check again).</p>
<p class="muted">Read-only: Dialjet can only hear balances and charges. It can never move money. The bank link and the charges are saved encrypted, and Unlink removes them. Warnings are told when you call; Dialjet does not call or text you.</p>
${auto}${listOf()}${tries}${pend}${cache}${mine.length && cardBanks.size && plaid.mode !== 'sandbox' ? `<h3>Card statement balances and due dates</h3><p>Plaid can read each card's statement balance, minimum payment and due date (Plaid calls this Liabilities). Plaid may charge for it with real banks: check its price in your Plaid account, under Billing, before you turn it on. ${ms0.liab ? '<b>It is on.</b>' : 'It is off: due dates come from card emails and the day you paid in past months.'}</p>${f('liabset', `<input type="hidden" name="on" value="${ms0.liab ? '0' : '1'}"><button class="${ms0.liab ? 'ghost' : ''}">${ms0.liab ? 'Turn card statements off' : 'Turn card statements on'}</button>`, 'inline')}` : ''}${budget}
<p>${f('banklink', '<button class="big">Link a bank</button>', 'inline')} ${plaid.mode === 'sandbox' ? f('banktest', '<button class="ghost">Add a test bank (fake money)</button>', 'inline') : ''} ${mine.length ? f('bankcheck', '<button class="ghost">Check balances now</button>', 'inline') : ''}</p></section>`;
  }

  // The budget by category: a table of every category in the plan (plan,
  // moved, spent, left), a plan made from real spending, moving money between
  // categories, store rules, rollover, and the 50/30/20 check.
  async function budgetSection(f, ms, dv) {
    const bg = await budgetLib.load(store);
    const txs = budgetLib.withRules(await moneyLib.loadTx(store).catch(() => []), bg);
    const st = budgetLib.status(bg, txs, now());
    const D2 = (c) => `$${Math.round(c / 100).toLocaleString('en-US')}`;
    const opts = (sel) => moneyLib.CATS.map(([k, n], i) => `<option value="${k}"${sel === k ? ' selected' : ''}>${i + 1}. ${esc(n)}</option>`).join('');
    const byK = Object.fromEntries(st.rows.map((r) => [r.k, r]));
    const spent = budgetLib.spentBy(txs, st.ym);
    const show = moneyLib.CATS.filter(([k]) => bg.plan[k] || byK[k] || spent[k] > 0);
    const rest = moneyLib.CATS.filter(([k]) => !show.some(([x]) => x === k));
    const row = ([k, n]) => { const r = byK[k]; const i = moneyLib.CATS.findIndex(([x]) => x === k) + 1; const over = r && r.left < 0; return `<tr${over ? ' class="warn"' : ''}><td>${i}. ${esc(n)}</td><td><input name="c_${k}" inputmode="numeric" size="6" value="${esc(dv(bg.plan[k] || 0))}"></td><td>${r && r.moved ? (r.moved > 0 ? '+' : '−') + D2(Math.abs(r.moved)) : ''}${r && r.roll ? ` +${D2(r.roll)} from last month` : ''}</td><td>${D2(Math.max(0, spent[k] || 0))}</td><td>${r ? (over ? `<b>${D2(-r.left)} over</b>` : `${D2(r.left)} left`) : '—'}</td></tr>`; };
    const mv = budgetLib.suggestMove(st);
    const planned = Object.keys(bg.plan).length;
    const total = budgetLib.sumOf(bg.plan);
    const vsTotal = ms.budget ? (total > ms.budget ? `<p class="warn">Your plan is ${D2(total - ms.budget)} more than your monthly total of ${D2(ms.budget)}.</p>` : `<p class="muted">Your monthly total of ${D2(ms.budget)} leaves ${D2(ms.budget - total)} not planned, for savings or extras.</p>`) : '';
    const rules = Object.entries(bg.rules);
    return `<h3>Budget by category</h3>
<p>Set how much a month for each kind of spending. Dialjet tells you on the phone what is left in each one, warns you when one is close (at ${bg.alertPct} percent) or over, and offers to move money that is left in one category to another. Moving changes only the plan's numbers: no money moves between your accounts.</p>
<p>${f('budplan', '<button class="big">Make a plan for me from what I really spend</button>', 'inline')} ${ms.budget ? f('budplan', '<input type="hidden" name="fit" value="1"><button class="ghost">Make a plan that fits my monthly total</button>', 'inline') : ''}</p>
<p class="muted">The plan uses the average of your last full months (up to 3), each category rounded up to 10 dollars. "Fits my monthly total" cuts wants, like restaurants and shopping, first.</p>
${planned ? `<p>Your plan: <b>${D2(total)}</b> a month in ${planned} categories. So far this month you spent <b>${D2(st.spentAll)}</b>.</p>` : ''}${vsTotal}
${mv ? `<p class="todo card">${esc(mv.toName.replace(/^./, (c) => c.toUpperCase()))} is ${D2(mv.short)} over. ${esc(mv.fromName.replace(/^./, (c) => c.toUpperCase()))} has money to spare. ${f('budmove', `<input type="hidden" name="from" value="${mv.f}"><input type="hidden" name="to" value="${mv.to}"><input type="hidden" name="amt" value="${Math.round(mv.c / 100)}"><button>Move ${D2(mv.c)} from ${esc(mv.fromName)} to ${esc(mv.toName)}</button>`, 'inline')}</p>` : ''}
${f('budset', `<table class="keys"><tr><th>Category</th><th>Plan a month ($)</th><th>This month</th><th>Spent</th><th>Left</th></tr>${show.map(row).join('')}</table>${rest.length ? `<details><summary>More categories (${rest.length})</summary><table class="keys">${rest.map(row).join('')}</table></details>` : ''}<p><label>Warn me when a category is this full: <input name="alertpct" inputmode="numeric" size="3" value="${bg.alertPct}"> percent</label></p><button>Save the plan</button> <span class="muted">0 takes a category out of the plan.</span>`)}
<h3>Move money between categories (this month)</h3>
${f('budmove', `<label>From <select name="from">${opts('')}</select></label> <label>To <select name="to">${opts('')}</select></label> <label>$<input name="amt" inputmode="numeric" size="6"></label> <button>Move</button>`)}
${bg.moves.filter((m) => m.ym === st.ym).length ? `<p class="muted">This month: ${bg.moves.filter((m) => m.ym === st.ym).map((m) => `${D2(m.c)} from ${esc(moneyLib.KIND_NAME[m.f])} to ${esc(moneyLib.KIND_NAME[m.to])}`).join('; ')}.</p>` : ''}
<p>${bg.roll ? 'Money left in a category at the end of the month goes on to the next month.' : 'Each month starts with just the plan; money left over does not go on.'} ${f('budroll', `<button class="ghost small">${bg.roll ? 'Turn this off' : 'Turn this on'}</button>`, 'inline')}</p>
<h3>Store rules</h3>
<p class="muted">If a store lands in the wrong category, set it here. It counts for past charges too.</p>
${rules.length ? `<ul>${rules.map(([key, k]) => `<li>${esc(key)} → ${esc(moneyLib.KIND_NAME[k])} ${f('budruledel', `<input type="hidden" name="key" value="${esc(key)}"><button class="ghost small">Remove</button>`, 'inline')}</li>`).join('')}</ul>` : ''}
${f('budrule', `<label>Store name <input name="store" size="18" placeholder="Ace Hardware"></label> <label>is <select name="cat">${opts('hw')}</select></label> <button>Save</button>`)}
${ownSection(f, bg, txs, opts, D2, dv)}
<p class="muted">${esc(budgetLib.fiftySay(txs, now()))}</p>
<h3>Monthly total and warnings</h3><p class="muted">Whole dollars. 0 turns one off.</p>${f('moneyset', `<label>Monthly total $<input name="budget" inputmode="numeric" size="8" value="${esc(dv(ms.budget))}"></label> <label>Warn when checking is under $<input name="low" inputmode="numeric" size="7" value="${esc(dv(ms.low))}"></label> <label>Warn about any charge of $<input name="big" inputmode="numeric" size="7" value="${esc(dv(ms.big))}"> or more</label> <button>Save</button>`)}`;
  }

  // Your own categories and past months (December 22): count one category
  // as another, leave one out, and see or change the plan of a past month.
  function ownSection(f, bg, txs, opts, D2, dv) {
    const N = (k) => esc(moneyLib.KIND_NAME[k] || k);
    const mg = Object.entries(bg.merge || {});
    const months = budgetLib.fullMonths(txs, now(), 3);
    const monthTable = (ym) => {
      const st = budgetLib.monthStatus(bg, txs, ym);
      const rows = st.rows.filter((r) => r.avail || r.spent);
      if (!rows.length) return '';
      return `<details><summary>${esc(moneyLib.monthNameOf(ym))}: spent ${D2(st.spentAll)}${st.total ? ` of a ${D2(st.total)} plan` : ''}</summary>${f('budmonth', `<input type="hidden" name="ym" value="${ym}"><table class="keys"><tr><th>Category</th><th>Plan that month ($)</th><th>Spent</th><th>Left</th></tr>${rows.map((r) => `<tr${r.left < 0 ? ' class="warn"' : ''}><td>${N(r.k)}</td><td><input name="m_${r.k}" inputmode="numeric" size="6" value="${esc(dv(r.plan))}"></td><td>${D2(r.spent)}</td><td>${r.left < 0 ? `<b>${D2(-r.left)} over</b>` : `${D2(r.left)} left`}</td></tr>`).join('')}</table><button>Save ${esc(moneyLib.monthNameOf(ym))}'s plan</button> <span class="muted">Changes only that month.</span>`)}</details>`;
    };
    return `<h3>Your own categories</h3>
<p class="muted">Organize it your way. Counting one category as another changes the budget, spending and phone questions, past months too. A category left out still shows in spending. On the phone: Money, 1, then 7, 9, 2.</p>
${mg.length ? `<ul>${mg.map(([fr, to]) => `<li>${N(fr)} counts as ${N(to)} ${f('budmergedel', `<input type="hidden" name="from" value="${esc(fr)}"><button class="ghost small">Undo</button>`, 'inline')}</li>`).join('')}</ul>` : ''}
${f('budmerge', `<label>Count <select name="from">${opts('r')}</select></label> <label>as <select name="to">${opts('g')}</select></label> <button>Save</button>`)}
${(bg.skip || []).length ? `<p>Left out of the budget: ${bg.skip.map((k) => `${N(k)} ${f('budskip', `<input type="hidden" name="cat" value="${esc(k)}"><button class="ghost small">Put back</button>`, 'inline')}`).join(' ')}</p>` : ''}
${f('budskip', `<label>Leave out of the budget <select name="cat">${opts('')}</select></label> <button>Leave out</button>`)}
${Object.keys(bg.tx || {}).length ? `<p class="muted">${Object.keys(bg.tx).length} charge${Object.keys(bg.tx).length === 1 ? ' was' : 's were'} put in another category by phone.</p>` : ''}
<h3>Past months</h3>
<p class="muted">What you planned and spent. You can change a past month's plan here; on the phone you can also put one charge in another category (Money, 1, then 7, 9, 1).</p>
${months.map(monthTable).join('') || '<p class="muted">No full month of bank activity yet.</p>'}
${mg.length || (bg.skip || []).length || Object.keys(bg.tx || {}).length || Object.keys(bg.mplan || {}).length || Object.keys(bg.rules || {}).length ? f('budreset', '<button class="ghost small">Undo all of my own organization</button>', 'inline') : ''}`;
  }

  // Tester list 6, items 5, 7-9: the support address and the version, at the
  // bottom of every page; a card on the home page when a newer Dialjet is
  // on GitHub. Each owner runs their own copy, so nothing updates by itself:
  // the card gives the one message to paste into Claude Code.
  const VERSION = require('../version');
  const UPDATE_URL = 'https://raw.githubusercontent.com/yosef8970/dialdesk/main/whatsnew.json';
  const UPDATE_PROMPT = 'Update my Dialjet to the latest version from https://github.com/yosef8970/dialdesk. Read LESSONS.md first. Keep all my saved data, settings and keys in Twilio exactly as they are. Run the tests and scripts/fresh-install.sh, deploy, then call my line once to check it works, and check Twilio\'s error log.';
  const MAIL_PROMPT = ' The email script (Google Apps Script) also changed: give me the new script and walk me through updating it in my Google account, one step at a time.';
  function versionDate() {
    const d = new Date(VERSION.built || '');
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'long', day: 'numeric' });
    return (VERSION.news[0] && VERSION.news[0].date) || '';
  }
  function footNote() {
    const v = versionDate();
    return `<footer class="muted pfoot"><p>Something not working? Email <a href="mailto:hello@godialjet.com">hello@godialjet.com</a>. A virtual assistant reads every message, and fixes go to godialjet.com and GitHub. Your website tells you here when an update is ready.</p>${v ? `<p>Your Dialjet: version of ${esc(v)}${VERSION.commit ? ` (${esc(VERSION.commit)})` : ''}.</p>` : ''}</footer>`;
  }
  // What is newer on GitHub than this copy: read at most once a day, no key.
  async function newerNews() {
    if (env.DIALDESK_UPDATE_CHECK === 'off') return [];
    const mine = String((VERSION.news[0] && VERSION.news[0].id) || '');
    let c = null;
    try { c = await store.get('update-check'); } catch { c = null; }
    if (!c || typeof c !== 'object' || !(now() - Number(c.at) < 86400000)) {
      let list = c && Array.isArray(c.list) ? c.list : [];
      try {
        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        const t = ac ? setTimeout(() => ac.abort(), 2500) : null;
        const r = await fetchImpl(UPDATE_URL, ac ? { signal: ac.signal } : {});
        if (t) clearTimeout(t);
        if (r && r.ok) {
          const j = await r.json();
          if (Array.isArray(j)) list = j.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string').slice(0, 30).map((x) => ({ id: x.id.slice(0, 20), text: x.text.slice(0, 200), mailScript: x.mailScript === true }));
        }
      } catch { /* offline or slow: try again tomorrow */ }
      c = { at: now(), list };
      try { await store.set('update-check', c); } catch { /* not kept */ }
    }
    return mine ? c.list.filter((x) => newsOrder(x.id, mine) > 0) : [];
  }
  async function updateCard() {
    let newer = [];
    try { newer = await newerNews(); } catch { newer = []; }
    if (!newer.length) return '';
    const mail = newer.some((x) => x.mailScript);
    return `<section class="card todo"><h2>A newer Dialjet is available</h2><p>What changed:</p><ul>${newer.slice(0, 3).map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul>${mail ? '<p><b>The email script changed too.</b> The message below also asks Claude Code to walk you through updating it in your Google account.</p>' : ''}<p>To update, copy this message into Claude Code (claude.ai/code). Nothing updates by itself: you choose when.</p><textarea class="code" readonly rows="5" aria-label="Update message to copy into Claude Code">${esc(UPDATE_PROMPT + (mail ? MAIL_PROMPT : ''))}</textarea></section>`;
  }
  async function homePage(l, on, go, off = new Set()) {
    const upd = await updateCard();
    const todo = [!on.ai && 'the AI (Ask a question, email summaries, letters, shopping assistant)', !on.orders && 'real orders', !on.mail && 'email'].filter(Boolean);
    const items = l.items.filter((i) => !i.skip).length;
    const tile = (to, mi, title, sub) => go(to, `${require('./theme').icon(mi, 'ic lg')}<b>${title}</b><span class="muted">${sub}</span>`, 'tile');
    // Bank problems only the owner can fix, shown first (December 21).
    let needs = [];
    if (plaid) { try { needs = plaidLib.needsSay(await plaidLib.savedBanks(store, now())); } catch { needs = []; } }
    const bankNote = needs.length ? `<section class="card todo"><h2>Your banks</h2><ul>${needs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p>${go('accounts', 'Go to Banks →', 'btn')}</p></section>` : '';
    // At a glance, like a bank's account page (owner, 7h).
    const [vmb, calls7] = await Promise.all([require('../voicemail').box(store).catch(() => null), require('../activity').list(store, 7, now()).catch(() => [])]);
    const vmNew = vmb && vmb.on ? vmb.list.filter((x) => !x.heard).length : 0;
    const glance = `<section class="card"><h2>At a glance</h2><ul><li>Calls to your line in the last 7 days: <b>${calls7.length}</b>. ${go('activity', 'Call log →')}</li>${vmb && vmb.on ? `<li>New messages from other callers: <b>${vmNew}</b>. ${go('messages', 'Messages →')}</li>` : ''}</ul></section>`;
    return `${upd}${bankNote}${glance}${todo.length ? `<section class="card todo"><h2>To finish setting up</h2><p>Still to turn on: ${todo.join(', ')}.</p><p>${go('connect', 'Go to Connections →', 'btn')}</p></section>` : '<p class="msg">Everything is connected.</p>'}
<div class="tiles">
${SECTIONS.filter((x) => x.key).map((x) => tile(x.tabs[0][0], x.mi, `${x.key}. ${esc(x.name)} ${pill(!off.has(x.id))}`, esc(x.tabs.map(([, n]) => n).join(' · ')))).join('\n')}
</div>
<div class="tiles">
${tile('apps', 'smartphone', 'My phone', 'Email, contacts, calendar, maps and more')}
${tile('features', 'settings', 'Turn features on or off', 'Phone menu parts, talking, voice')}
${tile('security', 'security', 'Security', 'PIN, caller list, pausing the line')}
${tile('connect', 'link', 'Connections', `${3 - todo.length} of 3 main parts connected`)}
</div>
<details class="card"><summary><b>The whole phone menu, key by key</b></summary><p class="muted">Call your Dialjet number, enter your PIN, then press:</p>
<table class="keys">${PHONE_KEYS.map(([key, what]) => `<tr><td class="key">${key}</td><td>${what}</td></tr>`).join('')}</table>
<p class="muted">Star (*) always goes back. 0 is help.</p></details>`;
  }

  async function listPage(l, f, go) {
    const sg = await store.get('sugg-last');
    const ask = await store.get('spell-ask');
    const keep = (name, text, cls) => f('add', `<input type="hidden" name="keep" value="1"><input type="hidden" name="name" value="${esc(name)}"><input type="hidden" name="qty" value="${ask.qty}"><input type="hidden" name="brand" value="${esc(ask.brand)}"><input type="hidden" name="details" value="${esc(ask.details)}">${ask.find ? '<input type="hidden" name="find" value="1">' : ''}<button class="${cls}">${text}</button>`, 'inline');
    const spell = ask ? `<section class="card warn"><h2>Did you mean "${esc(ask.fixed)}"?</h2><p>You typed "${esc(ask.raw)}".</p>${keep(ask.fixed, `Yes, ${esc(ask.fixed)}`, 'big')} ${keep(ask.raw, `No, keep "${esc(ask.raw)}"`, 'ghost big')}</section>` : '';
    const checked = kosher.BRANDS.filter((b) => b.jewish).map((b) => b.name);
    const kcard = `<section class="card"><h2>Kosher brands</h2><p>Food is always <b>kosher only</b>. Checked brands from kosher food companies come first, then your own brands, then products whose store listing says kosher (like OU or Glatt Kosher). Always look for the hechsher you accept on the package. This cannot be turned off.</p>${checked.length ? `<details><summary>Kosher brands already used (${checked.length})</summary><p class="muted">${checked.map(esc).join(', ')}</p></details>` : ''}${f('kosher', `<label class="f">Other brands you trust, with a kosher symbol you accept (one per line, up to 30). They come after the kosher companies' brands.<textarea name="mine" rows="3">${esc(l.kosherBrands.join('\n'))}</textarea></label><button>Save brands</button>`)}</section>`;
    const storeOpts = (sel) => `<option value="">Any store (best price)</option>` + l.stores.map((r) => `<option value="${r}"${sel === r ? ' selected' : ''}>${esc(storeName(r))}</option>`).join('');
    const rows = l.items.map((it) => `<div class="item${it.skip ? ' skipped' : ''}">${f('item', `<input type="hidden" name="id" value="${esc(it.id)}"><div class="iname">${esc(label(it))}${it.upc ? ` <span class="muted">· barcode ${esc(it.upc)}</span>` : ''}${it.skip ? ' <span class="muted">· skipped this time</span>' : ''}</div>
<div class="grid"><label>How many<input name="qty" type="number" min="1" max="99" value="${it.qty}"></label><label>Brand<input name="brand" maxlength="30" value="${esc(it.brand || '')}" placeholder="Any brand"></label><label>Size or details<input name="details" maxlength="60" value="${esc(it.details || '')}" placeholder="Like 12 rolls"></label><label>Store<select name="store">${storeOpts(it.store)}</select></label></div>
<label class="chk"><input type="checkbox" name="skip"${it.skip ? ' checked' : ''}> Skip this time</label> <button>Save</button> <button name="remove" value="1" class="ghost">Remove</button>`)}</div>`).join('');
    const pick = (name, label2, any, opts, ph, attrs = '') => `<label>${label2}<select name="${name}"${attrs}><option value="">${any}</option>${opts.map((o) => `<option>${esc(o)}</option>`).join('')}</select><input name="${name}2" maxlength="${name === 'brand' ? 30 : 60}" placeholder="${ph}" class="or"></label>`;
    const addFields = sg && (sg.brands.length || sg.sizes.length)
      ? `<div class="grid"><label>Item<input name="name" maxlength="60" value="${esc(sg.name)}"></label>${pick('brand', `Brand <span class="muted">(${sg.brands.length} found${sg.kosher ? ', kosher only' : ''}, most popular first)</span>`, 'Any brand', sg.brands, 'or type another brand', ` data-by="${esc(JSON.stringify(sg.byBrand || {}))}"`)}${pick('details', `Size <span class="muted zc">(${sg.sizes.length} found)</span>`, 'Any size', sg.sizes, 'or type another size', ` data-all="${esc(JSON.stringify(sg.sizes || []))}"`)}<label>How many<input name="qty" type="number" min="1" max="99" value="${sg.qty || 1}"></label></div>`
      : `<div class="grid"><label>Item<input name="name" maxlength="60" placeholder="Paper towels" autofocus></label><label>Brand<input name="brand" maxlength="30" placeholder="Any brand"></label><label>Size or details<input name="details" maxlength="60" placeholder="12 rolls"></label><label>How many<input name="qty" type="number" min="1" max="99" value="1"></label></div><p class="muted">Tip: type the item, then press <b>Show brands and sizes</b> to pick from what the stores sell.</p>`;
    return `${spell}<section class="card"><h2>Add an item</h2>${f('add', `${addFields}
<details><summary>Or add by barcode number</summary><label class="f">Type every number under the bars, including the small number on the far left and the far right (12 numbers).<input name="barcode" inputmode="numeric" maxlength="16" placeholder="0 12345 67890 5"></label></details><button class="big">Add to list</button> <button name="find" value="1" class="ghost big">Show brands and sizes</button>`)}</section>
<section class="card"><h2>My list</h2>${rows || '<p class="muted">Your list is empty.</p>'}</section>
${l.items.length ? `<p>${go('price', 'Check best price →', 'btn big')}</p>` : ''}${kcard}`;
  }

  async function pricePage(l, f, go) {
    if (!l.items.length) return `<section class="card"><p>Your list is empty. ${go('list', 'Add items first')}.</p></section>`;
    // A long list can take longer than the 10 seconds a page may take:
    // the search keeps going, and the page reloads itself for the answer.
    if (!pricing) pricing = shop.plan().finally(() => setTimeout(() => { pricing = null; }, 30000));
    const p = await Promise.race([pricing.catch(() => null), new Promise((ok) => setTimeout(() => ok('slow'), 7000))]);
    if (p === 'slow') return `<meta http-equiv="refresh" content="4;url=${base}/shop?p=price"><section class="card"><h2>Checking prices…</h2><p>Dialjet is checking your stores. This page will update by itself in a few seconds.</p></section>`;
    if (!p) { pricing = null; return `<section class="card"><p class="warn">Prices could not be checked right now. Please try again in a minute.</p></section>`; }
    const can = await shop.canOrder(p);
    return `<section class="card"><h2>Best total: ${dollars(p.total)}</h2><p class="muted">Includes estimated shipping, tax and the $1 ordering fee per store.</p>` +
      p.groups.map((g) => `<h3>${esc(g.name)} — ${dollars(g.total)}</h3><ul>${g.items.map((i) => `<li>${esc(i.name)} ×${i.qty}: ${dollars(i.price)} <span class="muted">${esc(i.title || '')}</span></li>`).join('')}</ul><p class="muted">Items ${dollars(g.subtotal)}, shipping ${dollars(g.ship)}, tax ${dollars(g.tax)}, fee ${dollars(g.fee)}</p>`).join('') +
      (p.missing.length ? `<p>Not found: ${p.missing.map((i) => esc(i.name)).join(', ')}</p>` : '') +
      (can.ok ? f('order', `<input type="hidden" name="total" value="${p.total}"><button class="big">Place order for ${dollars(p.total)}</button>`) : `<p><b>Cannot order yet:</b> ${esc(reason(can))}</p>`) + '</section>';
  }

  async function ordersPage(l, f) {
    const sp = await shop.spent();
    const ad = l.address || {};
    const orders = ((await store.get('orders')) || []).slice(-5).reverse();
    // The Zinc balance that pays for orders (owner 1a), read only.
    const w = shop.wallet ? await shop.wallet() : null;
    const bal = !shop.connected ? '' : `<section class="card"><h2>Zinc balance</h2><p>${!w || w.spendable === null ? 'Zinc could not be reached right now.' : w.practice ? 'Practice mode: nothing is really bought.' : w.invoice ? 'Billed by invoice.' : `<b>${dollars(w.spendable)}</b> available. Each order also has Zinc's fee of ${dollars(w.fee)}.`}</p><p><a class="btn" href="https://app.zinc.com" target="_blank" rel="noreferrer"><b>Top up Zinc</b></a> opens Zinc's own page to add money. Dialjet never sees your card.</p></section>\n`;
    return `${bal}<section class="card"><h2>Recent orders</h2><ul>${orders.map((o) => `<li>${esc(o.name)} ${dollars(o.total)} — ${new Date(o.at).toLocaleDateString('en-US')}${o.practice ? ' (practice)' : ''}${o.unsure ? ' (not confirmed, please check at zinc.com)' : ''}</li>`).join('') || '<li class="muted">No orders yet.</li>'}</ul><p class="muted">Each order up to ${dollars(shop.limits.perOrder)}. Each month up to ${dollars(shop.limits.perMonth)}; used ${dollars(sp.orders || 0)} this month. Change limits in Settings.</p></section>
<section class="card"><h2>Delivery address</h2>${f('address', '<div class="grid">' + ['first:First name', 'last:Last name', 'line1:Street address', 'line2:Apartment (optional)', 'city:City', 'state:State (2 letters)', 'zip:ZIP', 'phone:Phone'].map((x) => { const [n, lab] = x.split(':'); return `<label>${lab}<input name="${n}" value="${esc(ad[n] || '')}" maxlength="60"></label>`; }).join('') + `<label>Sales tax %<input name="tax" value="${l.taxRate}" maxlength="6"></label></div><button>Save address</button>`)}</section>
<section class="card"><h2>Stores to compare</h2><p class="muted">Check the stores to search. More stores find more brands, but each search takes a little longer.</p>${f('stores', `<div class="stores">${Object.keys(STORES).map((r) => `<label class="chk"><input type="checkbox" name="s_${r}"${l.stores.includes(r) ? ' checked' : ''}> ${esc(storeName(r))}</label>`).join(' ')}${l.extraStores.map((d) => `<label class="chk"><input type="checkbox" name="s_${esc(d)}"${l.stores.includes(d) ? ' checked' : ''}> ${esc(storeName(d))} <span class="muted">(${esc(d)})</span></label>`).join(' ')}</div>
<label class="f">Add another online store by its name or website (up to 3)<input name="newstore" maxlength="60" placeholder="like Bombas" class="md"></label><p class="muted">Just type the name of the store. Dialjet finds its website.</p><p class="muted">To remove a store you added, uncheck it and save.</p><button>Save stores</button>`)}</section>`;
  }

  async function foldersPage(f) {
    const st = settingsLib.clean((await store.get('settings')) || {});
    const fo = st.folders || { on: settingsLib.FOLDER_PRESETS.filter((x) => x.on).map((x) => x.id), custom: [] };
    const order = settingsLib.folderList(fo) || [];
    const own = [0, 1, 2, 3].map((i) => fo.custom[i] || { name: '', words: '' });
    return `<section class="card"><h2>Email folders on the phone</h2><p class="muted">On the phone: Email (1), then Folders (3). Each folder gets a key, 1 to 9, in the order below. Check the ones you want.</p>
${order.length ? `<p><b>Right now:</b> ${order.map((x, i) => `${i + 1} ${esc(x.name)}`).join(' · ')}</p>` : ''}
${f('folders', `<div class="folders">${settingsLib.FOLDER_PRESETS.map((x) => `<label class="chk"><input type="checkbox" name="f_${x.id}"${fo.on.includes(x.id) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>
<h3>Make your own folders (they come after the ones above)</h3><p class="muted">Give it a name, then words or senders to look for, separated by commas. Example: <b>Kids school</b> — <i>school, PTA, teacher@school.org</i></p>
${own.map((c, i) => `<div class="grid"><label>Folder name<input name="cn${i}" maxlength="30" value="${esc(c.name)}" placeholder="${['Kids school', 'Synagogue', 'Work', 'Family'][i]}"></label><label>Words or senders<input name="cw${i}" maxlength="200" value="${esc(c.words)}" placeholder="${['school, PTA, teacher@school.org', 'shul, minyan, kiddush', 'boss@work.com, invoice, schedule', 'mom@gmail.com, dad@gmail.com'][i]}"></label></div>`).join('')}
<button class="big">Save folders</button>`)}</section>`;
  }

  // Each bank's own home page; the owner signs in there themselves.
  const BANK_SITES = { 'Capital One': 'https://www.capitalone.com/', Chase: 'https://www.chase.com/', 'Bank of America': 'https://www.bankofamerica.com/', 'Wells Fargo': 'https://www.wellsfargo.com/', Citi: 'https://www.citi.com/', 'TD Bank': 'https://www.td.com/us/en/personal-banking' };
  async function moneyPage(f) {
    const st = settingsLib.clean((await store.get('settings')) || {});
    const rows = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => st.payees[i] || { name: '', to: '', via: 'zelle' });
    const notes = ((await store.get('pay-notes')) || []).slice(-8).reverse();
    const todo = ((await store.get('zelle-todo')) || []).slice().reverse();
    // No bank chosen: say "your bank" and link nothing (never guess a bank).
    const bank = st.bank || '';
    const site = bank ? BANK_SITES[bank] || '' : '';
    const bankName = bank || 'your bank';
    const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const showTo = (to) => /@/.test(to) ? to : to.replace(/^(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
    return `<section class="card"><h2>Zelle to send on your computer</h2>
<p>On the phone press <b>7</b>, then <b>2</b>, then <b>1</b>, pick the person, type the amount, then press 1. It shows up here. Dialjet does not send it. Nothing is sent until <b>you</b> send it at ${bank ? `${esc(bank)}'s` : 'your bank\'s'} own website.</p>${bank ? '' : '<p class="warn">Choose your bank first, under My bank above, so Dialjet can show the button to open it.</p>'}
${todo.length ? `<ol class="steps"><li>${site ? `Click <b>Open ${esc(bank)}</b>. It opens in a new tab.` : `Open ${esc(bankName)}'s own website yourself, in a new tab.`} Sign in yourself, the same way as always.</li><li>Click <b>Send money with Zelle</b> (in the menu, or under "Pay &amp; Move").</li><li>Pick the person, or type their phone or email shown below. Type the amount. Check it and click <b>Send</b>.</li><li>Come back to this tab and click <b>I sent it</b>.</li></ol>
${site ? `<p><a class="btn big" href="${site}" target="_blank" rel="noopener noreferrer">Open ${esc(bank)}</a></p>` : ''}
<ul class="zelle">${todo.map((x) => `<li><b>$${esc(x.amount)} to ${esc(x.name)}</b> — Zelle ${esc(showTo(String(x.to || '')))}<span class="muted"> (saved ${when(x.at)})</span>${f('zdone', `<input type="hidden" name="zid" value="${esc(x.id)}"><button>I sent it</button>`, 'inline')}</li>`).join('')}</ul>`
: '<p class="muted">Your Zelle list is empty.</p>'}
<p class="muted">Dialjet never signs in to your bank, never sends money, and never asks for or keeps a bank password, PIN or code. Your bank may send you a code by text or call; type it only on your bank's website.</p></section>
<section class="card"><h2>People you pay</h2>${f('payees', `${rows.map((r, i) => `<div class="grid"><label>Name (said on the phone)<input name="pn${i}" maxlength="30" value="${esc(r.name)}" placeholder="${i === 0 ? 'Mom' : ''}"></label><label>Their Zelle phone or email<input name="pt${i}" maxlength="80" value="${esc(r.to)}" placeholder="${i === 0 ? '212 555 0199' : ''}"></label><label>Send with<select name="pv${i}"><option value="zelle"${r.via === 'zelle' ? ' selected' : ''}>Zelle list (I send it on my computer)</option><option value="gelt"${r.via === 'gelt' ? ' selected' : ''}>Gelt</option><option value="bank"${r.via === 'bank' ? ' selected' : ''}>My bank${st.bank ? ' (' + esc(st.bank) + ')' : ''}</option></select></label></div>`).join('')}
<label class="f">Most for one payment, in dollars (a typo guard)<input name="payLimit" type="number" min="1" max="5000" value="${st.payLimit}"></label>
<p class="muted">To remove someone, clear their name and number, then save. Pick your bank above.</p><button class="big">Save</button>`)}</section>
<section class="card"><h2>Payments you started by phone</h2><p class="muted">A reminder list only. Check your bank or Gelt to see what was really sent.</p><ul>${notes.map((n) => `<li>${esc(n.name)} — $${esc(n.amount)} with ${esc(n.via)}, ${new Date(n.at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</li>`).join('') || '<li class="muted">None yet.</li>'}</ul></section>`;
  }

  // Well rated car services near a ZIP code, from Google Maps, kept a week
  // under the same key the phone line uses (key 5, 1, then 9).
  async function taxisNear(zip, lookUp) {
    const z = /^\d{5}$/.test(zip) && lookupZip(zip);
    if (!z) return [];
    const key = `taxis2:${Number(z.lat).toFixed(3)},${Number(z.lon).toFixed(3)}`;
    const have = await store.get(key).catch(() => null);
    if (Array.isArray(have)) return have;
    if (!lookUp) return [];
    if (!env.GOOGLE_MAPS_KEY) return null;
    const { createMaps } = require('../maps');
    const { createGoogleMaps } = require('../providers/google-maps');
    const maps = createMaps({ provider: createGoogleMaps({ apiKey: String(env.GOOGLE_MAPS_KEY).trim(), fetchImpl }), places: [], log, now });
    const sec = await getSecrets().catch(() => ({}));
    const serpKey = env.SERPAPI_API_KEY || (secretsLib.valid('serpKey', sec.serpKey) ? sec.serpKey : '');
    const aiKey = env.ANTHROPIC_API_KEY || (secretsLib.valid('anthropicKey', sec.anthropicKey) ? sec.anthropicKey : '');
    // Google Maps, plus car services found on the web that are not on Maps.
    const [list, web] = await Promise.all([
      maps.taxis(Number(z.lat), Number(z.lon), 7).catch(() => []),
      serpKey ? require('../ask').webTaxis(`${z.city} ${z.state}`, { apiKey: aiKey, serpKey, fetchImpl, timeoutMs: 8000 }).catch(() => []) : [],
    ]);
    for (const w of web) if (!list.some((t) => t.number === w.number) && !decency.badNumber(w.number)) list.push({ ...w, rating: 0, ratings: 0, web: 1 });
    if (list.length) await store.set(key, list, 7 * 24 * 3600).catch(() => {});
    return list;
  }

  // Contact a company (Calls and contacts: 4, then 2): what callers said after
  // calling a company, and numbers they typed. Tips are never called on
  // their own: check them on the company's own website first.
  async function supportTips(f) {
    const { COMPANIES } = require('../support-data');
    const box = (await store.get('srtips').catch(() => null)) || {};
    const tips = Array.isArray(box.tips) ? box.tips : [];
    const stats = (await Promise.all(COMPANIES.map(async (c) => ({ c, st: await store.get('srstat:' + c.id).catch(() => null) })))).filter((x) => x.st && (x.st.ok || x.st.bad));
    const phone = (d) => String(d).replace(/^(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
    return `<section class="card"><h2>Tips from your calls (Contact a company)</h2><p class="muted">On the phone, press ${require('../menumap').shortKeys('company')}, and say a company. After a call, you can press 1 (I reached a person), 2 (I did not) or 3 (type a better number). A typed number is never called by itself: check it on the company's own website first.</p>
${stats.length ? `<ul>${stats.map(({ c, st }) => `<li><b>${esc(c.name)}</b>: reached a person ${Number(st.ok) || 0} times, not ${Number(st.bad) || 0} times${(st.bad || 0) >= 3 && (st.bad || 0) > (st.ok || 0) ? ' <span class="off">(callers hear: this number may be out of date)</span>' : ''}</li>`).join('')}</ul>` : '<p class="muted">No calls reported yet.</p>'}
${tips.length ? `<h3>Numbers callers typed</h3><ul>${tips.slice().reverse().map((x) => `<li><b>${esc(x.name)}</b>: ${esc(phone(x.number))} <span class="muted">(${esc(x.at)})</span></li>`).join('')}</ul>${f('srclear', '<button class="ghost">Clear the tips</button>')}` : ''}</section>`;
  }
  async function servicesParts(f) {
    const st = settingsLib.clean((await store.get('settings')) || {});
    const zip = (await store.get('taxi-zip').catch(() => null)) || st.homeZip || '';
    const found = zip ? await taxisNear(zip, true) : [];
    const finder = `<section class="card"><h2>Find car services near a ZIP code</h2><p class="muted">From Google Maps: taxi and car services within about 15 miles that have a phone number. Badly rated ones are left out; the best rated come first. With the flights key (Connections page, box 8), car services that are only on the web are added at the end. One that is still missing can be added below or by phone.</p>
${f('taxizip', `<label class="f">ZIP code<input name="zip" inputmode="numeric" maxlength="5" value="${esc(zip)}" placeholder="08701" class="sm"></label> <button>Find</button>`)}
${found === null ? '<p class="muted">This needs Google Maps, on the Connections page.</p>' : found.length ? f('taxiadd', `<input type="hidden" name="zip" value="${esc(zip)}"><ul class="zelle">${found.map((t, i) => `<li><label class="chk"><input type="checkbox" name="t${i}"${st.cars.some((c) => c.number === t.number) ? ' disabled' : ''}> <b>${esc(t.name)}</b></label> — ${t.web ? 'found on the web' : `rated ${esc(Number(t.rating).toFixed(1))} by ${esc(t.ratings)} people`} · ${esc(String(t.number).replace(/^(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3'))}${t.website ? ` · <a href="${esc(t.website)}" target="_blank" rel="noopener noreferrer">website (book online)</a>` : ''}${st.cars.some((c) => c.number === t.number) ? ' <span class="on">✓ added</span>' : ''}</li>`).join('')}</ul><button class="big">Add the checked ones to my car services</button>`) : zip ? `<p class="muted">No well rated car services found near ${esc(zip)}.</p>` : '<p class="muted">Type a ZIP code and click Find.</p>'}</section>`;
    const rows = [0, 1, 2, 3, 4, 5, 6].map((i) => st.cars[i] || { name: '', number: '' });
    const grows = [0, 1, 2, 3, 4, 5].map((i) => st.agents[i] || { name: '', number: '' });
    const fwd = st.senders.filter((x) => /@/.test(x.q));
    const frows = [0, 1, 2, 3, 4, 5].map((i) => st.faxTo[i] || { name: '', number: '' });
    const mrows = [0, 1, 2, 3, 4, 5].map((i) => st.mailTo[i] || { name: '', line1: '', line2: '', city: '', state: '', zip: '' });
    // Each part goes to the section of the phone menu it belongs to.
    return {
      cars: `<section class="card"><h2>Calling a car</h2><p><b>Call a car: press ${require('../menumap').shortKeys('car')}.</b> Press <b>1</b> for <b>taxis and car services near you</b>, from Google Maps near your home ZIP code (with a phone number, badly rated ones left out) plus ones that are only on the web. Jewish car services come first, in the same list, with no separate key: in a Jewish neighborhood, the ones found when searching for Jewish and heimish car services there. Press <b>2</b> for <b>your own car services</b> (from this page, or added by phone with 8), and <b>3</b> for <b>Uber</b> (its call-to-ride line; it knows you by the phone you call from and texts you the ride details, so call Dialjet from your mobile). If a car service has a booking page on its website, you can press <b>2</b> to <b>book on the website</b>: Dialjet fills in your name and phone number, asks you for the pickup, drop off, day and time, always picks paying the driver, reads it back, and books only after you press 1. It never types a card number or logs in; if the website wants one, it stops and offers to call them or connect you to one of your agents. Press <b>8</b> to add one that is not on the list, like a local car service that is not on Google. If you saved places (Settings), it asks where to pick you up and tells you what to say.</p></section>
${finder}
<section class="card"><h2>My car services</h2>${f('cars', `${rows.map((r, i) => `<div class="grid"><label>Name (said on the phone)<input name="cn${i}" maxlength="30" value="${esc(r.name)}" placeholder="${i === 0 ? 'Town Car Service' : ''}"></label><label>Phone number<input name="cp${i}" maxlength="20" value="${esc(r.number)}" placeholder="${i === 0 ? '732 555 0100' : ''}"></label></div>`).join('')}
<p class="muted">To remove one, clear its name and number, then save.</p><button class="big">Save</button>`)}</section>`,
      support: await supportTips(f),
      letters: `<section class="card"><h2>Letters and forwarding</h2><p><b>Write a letter: press 1, then 6.</b> Press <b>1</b> to <b>say a new letter</b> in your own words. The AI writes it up neatly and reads it back. Then choose: <b>1 mail it by USPS</b> (to a mailing address below, about $1–2), or <b>2 fax it</b> (to a fax number below, about 1 to 2 cents a page). To send an email instead, press 1, then 2 on the phone: say it, and choose who gets it. Nothing is sent until you press 1 to confirm. Or press <b>2</b> to mail a <b>PDF from your email</b>: pick the email, pick a mailing address you saved below, and press 1. PostGrid prints it and mails it by USPS First-Class (about $1–2 a letter, paid on your own PostGrid account; set it up on the Connections page). Your delivery address (Orders page) is the return address. Up to 5 mailed letters and 10 faxes a month.</p>
<p><b>Forwarding emails</b> is in Email (key 1): in any email, press <b>8</b>, pick a person, press 1.</p></section>
<section class="card"><h2>Mailing addresses (for letters: press 1, then 6)</h2>${f('mailto', `${mrows.map((r, i) => `<div class="grid"><label>Name<input name="mn${i}" maxlength="40" value="${esc(r.name)}" placeholder="${i === 0 ? 'County Clerk' : ''}"></label><label>Street<input name="ma${i}" maxlength="60" value="${esc(r.line1)}"></label><label>Apt / suite<input name="mb${i}" maxlength="60" value="${esc(r.line2)}"></label><label>City<input name="mc${i}" maxlength="40" value="${esc(r.city)}"></label><label>State<input name="ms${i}" maxlength="2" value="${esc(r.state)}" placeholder="${i === 0 ? 'NJ' : ''}" class="sm"></label><label>ZIP<input name="mz${i}" maxlength="10" inputmode="numeric" value="${esc(r.zip)}" class="sm"></label></div>`).join('')}
<p class="muted">To remove one, clear its row, then save.</p><button class="big">Save</button>`)}</section>
<section class="card"><h2>Fax numbers (for letters you say on the phone)</h2>${f('faxto', `${frows.map((r, i) => `<div class="grid"><label>Name<input name="fn${i}" maxlength="30" value="${esc(r.name)}" placeholder="${i === 0 ? 'Doctor office' : ''}"></label><label>Fax number<input name="fp${i}" maxlength="20" value="${esc(r.number)}" placeholder="${i === 0 ? '732 555 0100' : ''}"></label></div>`).join('')}
<p class="muted">To remove one, clear its name and number, then save.</p><button class="big">Save</button>`)}</section>
<section class="card"><h2>People you can forward to</h2>${fwd.length ? `<p>${fwd.map((x) => esc(x.name)).join(' · ')}</p>` : '<p class="muted">No one yet.</p>'}<p class="muted">You can forward to anyone with an email address in Favorite email senders (Email and packages, Email folders) or in your phone address book (press 4, then 4). Forwarding needs the new email script (the Connections page shows a yellow box if yours needs updating).</p></section>`,
      book: await bookSection(f),
      agents: `<section class="card"><h2>My agents (get help from a person: press ${require('../menumap').shortKeys('agents')})</h2>${env.DIALDESK_CONCIERGE === 'on' ? '' : '<p><b>Turned off.</b> Concierge and errand agents are not connected by phone. Names saved here are kept.</p>'}<p class="muted">Services with a real person who helps you over the phone, like Shopasgo or ProClick, or your bank's phone line. When something needs a card number or a log-in, Dialjet connects your call to them and you type it to them, on their line. Dialjet only connects the call: it does not record it, hear what you type or keep it. You can also add one by phone (press ${require('../menumap').keysOf('agents').join(', ')}, then 8).</p>${f('agents', `${grows.map((r, i) => `<div class="grid"><label>Name (said on the phone)<input name="gn${i}" maxlength="30" value="${esc(r.name)}" placeholder="${i === 0 ? 'Shopasgo' : ''}"></label><label>Phone number<input name="gp${i}" maxlength="20" value="${esc(r.number)}"></label></div>`).join('')}
<p class="muted">To remove one, clear its name and number, then save.</p><button class="big">Save</button>`)}</section>`,
    };
  }


  // Today (press 5): the markets, as the phone reads them.
  async function todaySection() {
    const T5 = require('../today');
    const st = settingsLib.clean((await store.get('settings')) || {});
    const td = T5.createToday({ fetchImpl: (u, i) => timed(u, i, 4000), store, now });
    const mk = await td.markets(st.stocks).catch(() => null);
    const m = mk ? `<p>${esc(T5.speakMarkets(mk).replace(/S and P/g, 'S&P').replace(/U S dollar/g, 'US dollar'))}</p>` : '<p class="muted">The markets could not be read right now.</p>';
    return `<section class="card"><h2>Today (press 5 on the phone)</h2><p class="muted">Press 5 for the weather (1) and the markets and dollar rates (2). In the markets, press 1 and say any company to hear its stock${env.DIALDESK_INVEST_PHONE || st.investPhone ? ', or 2 to be connected to your invest-by-phone line' : ''}. Choose your stocks in Settings. Free; no key needed.</p><h3>Markets now</h3>${m}</section>`;
  }

  // The minyan finder (press 6): what it does, and today's zmanim.
  async function minyanSection(f) {
    let today = '';
    try {
      const st = settingsLib.clean((await store.get('settings')) || {});
      const hz = st.homeZip ? lookupZip(st.homeZip) : null;
      const lat = hz ? hz.lat : 40.7128; const lng = hz ? hz.lon : -74.006;
      const Z = require('../zmanim');
      const d = Z.dayInfo(lat, lng, now());
      const c = (ms) => Z.sayClock(ms, d.tz).replace(' A M', ' AM').replace(' P M', ' PM');
      today = `<p><b>Today ${hz ? 'at home' : 'in New York City'}</b> (${esc(d.hebrew)}): sunrise ${esc(c(d.t.neitz))} · latest Shema ${esc(c(d.t.shma))} · earliest Mincha ${esc(c(d.t.mg))} · shkia ${esc(c(d.t.shkia))} · nightfall ${esc(c(d.t.tzeis))}</p>${hz ? '' : '<p class="muted">Save your home ZIP code in Settings to see your own zmanim here and to use "near home" on the phone.</p>'}`;
    } catch { today = '<p class="muted">Today\'s zmanim could not be worked out right now.</p>'; }
    return `<section class="card"><h2>Find a minyan (press 6 on the phone)</h2>${today}<p class="muted">Press 6 to find a minyan near home, near any 5-digit ZIP code, or near any place you say, like an airport, a hospital or a city anywhere in the world. Dialjet searches Google Maps and the web for every shul, Chabad house and minyan group there (also WhatsApp groups and informal minyanim, when a website mentions them), then reads their websites for Shacharis, Mincha and Maariv times and phone numbers. You can also say a shul's name: with one match you hear its times, address, phone and nusach at once; if shuls in several cities have that name, it asks which city. Say a city, and it asks which shul you want (press 1 for a short list). You hear the website each time came from, and press 4 to be connected. Nothing is made up; websites can be out of date, so call to confirm. Reading websites is free; the web search uses the flights key (Connections page, box 8), 2 searches per place, and each place is remembered for 3 days.</p></section>`;
  }

  // Contacts added on the phone (the address book, MENUS.md). Shown here, removable.
  async function bookSection(f) {
    const book = (await store.get('book').catch(() => null)) || [];
    const list = Array.isArray(book) ? book.filter((x) => x && x.name) : [];
    const line = (x) => [x.line1 ? `${esc(x.line1)}, ${esc(x.city)}, ${esc(x.state)} ${esc(x.zip)}` : '', x.email ? esc(x.email) : '', x.fax ? 'fax ' + esc(x.fax) : ''].filter(Boolean).join(' · ');
    const body = list.length
      ? f('bookdel', `<ul class="zelle">${list.map((x, i) => `<li><label class="chk"><input type="checkbox" name="bd${i}"> <b>${esc(x.name)}</b></label> <span class="muted">${line(x)}</span></li>`).join('')}</ul><button class="ghost">Remove the checked ones</button>`)
      : `<p class="muted">None yet. On the phone, press ${require('../menumap').shortKeys('book')}, then 1 to add a person or place by voice.</p>`;
    return `<section class="card"><h2>Added by phone (address book: press ${require('../menumap').shortKeys('book')})</h2><p class="muted">These work for letters, email and fax, the same as the lists above. The address book keeps no phone numbers to call.</p>${body}</section>`;
  }

  const pill = (on, yes = 'ON', no = 'OFF') => `<span class="pill ${on ? 'on' : 'off'}">${on ? yes : no}</span>`;
  // Verification Email Calls is a separate system (its own Google Apps
  // Script project). Dialjet only shows its status and cannot switch it,
  // to keep the two apart.
  const VERIFY_SAY = (t) => (t < Date.UTC(2027, 0, 1, 5)
    ? 'Verification Email Calls (a separate system): paused, because December\'s limit of 40 calls is used up. It starts again on January 1 unless you ask Claude to keep it off. Dialjet does not switch it, so the two stay separate.'
    : 'Verification Email Calls is a separate system, set up in its own Google project. Ask Claude to pause or resume it. Dialjet does not switch it, so the two stay separate.');
  async function securitySection(f) {
    const sec = (await store.get('security')) || {};
    const allow = Array.isArray(sec.allow) ? sec.allow : [];
    const trusted = Array.isArray(sec.trusted) ? sec.trusted : [];
    const envAllow = String(env.DIALDESK_ALLOWED_CALLERS || '').trim();
    const killed = /^(1|on|true|yes)$/i.test(String(env.DIALDESK_KILL || ''));
    const stepUp = env.DIALDESK_STEPUP_HASH ? 'a separate confirmation PIN' : 'your main PIN, entered again';
    return `<section class="card"><h2>Security</h2>
<p>Confirmation PIN ${pill(true, 'ACTIVE')} <span class="muted">(${stepUp}, asked before anything is sent, ordered or paid, and before money alerts and bank balances)</span></p>
<p>Encryption of saved keys and bank links ${pill(!!env.DIALDESK_MASTER_KEY, 'ACTIVE', 'OFF')} <span class="muted">(keep a copy of DIALDESK_MASTER_KEY somewhere safe: if it changes, saved keys must be entered again)</span></p>
<p>PIN lockout ${pill(true, 'ACTIVE')} <span class="muted">(3 wrong tries end the call; the line locks for 1, then 5, 15 and 60 minutes)</span></p>
${killed ? `<p>Phone line ${pill(false, 'ON', 'OFF')} <span class="muted">(turned off in Twilio with DIALDESK_KILL; ask Claude to turn it back on)</span></p>` : ''}
${f('security', `<label class="sw"><input type="checkbox" name="paused"${sec.paused ? ' checked' : ''}> <b>Pause the phone line</b> ${pill(!sec.paused, 'LINE ON', 'PAUSED')}<span class="muted"> Callers hear "Dialjet is paused right now" and nothing else works by phone. This website keeps working, so you can turn it back on here.</span></label>
<label class="f">Your trusted numbers ${pill(trusted.length || String(env.DIALDESK_TRUSTED_CALLERS || '').trim(), 'ON', 'OFF')}: please add your own home and cell numbers (up to 6, one per line). If strangers keep typing wrong PINs, Dialjet locks the PIN for other callers for 15 minutes, but never for these numbers. They still need the PIN.<textarea name="trusted" rows="2" placeholder="7325551234">${esc(trusted.join('\n'))}</textarea></label>
${trusted.length ? '' : '<p class="warn">Add your home and cell numbers above, so a stranger can never lock you out.</p>'}
<label class="f">Caller list ${pill(allow.length || envAllow, 'ON', 'OFF')}: only these phone numbers can use Dialjet (up to 6, 10 digits each, one per line). Leave empty to allow any number to try the PIN.<textarea name="allow" rows="3" placeholder="7325551234">${esc(allow.join('\n'))}</textarea></label>
<p class="warn">Careful: if your own landline is not in the list, Dialjet hangs up on you. If that happens, sign in here and empty the list.</p>
<label class="sw"><input type="checkbox" name="mine"> <b>My own landline number is in this list</b></label>
${envAllow ? '<p class="muted">More numbers are also allowed in Twilio (DIALDESK_ALLOWED_CALLERS).</p>' : ''}
<button class="big">Save security</button>`)}
<p class="muted">${VERIFY_SAY(now())}</p></section>`;
  }

  // The settings, each on the page of the phone menu part it belongs to.
  // Each form saves only its own settings ("part").
  // Part E6: Settings, Pronunciation. Lines the owner reported on the
  // phone ("That word was wrong"), and the fixes saved so far.
  async function pronSection(f) {
    const hw = require('../hebrew-words');
    const st = settingsLib.clean((await store.get('settings')) || {});
    const reps = await hw.loadReports(store);
    const when = (ms) => { try { return new Date(ms).toLocaleString('en-US', { timeZone: env.DIALDESK_TZ || 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } };
    const fixForm = (i, word = '') => f('pronfix', `<input type="hidden" name="report" value="${i ?? ''}"><div class="grid"><label>Word<input name="word" maxlength="40" value="${esc(word)}" placeholder="Shloime"></label><label>Say it like<input name="sayAs" maxlength="60" placeholder="Shloy meh"></label></div><button class="big">Save the fix</button>`);
    const repList = reps.length
      ? `<ol>${reps.map((r, i) => `<li><p>"${esc(r.line)}"<br><span class="muted">${esc(when(r.at))}, ${r.dialect === 'sephardi' ? 'Sephardi' : 'Ashkenazi'}</span></p>${fixForm(i)}${f('pronclear', `<input type="hidden" name="which" value="${i}"><button>Remove without a fix</button>`)}</li>`).join('')}</ol>${f('pronclear', '<input type="hidden" name="which" value="all"><button>Clear the whole list</button>')}`
      : '<p class="muted">None yet. On a call, right after a word is said wrong, say "That word was wrong". The line is saved here, only in your own Twilio account.</p>';
    const fixList = st.pronFixes.length
      ? `<ul>${st.pronFixes.map((x, i) => `<li><b>${esc(x.word)}</b> is said "${esc(x.sayAs)}" ${f('pronfix', `<input type="hidden" name="drop" value="${i}"><button>Remove</button>`)}</li>`).join('')}</ul>`
      : '<p class="muted">No fixes yet.</p>';
    return `<section class="card" id="pronunciation"><h2>Pronunciation</h2>
<p class="muted">How the phone says Hebrew and Yiddish words. Ashkenazi or Sephardi is chosen above, under Voice.</p>
<h3>Lines you reported</h3>${repList}
<h3>Add a fix</h3><p class="muted">Write how the word should sound, in plain letters, like "Shloy meh".</p>${fixForm()}
<h3>Your fixes</h3>${fixList}</section>`;
  }
  async function settingForms(f) {
    const st = settingsLib.clean((await store.get('settings')) || {});
    const sw = (name, label, help, on) => `<label class="sw"><input type="checkbox" name="${name}"${on ? ' checked' : ''}> <b>${label}</b> ${pill(on)}<span class="muted"> ${help}</span></label>`;
    const sel = (name, opts, val) => `<select name="${name}">${Object.entries(opts).map(([k, v]) => `<option value="${esc(k)}"${String(val) === String(k) ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
    const caps = { o: Number(env.DIALDESK_ORDER_LIMIT) > 0 ? Number(env.DIALDESK_ORDER_LIMIT) : 150, m: Number(env.DIALDESK_MONTH_LIMIT) > 0 ? Number(env.DIALDESK_MONTH_LIMIT) : 300, a: Number(env.DIALDESK_AI_LIMIT) > 0 ? Number(env.DIALDESK_AI_LIMIT) : 20 };
    const form = (title, part, inner, intro = '') => `<section class="card"><h2>${title}</h2>${intro}${f('settings', `<input type="hidden" name="part" value="${part}">${inner}<button class="big">Save</button>`)}</section>`;
    const parts = settingsLib.AREAS.map((x) => sw('on_' + x.id, `${x.key}: ${esc(x.name)}`, `(on the phone: "${esc(x.say)}, press ${x.key}.")`, !st.off.includes(x.id))).join('\n');
    return {
      features: form('Phone menu: turn parts on or off', 'off,connect,shopSpeech,speech,voice,rate,pron', `<p class="muted">A part that is off is left out of the phone menus and of what you can say. The other keys keep their numbers, so nothing moves. Your saved things are kept.</p>
${parts}
<h3>Calls and talking</h3>
${sw('connect', 'Let Dialjet connect my calls', `taxis and car services, Uber, businesses I look up, airlines, people in my address book, ${env.DIALDESK_LIVE_AGENTS === 'off' ? '' : 'Gelt and my bank, company support lines and package carriers, '}(about 2 cents a minute). Errand and concierge agents like Shop As Go stay ${env.DIALDESK_CONCIERGE === 'on' ? 'on' : 'off'}.`, st.connect)}${env.DIALDESK_CONNECT === 'off' ? '\n<p class="warn">Connecting calls is turned off in your Twilio settings (DIALDESK_CONNECT is off), so this switch has no effect. To turn it back on, delete that setting in Twilio.</p>' : ''}
${sw('shopSpeech', 'Talking in shopping', 'speak items and talk to the shopping assistant (about 2 cents each time you speak).', st.shopSpeech)}
${sw('speech', 'Talking in email and maps', 'say a sender name or an address instead of typing (about 2 cents each time).', st.speech)}
<h3>Voice</h3>
<label class="f">Voice ${sel('voice', settingsLib.VOICES, st.voice)}</label>
<label class="f">Reading speed ${sel('rate', settingsLib.RATES, st.rate)}</label>
<label class="f">Hebrew words ${sel('pron', settingsLib.PRON, st.pron)}</label>
`),
      senders: form('Favorite email senders', 'senders', `<label class="f">Favorite email senders, one per line: Name, email<textarea name="senders" rows="4" placeholder="Jane, jane@example.com">${esc(st.senders.map((x) => `${x.name}, ${x.q}`).join('\n'))}</textarea></label>
`),
      places: form('Saved places', 'places', `<label class="f">Saved places for maps, one per line: Name, address<textarea name="places" rows="4" placeholder="Doctor, 123 Main St, Brooklyn NY">${esc(st.places.map((x) => `${x.name}, ${x.address}`).join('\n'))}</textarea></label>
<p class="muted">On the phone: press 2, then 1, and pick a saved place.</p>
`),
      shop: form('Limits for orders', 'orderLimit,monthLimit', `<label class="f">Most for one order, in dollars (up to ${caps.o})<input name="orderLimit" type="number" min="1" max="${caps.o}" value="${Math.min(st.orderLimit, caps.o)}"></label>
<label class="f">Most per month for orders, in dollars (up to ${caps.m})<input name="monthLimit" type="number" min="1" max="${caps.m}" value="${Math.min(st.monthLimit, caps.m)}"></label>
`),
      bank: form('My bank', 'bank', `<label class="f">My bank (listed first when you press 7, then 2, then 3 to call your bank) ${sel('bank', Object.fromEntries([['', 'Not set'], ...settingsLib.BANKS.map((b) => [b, b])]), st.bank)}</label>
`),
      ask: form('The assistant (press 8 on the phone)', 'aiLimit', `<label class="f">Most per month for the shopping assistant, in dollars (Ask a question has no limit; each question costs about 1 cent) (up to ${caps.a})<input name="aiLimit" type="number" min="0" max="${caps.a}" value="${Math.min(st.aiLimit, caps.a)}"></label>
`, '<p>Press 8 and ask anything, or say what you want, like "Mincha near home" or "call ShopRite". Each question costs about 1 cent.</p>'),
      today: form('Home and markets', 'homeZip,stocks,investPhone,investName', `<label class="f">Home ZIP code, for weather (Today, then 1, reads it right away)<input name="homeZip" maxlength="5" inputmode="numeric" value="${esc(st.homeZip)}"></label>
<label class="f">Stocks to hear, besides the S&amp;P 500, the Dow and the Nasdaq (up to 6, like AAPL, MSFT)<input name="stocks" value="${esc(st.stocks.join(', '))}" placeholder="AAPL, MSFT"></label>
<p class="muted">On the phone you can also hear any stock: press 5, then 2, then 1, and say the company (like Meta or Amazon). Or press 8 and say "where is Meta holding".</p>
<label class="f">Invest by phone: a number to connect you to (press 5, then 2, then 2). Dialjet only connects the call; it never moves money.<input name="investPhone" inputmode="tel" maxlength="16" value="${esc(st.investPhone || String(env.DIALDESK_INVEST_PHONE || ''))}" placeholder="like 8455551234" class="md"></label>
<label class="f">Its name, said on the phone (optional)<input name="investName" maxlength="40" value="${esc(st.investName || String(env.DIALDESK_INVEST_NAME || ''))}" placeholder="like my investing line" class="md"></label>
`, '<p class="muted">Your home ZIP code is used for the weather, the minyan finder and zmanim.</p>'),
    };
  }


  async function connectSection(f, sec, onNow) {
    if (!secretsLib.valid('mailSecret', sec.mailSecret)) { sec.mailSecret = crypto.randomBytes(16).toString('hex'); await putSecret('mailSecret', sec.mailSecret); }
    const aiOn = !!env.ANTHROPIC_API_KEY || secretsLib.valid('anthropicKey', sec.anthropicKey);
    const liveOn = /^zn_live_/.test(env.ZINC_API_KEY || '') || secretsLib.valid('zincKey', sec.zincKey);
    const mailOn = !!(env.GMAIL_REFRESH_TOKEN || env.DIALDESK_MAIL_URL || secretsLib.valid('mailUrl', sec.mailUrl));
    const dev = await store.get('zinc-device');
    const pending = dev && dev.until > now();
    const ai = aiOn ? '<p class="on">✓ The AI is connected.</p>' : `<ol><li>Open <a href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noreferrer">platform.claude.com/keys/api-keys</a> and sign in (the old console.anthropic.com address now opens this page).</li><li>Click <b>Create Key</b>, name it <b>Dialjet</b>, click <b>Add</b>, then click <b>Copy</b>.</li><li>Click in the box below, paste (Ctrl+V), and click <b>Connect the AI</b>.</li></ol>${f('aikey', '<input name="aikey" type="password" autocomplete="new-password" placeholder="sk-ant-..." class="md" data-go> <button>Connect the AI</button>')}<p class="muted">The key is kept with your phone line and is never shown again.</p>`;
    // Orders are paid from the Zinc balance (owner 1a): money is added only
    // on Zinc's own dashboard (app.zinc.com, per zinc.com/docs/v2/wallet).
    const topUp = '<p><a class="btn" href="https://app.zinc.com" target="_blank" rel="noreferrer"><b>Top up Zinc</b></a> opens Zinc\'s own page, where you add money to your Zinc balance. Dialjet never sees your card. To hear your balance by phone, say "what is my Zinc balance", or press 3, then 4, then 2. Before every order the phone says your balance, and an order your balance cannot pay is not sent.</p>';
    const orders = liveOn ? '<p class="on">✓ Real orders are connected. Each order still needs your OK.</p>' + topUp
      : pending ? `<ol><li>Open this link: <a href="${esc(dev.link)}" target="_blank" rel="noreferrer"><b>${esc(dev.link)}</b></a></li><li>Sign in (Google is easiest) and click <b>Allow</b>. The code shown should be <b>${esc(dev.code)}</b>.</li><li>Come back here and click:</li></ol>${f('zinc-check', '<button class="big">I clicked Allow</button>')}`
        : `<p>Right now shopping is in practice mode. To buy for real, connect a free Zinc account (it places the orders at the stores). You add money there only when you want to order.</p>${f('zinc-start', '<button class="big">Connect real orders</button>')}`;
    const code = scriptCode(sec.mailSecret);
    let mailV = 0;
    if (mailOn && secretsLib.valid('mailUrl', sec.mailUrl)) {
      const r = await timed(sec.mailUrl + '?op=ping&s=' + encodeURIComponent(sec.mailSecret || ''), { redirect: 'follow' }, 8000).catch(() => null);
      const j = r && r.ok ? await r.json().catch(() => null) : null;
      mailV = j && j.ok ? (Number(j.v) || 1) : 0;
    }
    const update = mailOn && mailV >= 1 && mailV < 7 ? `<div class="todo card"><b>Update your email script (one time)</b> for the new Email app: several people at once, Cc and Bcc, reply to everyone, whole conversations, stars and putting emails away (and, if yours is older, so you can add attachments by phone, Dialjet can check that bank and company alerts really come from them, and you can reply by voice, hear attachments, forward emails, and email letters you say on the phone):<ol>
<li>Open <a href="https://script.google.com/home" target="_blank" rel="noreferrer">script.google.com/home</a> and click your <b>Dialjet email</b> project (an older one may be called Untitled project; you can click its name and rename it Dialjet email).</li>
<li>Click in its code box, press <b>Ctrl+A</b>, then <b>Delete</b>.</li>
<li>Click in the box below, press <b>Ctrl+A</b>, <b>Ctrl+C</b>; go back and press <b>Ctrl+V</b>. Click save 💾.</li>
<li>Click <b>Deploy</b> → <b>Manage deployments</b> → the pencil ✏️ → under Version choose <b>New version</b> → <b>Deploy</b>. If Google asks, click <b>Authorize access</b> and <b>Allow</b>.</li>
<li>Come back and refresh this page. This box disappears when it worked.</li></ol>
<textarea readonly rows="6" class="code" aria-label="Email script code to copy">${esc(code)}</textarea></div>` : '';
    const mail = mailOn ? '<p class="on">✓ Email is connected.</p>' + update : `<ol>
<li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com/home/projects/create</a>, signed in to the Gmail you want to hear.</li>
<li>At the top left, click <b>Untitled project</b> and type the name <b>Dialjet email</b>. Click <b>Rename</b>. (Google shows this name when it asks you to allow access.)</li>
<li>Click inside the big code box there, press <b>Ctrl+A</b>, then <b>Delete</b>.</li>
<li>Click in the box below, press <b>Ctrl+A</b>, <b>Ctrl+C</b>; go back and press <b>Ctrl+V</b>. Click the <b>save</b> icon (💾).</li>
<li>Click the blue <b>Deploy</b> button → <b>New deployment</b> → the gear ⚙ → <b>Web app</b>. Set <b>Who has access</b> to <b>Anyone</b>. Click <b>Deploy</b>.</li>
<li>Click <b>Authorize access</b>, choose your Gmail, click <b>Advanced</b> → <b>Go to Dialjet email (unsafe)</b> → <b>Allow</b>. (It is your own script. It reads your email, and sends a reply only when you press 1 on the phone.)</li>
<li>Under <b>Web app</b>, click <b>Copy</b>. Paste it in the box below and click <b>Connect email</b>.</li></ol>
<textarea readonly rows="6" class="code" aria-label="Email script code to copy">${esc(code)}</textarea>
${f('mail-url', '<input name="mailurl" autocomplete="off" placeholder="https://script.google.com/macros/s/.../exec" class="md" data-go> <button>Connect email</button>')}`;
    const faxOn = !!env.TELNYX_API_KEY || secretsLib.valid('telnyxKey', sec.telnyxKey);
    const flOn = !!env.SERPAPI_API_KEY || secretsLib.valid('serpKey', sec.serpKey);
    const trOn = !!env.SHIP24_API_KEY || secretsLib.valid('ship24Key', sec.ship24Key);
    const chatOn = !!env.DIALDESK_GITHUB_TOKEN || (secretsLib.valid('githubToken', sec.githubToken) && secretsLib.valid('chatRepo', sec.chatRepo));
    const pgOn = !!env.POSTGRID_API_KEY || secretsLib.valid('postgridKey', sec.postgridKey);
    const pgLive = /^live_/.test(env.POSTGRID_API_KEY || sec.postgridKey || '');
    const pgForm = f('pgkey', '<input name="pgkey" type="password" autocomplete="new-password" placeholder="live_sk_..." class="md" data-go> <button>Connect mailing</button>');
    const pg = pgOn ? `<p class="on">✓ Mailing is connected${pgLive ? '' : ' in practice mode (nothing is really mailed)'}.</p>${pgLive ? '' : `<p>When you are ready for real letters, paste your <b>live</b> key (it starts with live_sk_):</p>${pgForm}`}`
      : `<ol><li>Open <a href="https://www.postgrid.com/sign-up/" target="_blank" rel="noreferrer">postgrid.com/sign-up</a> and make a free account (choose <b>Print &amp; Mail</b>).</li><li>Add a payment card there (letters are paid on your PostGrid account).</li><li>Click <b>Settings</b> → <b>API Keys</b>, then copy the <b>live</b> key (live_sk_...). A test key (test_sk_...) is practice: nothing is mailed.</li><li>Paste it below and click <b>Connect mailing</b>.</li></ol>${pgForm}<p class="muted">The key is kept with your phone line and is never shown again.</p>`;
    const st = (x) => (x ? '<span class="on">✓ On</span>' : '<span class="off">Not yet</span>');
    // What's free (owner, 5c and 5d): at the top of setup, in plain words.
    const free = `<section class="card"><h2>What's free</h2><table class="keys"><tr><th>Cost</th><th>What</th></tr>
<tr><td><b>Free, no extra account</b></td><td>Weather, zmanim, Shabbos times, the Jewish date and parsha, markets and dollar rates, news, places from OpenStreetMap, your own email (through your own Gmail script), and the demo.</td></tr>
<tr><td><b>Free, with a free GitHub account</b></td><td>Website chat by phone (box 6) and the login helper. They run on your own GitHub account.</td></tr>
<tr><td><b>You pay as you use, only if you turn it on</b></td><td>The AI (box 1), real orders (box 2, from your Zinc balance), letters (box 4), fax (box 5), live package tracking (box 9). Orders, letters and faxes always ask you first.</td></tr>
<tr><td><b>The only fixed costs</b></td><td>The Twilio phone number, about $2 a month with calls. A Claude plan, only while Claude sets Dialjet up for you.</td></tr></table></section>`;
    return `${free}<section class="card"><h2>1. AI ${st(aiOn)}</h2><p class="muted">Needed for: Ask a question, email summaries and attachments, writing letters, the shopping assistant, and finding phone numbers and chat pages on the web. About $1–3 a month.</p>${ai}</section>
<section class="card"><h2>2. Real orders ${st(liveOn)}</h2>${orders}</section>
<section class="card"><h2>3. Email ${st(mailOn)}</h2><p class="muted">Hear your Gmail on the phone (key 1).</p>${mail}</section>
<section class="card"><h2>4. Mail letters by USPS ${st(pgOn)}</h2><p class="muted">Optional. Say a letter on the phone, or mail a PDF from your email, as a real letter (press 1, then 6). PostGrid charges about $1–2 a letter, on your own account; no monthly fee.</p>${pg}</section>
<section class="card"><h2>5. Fax ${st(faxOn)}</h2><p class="muted">Optional. Fax a letter you say on the phone. Telnyx charges about 1 to 2 cents a page plus $1 a month for the fax number, on your own account.</p>${faxOn ? '<p class="on">✓ Faxing is connected.</p>' : `<ol><li>Open <a href="https://telnyx.com/sign-up" target="_blank" rel="noreferrer">telnyx.com/sign-up</a> and make an account. Add a payment method and a little money (Billing).</li>
<li>Open <a href="https://portal.telnyx.com/" target="_blank" rel="noreferrer">portal.telnyx.com</a> and sign in. After signing in, Telnyx opens its home page, not the fax page.</li>
<li>In the menu on the left, click <b>Programmable Fax</b> (the name in Telnyx's own steps, checked December 22, 2026).</li>
<li>Click <b>Add New App</b> (the first time, it may say <b>Create your first application</b>), name it <b>Dialjet</b>. For <b>Webhook URL</b> type your website address (for example https://yourname.com/shop). Click <b>Next</b> through the steps and <b>Save</b>.</li>
<li>Click <b>Numbers</b> → <b>Search &amp; Buy</b>, buy one US number (about $1 a month), and in its settings choose the <b>Dialjet</b> fax app.</li>
<li>In the menu on the left, click <b>API Keys</b> (with <b>API V2</b> chosen at the top), click <b>Create API Key</b>, and copy it (it starts with KEY).</li>
<li>Paste it below and click <b>Connect fax</b>. This page checks the app and number for you.</li></ol>${f('faxkey', '<input name="faxkey" type="password" autocomplete="new-password" placeholder="KEY..." class="md" data-go> <button>Connect fax</button>')}<p class="muted">The key is kept with your phone line and is never shown again.</p>`}</section>
<section class="card"><h2>6. Website chat by phone ${st(chatOn)}</h2><p class="muted">Optional. Chat with a company's live agent on its website, by phone (press ${require('../menumap').shortKeys('company')}). Needs the AI (box 1) too. A hidden browser runs for free on your own GitHub account. Only chats that need no log-in.</p>${chatOn ? '<p class="on">✓ Website chat is connected.</p>' : `<ol><li>Your private repository with the chat files must be ready (Claude sets it up for you).</li>
<li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">github.com/settings/personal-access-tokens/new</a>. Name it <b>Dialjet chat</b>. Expiration: <b>1 year</b>.</li>
<li>Under <b>Repository access</b> choose <b>Only select repositories</b>, and pick your chat repository.</li>
<li>Under <b>Permissions</b> → <b>Repository permissions</b>, set <b>Actions</b> to <b>Read and write</b>.</li>
<li>Click <b>Generate token</b>, then copy it (it starts with github_pat_).</li>
<li>Paste it below with the repository name, and click <b>Connect chat</b>.</li></ol>${f('ghchat', '<input name="ghrepo" autocomplete="off" placeholder="yourname/dialjet-chat" class="md"> <input name="ghkey" type="password" autocomplete="new-password" placeholder="github_pat_..." class="md" data-go> <button>Connect chat</button>')}<p class="muted">The key is kept with your phone line and is never shown again. It can only start the chat browser in that one repository.</p>`}</section>
<section class="card"><h2>7. The timer for calls to you, and Your own web address (free)</h2><p class="muted"><b>Reminder calls, traffic calls and call backs need this timer.</b> It is a free Cloudflare Worker in your own Cloudflare account. No domain is needed for it. The same Worker can also open this website at your own address, like yourname.com. Your phone line does not change.</p><ol>
<li>Open <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages/create" target="_blank" rel="noreferrer">dash.cloudflare.com → Workers &amp; Pages → Create</a> and sign in.</li>
<li>Click <b>Start with Hello World!</b> (or <b>Create Worker</b>). Name it <b>mydialjet</b> (a Worker you made before keeps its old name, so leave it as it is). Click <b>Deploy</b>.</li>
<li>Click <b>Edit code</b>. Click in the code there, press <b>Ctrl+A</b>, then <b>Delete</b>.</li>
<li>Click <b>Copy the code</b> under the box below; go back and press <b>Ctrl+V</b>. Click <b>Deploy</b> (top right).</li>
<li><b>Turn on the timer:</b> go back to the Worker (the arrow at the top left) → <b>Settings</b> → <b>Trigger Events</b> → <b>+ Add</b> → <b>Cron Triggers</b>. Type <b>*/10 * * * *</b> (every 10 minutes) and click <b>Add</b>. That is all the calls need.</li>
<li>Only if you have your own domain: <b>Settings</b> → <b>Domains &amp; Routes</b> → <b>+ Add</b> → <b>Custom domain</b>. Type your domain (like <b>yourname.com</b>) and click <b>Add domain</b>.</li>
<li>With a domain, wait about 5 minutes, then open it. You should see the sign-in page. Bookmark it.</li></ol>
<textarea readonly rows="6" class="code" aria-label="Cloudflare Worker code to copy">${base ? esc(workerCode(base, env.DIALDESK_VISITOR_KEY)).split(esc(base)).join(esc(base).replace(/\./g, '&#46;')) : esc(workerCode(base, env.DIALDESK_VISITOR_KEY))}</textarea><p class="muted">It is free (up to 100,000 visits a day). It only passes pages back and forth; it keeps nothing.</p></section>
<section class="card"><h2>8. Flights ${st(flOn)}</h2><p class="muted">Optional. Hear the cheapest flights and deals by phone (press ${require('../menumap').shortKeys('flights')}), then be connected to the airline to book, or email yourself the details. Free with SerpApi's free plan. Dialjet does at most 80 flight searches a month. Ask a question also uses some of these free searches for live facts.</p>${flOn ? '<p class="on">✓ Flights are connected.</p>' : `<ol><li>Open <a href="https://serpapi.com/users/sign_up" target="_blank" rel="noreferrer">serpapi.com/users/sign_up</a> and make a free account (choose the <b>Free</b> plan). Confirm your email.</li>
<li>Open <a href="https://serpapi.com/manage-api-key" target="_blank" rel="noreferrer">serpapi.com/manage-api-key</a> and copy your <b>API key</b>.</li>
<li>Paste it below and click <b>Connect flights</b>.</li></ol>${f('serpkey', '<input name="serpkey" type="password" autocomplete="new-password" placeholder="SerpApi key" class="md" data-go> <button>Connect flights</button>')}<p class="muted">To email a flight to yourself, add your own email in your address book.</p>`}</section>
<section class="card"><h2>9. Live package tracking ${st(trOn)}</h2><p class="muted">Optional. Dialjet already finds your packages in your shipping emails and can connect you to the carrier's own phone line. With this free key it also asks the carrier (U P S, the post office, FedEx, D H L, Amazon and 1,500 more) where each package is right now. Ship24's free plan covers 10 packages a month; Dialjet stops at 10 so it never costs anything.</p>${trOn ? '<p class="on">✓ Live tracking is connected.</p>' : `<ol><li>Open <a href="https://dashboard.ship24.com/" target="_blank" rel="noreferrer">dashboard.ship24.com</a> and make a free account (no card).</li>
<li>Open <a href="https://dashboard.ship24.com/general/subscriptions?subscriptionModal=true&amp;subStep=1&amp;subProductId=s24-prod-track-api-shipment" target="_blank" rel="noreferrer">the free Tracking API plan</a>. Leave it on <b>10 shipments</b>, click <b>Get started</b> under <b>FREE</b>, check it says <b>Due now $0.00</b>, then click <b>Confirm and start free</b>. (The "All-in-One" plan has no key; it must be the <b>Tracking API &amp; Webhook (Per-shipment)</b> plan.)</li>
<li>Open <a href="https://dashboard.ship24.com/integrations/api-keys" target="_blank" rel="noreferrer">API Keys</a> and click <b>Copy</b> next to your key.</li>
<li>Paste it below and click <b>Connect tracking</b>.</li></ol>${f('ship24key', '<input name="ship24key" type="password" autocomplete="new-password" placeholder="apik_..." class="md" data-go> <button>Connect tracking</button>')}<p class="muted">The key is kept with your phone line and is never shown again.</p>`}</section>
<section class="card"><h2>Other parts</h2><p>Phone line and PIN ${st(true)} · Maps and directions (Google Maps key, set up by Claude) ${st(!!env.GOOGLE_MAPS_KEY)} · Calling out (taxis, businesses, airlines, Gelt, your bank) ${st(env.DIALDESK_CONNECT === 'on')}</p></section>`;
  }

  return { handle, COOKIE, SESSION_MS };
}

function reason(r) {
  return { 'over-order': 'one order is over the per-order limit', 'over-month': 'this is over the monthly limit', 'no-address': 'add your delivery address below', 'not-connected': 'ordering is not connected yet', empty: 'nothing to order' }[r.why] || r.why;
}
const dollars = (c) => '$' + (Math.round(c) / 100).toFixed(2);
const clip = (v) => String(v || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60);
// Update ids are a date, then the update's number that day: 2026-12-22,
// 2026-12-22-2 ... 2026-12-22-10. Compare the date, then the number as a
// number (as text, "-10" would come before "-2"), then anything after.
function newsKey(id) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:-(\d+)(?!\d))?(.*)$/.exec(String(id || ''));
  return m ? [m[1], m[2] ? Number(m[2]) : 0, m[3]] : [String(id || ''), 0, ''];
}
function newsOrder(a, b) {
  const x = newsKey(a); const y = newsKey(b);
  if (x[0] !== y[0]) return x[0] < y[0] ? -1 : 1;
  if (x[1] !== y[1]) return x[1] - y[1];
  return x[2] === y[2] ? 0 : x[2] < y[2] ? -1 : 1;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function loginForm(msg = '') {
  return `<main id="main" class="signin"><div class="card out"><p class="mark"><img class="logo" src="/logo-192.png" width="32" height="32" alt="">Dialjet</p><h1>My Dialjet</h1>${msg ? `<p class="msg" role="status">${esc(msg)}</p>` : ''}<form method="post" action="shop"><input type="hidden" name="a" value="login"><label class="f">Your Dialjet PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" required autofocus></label><button class="big">Sign in</button></form><p class="muted">${require('./theme').icon('lock')} After 5 wrong PINs, sign-in locks for 15 minutes. Your phone line keeps working.</p></div></main>`;
}

// The how-to guide, public on the owner's own web address.
function guidePage(signIn, demo = false) {
  // The try-it phone is only on the public site (DIALDESK_DEMO=on).
  const html = demo ? require('./guide') : require('./guide').replace(/<!--TCALL-->[\s\S]*?<!--\/TCALL-->/, '');
  if (signIn === undefined) return { status: 200, body: html };
  // "Owner sign in" sits in the top bar (and its phone menu).
  const own = `<a class="own" href="${signIn}/shop?p=signin">Owner sign in</a>`;
  return { status: 200, body: html.split('<!--OWNER-->').join(own).replace(/<body([^>]*)>/, (m) => m + `<script>${CLEAN_URL_JS}</script>`) };
}

async function page(body) {
  const theme = require('./theme');
  return { status: 200, body: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>My Dialjet</title><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><style>${theme.CSS}${theme.APP_CSS}${body.includes('class="myph') ? theme.PHONE_CSS : ''}</style></head><body>${theme.sprite(body)}${body}<script>${PAGE_JS}</script></body></html>` };
}

module.exports = { createWeb, PAGES, COOKIE, SESSION_MS, PAGE_JS, PAGE_JS_HASH, CSP, newsOrder };
