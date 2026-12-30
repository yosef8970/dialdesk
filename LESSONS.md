# Lessons from building Dialjet

Read this before setting up or changing Dialjet. Every line here is a real
problem we hit while building and running the first line, and what fixed it.
The code in this repository already has these fixes; this file explains them
so a new setup, or a new feature, doesn't bring them back.

## Before you start

- Use Claude Code on the web (claude.ai/code) with a paid plan. Keys go in
  the secure credential pop-up, never in the chat. If a key, a PIN or a code
  ever shows up in the chat, a screenshot or a log, replace it: make the new
  one, check that it works, and only then turn off the old one.
- Ask before anything that costs money, places a call, or sends a text, an
  email, a letter or a fax. Set a monthly spending limit with the owner first.
- Read the owner's instructions back to them in plain words and go one short
  step at a time, with the exact link and button. Many owners are not
  technical and some use a filtered computer: if a page is blocked for them,
  find another way instead of asking them to get around the filter.

## Twilio

- Twilio gives each request about 10 seconds. Anything slow (email, AI, a web
  search) says "One moment" and continues in a new request. Long searches
  (flights) run in the background and the caller hears "Still searching".
- Use a protected Twilio Function, so Twilio checks its signature on every
  request.
- Twilio Sync stores objects only: wrap lists and numbers, like
  `{ _v: value }`. Plain arrays were rejected and lost saved lists.
- Put every npm package the code needs in the build's Dependencies, test the
  bundled file the way Twilio runs it, and keep the previous build so you can
  roll back in one step.
- Before changing the owner's Twilio number, save its current settings so the
  change can be undone.
- Make the PIN only after the line is deployed and answering, so it matches
  the line that is really running. Save only its hash.
- Test a fresh line too: a clean copy of the code, only the basic Twilio
  settings, no extras connected. Every key must still give a clear answer.

## What the caller hears

- If something is not connected yet (email, maps, the AI), say so and say
  where to connect it. Never say "slow to answer" for something that is not
  set up.
- When something needs a person, an email address or a mailing address that
  is not saved yet, let the caller add it right there by voice, read it
  back, save it on 1, and go straight back to what they were doing. Don't
  send them to another menu or the website.
- Star always goes back. Nothing is bought, sent, mailed or faxed until the
  caller hears it read back and presses 1.
- Speech recognition mishears names, towns and email addresses. Read back
  what was understood ("From Newark. If that is wrong, press star"), and
  always offer a keypad way too (ZIP codes, airport codes, numbered lists).
- A spoken request ("say what you want", key 8) presses the same keys a
  caller would, so it can never reach a place the menus can't. No pound
  shortcuts.
- Ask before reading a long list: a shul name found in several cities asks
  which city first; nearby places ask "What are you looking for?"
- Keep menus short. If the main menu changes, change every page that
  describes it in the same commit (the website once said "five keys" when
  there were more), and keep a test that compares them.
- The start ("How may I help you?") must give people time. A 6 second wait
  was too short: callers paused, heard the whole key list, and speech was
  off. Wait 8 seconds, and after a pause ask once more ("I am listening")
  with speech still on. Only after a second pause read the keys.
- Keep every spoken message under about 30 seconds (about 65 words). Put the
  main keys after a result ("next 4, directions 1, call 7, more choices 0")
  and the full list on 0. On the main menu, 0 says the keys in brief and 0
  again says them in detail. Say store hours as "Monday to Thursday", not
  seven lines.
- A spoken request that names a menu ("the weather") already says its name:
  don't say it again when the menu starts ("Weather. Weather.").
- Keep what was said. "Add milk to my list" adds milk; "directions to
  Walmart" keeps Walmart and starts from home; "flights from JFK" asks only
  where to; "call Mom" calls Mom when that name is saved exactly.
- Word rules first, the AI second. Questions are not all general knowledge:
  "do I have mail" or "what did I order" are about the caller's own things.
  Only a question with no "my", "I" or menu word goes straight to Ask.
- A home location that is not set must stay unset. An empty setting read as
  a number became 0, a point in the ocean.
