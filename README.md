# Dialdesk

A private landline assistant. Call your Twilio number from any touch-tone phone, enter your PIN, and use the keypad.

## Keypad guide

Every menu: **0** = help, **\*** = back. Type your PIN when you call (3 tries).

**Main menu**

| Key | What it does |
|---|---|
| 1 | **Email and packages**: 1 new emails, 2 continue, 3 folders, 4 emails from someone, 5 your packages. In an email: 1 summary, 2 full text, 6 reply by voice, 7 attachment, 8 forward |
| 2 | **Getting around**: 1 directions and places nearby ("What are you looking for?": say it, or 1 for the list: kosher food, groceries, shuls, family activities and outings, parks, urgent care, gas, hotels) (save a trip), 2 call a car (your car services, Uber, or 9 for local taxis from Google Maps and the web), 3 flights (nonstop or all, cheapest first; connect to the airline or an agent to book) |
| 3 | **Shopping, money and letters**: 1 shopping, 2 send money (only connects you to Gelt or your bank; Dialdesk never sends money), 3 letters by mail, email or fax, 4 an agent like Shopasgo |
| 4 | **Ask, call or chat**: 1 ask a question out loud, 2 find a phone number and call it (or type any number), 3 reach a company without logging in (say its name: its no-login chat, its own human support line with menu steps read first, or a support email from your Gmail; companies on the checked list in `src/support-data.js` come with their own website's numbers, others are searched on the web; after a call, 1 or 2 says if you reached a person, 3 types a better number, shown as a tip on your website), 4 address book, 5 speed dial |
| 5 | **Today**: the date and Hebrew date, then 1 weather, 2 stock market and dollar rates (then 1: say any company to hear its stock; 2: connect to your invest-by-phone line, set in Settings) |
| 6 | **Minyan and zmanim**: say a shul's name (one match: its times, address, phone and nusach at once; several cities: it asks which city, 1 lists them) or a city (it asks which shul, 1 lists them; 2 for the next Shacharis, Mincha or Maariv). On a shul: 1 zmanim, 2 address and phone slowly, 3 directions, 4 call |
| 8 | **Just say what you want**: "Mincha near home", "call Mom", "where is my package", "where is Meta holding", "the weather", or any question |
| 9 | Hang up |

**Packages** (1, then 5): found in your shipping emails, with the tracking number (also from the carrier's tracking link) and where the email says it was last. On a package: **2** where it is right now (from the carrier, with a free Ship24 key), **6** call the carrier's own line (the tracking number is read to you first), **7** the full tracking number, **1** the email. In the list, **7** checks any tracking number you type.

**Flights**: long searches run in the background, so you hear "Still searching" instead of a time-out.

## Security

- Every request must carry a valid Twilio signature (a protected Twilio Function, or `server.js`).
- A PIN is required. Caller ID alone is never enough. The PIN is stored only as a scrypt hash. 3 wrong tries end the call.
- Sessions are signed and tied to one call. They expire after 10 minutes idle and 60 minutes total.
- Email content is untrusted. It is escaped before speaking, it can't trigger actions, and the AI summary has no tools.
- Logs hold event names and counts only: no PINs, phone numbers, addresses or message text.

## Setup

Read [LESSONS.md](LESSONS.md) first: every problem we hit while building the first line, and how it was fixed.


1. `node scripts/hash-pin.js` gives `DIALDESK_PIN_HASH`.
2. Gmail read-only: create an OAuth client with scope `https://www.googleapis.com/auth/gmail.readonly` and get a refresh token. This gives `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN`.
3. `node scripts/build-twilio.js`, then deploy `functions/voice.protected.js` as `/voice` (Protected) and `assets/dialdesk.private.js` as a Private asset to a Twilio Functions service.
4. Set these environment variables: `DIALDESK_BASE_URL` (the service's https URL), `DIALDESK_SESSION_SECRET` (64 random hex characters), `DIALDESK_PIN_HASH`, the Gmail variables, and optionally `ANTHROPIC_API_KEY`, `DIALDESK_FAVORITE_SENDERS`, `DIALDESK_SAVED_PLACES`, `DIALDESK_BANK_NAME`, and for weather `DIALDESK_WEATHER_LAT`, `DIALDESK_WEATHER_LON` and `DIALDESK_WEATHER_PLACE` (free, no key).
5. Only after checking the number's current inbound setting: set the number's "A call comes in" webhook to `POST <service>/voice`, and keep the old setting written down as the rollback.

Optional, paid, off until approved: `DIALDESK_SPEECH=on` (Twilio speech recognition) and `GOOGLE_MAPS_KEY` (Google Maps Platform).

## Tests

`npm test` runs simulated calls against a fake Twilio and a fake mailbox. No network, accounts or phone calls are used.

## Shopping

The list lives in Twilio Sync and is edited by phone or on the website at `/shop` (sign in with the Dialdesk PIN).
Prices come from Zinc (`/search`, 1 cent a search) across the chosen stores; the best plan counts estimated
shipping, sales tax and Zinc's $1 fee per store order. Orders go through Zinc only after the caller hears the
total and presses 1 (or clicks Place order on the website). Limits: $150 an order, $300 a month
(`DIALDESK_ORDER_LIMIT`, `DIALDESK_MONTH_LIMIT`, in dollars). A `zn_test_` key is practice mode.
The talking assistant (Claude) can read and change the list and get prices, but has no tool that places an
order; anything not about shopping gets "I can only help with shopping." AI spend stops at $20 a month.
