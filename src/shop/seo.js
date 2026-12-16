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
  <url><loc>https://mydialdesk.com/llms.txt</loc></url>
</urlset>
`;

const LLMS = `# Dialdesk

> Your landline, made smart. Call one number from any phone, type your PIN, and press keys to hear your email, get directions, check the weather and more. No smartphone, no app, no browser. A free step-by-step guide shows how to set up your own; Claude does the technical part.

Dialdesk is a private phone assistant you set up for yourself. It runs on your own Twilio phone number. Every menu is short and spoken slowly. Star always goes back, 5 repeats, and you never need to talk.

## Main menu keys

- 1 Email: hear how many new emails you have and a numbered list; open one for a short summary, the full text, reply by voice, or hear an attachment. Your own folders are one key away.
- 2 Maps and directions: by car, walking, bus or bike, with live traffic. Choose when you leave, save a trip to hear your next step on every call, and get a phone call if traffic changes (optional). Places nearby and business hours by phone number. For food and clothing, kosher and Jewish stores come first.
- 3 Shopping: a shopping list on the website or by phone; compare Walmart, Amazon, Target, Costco and 10 more; hear the best total with shipping, tax and fees, then press 1 to order.
- 4 Send money and Zelle: payments you pick by phone go on your Zelle list, and you send each one yourself at your bank. Or connect to Gelt or your bank's own phone line. Dialdesk never sends money itself and never hears a bank password.
- 5 Taxi and letters: call a car (well rated local taxis, your own car services, or Uber by phone); say a letter and send it by USPS mail, email or fax, always pressing 1 to confirm; an address book by phone.
- 6 Weather: any 5-digit ZIP code, or 1 for home.
- 7 Track your packages: a numbered list of deliveries found in your shipping emails.
- 8 Ask anything: ask out loud and hear a short answer (about 1 cent each, up to 100 a month), or find a business phone number and be connected.
- 9 Hang up. 0 Help.

## Your own private website

Everything you can do by phone you can also see and change on a simple website that only opens with your PIN: Home, Shopping list, Best price, Orders, Email folders, More services, Send money, Settings and Connect.

## Cost

About $2 a month for most people. The phone number (about $1.15 a month) is the only fixed cost; calls cost about one cent a minute. Weather, email and maps are free for normal personal use. You can set a monthly spending cap.

## What you need

A home computer (for the setup, once), any phone (a landline or a basic cell phone), a payment card for Twilio (about $20 of credit lasts most people many months), a Claude plan, and a Gmail address if you want email on the phone.

## Safety

- An 8-digit PIN protects the line.
- Email is read-only.
- Nothing is bought until you hear the exact total and press 1 (limits: $150 an order, $300 a month).
- Dialdesk never moves money, never signs in to a bank, and never asks for bank passwords, PINs or one-time codes.
- Keys and your PIN are typed in secure boxes, never in a chat, and never written to logs.
- Your number's old settings are saved, so one step puts everything back.

## Links

- Guide: https://mydialdesk.com/
- Code: https://github.com/yosef8970/dialdesk
`;

module.exports = { ROBOTS, SITEMAP, LLMS };