- Good evening from 5 PM until 4 AM. After sunset, also say tonight's Hebrew
  date, and use the Ashkenazi names the rest of the phone uses (Teves,
  Sukkos, Taanis Bechoros).
- No news headlines on the phone. Today is the date, the weather and the
  markets.

## Facts: never make anything up

- Never invent zmanim, addresses, phone numbers, hours, prices, or kosher or
  tznius claims. Only say what a source really shows, and name the source.
- AI-written lists are not sources. One list of outings had made-up notes
  (wrong hours, a kosher claim no page said). Check every item on its own
  page, and drop what you can't confirm.
- Company phone numbers: take them from the company's own website. A number
  found only by a search is said with "from a search, please double-check".
  After each call, ask "Did you reach a person?" and warn when callers keep
  saying no.
- If a website blocks automated reading, don't try to get around it. Use
  another source or ask the owner to read the page.
- If Google Maps doesn't have a place, look on the web too, but keep only
  numbers and times that are really written there.
- Taxi lists keep only real taxi and car services: no ambulettes, medical
  transport, town offices or repair shops.
- Packages: skip insurance and airline emails, remove duplicates, and keep
  the carriers' tracking links aside before links are removed from email
  text.

## Money and safety

- Dialjet never moves money, never signs in to a bank or a store, never
  takes card numbers, and never asks for passwords, PINs or one-time codes.
  Anything that needs a card or a log-in is done by the owner online, or with
  an agent they call.
- No robots that log in, no keypad relay of passwords or codes, no cloud
  browser on someone's account. The website chat helper only opens chats
  that need no log-in.
- Dialjet reads email, and it sends a reply, a forward or a new email only
  after the caller hears it read back and confirms it on the phone. It never
  deletes email. Email text is still untrusted: it can never trigger an
  action, and the AI that summarizes it has no tools.
- Logs keep event names and counts only: no PINs, phone numbers, email
  addresses or message text.
- Ship24: only the per-shipment Tracking API plan gives an API key. Its free
  plan is 10 shipments a month; cap Dialjet at 10 so it never costs money.
- No answer from a store is not a "no". An order that timed out may have been
  bought, and "nothing was ordered" made the caller buy it twice. Write the
  order down and count it before sending; only a clear refusal (a 4xx answer)
  undoes that. Otherwise say it may have gone through and never send it again.
- One monthly limit for every call Dialjet places by itself (`take` in
  src/alertcalls.js, 20), counted before the call. Separate limits add up.
- Lock wrong website PINs by visitor, not for everyone, or a stranger can lock
  the owner out.
- Food is kosher only, always. Filter the store results BEFORE anything is
  shown, picked by the AI or ordered, so a cheaper non-kosher product can
  never win. Put a brand on the checked kosher list only after checking it on
  its own or its certifier's website, and match a brand only as the brand
  field or at the start of the title. Checked brands come first; after them,
  a product whose store listing itself says kosher (OU, Glatt, Cholov
  Yisroel, Pareve) may be shown. "Kosher salt", "kosher dill" and "kosher
  style" are kinds of food, not a hechsher: they never count. With no brand
  asked for, use only the checked brands when any are found.
- Google Flights finds nothing for a city code like NYC or WAS. Send the
  city's airports instead (JFK, LGA, EWR), and log why a search found 0.
- Directory assistance (any number ending in 555-1212) costs about $2 a
  call: block it everywhere a number can be called or saved, typed or said.
- A call Dialjet connects onward costs both legs: about 0.85 cents in plus
  1.4 cents out, so say "about 2 cents a minute", not 1.
- Filter card numbers and Social Security numbers in one central place for
  every spoken or typed answer, before anything is saved or searched, and
  test it by saying them into every listening screen. A card inside a longer
  string of digits must still be caught.
- Say how long things are really kept: the Ask conversation is erased when
  you go back, or within 10 minutes after you hang up.
- Misspelled or misheard words: ask "Did you mean ...?" and use the fix only
  after a yes. Never change what the person said without asking.

## The website and the owner's own domain

- The Cloudflare Worker passes only the paths it lists. Every new public
  page or file (like /how-it-works or /og-image.png) needs the new Worker code
  pasted into Cloudflare and deployed. Then open every page on the real
  domain to check it.
