'use strict';
// Short public pages that answer common searches, in the guide's look
// (the shared theme, top bar and footer). The Cloudflare Worker serves them at
// /gmail-on-a-kosher-phone, /landline and /how-it-works from /shop?p=gmail,
// p=landline and p=how.
// Facts only from the guide and the phone menus.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const PAGES = {
  gmail: {
    path: '/gmail-on-a-kosher-phone',
    title: 'How to get Gmail on a kosher phone | Dialdesk',
    desc: 'Hear and reply to your Gmail from a kosher or basic phone with no internet on the phone. Call one number, type your PIN, press 1. About $2 a month.',
    body: `<h1>How to get Gmail on a kosher phone</h1>
<p class="lead">Many kosher and basic phones can't open email. Dialdesk lets you hear your Gmail from any phone, without a browser or an app.</p>
<h2>How it works</h2>
<p>You call your own Dialdesk number and type your PIN. Press 1 for email and packages. You hear your new emails as a short numbered list. Press a number to open one. You can hear a short summary or the whole email, reply by voice, or forward it.</p>
<h2>Is it safe?</h2>
<p>Dialdesk reads your Gmail, and it sends an email (a reply, a forward or a new one) only after you hear it read back and confirm it on the phone. It never deletes your emails. Only someone with your 8-digit PIN gets past the first menu.</p>
<h2>What does it cost?</h2>
<p>About $2 a month for most people, paid straight to Twilio for your phone number and calls. Gmail is free. We don't make any money from Dialdesk.</p>
<h2>How do I set it up?</h2>
<p>You need a home computer once, for about 15 minutes. The free guide on the home page walks you through it, and Claude does the technical part.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    button: 'Start the free setup',
    link: 'Gmail on a kosher phone',
  },
  landline: {
    path: '/landline',
    title: 'Email, directions and weather on your landline | Dialdesk',
    desc: 'No smartphone needed. Call one number from your home phone, type your PIN, and press keys to hear email, get directions and check the weather. About $2 a month.',
    body: `<h1>Email, directions and weather on your landline</h1>
<p class="lead">You don't need a smartphone to hear your email or get directions. With Dialdesk, you call one number from your regular home phone, type your PIN, and press keys.</p>
<h2>What you can do</h2>
<ul>
<li><b>1</b> Email, packages and letters: hear new emails and reply by voice, hear where your deliveries are, and send a letter by mail or fax.</li>
<li><b>2</b> Getting around: directions by car, bus or walking with live traffic, places nearby and trips, a taxi or car service, and flights.</li>
<li><b>3</b> Shopping: the best price across stores, a new order, your list, your orders, and your stores.</li>
<li><b>4</b> Calls and contacts: call someone, find a business phone number, reach a company, and your address book.</li>
<li><b>5</b> Today: the date and Hebrew date, the weather for any ZIP code, and the markets.</li>
<li><b>6</b> Minyan and zmanim.</li>
<li><b>7</b> Money: balances, spending, bills and budget (read-only, once you link your bank), and paying someone through Gelt or your bank's own phone line.</li>
<li><b>0</b> Help: explains the keys again.</li>
<li><b>*</b> Back: one step back. Star twice, quickly, goes to the main menu.</li>
</ul>
<p>Every menu is short and spoken slowly. Star always goes back. Most things work with the keypad alone.</p>
<h2>Setting it up for a parent or grandparent</h2>
<p>A family member can do the setup once on a computer, in about 15 minutes. After that, your parent only needs their phone. It costs about $2 a month.</p>
<p><a class="cta" href="/">See the free guide</a></p>`,
    button: 'See the free guide',
    link: 'Email on a landline',
  },
  how: {
    path: '/how-it-works',
    title: 'How Dialdesk works: a landline assistant built on Twilio and Claude',
    desc: 'How one phone number, a PIN and a keypad give a landline email, maps, weather and shopping, and why the design keeps it private.',
    body: `<h1>How Dialdesk works</h1>
<p class="lead">Dialdesk turns any touch-tone phone into a smart assistant. There's no app to install and nothing to add to the phone. All the work happens on a phone number that you own.</p>
<h2>One number, your own account</h2>
<p>Dialdesk runs on a Twilio phone number in your own Twilio account. When you call it, Twilio runs Dialdesk's code (a small Twilio Functions service), and Dialdesk answers with spoken menus. You press keys, or say a few words, and it reads back what you asked for. Because the number and the account are yours, the bills go straight to Twilio. Dialdesk itself is free, and the code is <a href="https://github.com/yosef8970/dialdesk">public on GitHub</a>.</p>
<h2>What happens on a call</h2>
<ol>
<li>You call your Dialdesk number from any phone: a landline, a flip phone or a kosher phone.</li>
<li>You type your PIN. After 3 wrong tries, the call ends.</li>
<li>The main menu opens. Press 1 for email, packages and letters, 2 for getting around (directions, a car, flights or trips), 3 for shopping, 4 for calls and contacts (find a number, reach a company, your address book), 5 for today's weather and markets, 6 for minyan and zmanim, and 7 for money (bank balances and paying someone). Press 8 for the assistant: ask anything or say what you want. 9 hangs up, and 0 is help. Star goes back one step.</li>
<li>Dialdesk speaks the answer: your newest emails, directions with live traffic, the weather, where a package is, or a short answer to a question you asked out loud.</li>
</ol>
<h2>Built for how people really talk</h2>
<ul>
<li><b>Each menu knows its own words.</b> In the minyan menu, "school" is heard as "shul" and "minion" as "minyan". Names are matched by how they sound, so Lutzk, Lutsk or Lutz all find the same shul.</li>
<li><b>It asks when it isn't sure.</b> Say the same thing twice and Dialdesk asks which word you meant. A misspelled shopping item, or a name that only sounds like someone in your address book, gets "Did you mean ...?" before anything happens.</li>
<li><b>A real assistant, with rules.</b> Press 8 and ask anything, like a chat: it searches the web for current facts and answers in clear, professional words. It gives information, not personal advice: it will not choose your supper or your shul, but it gives kosher recipes and lists of ideas. It does not discuss intimacy, private women's matters, psychology or feelings. Anyone in danger is given 9 1 1 and the 988 crisis line.</li>
<li><b>Start by talking.</b> Right after your PIN, just say what you want. Press 0 to hear the choices instead. To keep costs low, the main menu listens only once a call; after that, press 8 to talk.</li>
<li><b>Smarter shul search.</b> A shul's name near home wins over a far-away city with the same name. If a town nearby has the same name as a shul, Dialdesk asks which one you meant. "Bobov in Boro Park" looks for that shul in that place.</li>
<li><b>Never calls the wrong person.</b> If two saved names fit what you said, like Avi Cohen and Ari Cohen, Dialdesk asks which one before it dials. Dashes in names don't matter.</li>
<li><b>One sentence is enough.</b> Press 8 and say "flights from Newark to Tel Aviv", and both cities are filled in. Say "911" and Dialdesk tells you right away to hang up and dial 9 1 1.</li>
<li><b>Hebrew is read in Hebrew.</b> Hebrew words in an email are read in a Hebrew voice, not spelled out in English.</li>
<li><b>Kosher food only.</b> Shopping shows checked Jewish kosher brands first, then products whose store listing says kosher. Always check the hechsher on the package.</li>
</ul>
<h2>Private by design</h2>
<ul>
<li><b>A PIN on every call.</b> Caller ID alone is never enough. The PIN is stored only as a scrypt hash, and 3 wrong tries end the call.</li>
<li><b>Only real calls get in.</b> Twilio checks its signature on every request, so nobody else can fake a call to your service.</li>
<li><b>Short sessions.</b> Each session is tied to one call. It ends after 10 minutes without a key press, or after 60 minutes in all.</li>
<li><b>Email you approve.</b> Dialdesk reads your Gmail, and it sends a reply, a forward or a new email only after you hear it read back and confirm it on the phone. It never deletes emails. Email content is treated as untrusted: it can't trigger actions, and the AI that summarizes it has no tools.</li>
<li><b>You approve every order.</b> Orders, letters and faxes only go out after Dialdesk reads you the details and you press 1. Orders are limited to $150 each and $300 a month, and the shopping assistant's AI stops at $20 a month. You can change these limits. Asking questions has no limit.</li>
<li><b>Small logs.</b> Logs keep event names and counts only: no PINs, phone numbers, email addresses or message text.</li>
<li><b>No surprise call costs.</b> Calls to Alaska cost about 10 cents a minute, and Dialdesk tells you before connecting. Numbers that cost international rates (the Caribbean, Guam, the Northern Mariana Islands, American Samoa) are never called.</li>
<li><b>No card numbers.</b> If a card number is said or typed, Dialdesk refuses it and saves nothing.</li>
</ul>
<h2>What it costs</h2>
<p>About $2 a month for the phone line: $1.15 a month for the Twilio number, plus less than 1 cent a minute for calls (about 2 cents a minute when Dialdesk connects you onward to someone). Weather, zmanim, minyan times, email and markets are free. Optional features, like asking questions, orders, letters and faxes, cost a little only when you use them. See the <a href="/#cost">full cost chart</a>.</p>
<h2>Setting it up</h2>
<p>Setup takes about 15 minutes. Claude does the technical part for you: it creates the service, connects your Gmail, and sets your PIN. Before it changes your Twilio number, it saves the number's old settings, so you can undo it at any time.</p>
<h2>Who it's for</h2>
<p>People who use a landline, a basic flip phone or a kosher phone. Older relatives who find smartphones hard to use. Anyone who'd rather keep a smartphone out of their day, but still needs email, directions and the weather.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    button: 'Start the free setup',
    link: 'How it works',
    ld: { '@context': 'https://schema.org', '@type': 'Article', headline: 'How Dialdesk works: a landline assistant built on Twilio and Claude', description: 'How one phone number, a PIN and a keypad give a landline email, maps, weather and shopping, and why the design keeps it private.', url: 'https://mydialdesk.com/how-it-works', image: 'https://mydialdesk.com/og-image.png', inLanguage: 'en', author: { '@type': 'Organization', name: 'Dialdesk', url: 'https://mydialdesk.com/' }, publisher: { '@type': 'Organization', name: 'Dialdesk', url: 'https://mydialdesk.com/' }, dateModified: '2026-12-21' },
  },
};

