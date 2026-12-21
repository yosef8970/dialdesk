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

- 1 Email and packages: a numbered list of new emails; open one for a short summary or the full text, reply by voice, or forward it. Hebrew in an email is read in a Hebrew voice. Packages found in your shipping emails, with the tracking number, where the email says it was last, live status from the carrier (free Ship24 key), and a connection to the carrier's own line. Any tracking number can also be typed in.
- 2 Getting around: directions by car, bus or walking with live traffic, a saved trip that gives your next step on every call, places nearby (say what you are looking for, or press 1 for a list), family activities and outings anywhere in the world with the nearest kosher food and shul for each, a local taxi or Uber (found on Google Maps and the web, or booked on the car service's own website, paying the driver), flights: the cheapest flights and deals, then be connected to the airline to book or email yourself the details, and trips, outings and vacations (things to do near home or somewhere else, like the Catskills, for Chol HaMoed or Bein Hazmanim, frum-tested spots first).
- 3 Shopping: a shopping list and the best price across stores (press 1 to order; brands most popular first with the sizes each sells; "Did you mean" for misspelled items; food is kosher only, checked Jewish kosher brands first, then products listed as kosher).
- 4 Ask and call: ask a question out loud (talk back and forth like a chat, with no key to press: just ask the next question. Up to 7 questions make one conversation, then a new one starts; the conversation is erased when you go back, or within 10 minutes after you hang up), find any business phone number and be connected, reach a company without logging in: its no-login chat, its own human support line (checked on its website, with menu steps read first) or a support email from your own Gmail, and afterwards say whether you reached a person, an address book, and speed dial. Calls to Alaska cost about 10 cents a minute and Dialdesk says so first; numbers in the Caribbean, Guam, the Northern Mariana Islands and American Samoa are never called (international rates).
- 5 Today: the date and Hebrew date, then the weather (home or any ZIP code), the stock market and dollar rates, any stock by name (say "Meta" or "Amazon"), and an optional invest-by-phone line to connect to.
- 6 Minyan and zmanim: say a shul's name (matched by how it sounds, so Lutzk, Lutsk or Lutz find the same shul; "school" is heard as "shul" here) and hear its minyan times, address, phone and nusach (if several cities have one, it asks which city), or say a city and pick a shul there; or the next Shacharis, Mincha or Maariv near home, a ZIP code or any place said out loud (airports, hospitals, anywhere in the world). It searches Google Maps and the web for every shul, Chabad house and minyan group, reads their websites for times and phone numbers, and says which website each time came from. Also the day's zmanim. If nothing is found, tips for finding a minyan are read one at a time. Nothing is made up.
- 7 Letters and money: letters by USPS mail, email or fax; pay someone by connecting your call to Gelt or your bank's own phone line (Dialdesk never sends money itself); and, once a bank is linked (read-only, through Plaid, after the confirmation PIN), your totals: all cash, what you owe on all credit cards, and the net, then each account by its last 4 digits or the recent charges.
- 0 Help: at the main menu, the keys in brief; 0 again, in detail. Right after the PIN you can just say what you want; if you pause, it asks once more.
- 8 Just say what you want: one sentence, like "Mincha near home", "Lutzk shul", "flights from Newark to Tel Aviv", "call Mom", "where is my package", "pizza near me", "add milk to my list" or "my orders", goes straight there. A name that only sounds like someone saved, or two saved names that both fit, asks "Did you mean ...?" before calling. "911" is told to hang up and dial 9 1 1. Said the same way twice, Dialdesk asks which word was meant.
- 9 Hang up. 0 Help (at the main menu, 0 reads all the choices). Star goes back.
- Right after the PIN you can simply say what you want; the main menu listens once per call.

## Your own private website

A simple website that only opens with your PIN lets you change your lists, address book, settings and connections: Home, Shopping list, Best price, Orders, Email folders, More services, Send money, Settings and Connect.

## Cost

About $2 a month for most people. The phone number (about $1.15 a month) is the only fixed cost; calls cost 0.85 cents a minute, and a call Dialdesk connects onward costs about 2.25 cents a minute in all (Twilio's prices, checked December 2026). Weather, email and maps are free for normal personal use. Orders, letters and faxes have monthly limits. Dialdesk itself is free: we make no money from it, and you pay each company directly.

## What you need

A home computer (for the setup, once), any phone (a landline or a basic cell phone), a payment card for Twilio (about $20 of credit lasts most people many months), a paid Claude plan (Pro, $20 a month, needed only for the setup), and a Gmail address if you want email on the phone.

## Safety

- An 8-digit PIN protects the line.
- Dialdesk reads your email. It sends a reply, a forward or a letter only when you choose it on the phone.
- Nothing is bought until you hear the exact total and press 1 (limits: $150 an order, $300 a month).
- Dialdesk never moves money, never signs in to a bank, and never asks for bank passwords, PINs or one-time codes.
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