- The Worker swaps the Twilio address for the owner's domain inside pages.
  Anything that must keep the real Twilio address (the Worker code shown on
  the Connect page) is written so the swap can't change it.
- One apostrophe inside a page script once broke the whole homepage (the
  keypad, the key list and the questions). Escape quotes in scripts, and
  test that every inline script parses before each deploy.
- Put important text (like the questions and answers) in the HTML itself.
  Search engines and AI tools often don't run JavaScript.
- Give every public page a title, a description, a canonical link and a
  share picture (og:image, 1200x630).
- After each deploy, load the live pages and check them (the keypad, the
  key list, the questions, no script errors).

## Testing and publishing

- Test every menu with fake services (no calls, no cost) before each deploy,
  including a random walk through all the keys and a fresh line with nothing
  connected.
- Before pushing to a public repository, scan the changes for keys, PINs,
  phone numbers and email addresses. Private data never goes in the public
  code.
- Keep separate projects separate: different numbers, keys and code.
- A strict security rule (Content-Security-Policy default-src 'none') also
  blocks the site icon. Add img-src 'self', or the tab icon shows and then
  disappears.

## Finding things by name (December 20)

- People use nicknames (Scheiner's, Lutzk). Keep a short list of them, each
  with the public source it came from, and never make one up.
- One map source is not enough: Google lists at most 20 a search. Add
  OpenStreetMap (free) and remember what callers find.
- When nothing matches, ask "a shul or a city?" instead of giving up, then
  look deeper, then let the caller type it on the keypad.
- Read codes and phone numbers digit by digit, amounts as numbers.
- Many shtieblach are listed only as a "place of worship". Accept those, but
  keep churches and other religions out.

## Organizing the menus (December 20)

- One key, one meaning, everywhere: in the minyan menu 1 is the next
  minyan, 2 to 4 the prayers, 5 zmanim, 6 every shul, 7 another place,
  near home and in any city alike.
- Put the common thing first: "Mincha near home" is 2 keys (6, 3), not 4.
- Give a map of the whole system on the phone: 0, 0, 0 at the main menu
  says where each thing is, and its first key goes there.

## From our own line (December 21)

Real problems on the first line, each with its fix. A new setup must start
with these fixes already in place.

- Every call started with 4 to 5 seconds of silence: 4 storage reads and the
  whole code bundle loaded before the greeting. Fix: the first answer needs
  no bundle and no storage (functions/voice.protected.js says it); load
  everything after, while the caller types the PIN.
- A call dropped after 11 seconds (Twilio error 11200, HTTP 504) when one
  step was slow. Fix: an 8.5 second guard on every step ("That took too
  long. Please try again."), and slow work goes into a follow-up request.
- The website gave 7 errors (500) when the page name arrived as a list
  (p=[guide]). Fix: accept a page name sent as a list.
- After the PIN, 12 storage calls ran one after another. Fix: run them
  together (Promise.all), and don't wait for writes that only count things.
- The wrong-PIN lock can lock out the owner too. Fix: right after the PIN
  works, ask for the owner's own phone number and save it as a trusted
  number (Settings, Security box), so strangers' wrong PINs never lock it.
- The Gmail script doesn't update itself. A new version needs a one-time
  update, and the website must show "Update your email script" until it's
  done. When the email script is set up, record its version, so later
  updates can be noticed.
- Bank and carrier alert emails are trusted only from known domains, with
  DKIM/SPF passing (for example, Verizon sends from verizonwireless.com).
- Jewish calendar edge cases to test: Adar I and II, Chanukah nights,
  Hoshana Rabba, and the parsha on Thursday through Shabbos.
- Public pages, pictures and llms.txt fell behind the menus. Fix: a test
  (test/fresh.test.js) fails if the homepage keypad, /landline or llms.txt
  don't match the phone's main menu (MAIN_PROMPT). Change the share picture
  (guide/og-image.png, 1200x630) in the same commit.
- After the first real test call, open Twilio's error log (Monitor > Logs >
  Errors) and fix anything there, especially 11200 or 11205. Also check that
  the greeting came in about 1 second, not 4.
- "Will it rain motzei Shabbos" went to Shabbos times. A weather word wins:
  it is the weather on Saturday night.
- Fresh install check before each deploy: `bash scripts/fresh-install.sh`
  (npm run fresh). A clean clone with no settings, npm test, the build, the
  first call from the website (PIN, 5, 1, ZIP), and every main-menu key with
  nothing connected. Each one must say where to connect it, never fail or
  say "slow to answer".
- The Worker keeps the public pages at Cloudflare's edge (5 minutes fresh,
  then served at once while a new copy loads), because a cold first visit
  took 3.5 seconds. Never cache /shop, a form, or anything signed in.