const ART_CSS = '.art{padding:0 0 48px}.art .lead{font-size:22px;line-height:32px}.sum{margin:24px 0 8px}.sum p{margin:0}.art .cta{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border-radius:999px;background:var(--p);color:var(--on-p);font-weight:600;font-size:16px;text-decoration:none}.related{padding:48px 0;background:var(--s1)}.related h3{margin-bottom:4px}.related p{margin:0;font-size:16px;line-height:24px;color:var(--on2)}.nf{display:grid;gap:24px;justify-items:start;padding:48px 0 64px}.nf svg.ill{width:200px;height:auto}';
// Each h2 gets an id and a small # link, so a section can be linked to.
const slug = (t) => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const anchors = (html) => html.replace(/<h2>([\s\S]*?)<\/h2>/g, (m, t) => `<h2 id="${slug(t)}">${t}<a class="anc" href="#${slug(t)}" aria-label="Link to this section">#</a></h2>`);

function shell({ head, main, others }) {
  const { CSS, sprite } = require('./theme');
  const { topBar, footer } = require('./chrome');
  const body = `${topBar()}
<main id="main">
${main}
</main>
${footer(others)}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
${head}<style>${CSS}${ART_CSS}</style>
</head>
<body>
${sprite(body)}
${body}
</body>
</html>
`;
}

