# [Dialjet](https://godialjet.com) · https://godialjet.com

Dialjet

**Email, maps, weather and shopping from any phone's keypad.**

Dialjet turns a landline, a basic flip phone or a kosher phone into a smart assistant. Call one number, type your PIN, and press keys or just say what you want: hear your email, get directions with live traffic, check the weather, track packages, shop, find a minyan, or ask a question out loud. No smartphone, app or browser needed.

**Website and setup guide:** https://godialjet.com

### Who it's for

- People who use a landline, a basic flip phone or a kosher phone
- Older relatives who find smartphones hard to use
- Anyone who'd rather keep a smartphone out of their day

**What it costs:** About $2 a month for most people, paid straight to Twilio on your own account. Dialjet itself is free: no fees, no ads, no commissions. Full cost chart: https://godialjet.com/#cost

**Private by design:** A PIN on every call. Dialjet sends a reply, a forward, an order or a letter only after you hear it and press 1, and it never moves money. Details are under "Security" below.

**Get started:** Setup takes about 15 minutes, and Claude does the technical part for you: https://godialjet.com/#steps

**Also see:** [How it works](https://godialjet.com/how-it-works) · [Gmail on a kosher phone](https://godialjet.com/gmail-on-a-kosher-phone) · [Email on a landline](https://godialjet.com/landline)

## Keypad guide

Every menu: **0** = help, **\*** = back. Type your PIN when you call (3 tries). Right after the PIN you can just say what you want ("Mincha near home", "call ShopRite"), or press **0** for the full list of keys.

**Main menu** (the full tree, with the exact words each menu says, is in `MENUS.md`)

| Key | What it does |
|---|---|
| 1 | **Email, packages and letters**: 1 new emails, 2 write an email (say it, hear it back, add an attachment, choose who gets it), 3 your packages, 4 emails from someone, 5 folders, 6 letters by mail or fax, 7 continue where you left off (only when there is one), 8 account alerts (only when turned on). In an email: 1 hear it all, 2 next, 3 reply by voice, 0 more choices (4 previous, 5 repeat, 6 summary, 7 forward, 8 the attachment). In a list, press a number anytime. Codes, phone, order and tracking numbers are read digit by digit; amounts and years as numbers |
| 2 | **Getting around**: 1 directions (say the place or address; 1 your saved trip, 2 start from somewhere other than home), 2 places nearby ("What are you looking for?": say it, or 1 for the list: kosher food, groceries, shuls, urgent care, gas, hotels; 2 trips, outings and things to do, near home or a place like the Catskills), 3 call a car or taxi (1 taxis and car services near you from Google Maps and the web, Jewish car services first, 2 your saved car services, 3 Uber, 4 add one), 4 flights (nonstop or all, cheapest first; connect to the airline or an agent to book) |
| 3 | **Shopping**: say what you need to hear its best price (the same item at each store, per box when pack sizes differ), 1 to add it, 2 to order it now. Or 1 place a new order (1 say the item, 2 type a barcode, 3 order from your list), 2 my list (1 hear it, 2 add, 3 remove, 4 order everything), 3 my orders (1 where an order is, 2 cancel: Dialjet cannot cancel by itself, so it offers to call the store's customer service), 4 stores and settings (1 stores near you, 2 which stores it compares) |
| 4 | **Calls and contacts**: 1 call someone (say a name or type any number), 2 find a business phone number, 3 reach a company without logging in (say its name: its no-login chat, its own human support line with menu steps read first, or a support email from your Gmail; companies on the checked list in `src/support-data.js` come with their own website's numbers, others are searched on the web; after a call, 1 or 2 says if you reached a person, 3 types a better number, shown as a tip on your website), 4 address book |
| 5 | **Today**: the date and Hebrew date (after sunset, also tonight's Hebrew date), then 1 the weather at home right away (7 for another ZIP code), 2 stock market and dollar rates (then 1: say any company to hear its stock; 2: connect to your invest-by-phone line, set in Settings) |
| 6 | **Minyan and zmanim**: the same keys near home and in any city: 1 the next minyan, 2 Shacharis, 3 Mincha, 4 Maariv, 5 today's zmanim, 6 a list of every shul (Google Maps, OpenStreetMap, the web and shuls other callers found), 7 another city or ZIP code, 9 type a shul's name on the keypad (one press per letter). Zmanim say the time now and the next zmanim first; 1 reads all of today's. The menu says the most used keys; 0 says all of them (6 and 7 too). Misheard words like "mint cha", "maarev", "shkiya", "shabbis" or "Lutsk school" are understood anywhere you speak, even when the AI is down. Or just say a shul's name, even a nickname (Scheiner's, Lutzk). With no match it asks "a shul or a city?", looks deeper in that city, then lets you type it. On a shul: 1 zmanim, 2 address and phone slowly, 3 directions, 4 call |
| 7 | **Money** (once a bank is linked, read-only, through Plaid; asks the confirmation PIN): 1 balances (every account, one bank from a numbered list, or by type), 2 spending and recent activity (this month by category, recent charges and deposits, one store, a question in your own words), 3 bills and budget (bills coming up, the budget by category, credit cards with what you owe and when it is due, accounts on websites through the login helper), 4 pay someone (connects you to Gelt or your bank's own phone line; Dialjet never moves money itself). Banks, Gelt, carriers and company support lines are on; the owner can turn them off with `DIALDESK_LIVE_AGENTS=off`. Concierge and errand agents like Shopasgo are off unless `DIALDESK_CONCIERGE=on` (then 5 is an agent) |
| | **Just talk**: right after your PIN, ask any question ("what is the Trump Account", "a kosher recipe for chicken soup") or say what you want done ("Mincha near home", "call ShopRite", "send an email", "where is my package") and it goes straight there. Talk back and forth with no key to press; the conversation is erased when you go back, or within 10 minutes after you hang up. It gives information, not personal advice (it will not choose a shul or supper for you), and it does not discuss intimacy, private women's matters, psychology or feelings |
| 0 | Help: 0 says the keys in brief, 0 again in detail, and 0 a third time says where to find each thing (a taxi: 2, then 3); the first key goes there |
| * | Back one step: to the screen you were on just before; star twice, quickly, goes to the main menu (on a "press 1 to confirm" screen or a prompt, star cancels). You can also say "go back", "main menu" or "hang up" where Dialjet listens. Asked something in the wrong menu (like "what's the weather" in Shopping)? It takes you to the right one, and star comes back |

**Account alerts** (1, then 8, or say "did I get a Zelle"): one-time setup on your Dialjet website (Email and packages, Account alerts), where you check which kinds you want: Zelle, bank and card, bills and autopay, orders and shipping, travel. Dialjet reads only the alert emails your banks and companies already send you, through the same Gmail connection, and keeps one short sentence per alert (for 30 days), never the email. Security codes, passwords and full account numbers are never read or saved; an account is said only by its last 4 digits. Zelle and bank alerts ask your confirmation PIN first. No bank login, no bank password, and Dialjet can never move money.

**The private website** is laid out like the phone: a side menu with one section for each main-menu key (1 Email and packages, 2 Getting around, 3 Shopping, 4 Calls and contacts, 5 Today, 6 Minyan and zmanim, 7 Money, 8 Assistant), each with at most 4 tabs, then My phone, Your account (Turn features on or off, Security, Connections) and the Guide. **My phone** is a private phone on the page itself, with Dialjet's own apps, each with its own look: email (folders, search, drafts, reply, forward, saving files; nothing is sent until you check it and click Send), contacts (groups, favorites, bringing them in from another phone), a calendar with Hebrew dates (month, week and list, plans that repeat), maps (directions and places nearby), weather (by the hour, the week and warnings), zmanim for any day and place, notes, a to-do list, a calculator and a clock (world clock, alarms, timer, stopwatch). Shopping (with its own cart, stores, address and orders), Bank (balances, activity, spending and bills; it can only look) and Voicemail are apps of their own there too, not links to other pages. So are Reminders (the owner's regular phone rings, about 2 cents a call, off until turned on, and only to the owner's own phone), a QR reader and maker, an Authenticator for login codes (kept only in that computer's browser: Dialjet never gets them, unless the owner turns on hearing them by phone, which is off at first, keeps those keys encrypted, and reads a code only to a trusted number after the confirmation PIN), Ask (ready answers for doing things without a smartphone, then the AI assistant), Lists, Birthdays and yahrzeits, a Converter (measurements, money, tips, Hebrew dates), Packages (from the shipping emails), a Wallet for store and library cards (never payment cards), a voice Recorder, Health, and Translate (with the owner's AI key). Photos, sound and codes that were read stay only in that computer's browser. Settings has the background, bigger words, the 4 bottom apps and a file with a copy of everything. An App Store on the phone adds or removes apps (also Spending, Learning, Photos, Puzzles, Stocks and an audio Player); it has only Dialjet's own apps, with no videos, no ads and no chats with strangers. Reminders are checked by a free Cloudflare timer that the deploy turns on. The calendar, to-do list, notes and saved phone numbers also work by phone call (press 5, then 3, 4 or 5; or just say "What do I have tomorrow?"). Nothing is installed and no remote phone is used. Everything saved stays in that person's own Dialjet. Its Websites folder keeps links to outside sites, as names and web addresses, never passwords. Each tab saves only its own settings. On "Turn features on or off", each of the 8 parts can be turned off: its key is left out of the phone menus, the help and spoken requests (a caller who presses it hears that it is off), and the other keys keep their numbers. Saved things are kept.

**Bank balances** (7, then 1, or say "what's my balance"): link a bank once on the website (Money, Banks and budget), through Plaid's own window (Dialjet never sees the bank password). Read-only. It says your totals first: all cash in checking and savings (available and current), what you owe on all credit cards together, and the net (cash minus credit cards); loans and investments are not added in. Any warnings come next: a low checking account, an overdrawn account, a card close to its limit, a big charge in the last 7 days, the monthly budget nearly used up, or a bill email due in 3 days (told when you call; Dialjet never calls or texts you). Then: 1 each account by its last 4 digits, 2 the last 5 charges, 3 spending this month (1 by category, 2 last month, 3 say a store's name, 9 say a category), 4 each credit card and what you owe on all of them, 6 savings and checking added up, 7 the budget by category (see below), 8 bills due (from checked bill emails, and charges that come back every month). You can also say "how much do I owe on my credit cards", "how much is in my savings", "how much did I spend at ShopRite", "how much is left in my budget", "how much did I spend on groceries", "how much is left for groceries", "move 50 dollars from restaurants to groceries", "make a budget plan" or "what bills are due".

**Budget by category** (7, 1, then 7; and on the website under Money, Banks and budget): 31 categories, such as groceries, restaurants, hardware and home repair, clothing, pharmacy, tuition, childcare, charity, rent, utilities and phone, taken from Plaid's detailed categories and well-known store names. Store rules ("Ace Hardware is hardware") fix a store's category, past charges too. Ideas taken from common budgeting methods: a plan for each category (envelope and zero-based budgeting); a suggested plan from the average of the last full months (up to 3), rounded up to $10, which can be cut to fit a monthly total, wants first; money left in a category goes on to the next month (rollover, can be turned off); when one category is over, it offers to move money from the category with the most to spare beyond its pace for the month ("roll with the punches"); a warning when a category reaches 80 percent (changeable); and a 50/30/20 check of needs, wants and money kept against the money that came in. Moving money only changes the plan's numbers: Dialjet never moves money between accounts. Card payments and transfers between your own accounts are never counted as spending. Saved encrypted in the `budget` key. Credit card payments and money moved between your own accounts are not counted as spending. Charges are kept about 100 days as numbers only (date, amount, kind, store name, last 4 digits), encrypted in the `banktx` key. Cached 15 minutes. The bank link is saved only encrypted (`DIALDESK_MASTER_KEY`). Stages: off without `PLAID_CLIENT_ID` and `PLAID_SECRET`; Plaid's free sandbox by default; real banks only with `PLAID_ENV=production` and `DIALDESK_PLAID_LIVE_OK=yes`.

**Login helper: accounts on websites** (7, then 4, or say "check my website accounts" or "check my PSE&G account"): a hidden browser, run free by GitHub Actions in the owner's private repository (`runner/login.yml`, `runner/login-runner.js`), signs in to accounts the owner added (utilities, phone companies, stores, banks) and reads the amount due, the due date or the balance. Set up once on the website (Money, Bills on websites): make the helper's key there (it is made in your browser and shown once), save it in GitHub as the secret `DIALDESK_LOGIN_KEY`, test it, then add each website. Each password is locked in your browser before the form is sent, so Dialjet (Twilio) keeps only a copy it cannot open; only the helper can, and it types it only on the website it was locked for. It only reads: it clicks only sign-in buttons, never pays, transfers or sends. It stops at any code request (2FA) or robot check (CAPTCHA) and says so. No AI sees the page; only short amounts and dates come back, without long numbers. It checks once a day by itself, or now when you press a site's number (about 2 minutes). Amounts and due dates also show up under bills due. After a wrong password, a code request, a robot check, a blocked page or a key mismatch, the daily check leaves that website alone until you save it again on your website; a wrong password is never tried again, even when you ask for a check. Some banks flag or lock sign-ins from cloud computers and many banks' terms do not allow automated sign-ins, so use Plaid for bank balances and the login helper for utilities, phone and store accounts. `DIALDESK_TIER2=off` turns it off entirely.

**Security** (website, Settings): pause the phone line, a caller list (only those numbers can call), trusted numbers, and the status of the confirmation PIN and encryption. Add your own home and cell numbers as trusted numbers (or in `DIALDESK_TRUSTED_CALLERS`): if strangers make many wrong-PIN calls and Dialjet locks everyone out for 15 minutes, trusted numbers can still call in. A wrong confirmation PIN (the second PIN, for Zelle and bank details) counts only against your own number, never toward locking everyone out.

**Packages** (1, then 3): found in your shipping emails, with the tracking number (also from the carrier's tracking link) and where the email says it was last. On a package: **2** where it is right now (from the carrier, with a free Ship24 key), **6** call the carrier's own line (the tracking number is read to you first), **7** the full tracking number, **1** the email. In the list, **7** checks any tracking number you type.

**Flights**: long searches run in the background, so you hear "Still searching" instead of a time-out.

## Security

- Every request must carry a valid Twilio signature (a protected Twilio Function, or `server.js`).
- A PIN is required. Caller ID alone is never enough. The PIN is stored only as a scrypt hash. 3 wrong tries end the call.
- Sessions are signed and tied to one call. They expire after 10 minutes idle and 60 minutes total.
- Email content is untrusted. It is escaped before speaking, it can't trigger actions, and the AI summary has no tools.
- Logs hold event names and counts only: no PINs, phone numbers, addresses or message text.

## Setup

Read [LESSONS.md](LESSONS.md) first: every problem we hit while building the first line, and how it was fixed.


The easiest way is the setup prompt on the public website (godialjet.com, "Setup"): paste it into Claude Code on the web and it does these steps with you. By hand:

1. Get the code: `git clone https://github.com/yosef8970/dialdesk`, then `npm install` and `npm test`. Read LESSONS.md first.
2. `node scripts/build-twilio.js`. Deploy to a Twilio Functions service named `dialdesk`:
   - `functions/voice.protected.js` as `/voice` (Protected): the phone line;
   - `functions/shop.js` as `/shop` (Public): your private website, which opens with your PIN;
   - `assets/dialdesk.private.js` as `/dialdesk.js` (Private asset);
   - Dependencies (the npm packages the bundle needs, also in package.json): `@hebcal/core 5.4.11` and `@photostructure/tz-lookup 11.8.0`. Runtime node22. Keep the previous build, to roll back.
3. Set these environment variables: `DIALDESK_BASE_URL` (the service's https address), `DIALDESK_SESSION_SECRET` (64 random hex characters), `DIALDESK_MASTER_KEY` (64 random hex characters; keeps saved keys encrypted), and `DIALDESK_PIN_HASH` from `node scripts/hash-pin.js` (a random 8-digit PIN; keep the PIN private, never in chat or logs). **Keep a copy of the master key somewhere safe.** If it is lost or changed, saved keys and bank links can't be opened: Dialjet treats them as missing and the website asks you to enter them again on the Connections page.
4. Before changing the phone number, write down its current "A call comes in" setting as the rollback. Then set it to `POST <service>/voice`. Make a test call, and check Twilio's error log (Monitor > Logs > Errors).
5. Sign in to your website at `<service>/shop`. On the Security page, add your own phone numbers as trusted numbers, so the wrong-PIN lock can never lock you out.
6. Everything else is added on the website, only when you want it, on the Connections page (keys are typed there, never in a chat): email (a small Google Apps Script in your own Gmail: the page gives you the script to paste and you paste back its web app address; no Gmail password or OAuth key is ever given to Dialjet), Google Maps, the AI (your own Anthropic key, from platform.claude.com/keys/api-keys), live package tracking (Ship24), flights (SerpApi), shopping (Zinc, practice mode first), letters (PostGrid), fax (Telnyx), website chat and the login helper (your own private GitHub repository), and read-only bank balances (Plaid, sandbox first). Weather, zmanim, minyanim and markets need no key.

7. Website chat and the login helper (free, optional): copy the [`helper-template`](helper-template) folder into a new private GitHub repository named `dialjet-chat` (its README has the 3 steps), then connect it on the Connections page, box 6.

8. Gemachs (free, private): if your community has a gemach list (like the Hakhel gemach list), save it as a CSV file and load it on your website under Calls and contacts, Gemachs and hotlines. It stays in your own storage, never in the code.

9. Your own phone directory, "411" (free, private): give Claude Code your own directory files (JSON lists with names and phones) and ask it to run `node scripts/load-directory.js out.json your-files...`, then `node scripts/load-directory.js --upload out.json` with your Twilio account settings. It is saved only in your own Twilio storage. By phone, "what is Moshe Klein's number in Lakewood" reads up to 3 matches with the town and source, never dials them, and skips numbers marked "check". Never commit the files or out.json.

Optional, paid, off until approved: `DIALDESK_SPEECH=on` (Twilio speech recognition) and `GOOGLE_MAPS_KEY` (Google Maps Platform).

## Tests

`npm test` runs simulated calls against a fake Twilio and a fake mailbox. No network, accounts or phone calls are used.

`node scripts/million.js` makes 1,000,000 different practice questions on every topic, in plain English, Yeshivish, Chasidish English, Yiddish and as the phone may hear them wrong, and checks that each one reaches the right feature (about 2 minutes; 99.5% right on December 29, 2026). `docs/DATA-MAP.md` shows which list answers each kind of question.

## Shopping

The list lives in Twilio Sync and is edited by phone or on the website at `/shop` (sign in with the Dialjet PIN).
Prices come from Zinc (`/search`, 1 cent a search) across the chosen stores; the best plan counts estimated
shipping, sales tax and Zinc's $1 fee per store order. Orders go through Zinc only after the caller hears the
total and presses 1 (or clicks Place order on the website). Limits: $150 an order, $300 a month
(`DIALDESK_ORDER_LIMIT`, `DIALDESK_MONTH_LIMIT`, in dollars). A `zn_test_` key is practice mode.
The talking assistant (Claude) can read and change the list and get prices, but has no tool that places an
order; anything not about shopping gets "I can only help with shopping." AI spend stops at $20 a month.

## License

The code is free software under the GNU General Public License, version 3 or later (GPL-3.0-or-later); see the LICENSE file. Dialjet uses @hebcal/core (GPL-2.0-or-later) to calculate zmanim. The license covers the code only: the Dialjet name and logo are not licensed to others.
