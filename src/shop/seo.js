'use strict';
// Plain files for search engines and AI tools on the owner's domain:
// /robots.txt, /sitemap.xml and /llms.txt (the Cloudflare Worker passes
// them to /shop?p=robots, p=sitemap and p=llms). Facts only from the guide.

const ROBOTS = `User-agent: *
Allow: /
Disallow: /shop

Sitemap: https://mydialdesk.com/sitemap.xml
`;

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://mydialdesk.com/</loc></url>
  <url><loc>https://mydialdesk.com/gmail-on-a-kosher-phone</loc></url>
  <url><loc>https://mydialdesk.com/landline</loc></url>
  <url><loc>https://mydialdesk.com/how-it-works</loc></url>
  <url><loc>https://mydialdesk.com/llms.txt</loc></url>
</urlset>
`;

const LLMS = `# Dialdesk

> Your landline, made smart. Call one number from any phone, type your PIN, and press keys to hear your email, get directions, check the weather and more. No smartphone, no app, no browser. A free step-by-step guide shows how to set up your own; Claude does the technical part.

Dialdesk is a private phone assistant you set up for yourself. It runs on your own Twilio phone number. Every menu is short and spoken slowly. Star always goes back and 0 is help. Most things work with the keypad; a few, like asking a question, use your voice.

## Main menu keys

- 1 Email, packages and letters: a numbered list of new emails; open one for a short summary or the full text, reply by voice, or forward it. Write a new email by voice. Hebrew in an email is read in a Hebrew voice. Packages found in your shipping emails, with the tracking number, where the email says it was last, live status from the carrier (free Ship24 key), and a connection to the carrier's own line. Any tracking number can also be typed in. Letters by USPS mail or fax.
- 2 Getting around: directions by car, bus or walking with live traffic, a saved trip that gives your next step on every call, places nearby (say what you are looking for, or press 1 for a list), family activities and outings anywhere in the world with the nearest kosher food and shul for each, a local taxi or Uber (found on Google Maps and the web, or booked on the car service's own website, paying the driver), flights: the cheapest flights and deals, then be connected to the airline to book or email yourself the details, and trips, outings and vacations (things to do near home or somewhere else, like the Catskills, for Chol HaMoed or Bein Hazmanim, frum-tested spots first).
- 3 Shopping: a shopping list and the best price across stores (press 1 to order; brands most popular first with the sizes each sells; "Did you mean" for misspelled items; food is kosher only, checked Jewish kosher brands first, then products listed as kosher).
- 4 Calls and contacts: find any business phone number and be connected, reach a company without logging in: its no-login chat, its own human support line (checked on its website, with menu steps read first) or a support email from your own Gmail, and afterwards say whether you reached a person, and an address book for mailing addresses, emails and fax numbers. Calls to Alaska cost about 10 cents a minute and Dialdesk says so first; numbers in the Caribbean, Guam, the Northern Mariana Islands and American Samoa are never called (international rates).
- 5 Today: the date and Hebrew date, then the weather (home or any ZIP code), the stock market and dollar rates, any stock by name (say "Meta" or "Amazon"), and an optional invest-by-phone line to connect to.
- 6 Minyan and zmanim: say a shul's name (matched by how it sounds, so Lutzk, Lutsk or Lutz find the same shul; "school" is heard as "shul" here) and hear its minyan times, address, phone and nusach (if several cities have one, it asks which city), or say a city and pick a shul there; or the next Shacharis, Mincha or Maariv near home, a ZIP code or any place said out loud (airports, hospitals, anywhere in the world). It searches Google Maps and the web for every shul, Chabad house and minyan group, reads their websites for times and phone numbers, and says which website each time came from. Also the day's zmanim. If nothing is found, tips for finding a minyan are read one at a time. Nothing is made up.
- 7 Money: once a bank is linked (read-only, through Plaid, after the confirmation PIN), your totals: all cash, what you owe on all credit cards, and the net, then each account by its last 4 digits, recent charges and deposits, spending by category (groceries, hardware, clothing, tuition, charity and more), a budget for each category with what is left, moving money that is left in one category to another (only the plan's numbers), a plan made from what you really spend, subscriptions, and money in and out; and pay someone by connecting your call to Gelt or your bank's own phone line (Dialdesk never sends money itself).
- 8 Ask the assistant: a full AI assistant by voice. Ask any question, or say what you want done, like "Mincha near home", "Lutzk shul", "flights from Newark to Tel Aviv", "call ShopRite", "send an email", "where is my package" or "add milk to my list", and it goes straight there. Talk back and forth with no key to press; the conversation is erased when you go back, or within 10 minutes after you hang up. It gives information, not personal advice, and it does not discuss intimacy, private women's matters, psychology or feelings. A name that only sounds like someone saved asks "Did you mean ...?" before calling. "911" is told to hang up and dial 9 1 1.
- 9 Hang up. Star goes back one step.
- 0 Help: at the main menu, the keys in brief; 0 again, in detail. Right after the PIN you can just say what you want; if you pause, it asks once more.
- Right after the PIN you can simply say what you want; the main menu listens once per call.

## Your own private website

A simple website that only opens with your PIN lets you change your lists, address book, settings and connections. It is laid out like the phone menu: ${require('./sections').sectionNames()}.

## Cost

About $2 a month for most people. The phone number (about $1.15 a month) is the only fixed cost; calls cost 0.85 cents a minute, and a call Dialdesk connects onward costs about 2.25 cents a minute in all (Twilio's prices, checked December 2026). Weather, email and maps are free for normal personal use. Orders, letters and faxes have monthly limits. Dialdesk itself is free: we make no money from it, and you pay each company directly. Bank balances (Plaid): test banks are free. Real banks: Plaid's free Trial plan (for new Plaid accounts in the US and Canada) covers up to 10 bank connections with no limit on checks. Removing and re-linking a bank uses up one of the 10. Older Plaid accounts may be on Limited Production (200 live calls per product) instead. See Plaid's pricing (checked December 22, 2026).

## What you need

A home computer (for the setup, once), any phone (a landline or a basic cell phone), a payment card for Twilio (about $20 of credit lasts most people many months), a paid Claude plan (Pro, $20 a month, needed only for the setup), and a Gmail address if you want email on the phone.

## Safety

- An 8-digit PIN protects the line.
- Dialdesk reads your email. It sends a reply, a forward or a letter only when you choose it on the phone.
- Nothing is bought until you hear the exact total and press 1 (limits: $150 an order, $300 a month).
- Dialdesk never moves money. For banks, use Plaid (read-only). To pay someone, it connects your call to Gelt or your bank's own phone line, where you finish it yourself. To hear balances, you link your bank yourself on Plaid's own page (read-only). The optional login helper is meant for utilities, phone and store accounts, and is off until you set it up; it only reads amounts due and balances on websites you add, and never pays or moves money.
- Dialdesk never asks for bank passwords, PINs or one-time codes by phone.
- Keys and your PIN are typed in secure boxes, never in a chat, and never written to logs.
- Your number's old settings are saved, so one step puts everything back.

## Links

- Guide: https://mydialdesk.com/
- How it works: https://mydialdesk.com/how-it-works
- Gmail on a kosher phone: https://mydialdesk.com/gmail-on-a-kosher-phone
- Email on a landline: https://mydialdesk.com/landline
- Code: https://github.com/yosef8970/dialdesk
`;

module.exports = { ROBOTS, SITEMAP, LLMS };
