'use strict';
// Plain files for search engines and AI tools on the owner's domain:
// /robots.txt, /sitemap.xml and /llms.txt (the Cloudflare Worker passes
// them to /shop?p=robots, p=sitemap and p=llms). Facts only from the guide.

// The site's address is HOST in ./host.js (the one place to change it).
const { HOST, INDEXNOW_KEY } = require('./host');
const { PAGES } = require('./pages');

// The day guide/index.html (the homepage) last really changed. Change it
// when you change the guide; each page in pages.js has its own `updated`.
// sitemap.xml gives these as <lastmod>, so search engines see real dates.
const HOME_UPDATED = '2026-12-23';

// /shop is the private website (and its sign-in page): kept out of search on
// purpose. Its pages also say noindex,nofollow, and the public pages that the
// Worker passes through /shop?p=... point their canonical link at HOST.
const ROBOTS = `User-agent: *
Allow: /
Disallow: /shop

Sitemap: ${HOST}/sitemap.xml
`;

// Every public address, with the day it last changed.
const URLS = [
  [HOST + '/', HOME_UPDATED],
  ...Object.values(PAGES).map((p) => [HOST + p.path, p.updated]),
  [HOST + '/llms.txt', HOME_UPDATED],
];

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${URLS.map(([loc, d]) => `  <url><loc>${loc}</loc><lastmod>${d}</lastmod></url>`).join('\n')}
</urlset>
`;

// ---------- The phone keys, from MENUS.md ----------
// MENUS.md is the plan for every phone menu. scripts/sync-guide.js reads it
// (with parseMenus, the same reading as test/menusmd.test.js) and writes
// the homepage's key rows into guide/index.html (keyRows, jsRows), so the
// "All the choices" panels can't go stale. llms.txt reads the same rows
// back from the built homepage (guideRows): Twilio has no MENUS.md to read.
function parseMenus(md) {
  const out = [];
  let cur = null;
  for (const line of String(md).split('\n')) {
    const h = /^#{2,3} ([a-z0-9-]+): (.+)$/.exec(line);
    if (h) { cur = { id: h[1], name: h[2], path: null, keys: [] }; out.push(cur); continue; }
    if (!cur) continue;
    let m;
    if ((m = /^Path: (.*)$/.exec(line))) cur.path = /after the PIN/.test(m[1]) ? [] : m[1].trim().split(/\s+/);
    else if ((m = /^- ([0-9]): (.+)$/.exec(line))) cur.keys.push({ key: m[1], what: m[2].trim() });
  }
  return out;
}
// One row for each main-menu key: [key, name, its choices]. A choice with a
// menu of its own lists that menu's keys after a colon.
function keyRows(menus) {
  const at = (p) => menus.find((m) => m.path && m.path.join(' ') === p.join(' '));
  const main = at([]);
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const line = (k, sub) => `${k.key} ${k.what}${sub && sub.keys.length ? ': ' + sub.keys.map((x) => `${x.key} ${x.what}`).join(', ') : ''}`;
  return main.keys.map((k) => {
    if (k.key === '0') return ['0', cap(k.what), main.keys.filter((x) => x.key !== '0').map((x) => line(x))];
    const m = at([k.key]);
    return [k.key, cap(k.what), m ? m.keys.map((x) => line(x, at([k.key, x.key]))) : []];
  });
}
// The rows as JavaScript for guide/index.html: ['1','Name','','choice\nchoice'].
const q = (t) => `'${String(t).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
const jsRows = (rows) => rows.map(([k, n, c]) => ` [${q(k)},${q(n)},'',${q(c.join('\n'))}]`).join(',\n');
// The rows read back from the homepage.
function guideRows(html) {
  const block = (/const keys=\[\n([\s\S]*?)\n\];/.exec(String(html)) || [])[1] || '';
  const un = (t) => t.replace(/\\(.)/g, (m, c) => (c === 'n' ? '\n' : c));
  return [...block.matchAll(/\['([0-9])','((?:[^'\\]|\\.)*)','(?:[^'\\]|\\.)*','((?:[^'\\]|\\.)*)'\]/g)].map((x) => [x[1], un(x[2]), un(x[3]).split('\n').filter(Boolean)]);
}
// What llms.txt adds to each key's choices (written by hand: no key numbers
// here, so nothing goes stale when a menu moves).
const MORE = {
  1: 'A numbered list of new emails; open one for a short summary or the full text, reply by voice, or forward it. Write a new email by voice. Hebrew in an email is read in a Hebrew voice. Packages found in your shipping emails, with the tracking number, where the email says it was last, live status from the carrier (free Ship24 key), and a connection to the carrier\'s own line. Any tracking number can also be typed in. Letters by USPS mail or fax.',
  2: 'Directions by car, bus or walking with live traffic (say the place or the address; a saved trip gives your next step on every call). Places nearby: say what you are looking for, or hear a list. Trips, outings and family activities anywhere in the world, with the nearest kosher food and shul for each, frum-tested spots first, for Chol HaMoed or Bein Hazmanim. A car or taxi found on Google Maps and the web, your saved car services, Uber, or booked on the car service\'s own website, paying the driver. Flights, when turned on: the cheapest flights and deals, then be connected to the airline to book or email yourself the details.',
  3: 'Say what you need for the best price across stores. Brands most popular first with the sizes each sells; "Did you mean" for misspelled items; food is kosher only, checked Jewish kosher brands first, then products listed as kosher. Nothing is ordered until you hear the total and confirm it with your PIN. Dialjet cannot cancel an order by itself: it tells you how and offers to call the store.',
  4: 'Say a name or type a number to call. A business phone number is found and can be connected. A company is reached without logging in: its no-login chat, its own human support line (checked on its website, with menu steps read first) or a support email from your own Gmail, and afterwards say whether you reached a person. The address book keeps mailing addresses, emails and fax numbers. Calls to Alaska cost about 10 cents a minute and Dialjet says so first; numbers in the Caribbean, Guam, the Northern Mariana Islands and American Samoa are never called (international rates).',
  5: 'The date and Hebrew date, then the weather (home or any ZIP code), the stock market and dollar rates, any stock by name (say "Meta" or "Amazon"), and an optional invest-by-phone line to connect to.',
  6: 'Say a shul\'s name (matched by how it sounds, so Lutzk, Lutsk or Lutz find the same shul; "school" is heard as "shul" here) and hear its minyan times, address, phone and nusach (if several cities have one, it asks which city), or say a city and pick a shul there; or the next Shacharis, Mincha or Maariv near home, a ZIP code or any place said out loud (airports, hospitals, anywhere in the world). It searches Google Maps and the web for every shul, Chabad house and minyan group, reads their websites for times and phone numbers, and says which website each time came from. Also the day\'s zmanim (zmanim calculated with Hebcal). If nothing is found, tips for finding a minyan are read one at a time. Nothing is made up.',
  7: 'Once a bank is linked (read-only, through Plaid, after the confirmation PIN): your totals (all cash, what you owe on all credit cards, and the net), then every account, one bank, or by type; spending by category, like groceries, hardware, clothing, tuition or charity; recent charges and deposits; one store; a question about your money in your own words; bills coming up and subscriptions; a budget for each category with what is left, and a plan made from what you really spend; credit cards with what you owe and when it is due. Paying someone connects your call to Gelt or your bank\'s own phone line (Dialjet never sends money itself).',
  0: 'at the main menu, 0 says the keys; on other menus, it explains that menu. Right after the PIN you can just say what you want, like "Mincha near home", "call ShopRite" or "add milk to my list", and it takes you to the right menu and says it back first; or ask any question and an AI assistant answers by voice. On any menu you can also say the choice instead of pressing its key. Talk back and forth with no key to press; the conversation is erased when you go back, or within 10 minutes after you hang up. It gives information, not personal advice, and it does not discuss intimacy, private women\'s matters, psychology or feelings. "911" is told to hang up and dial 9 1 1.',
};
function keyLines() {
  let rows = [];
  try { rows = guideRows(require('./guide')); } catch { rows = []; }
  const lines = rows.filter(([k]) => k !== '0').map(([k, n, c]) => `- ${k} ${n}: ${c.join('; ')}. ${MORE[k] || ''}`.trim());
  lines.push('- Star goes back one step; star twice, quickly, goes to the main menu.');
  lines.push(`- 0 Help: ${MORE[0]}`);
  return lines.join('\n');
}