## From the owner's banks (December 21)
- The phone asked each bank for a live balance one after another, and gave up after 7 seconds; Plaid's live balance can take 10 seconds or more for one bank. With 5 banks only the first answered, and the unfinished requests failed on the next call. Now every bank is asked at the same time with one time limit, using the balances Plaid already has (free and fast); a slow bank keeps its last numbers and is named with their time.
- A bank finished in Plaid gives a token that lasts only 30 minutes. Clicking "Link a bank" again before "I finished linking" used to drop the earlier window, and one bad bank stopped the rest. Now every Plaid window of the last 6 hours is kept, each bank is added on its own, banks are added as soon as the Accounts page opens, and the page lists each bank that did not link and why.
- Groceries and stores that come back every month are not subscriptions; a monthly charge is the same kind and about the same amount each time.
- An email script from before a feature answers "op"; a new feature that sends gets its own op, so an old script refuses it (and the caller hears how to update) instead of sending without the attachments.
- With 5 banks the encrypted bank record grew past the store's 16 KB limit (encryption adds about a third), and every check failed as "Plaid did not answer". Each saved record now has a size limit with a fixed trimming order that never drops a token or a cursor, and a test fills 10 banks. The same for the saved charges.
- The log dropped error codes with an underscore (ITEM_LOGIN_REQUIRED), so the real reason was hidden. Never show only "did not answer": log and show the bank's own reason, and for a sign-in problem offer "Sign in again" (Plaid's update mode, which uses no new bank link).
- A bank linked twice counted its accounts twice. Accounts with the same bank, kind and last 4 digits are counted once, and the page says which bank is linked twice.

## Budget by category (December 21)
- Research first (YNAB, EveryDollar, Goodbudget, Monarch, 50/30/20), then build: a plan per category, money left over goes on, move money from a category with money to spare when one is over, a plan suggested from real spending (rounded up), cut wants first to fit a total.
- Moving money in a budget is only the plan's numbers. Say so every time ("no money moved between your accounts"), because Dialjet never moves money.
- Store names come in different spellings ("Shoprite", "ShopRite"): add them up by the squashed name.
- Leftover money rolls over only from the month the plan started; otherwise a new plan looks like it already had money left last month.
- Old charges were saved with the old, rough kinds. When categories get finer, sync the bank's history once from the start (it uses a few extra Plaid calls, once) so past months use the new categories too.

## Website layout (December 21)
- Lay the website out like the phone: one section per main-menu key, a few tabs inside, account pages last. Each form saves only its own settings (a "part" list), so splitting a page never erases another page's settings.
- `cat >` on a test file name that already exists replaces it. Check `ls test` before making a new test file, and check that the test count did not go down after a change.

## Tester list, December 21 (login helper safety, Product Hunt day)
- A failure that needs the owner (wrong password, code, robot check) must stop automatic retries until the owner acts. Retrying daily locks bank accounts and texts codes every morning.
- "Same website" means the registered domain by the Public Suffix List with private suffixes (github.io, pages.dev), never "the last two parts". Check the frame that holds each box, and check before typing the user name too.
- Never let a start request choose the server a helper talks to: pin it in the workflow.
- Read amounts by type: a due date is a fact whose value is a date; a $0.00 or a credit is no bill. Say facts in words, never raw page text.
- Test pages at 320 and 390 px wide in a real browser; one long word in a table made the homepage scroll sideways.
- A faded parent (opacity) lowers link contrast: measure the color after fading.

## Tester list, December 21 (second part)