function render(key) {
  const p = PAGES[key];
  const url = 'https://mydialdesk.com' + p.path;
  const others = Object.entries(PAGES).filter(([k]) => k !== key).map(([, o]) => o);
  const [h1, rest] = [p.body.slice(0, p.body.indexOf('</h1>') + 5), p.body.slice(p.body.indexOf('</h1>') + 5)];
  const lead = rest.slice(0, rest.indexOf('</p>') + 4);
  const after = rest.slice(rest.indexOf('</p>') + 4);
  const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#b3121c">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Dialdesk">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.desc)}">
<meta property="og:image" content="https://mydialdesk.com/og-image.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Dialdesk: your landline, made smart">
<meta name="twitter:card" content="summary_large_image">
${p.ld ? `<script type="application/ld+json">${JSON.stringify(p.ld).replace(/</g, '\\u003c')}</script>\n` : ''}`;
  const main = `<div class="wrap"><div class="read art">
<nav class="crumb" aria-label="Breadcrumb"><a href="/">Dialdesk</a> › <span aria-current="page">${p.link}</span></nav>
${h1}
<div class="card hi sum">${lead}</div>
<p><a class="btn" href="/">${esc(p.button)}</a></p>
${anchors(after)}
</div></div>
<section class="related" aria-labelledby="rel-h"><div class="wrap">
<h2 id="rel-h">Related pages</h2>
<div class="grid">${others.map((o) => `<a class="card out" href="${o.path}"><h3>${o.link}</h3><p>${esc(o.desc)}</p></a>`).join('')}</div>
</div></section>`;
  return shell({ head, main, others });
}

// The friendly page for an address that does not exist (the Worker sends it).
function notFound() {
  const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found | Dialdesk</title>
<meta name="theme-color" content="#b3121c">
`;
  const ill = `<svg class="ill" viewBox="0 0 200 140" aria-hidden="true"><rect x="40" y="10" width="120" height="120" rx="24" fill="var(--s3)"/><rect x="56" y="24" width="88" height="26" rx="6" fill="#cfe6c6"/><text x="100" y="43" text-anchor="middle" font-family="ui-monospace,monospace" font-size="16" font-weight="700" fill="#1c2b18">404</text>${[0, 1, 2].map((r) => [0, 1, 2].map((c) => `<rect x="${58 + c * 30}" y="${60 + r * 22}" width="24" height="16" rx="5" fill="var(--bg)"/>`).join('')).join('')}</svg>`;
  const main = `<div class="wrap"><div class="read nf">
${ill}
<h1>This page doesn&#39;t exist</h1>
<p>The address may be mistyped, or the page has moved.</p>
<div class="row"><a class="btn" href="/">Go to the homepage</a><a class="btn out" href="/how-it-works">How Dialdesk works</a><a class="btn ton" href="/#steps">Set up your own Dialdesk</a></div>
</div></div>`;
  return shell({ head, main, others: Object.values(PAGES) });
}

module.exports = { PAGES, render, notFound };
