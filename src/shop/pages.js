'use strict';
// Short public pages that answer common searches, in the guide's look
// (the shared theme, top bar and footer). The Cloudflare Worker serves them at
// /gmail-on-a-kosher-phone, /landline and /how-it-works from /shop?p=gmail,
// p=landline and p=how.
// Facts only from the guide and the phone menus.

const { HOST } = require('./host');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const PAGES = {
  gmail: {
    path: '/gmail-on-a-kosher-phone',
    updated: '2026-12-23',
    title: 'How to get Gmail on a kosher phone | Dialjet',
    desc: 'Hear and reply to your Gmail from a kosher or basic phone with no internet on the phone. Call one number, type your PIN, press 1. About $2 a month.',
    body: `<h1>How to get Gmail on a kosher phone</h1>
<p class="lead">Many kosher and basic phones can't open email. Dialjet lets you hear your Gmail from any phone, without a browser or an app.</p>
<h2>How it works</h2>
<p>You call your own Dialjet number and type your PIN. Press 1 for email and packages. You hear your new emails as a short numbered list. Press a number to open one. You can hear a short summary or the whole email, reply by voice, or forward it.</p>
<h2>Is it safe?</h2>
<p>Dialjet reads your Gmail, and it sends an email (a reply, a forward or a new one) only after you hear it read back and confirm it on the phone. It never deletes your emails. Only someone with your 8-digit PIN gets past the first menu.</p>
<h2>What does it cost?</h2>
<p>About $2 a month for most people, paid straight to Twilio for your phone number and calls. Gmail is free. We don't make any money from Dialjet.</p>
<h2>How do I set it up?</h2>
<p>You need a home computer once, for about 15 minutes. The free guide on the home page walks you through it, and Claude does the technical part.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    button: 'Start the free setup',
    link: 'Gmail on a kosher phone',
  },
  landline: {
    path: '/landline',
    updated: '2026-12-23',
    title: 'Email, directions and weather on your landline | Dialjet',
    desc: 'No smartphone needed. Call one number from your home phone, type your PIN, and press keys to hear email, get directions and check the weather. About $2 a month.',
    body: `<h1>Email, directions and weather on your landline</h1>
<p class="lead">You don't need a smartphone to hear your email or get directions. With Dialjet, you call one number from your regular home phone, type your PIN, and press keys.</p>
<h2>What you can do</h2>
<ul>
<li><b>1</b> Email, packages and letters: hear new emails and reply by voice, hear where your deliveries are, and send a letter by mail or fax.</li>
<li><b>2</b> Getting around: directions by car, bus or walking with live traffic, places nearby and trips, a taxi or car service, and flights.</li>
<li><b>3</b> Shopping: the best price across stores, a new order, your list, your orders, and your stores.</li>
<li><b>4</b> Calls and contacts: call a business, find a business phone number, reach a company, and your address book.</li>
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
    updated: '2026-12-23',
    title: 'How Dialjet works: a landline assistant built on Twilio and Claude',
    desc: 'How one phone number, a PIN and a keypad give a landline email, maps, weather and shopping, and why the design keeps it private.',
    body: `<h1>How Dialjet works</h1>
<p class="lead">Dialjet turns any touch-tone phone into a smart assistant. There's no app to install and nothing to add to the phone. All the work happens on a phone number that you own.</p>
<h2>One number, your own account</h2>
<p>Dialjet runs on a Twilio phone number in your own Twilio account. When you call it, Twilio runs Dialjet's code (a small Twilio Functions service), and Dialjet answers with spoken menus. You press keys, or say a few words, and it reads back what you asked for. Because the number and the account are yours, the bills go straight to Twilio. Dialjet itself is free, and the code is <a href="https://github.com/yosef8970/dialdesk">public on GitHub</a>.</p>
<h2>What happens on a call</h2>
<ol>
<li>You call your Dialjet number from any phone: a landline, a flip phone or a kosher phone.</li>
<li>You type your PIN. After 3 wrong tries, the call ends.</li>
<li>The main menu opens. Press 1 for email, packages and letters, 2 for getting around (directions, a car, flights or trips), 3 for shopping, 4 for calls and contacts (find a number, reach a company, your address book), 5 for today's weather and markets, 6 for minyan and zmanim, and 7 for money (bank balances and paying someone). 0 is help. Star goes back one step, and star twice, quickly, goes to the main menu. Or skip the keys: just say what you want.</li>
<li>Dialjet speaks the answer: your newest emails, directions with live traffic, the weather, where a package is, or a short answer to a question you asked out loud.</li>
</ol>
<h2>Built for how people really talk</h2>
<ul>
<li><b>Each menu knows its own words.</b> In the minyan menu, "school" is heard as "shul" and "minion" as "minyan". Names are matched by how they sound, so Lutzk, Lutsk or Lutz all find the same shul.</li>
<li><b>It asks when it isn't sure.</b> Say the same thing twice and Dialjet asks which word you meant. A misspelled shopping item, or a name that only sounds like someone in your address book, gets "Did you mean ...?" before anything happens.</li>
<li><b>A real assistant, with rules.</b> Right after your PIN, ask anything, like a chat: it searches the web for current facts and answers in clear, professional words. It gives information, not personal advice: it will not choose your supper or your shul, but it gives kosher recipes and lists of ideas. It does not discuss intimacy, private women's matters, psychology or feelings. Anyone in danger is given 9 1 1 and the 988 crisis line.</li>
<li><b>Start by talking.</b> Just say what you want right after your PIN, or say the choice on any menu instead of pressing its key. Press 0 to hear the choices.</li>
<li><b>Smarter shul search.</b> A shul's name near home wins over a far-away city with the same name. If a town nearby has the same name as a shul, Dialjet asks which one you meant. "Bobov in Boro Park" looks for that shul in that place.</li>
<li><b>Never calls the wrong person.</b> If two saved names fit what you said, like Avi Cohen and Ari Cohen, Dialjet asks which one before it dials. Dashes in names don't matter.</li>
<li><b>One sentence is enough.</b> Say "flights from Newark to Tel Aviv" right after your PIN, and both cities are filled in. Say "911" and Dialjet tells you right away to hang up and dial 9 1 1.</li>
<li><b>Hebrew is read in Hebrew.</b> Hebrew words in an email are read in a Hebrew voice, not spelled out in English.</li>
<li><b>Kosher food only.</b> Shopping shows checked Jewish kosher brands first, then products whose store listing says kosher. Always check the hechsher on the package.</li>
</ul>
<h2>Private by design</h2>
<ul>
<li><b>A PIN on every call.</b> Caller ID alone is never enough. The PIN is stored only as a scrypt hash, and 3 wrong tries end the call.</li>
<li><b>Only real calls get in.</b> Twilio checks its signature on every request, so nobody else can fake a call to your service.</li>
<li><b>Short sessions.</b> Each session is tied to one call. It ends after 10 minutes without a key press, or after 60 minutes in all.</li>
<li><b>Email you approve.</b> Dialjet reads your Gmail, and it sends a reply, a forward or a new email only after you hear it read back and confirm it on the phone. It never deletes emails. Email content is treated as untrusted: it can't trigger actions, and the AI that summarizes it has no tools.</li>
<li><b>You approve every order.</b> Orders, letters and faxes only go out after Dialjet reads you the details and you press 1. Orders are limited to $150 each and $300 a month, and the shopping assistant's AI stops at $20 a month. You can change these limits. Asking questions has no limit.</li>
<li><b>Small logs.</b> Logs keep event names and counts only: no PINs, phone numbers, email addresses or message text.</li>
<li><b>No surprise call costs.</b> Calls to Alaska cost about 10 cents a minute, and Dialjet tells you before connecting. Numbers that cost international rates (the Caribbean, Guam, the Northern Mariana Islands, American Samoa) are never called.</li>
<li><b>No card numbers.</b> If a card number is said or typed, Dialjet refuses it and saves nothing.</li>
</ul>
<h2>What it costs</h2>
<p>About $2 a month for the phone line: $1.15 a month for the Twilio number, plus less than 1 cent a minute for calls (about 2 cents a minute when Dialjet connects you onward to someone). Weather, zmanim, minyan times, email and markets are free. Optional features, like asking questions, orders, letters and faxes, cost a little only when you use them. See the <a href="/#cost">full cost chart</a>.</p>
<h2>Setting it up</h2>
<p>Setup takes about 15 minutes. Claude does the technical part for you: it creates the service, connects your Gmail, and sets your PIN. Before it changes your Twilio number, it saves the number's old settings, so you can undo it at any time.</p>
<h2>Who it's for</h2>
<p>People who use a landline, a basic flip phone or a kosher phone. Older relatives who find smartphones hard to use. Anyone who'd rather keep a smartphone out of their day, but still needs email, directions and the weather.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    button: 'Start the free setup',
    link: 'How it works',
    ld: { '@context': 'https://schema.org', '@type': 'Article', headline: 'How Dialjet works: a landline assistant built on Twilio and Claude', description: 'How one phone number, a PIN and a keypad give a landline email, maps, weather and shopping, and why the design keeps it private.', url: HOST + '/how-it-works', image: HOST + '/og-image.png', inLanguage: 'en', author: { '@type': 'Organization', name: 'Dialjet', url: HOST + '/', logo: HOST + '/logo-512.png' }, publisher: { '@type': 'Organization', name: 'Dialjet', url: HOST + '/', logo: HOST + '/logo-512.png' }, dateModified: '2026-12-23' },
  },
  // Part G2: one plain page for each thing people search for. Each has its own
  // title, description and questions (FAQPage JSON-LD, the same words as the
  // page). Facts only from the guide and the phone menus.
  'email-landline': {
    path: '/email-on-a-landline',
    updated: '2026-12-23',
    title: 'Hear your email on a landline | Dialjet',
    desc: 'Hear your Gmail read to you on a regular home phone. Call your own number, type your PIN and press 1. Reply by voice. About $2 a month for the phone line.',
    body: `<h1>Hear your email on a landline</h1>
<p class="lead">Dialjet reads your Gmail to you on a regular home phone. You call your own number, type your PIN, and press 1 for email.</p>
<h2>What you hear</h2>
<p>Press 1, then 1 for new emails. You hear a short numbered list. Press a number to open one. In an email, press 1 for a short summary, 2 to hear it all, or 3 for the next one. Press 0 for more choices, like replying by voice or forwarding it. Hebrew words in an email are read in a Hebrew voice.</p>
<h2>Writing and answering</h2>
<p>Press 1, then 2 to write a new email. Say it, hear it written up, and choose who gets it. Nothing is sent until you hear it read back and confirm it on the phone. Dialjet never deletes your emails.</p>
<h2>What you need</h2>
<p>A Gmail address, any touch-tone phone, and a home computer once for the setup. Setup takes about 15 minutes, and Claude does the technical part. The phone line costs about $2 a month, paid straight to Twilio.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    faq: [
      ['Do I need internet at the phone?', 'No. You call from any touch-tone phone, including a landline. The setup is done once on a computer.'],
      ['Which email does it read?', 'Gmail. You connect your Gmail once during the setup.'],
      ['Can it send an email by itself?', 'No. It sends a reply, a forward or a new email only after you hear it read back and confirm it on the phone. It never deletes your emails.'],
      ['What does it cost?', 'About $2 a month for most people, paid straight to Twilio for your phone number and calls. Gmail is free, and Dialjet itself is free.'],
    ],
    button: 'Start the free setup',
    link: 'Hear email on a landline',
  },
  'email-flip': {
    path: '/email-on-a-flip-phone',
    updated: '2026-12-23',
    title: 'Email on a flip phone or kosher phone | Dialjet',
    desc: 'Hear and answer your Gmail on a flip phone or kosher phone, with no internet, browser or app on the phone. Just a phone call and your PIN.',
    body: `<h1>Email on a flip phone or kosher phone</h1>
<p class="lead">A flip phone or a kosher phone can't open email, but it can make a call. Dialjet reads your Gmail to you on that call, and you answer by voice.</p>
<h2>How it works</h2>
<p>You call your own Dialjet number and type your PIN. Press 1 for email, then 1 for new emails. You hear a short numbered list. Press a number to open one, then 1 for a short summary or 2 to hear it all.</p>
<h2>Nothing is added to the phone</h2>
<p>There's no app to install and no internet on the phone. Dialjet runs on a phone number in your own Twilio account, so the phone stays exactly as it is.</p>
<h2>Kept private</h2>
<p>Only someone with your 8-digit PIN gets past the first menu, and 3 wrong tries end the call. Logs keep event names and counts only, never the text of your emails.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    faq: [
      ['Does this put internet on my phone?', 'No. Nothing is installed on the phone. It is a regular phone call to your own number.'],
      ['Can someone else hear my email?', 'Only someone with your 8-digit PIN gets past the first menu, and 3 wrong tries end the call.'],
      ['Can I answer an email?', 'Yes. Reply by voice, and the email goes out only after you hear it read back and confirm it on the phone.'],
      ['What does it cost?', 'About $2 a month for most people, paid straight to Twilio for your phone number and calls. Dialjet itself is free.'],
    ],
    button: 'Start the free setup',
    link: 'Email on a flip phone',
  },
  'directions-weather': {
    path: '/directions-and-weather-by-phone',
    updated: '2026-12-23',
    title: 'Directions and weather by phone, without internet | Dialjet',
    desc: 'Hear directions by car, bus or walking with live traffic, and the weather for any ZIP code, by calling one number from any phone. No smartphone needed.',
    body: `<h1>Directions and weather by phone, without internet</h1>
<p class="lead">Call your own Dialjet number from any phone, type your PIN, and hear directions or the weather. There's nothing to install.</p>
<h2>Directions</h2>
<p>Press 2, then 1. Say the place or the address. You hear the way by car, bus or walking, with live traffic. Save a trip to hear your next step each time you call. Press 2, then 2 for places nearby, like kosher food, pharmacies or gas.</p>
<h2>Weather</h2>
<p>Press 5 for Today. You hear the date and the Hebrew date. Then press 1 for the weather at home, or 7 for any other ZIP code. The weather comes from the National Weather Service (Weather.gov).</p>
<h2>What it costs</h2>
<p>The weather is free. Directions use a Google Maps key that Claude sets up with you. Google gives about 1,000 free place and phone-number searches a month, and directions up to 10,000, but Google asks for a card. The phone line itself is about $2 a month, paid to Twilio.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    faq: [
      ['Does it work on a landline?', 'Yes. It works from any touch-tone phone: a landline, a flip phone or a kosher phone.'],
      ['Can I get bus or walking directions?', 'Yes. Directions are by car, bus or walking, with live traffic.'],
      ['Can I hear the weather for another town?', 'Yes. In the weather, press 7 and type that town\'s ZIP code.'],
      ['What does it cost?', 'The weather is free. Directions are free within Google\'s monthly allowance for your Maps key. The phone line is about $2 a month for most people.'],
    ],
    button: 'Start the free setup',
    link: 'Directions and weather by phone',
  },
  'zmanim-minyan': {
    path: '/zmanim-and-minyan-times-by-phone',
    updated: '2026-12-23',
    title: 'Zmanim and minyan times by phone | Dialjet',
    desc: 'Hear today\'s zmanim and the next Shacharis, Mincha or Maariv near home or anywhere, from any phone. Minyan times come from each shul\'s own website, with the source said.',
    body: `<h1>Zmanim and minyan times by phone</h1>
<p class="lead">Press 6 on your Dialjet line for minyan and zmanim. It works from a landline, a flip phone or a kosher phone.</p>
<h2>Minyan times</h2>
<p>Press 1 for the next minyan near home, 2 for Shacharis, 3 for Mincha or 4 for Maariv. Or say a shul's name, like Young Israel of Lawrence, to hear its address, phone number and the minyan times on its website. To search somewhere else, say a city, or press 7 and type a ZIP code.</p>
<p>Dialjet says which website each time came from, and it never makes a time up. Schedules change, so call the shul to confirm.</p>
<h2>Zmanim</h2>
<p>Press 5 in the minyan menu for today's zmanim: the time now and the next zmanim first, then 1 for all of them. Zmanim calculated with Hebcal (the open-source @hebcal/core library). They are calculated for the place, not taken from a shul's schedule.</p>
<h2>Where the shuls come from</h2>
<p>Google Maps, OpenStreetMap and the web, anywhere in the world. Each shul a caller finds is remembered, so the list keeps growing.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    faq: [
      ['Are the minyan times always right?', 'They are read from each shul\'s own website or public pages, and Dialjet says where each time came from. Schedules change, so call the shul to confirm.'],
      ['How are the zmanim worked out?', 'Zmanim calculated with Hebcal, the open-source @hebcal/core library, on your own Dialjet service. No paid zmanim service is used.'],
      ['Can I find a shul by its nickname?', 'Yes. Shuls known by a nickname, like Scheiner\'s in Monsey, are found by it. Names are matched by how they sound.'],
      ['What does it cost?', 'Zmanim are free. The minyan finder uses your Google Maps key, which is free within Google\'s monthly allowance. The phone line is about $2 a month for most people.'],
    ],
    button: 'Start the free setup',
    link: 'Zmanim and minyan times by phone',
  },
  parents: {
    path: '/landline-assistant-for-older-parents',
    updated: '2026-12-23',
    title: 'A smart assistant on your parent\'s landline | Dialjet',
    desc: 'Give an older parent email, directions, the weather, zmanim and a voice assistant on the home phone they already use. Short menus, spoken slowly. Set up once by family.',
    body: `<h1>A smart assistant on your parent's landline</h1>
<p class="lead">Your parent keeps the phone they know. They call one number, type a PIN, and press keys or just say what they want.</p>
<h2>Made to be easy</h2>
<ul>
<li>Every menu is short and spoken slowly. Most things work with the keypad alone.</li>
<li>Star goes back one step, and star twice, quickly, goes to the main menu. 0 explains the keys.</li>
<li>Right after the PIN, they can just say what they want, like "Mincha near home" or "call ShopRite", or ask any question and hear the answer by voice.</li>
</ul>
<h2>Safe by default</h2>
<ul>
<li>A PIN on every call. Caller ID alone is never enough.</li>
<li>An email goes out only after it is read back and confirmed on the phone.</li>
<li>Nothing is bought until the total is read out and confirmed, with limits of $150 an order and $300 a month.</li>
<li>Dialjet never moves money, and it refuses card numbers.</li>
</ul>
<h2>Setting it up for them</h2>
<p>A family member does the setup once on a computer, in about 15 minutes, and Claude does the technical part. From then on, your parent only needs the phone. The line costs about $2 a month, paid straight to Twilio.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    faq: [
      ['Does my parent need a smartphone?', 'No. They call from the phone they already have, including a landline. The setup is done once on a computer.'],
      ['Do they have to talk to it?', 'Mostly no. Most things work with the keypad. A few, like asking a question, use their voice.'],
      ['What if they press the wrong key?', 'Star goes back one step, and star twice, quickly, goes to the main menu. 0 explains the keys.'],
      ['Who pays, and how much?', 'About $2 a month for most people, paid straight to Twilio on the account of whoever sets it up. Dialjet itself is free and makes no money.'],
    ],
    button: 'Start the free setup',
    link: 'An assistant for older parents',
  },
  // Not "apps": that is the private App Center's page name (sections.js).
  'web-apps': {
    path: '/apps',
    updated: '2026-12-27',
    title: 'Well-known apps on your computer, no smartphone | Dialjet',
    desc: 'Maps, email, rides, parking, shopping and more: well-known apps that also open as a website on a computer. No smartphone and nothing to install.',
    body: `<h1>Well-known apps on your computer</h1>
<p class="lead">No smartphone? Many apps also work as a website. Pick one below and it opens on its own official website, with nothing to install.</p>
${require('./appcatalog').CATALOG.map(([name, list]) => `<h2>${esc(name)}</h2>
<div class="grid related">${list.map(([n, u, s]) => `<a class="card out" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><h3>${esc(n)}</h3><p>${esc(s)}</p></a>`).join('')}</div>`).join('\n')}
<h2>Your own apps, on your own website</h2>
<p>With your own Dialjet you get a private website that opens with your PIN. It has your own private phone on the page: email, contacts, calendar, directions, weather, zmanim, notes, shopping, your bank balances, reminders that ring your regular phone, a QR code reader, login codes and more. What you save stays only in your own Dialjet and never mixes with anyone else's.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    faq: [
      ['Do these need a smartphone?', 'No. Each one opens as a website on a computer. Some ask you to make an account or to confirm a code by phone or email.'],
      ['Can I deposit a check from my computer?', require('./appcatalog').CHECKS],
      ['Is every phone app here?', 'No. Some apps are made only for smartphones and have no website.'],
      ['Does Dialjet see my passwords?', 'No. You sign in on the company\'s own website, not on Dialjet.'],
    ],
    button: 'Start the free setup',
    link: 'Apps on your computer',
  },
  // The privacy page (W8). Every line comes from the code: src/shop/store.js
  // (Twilio Sync), src/connectors/vault.js (the master key), src/app.js
  // (logs), src/shop/visitor.js and src/demo.js (the try-it phone),
  // src/worker-code.js (the Worker) and the services src/ calls.
  privacy: {
    path: '/privacy',
    updated: '2026-12-23',
    title: 'Privacy | Dialjet',
    desc: 'Dialjet runs in your own accounts. Your email, lists and settings stay there, and nothing goes to the people who made Dialjet. Which outside services a request goes to, and when.',
    body: `<h1>Privacy</h1>
<p class="lead">Dialjet runs in your own accounts. Your email, lists and settings stay there, and nothing goes to the people who made Dialjet.</p>
<h2>Where your information is kept</h2>
<ul>
<li><b>Settings, lists and address book:</b> in Twilio Sync, in your own Twilio account.</li>
<li><b>Keys you connect and your bank link:</b> in the same place, locked (encrypted) with your own master key, a secret kept in your Twilio account. Without it they can't be opened.</li>
<li><b>Email:</b> read from your own Gmail, through your own Google sign-in or a small script in your own Google account. It is not copied to a server of ours.</li>
<li><b>Your PIN:</b> saved only as a scrambled code (a scrypt hash), never the PIN itself.</li>
<li><b>Logs:</b> event names and counts only. No PINs, phone numbers, email addresses or message text.</li>
</ul>
<h2>Nothing goes to us</h2>
<p>Dialjet has no server of its own. The people who made it can't see your calls, email, lists or bank information, and Dialjet sends them nothing. To tell you when a newer Dialjet is out, your website reads a public list of updates on GitHub; that sends nothing about you.</p>
<p>If you put Dialjet on your own web address, the Cloudflare Worker only passes pages along. It keeps short-lived copies of the public pages, and nothing private.</p>
<h2>Outside services, only when you turn them on</h2>
<p>When you use a feature, Dialjet sends what that one request needs to the company that does it, with your own account or key there:</p>
<ul>
<li><b>Twilio:</b> your phone number, your calls, and understanding what you say.</li>
<li><b>Google:</b> Gmail for email; Google Maps for directions, places, taxis, phone numbers and shuls.</li>
<li><b>Anthropic (Claude):</b> what you ask, and text to sum up, like an email, when the AI is on.</li>
<li><b>Plaid:</b> read-only bank balances and charges, after you link your bank on Plaid's own page.</li>
<li><b>Zinc:</b> shopping orders. <b>Ship24:</b> tracking numbers, for live package status.</li>
<li><b>SerpApi:</b> flight searches, and web searches like a shul's minyan times or a company's phone number.</li>
<li><b>PostGrid:</b> letters by mail. <b>Telnyx:</b> faxes.</li>
<li><b>GitHub:</b> website chat and the login helper run in your own GitHub account.</li>
<li><b>Free services with no account:</b> Weather.gov for the weather, Yahoo Finance and European Central Bank rates (through Frankfurter) for the markets, OpenStreetMap for shuls, and UPCitemdb for barcodes.</li>
</ul>
<p>Each company's own privacy policy covers what it does with a request. Zmanim are worked out on your own Dialjet with Hebcal, without asking any service.</p>
<h2>This website</h2>
<p>These pages have no ads and no tracking, and set no cookies of their own. Your browser remembers which setup step you are on, only in that browser. The "Try a call" demo uses made-up data, places no calls and sends nothing. Your internet address is turned into a scrambled code to limit demo calls for each visitor, and the address itself is not kept.</p>
<h2>Questions</h2>
<p>Email <a href="mailto:hello@godialjet.com">hello@godialjet.com</a>.</p>
<p><a class="cta" href="/">See the free guide</a></p>`,
    button: 'See the free guide',
    link: 'Privacy',
    // Not a "Related pages" card on the other pages; it is in every footer.
    noRelated: true,
  },
};

const ART_CSS = '.art{padding:0 0 48px}.art .lead{font-size:22px;line-height:32px}.sum{margin:24px 0 8px}.sum p{margin:0}.art .cta{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border-radius:999px;background:var(--p);color:var(--on-p);font-weight:600;font-size:16px;text-decoration:none}.related{padding:48px 0;background:var(--s1)}.related h3{margin-bottom:4px}.art .grid.related{padding:0;background:none}.related p{margin:0;font-size:16px;line-height:24px;color:var(--on2)}.nf{display:grid;gap:24px;justify-items:start;padding:48px 0 64px}.nf svg.ill{width:200px;height:auto}';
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
  const url = HOST + p.path;
  // The page's questions, as visible text and as FAQPage JSON-LD, word for word.
  const faqLd = p.faq ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) } : null;
  const faqHtml = p.faq ? `<h2>Questions</h2>\n<div class="acc">${p.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>\n` : '';
  const lds = [p.ld, faqLd].filter(Boolean);
  const others = Object.entries(PAGES).filter(([k]) => k !== key).map(([, o]) => o);
  const [h1, rest] = [p.body.slice(0, p.body.indexOf('</h1>') + 5), p.body.slice(p.body.indexOf('</h1>') + 5)];
  const lead = rest.slice(0, rest.indexOf('</p>') + 4);
  const after = rest.slice(rest.indexOf('</p>') + 4);
  const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#b3121c">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Dialjet">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.desc)}">
<meta property="og:image" content="${HOST}/og-image.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Dialjet: your landline, made smart">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${HOST}/og-image.png">
<meta name="twitter:image:alt" content="Dialjet: your landline, made smart">
${lds.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>\n`).join('')}`;
  const main = `<div class="wrap"><div class="read art">
<nav class="crumb" aria-label="Breadcrumb"><a href="/">Dialjet</a> › <span aria-current="page">${p.link}</span></nav>
${h1}
<div class="card hi sum">${lead}</div>
<p><a class="btn" href="/">${esc(p.button)}</a></p>
${anchors(after.replace(/<p><a class="cta"/, () => faqHtml + '<p><a class="cta"'))}
</div></div>
<section class="related" aria-labelledby="rel-h"><div class="wrap">
<h2 id="rel-h">Related pages</h2>
<div class="grid">${others.filter((o) => !o.noRelated).map((o) => `<a class="card out" href="${o.path}"><h3>${o.link}</h3><p>${esc(o.desc)}</p></a>`).join('')}</div>
</div></section>`;
  return shell({ head, main, others });
}

// The friendly page for an address that does not exist (the Worker sends it).
function notFound() {
  const head = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found | Dialjet</title>
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta name="theme-color" content="#b3121c">
`;
  const ill = `<svg class="ill" viewBox="0 0 200 140" aria-hidden="true"><rect x="40" y="10" width="120" height="120" rx="24" fill="var(--s3)"/><rect x="56" y="24" width="88" height="26" rx="6" fill="#cfe6c6"/><text x="100" y="43" text-anchor="middle" font-family="ui-monospace,monospace" font-size="16" font-weight="700" fill="#1c2b18">404</text>${[0, 1, 2].map((r) => [0, 1, 2].map((c) => `<rect x="${58 + c * 30}" y="${60 + r * 22}" width="24" height="16" rx="5" fill="var(--bg)"/>`).join('')).join('')}</svg>`;
  const main = `<div class="wrap"><div class="read nf">
${ill}
<h1>This page doesn&#39;t exist</h1>
<p>The address may be mistyped, or the page has moved.</p>
<div class="row"><a class="btn" href="/">Go to the homepage</a><a class="btn out" href="/how-it-works">How Dialjet works</a><a class="btn ton" href="/#steps">Set up your own Dialjet</a></div>
</div></div>`;
  return shell({ head, main, others: Object.values(PAGES) });
}

// Every public page's address and its name, for the Worker (src/worker-code.js).
const PUBLIC_PAGES = Object.fromEntries(Object.entries(PAGES).map(([k, v]) => [v.path, k]));
module.exports = { PAGES, PUBLIC_PAGES, render, notFound };