- **A package the code needs must be in package.json.** The shopping AI loaded `@anthropic-ai/sdk`, which was never listed, so new builders got no AI matcher and no message. It now calls Claude with plain `fetch`, like `src/ask.js`, and `test/bundle.test.js` fails if the code needs a package that package.json and the README don't list.
- **One list for words that must match.** The website's Features page had its own names for the phone keys and drifted ("news" after the phone dropped news). Both now come from `AREAS` in `src/settings.js`.
- **hebcal's parsha names are Sephardi** even when holidays are rendered Ashkenazi. `src/zmanim.js` keeps its own table of all 54 names.
- **Long links and wide dropdowns push a phone page sideways.** Links and text wrap anywhere, and selects are never wider than the screen. Every private page is tested at 360 px.

## Part 6B (December 22)

- **Check where a password goes, not only where it is typed.** A form on the right page can post to another website, and a script can send what is typed. The login helper now (1) checks the form's action and every submit button's formaction, (2) stops if the page has moved to another website, and (3) while a password is on the page, blocks every request to another website that carries it (plain, URL-encoded or base64). With no guard, nothing is typed. `test/loginsites.test.js` signs in to 8 fake websites in a real browser, in CI.
- **hebcal short names must never reach the voice.** "(CH''M)" was read as the day's own name before it was put in words. Spoken holiday text over two years is now tested for doubled apostrophes and capital-letter short names. Shabbos Chol Hamoed is named, not "no weekly parsha".
- **Speech mishears, so never add on speech alone.** Every spoken item is asked about first ("Add X to your list? Press 1."), refused items are refused at once, and a price question never adds. Lists read at most 5 names, then "and 8 more".

## Banks, minyan and chats (December 22)

- **A time limit must keep what already came back.** The full shul list waited for OpenStreetMap and for several pages of Google results together, and a timer gave up on all of them at once: one slow page left nothing, and Lakewood came out as 19 shuls. Each source now fills its list as answers arrive, and the timer keeps whatever is there. OpenStreetMap has a second server, asked when the first is slow or says no, and the log says why a source gave nothing.
- **Tell the voice how a word sounds, with symbols it knows.** Amazon Polly reads "Medrash", "Yisroel" and "Mincha" the American way. Each such word now has its sounds (SSML phoneme), written only with symbols from Polly's en-US table (its r is ɹ): one unknown symbol makes Twilio skip the whole sentence, so a test checks every symbol.
- **Not every chat starts with a typing box.** Snapfish's starts with topic buttons, then "Yes! Connect to live agent". The chat browser reads the buttons to the caller, clicks the one picked by key, follows chats that open in a new window, and drops a topic that leads nowhere. It never fills a sign-in box ("Where is my Order" asks for one).
- **Check a chat with a look-only run before telling the owner it works.** `PROBE_URL` (and `PROBE_PICK`) runs the chat browser on GitHub, where it can reach the site, and logs only button and box names. It stops before contacting an agent.
- **A certificate of deposit is not savings, and an investment is not cash.** Plaid calls a CD a depository account; it is now its own group, and investments are read from their holdings with today's move.
- GitHub's free scheduled Action does not run hourly in practice: in December 2026 it ran every 3 to 7 hours. Never promise users "within an hour" for anything driven by it (alert calls, trip alerts); say "a few hours".
- Clock-shift test runs catch tests that hard-code "this month" (like '2026-12'); build dates in tests from the current clock instead.

## Updates and connecting calls (tester list 6, December 22)

- **Connecting calls must be on after setup.** Connecting used to need
  `DIALDESK_CONNECT=on` in Twilio, which nothing in the setup set, so every new
  line had taxis, speed dial, airlines, the shul, Gelt and the bank turned off,
  and the website could only turn it off. Now it is on unless the owner sets
  `DIALDESK_CONNECT=off` (a kill switch); the everyday control is the On/Off
  switch in the website's Settings. The setup prompt sets `DIALDESK_CONNECT=on`
  anyway, and `scripts/fresh-install.sh` places a taxi call (2, 2, 1) and a
  speed dial with the setup's own settings.
