# Dialdesk

**Website and step-by-step setup guide: https://mydialdesk.com**

Email, maps, weather, shopping and more from any touch-tone phone (landline, kosher phone or basic phone). No smartphone or app needed.

A private landline assistant. Call your Twilio number from any touch-tone phone, enter your PIN, and use the keypad.

## Keypad guide

Every menu: **0** = help, **\*** = back, **#** = finish typing a number.

**When you call:** type your PIN, then **#**. You get 3 tries per call. Nothing is said about you before the PIN is accepted.

**Main menu**

| Key | What it does |
|---|---|
| 1 | Email |
| 2 | Directions (off until approved) |
| 3 | Shopping: 1 best price (then 1 to order), 2 your list, 3 talk to the assistant, 4 orders, 5 stores near you |
| 4 | Send money and Zelle: 1 someone you saved on the website (type the amount, hear it back, press 1 to be connected to Gelt or your bank with the details said again), 2 Gelt, 3 call your bank. Dialdesk never sends money itself and never hears a bank password, PIN or code. |
| 5 | More services: 1 call a car (your car services, Uber, or 9 for well rated local taxis near home); 2 write and send a letter: say it, hear it, then mail it (USPS), email it or fax it, each only after pressing 1 |
| 6 | Weather (free, National Weather Service) |
| 7 | Packages (from your order and shipping emails) |
| 9 | Hang up |

**Email: choose a section** (each one says how many messages it has)

| 1 Unread | 2 Urgent or starred | 3 Personal | 4 Bills | 5 Orders and deliveries | 6 Promotions | 7 All mail | 8 Search by sender |
|---|---|---|---|---|---|---|---|

**For each message** you hear the number, sender, date, subject and attachments, then:

| 1 Short summary | 2 Full text | 3 Next message | 4 Previous | 5 Repeat | \* Back |
|---|---|---|---|---|---|

**While a message is being read** (it plays in short parts and moves on by itself):

| 1 Pause | 4 Back a part | 5 Repeat the part | 6 Skip ahead | 7 Slower | 9 Faster | 3 Next message | \* Stop |
|---|---|---|---|---|---|---|---|

Messages stay unread: Dialdesk only has read-only Gmail access.

**Maps** (main menu **2**): **1** directions, **2** find nearby, **3** look up a business by phone number. Choose a place by typing a **5-digit ZIP code** or a business's **10-digit phone number**, then **#**. Saved places are **1 to 7**, then **#**. **8** then **#** lets you say a place instead, at about 2 cents each time and only when pressed. Find nearby: **1** gas, **2** pharmacy, **3** grocery, **4** restaurant, **5** urgent care, **6** bank, **7** coffee, **9** hospital, **8** say it. A place's card reads its distance, whether it's open, today's hours and rating. Then **1** phone number, **2** hours, **3** directions there, **6** next, **4** previous, **5** repeat. Directions: **1** driving (with live traffic), **2** walking, **3** bus or train, **4** bike. You hear a one-line summary: time, distance, main road, traffic and arrival time. Then **1** turn by turn, **2** another way to travel, **3** return trip, **5** repeat. Steps: **6** next, **4** previous, **5** repeat, **\*** back to the summary. These are planned directions; a landline can't track where you are.

**Weather** (main menu **6**): type any **5-digit ZIP code** (or **1** then **#** for your saved home). **1** more days, **4** earlier, **5** repeat, **7** another ZIP.

**Weather:** you hear two forecasts at a time (today, tonight, ...). **1** more days, **4** earlier, **5** repeat, **\*** back.

**Packages:** each package once (newest update), not-delivered first: who sent it, status, expected or delivered date, carrier and the last 4 characters of the tracking number. **3** next, **4** previous, **5** repeat, **1** hear the email, **\*** back.

## Security

- Every request must carry a valid Twilio signature (a protected Twilio Function, or `server.js`).
- A PIN is required. Caller ID alone is never enough. The PIN is stored only as a scrypt hash. 3 wrong tries end the call.
- Sessions are signed and tied to one call. They expire after 10 minutes idle and 60 minutes total.
- Email content is untrusted. It is escaped before speaking, it can't trigger actions, and the AI summary has no tools.
- Logs hold event names and counts only: no PINs, phone numbers, addresses or message text.

## Setup (needs Yosef)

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