const LLMS = `# Dialjet (formerly Dialdesk)

> Your landline, made smart. Call one number from any phone, type your PIN, and press keys to hear your email, get directions, check the weather and more. No smartphone, no app, no browser. A free step-by-step guide shows how to set up your own; Claude does the technical part.

Dialjet is a private phone assistant you set up for yourself. It runs on your own Twilio phone number. Every menu is short and spoken slowly. Star always goes back and 0 is help. Most things work with the keypad; a few, like asking a question, use your voice.

## Main menu keys

${keyLines()}

## Your own private website

A simple website that only opens with your PIN lets you change your lists, address book, settings and connections. It is laid out like the phone menu: ${require('./sections').sectionNames()}.

## Cost

About $2 a month for most people. The phone number (about $1.15 a month) is the only fixed cost; calls cost 0.85 cents a minute, and a call Dialjet connects onward costs about 2.25 cents a minute in all (Twilio's prices, checked December 2026). Weather and email are free. Google Maps gives about 1,000 free place and phone-number searches a month, and directions up to 10,000. Orders, letters and faxes have monthly limits. Dialjet itself is free: we make no money from it, and you pay each company directly. Bank balances (Plaid): test banks are free. Real banks: Plaid's free Trial plan (for new Plaid accounts in the US and Canada) covers up to 10 bank connections with no limit on checks. Removing and re-linking a bank uses up one of the 10. Older Plaid accounts may be on Limited Production (200 live calls per product) instead. See Plaid's pricing (checked December 22, 2026).

## What you need

A home computer (for the setup, once), any phone (a landline or a basic cell phone), a payment card for Twilio (about $20 of credit lasts most people many months), a paid Claude plan (Pro, $20 a month, needed only for the setup), and a Gmail address if you want email on the phone.

## Safety

- An 8-digit PIN protects the line.
- Dialjet reads your email. It sends a reply, a forward or a letter only when you choose it on the phone.
- Nothing is bought until you hear the exact total and press 1 (limits: $150 an order, $300 a month).
- Dialjet never moves money. For banks, use Plaid (read-only). To pay someone, it connects your call to Gelt or your bank's own phone line, where you finish it yourself. To hear balances, you link your bank yourself on Plaid's own page (read-only). The optional login helper is meant for utilities, phone and store accounts, and is off until you set it up; it only reads amounts due and balances on websites you add, and never pays or moves money.
- Dialjet never asks for bank passwords, PINs or one-time codes by phone.
- Keys and your PIN are typed in secure boxes, never in a chat, and never written to logs.
- Your number's old settings are saved, so one step puts everything back.

## Links

- Guide: ${HOST}/
${Object.values(PAGES).map((p) => `- ${p.link}: ${HOST}${p.path}`).join('\n')}
- Code: https://github.com/yosef8970/dialdesk
`;

module.exports = { ROBOTS, SITEMAP, LLMS, URLS, HOME_UPDATED, HOST, INDEXNOW_KEY, parseMenus, keyRows, guideRows, jsRows };