- **Fixes on GitHub do not reach existing installs; every change that needs a
  new setting must include a migration and appear in What's new.** Each owner
  runs their own copy in their own Twilio account. A new setting gets a safe
  default in the code, so an older install that never had it keeps working
  (test/fresh.test.js starts from an "old install" with no
  `DIALDESK_CONNECT`). Add a line to whatsnew.json (newest first, plain words,
  one line each; `"mailScript": true` when the Google Apps Script changed): it
  is shown on godialjet.com, and each install's home page compares it with
  its own copy, once a day, read-only, and offers the update message. Nothing
  updates by itself: each owner approves their own update.
- **Updating an install:** read this file, keep every saved setting, list and
  key in Twilio exactly as it is, run the tests and `scripts/fresh-install.sh`,
  deploy, call the line once, and check Twilio's error log.
- **Support fixes arrive from the daily support task as small merged pull
  requests** (branches `support-YYYYMMDD-N`), after an independent review. It
  never changes the protected areas: the PIN, login, sessions, security, the
  vault and keys, money and Plaid, orders and payments, sending email, placing
  or connecting calls, alert calls, the login helper, the Worker's security
  headers, GitHub workflows, package.json dependencies, and scripts.
- **Every push to main is tested, then deployed by GitHub** (.github/workflows/deploy.yml):
  the full test suite and `scripts/fresh-install.sh` first; only if both pass,
  the Twilio Function and the Worker are deployed and godialjet.com and a test
  call path are checked. If the check fails, the previous Twilio build goes
  back live by itself.
- **Key pages move.** Anthropic's key page is now
  platform.claude.com/keys/api-keys (the old console.anthropic.com address
  redirects there). Telnyx drops the `#/...` part of a link after sign-in, so
  the fax steps say where to click after signing in instead of linking deep.


## The logo (owner, L1)

- The logo is drawn by scripts/logo/make-logo.py (pip install cairocffi
  pillow). It makes the 1024 picture and, for 32 and 16 pixels only, a
  simple one (the red circle, the gold ring and the white jet): the keypad
  dots and trails turn to mush that small. make-og.py makes the 1200x630
  share picture, make-favicon-svg.py the small vector icon.
- Every picture a page points to must be in ASSETS in
  scripts/deploy-twilio.js (the deploy makes a new Twilio asset for a new
  file) and in the Worker's PICS list, or the address gets a 404.

## Calls by name only (owner, December 24)

- Dialjet never dials a number that was typed or said, and the phone never
  saves one. A typed number could be a chat line, an AI line or a costly
  number, and a caller can be talked into typing one. Names are checked;
  numbers are not trusted.
- One block list (`src/blocklist.js`) plus the old blocks in
  `src/decency.js` is checked by every call (`connect`), every saved entry,
  every search result and every website save. AI lines such as 1-800-CHATGPT
  are blocked by number and by name.
- The answer is short and the same everywhere: "Dialjet can't call that
  line." It never says why, so it can't be argued with.
- The company "type a better number" tip and adding a car service number by
  phone were removed; those are added on the website, where they are checked.
- A flaky outside service never ends a call (December 24): an error on a
  screen goes to "Sorry, something went wrong with that. Main menu.", and the
  email script failing twice says "I can't reach your email right now" and
  stays on the Email menu. `test/flaky.test.js` runs calls while services
  answer junk at random. Only the PIN step may end a call.
- If listening fails on a screen (a speech error), Twilio follows a backup
  link to the same screen with keys only.

## Timers (December 30)

- **A check that must be on time belongs on the 10-minute timer.** Traffic
  calls look at a trip only from 30 minutes before leaving, but they ran on
  the hourly check, and on GitHub's timer, which really runs every 3 to 9
  hours. So most trips were never looked at in time, and a call back could
  come an hour late. Both now run on the Cloudflare timer's 10-minute look
  (`/shop?p=tick&r=1`), and `test/tripwatch.test.js` checks that address, not
  only the code behind it. Alert emails stay on the hourly check.
- **A feature is not finished until a new copy can turn it on.** Reminder
  calls, traffic calls and call backs worked on the first copy, whose deploy
  sets the timer, but no set-up guide told anyone else to make one.
  `test/own-copy.test.js` now checks this, and that no copy uses another
  person's Twilio account.
