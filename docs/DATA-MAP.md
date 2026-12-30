# Where Dialjet looks for each question

Dialjet first works out which kind of question the caller asked. Then it
goes straight to the one list that answers that kind of question. It does not
search everything. This page lists every list, what it answers, and how
Dialjet finds the right row quickly.

## Step 1: what kind of question is it?

Every spoken sentence goes through these steps, in this order (`src/intent.js`):

1. **Safety first.** Words like Hatzalah, ambulance, fire or "help me" go to
   the emergency steps before anything else (`src/emergency.js`).
2. **Clean the sentence.** Polite words ("hi, I wanted to know ... thank
   you") are taken off. Mishearings are fixed: "my reave" means Maariv,
   "mint ca" means Mincha, "farm a sea" means pharmacy (`src/pipeline.js`).
3. **Yiddish into English, word by word.** This covers Chasidish, Litvish,
   older Litvish and Yiddish letters (`src/yiddish-words.js`).
4. **Everyday wordings.** For example "I want to call X", "how long from X
   to Y", "we are out of X", "what's X going for" (`plainAsks` in
   `src/intent.js`).
5. **The word rules** for each feature.
6. **The AI helper**, only when nothing above understood the sentence.

The result is one feature name plus the details: `minyan` with the place,
`call` with the name, `shop` with the item, and so on.

## Step 2: the one list for each kind of question

| Question | Feature | Where it looks | How it finds the row fast |
|---|---|---|---|
| Mincha, Maariv, Shacharis, "next minyan" | `minyan` | `data/shuls/*.csv` (4,454 shuls with times are built into `src/shuls-data.js`; `world.csv` is the wider list), `data/community/workplace-minyanim.csv`, then the shul's own website | A list's times are read only for a row in the same town or ZIP. A row with no address is never used for another shul. |
| Shkia, candle lighting, plag, zmanim | `zmanim` | Worked out on the spot with `@hebcal/core` for the town asked about | No list needed. The town comes from the ZIP and town list. |
| Yom Tov dates, fasts, the parsha | `holiday`, `today` | `@hebcal/core` | Same as zmanim. |
| A store or business by name ("call Shoe Palace", "is Aisle 9 open") | `call`, `nearby` | `data/community/*.csv` (about 9,500 stores; built into `src/community-data.js`), then Google Maps | **Indexed by two-letter pieces of the name**, so a name heard a little wrong is compared only with the few stores that could match. This is 36 times faster than checking all 9,500. |
| A kind of place in a town ("pharmacy in Airmont") | `nearby` | Google Maps, centered on that town | The town is read from the sentence. |
| A person's number ("Moshe Klein's number in Lakewood") | `find` | The owner's **private** directory files in his own storage (Twilio Sync), his contacts and his email signatures | Sharded by how the last name sounds, so only one small piece is read. Up to 3 matches, never called. |
| Gemachs and hotlines | `gemach` | The owner's **private** gemach list in his own storage | Found by item or gemach name, never by a person's name. |
| Shopping list, prices | `shop`, `bestprice` | `data/shopping/*.csv` (25,830 items are built into `src/shop-data.js`, plus the kosher brand list), then the connected stores | Items and brands are kept in sets, so one look-up answers. |
| Trips and outings | `outings` | `data/community/trip-directory.csv` (`src/trips-data.js`), `src/outings-data.js` | Grouped by area. |
| Weather | `weather` | The weather service, for the town asked about | |
| Email, packages | `email`, `mailfrom`, `packages` | The owner's own mailbox | Searched by sender and date. |
| Money | `balance`, `bill` | The owner's banks, read-only through Plaid | |
| A company's chat | `support` | `src/support-data.js` | Grouped by phone key. |
| Not built yet (buses, simchas, apartments, daf yomi) | `cant` | Nothing | Dialjet says plainly that it can't do that yet. It never gives a wrong answer instead. |

## Private files stay private

The owner's directory, gemach list, community-website files and anything with
home or cell numbers go only into his own private storage (Twilio Sync). They
never go into this repository. Every other owner loads their own files the
same way: see the setup guide, step 9.

## My phone on the website

| App | Where it looks |
|---|---|
| Directory | `src/jdir-data.js`, built from `data/community/*.csv` by `scripts/build-data.js`. A phone number or hours come only from Google Maps, when the owner presses for them. |
| Shuls | `src/shultimes.js` over the shul lists in `data/shuls/*.csv` (built into `src/shuls-data.js`), each time with the paper and date it came from. More times come from the shul's own website, only when the owner presses, or are typed by the owner. |
| Trips | `src/trips.js` over `src/trips-data.js`, built from `data/community/trip-directory.csv` (the owner's papers) and `data/community/btdt-trips.csv` (facts from beentheredonethattrips.com). |
| Families | `src/families.js`. Only what the owner typed or pasted, sealed in their own storage. Found by name, never by a number. |
| Assistant | `src/localask.js` answers from the owner's own phone and the lists above, free and private; then the ready answers in `src/howto.js`; then the AI with the owner's own key. Nothing answered from the owner's own things is ever sent to the AI. |
| Shopping | `src/shop/departments.js` (departments and aisles) and `src/catalog-data.js` (brands and items, built from `data/shopping/`). Prices come from the connected stores, only on a press. |
| Clothing | The owner's other website, dressthemwell.com, read live by `src/dtw.js` and kept for 20 minutes. Pieces are added or changed there, never here. A photo is shown only when that website marked it garment only (no person) and it was also looked at (`src/photosok.js`), straight from the store's picture address; it is never copied or kept, and it can be turned off. |

What the owner saves in these apps is only in their own storage:
`ph-shopx` (saved things, price watch, lists), `ph-dirfav` and `ph-dirown`
(favorites and own listings), `ph-trips` (recent directions), `ph-shul` and
`ph-shulweb` (own shuls and times read from a website), `ph-outing` and
`ph-outday` (saved trips and a planned day), and, sealed, `ph-fam-0` to
`ph-fam-f` (families), `ph-ask-0` to `ph-ask-5` (the last six conversations),
`ph-mailset` (email settings) and `ph-wear` (family sizes and clothing list).

## How this is tested

- `node scripts/assistant-test.js` asks the Assistant **5,000,000 different
  questions** and checks every answer against the right one, worked out apart.
- `node scripts/million.js` makes **1,000,000 different questions** and
  checks that each one reaches the right feature. The questions cover every
  topic above, each said many ways: plain English, with "um" and "please",
  Yeshivish, Chasidish English, Yiddish in English letters, Yiddish letters,
  and as the phone may hear it wrong. On December 29, 2026: 99.5% right,
  0.1% sent to the AI helper, 0.3% wrong. The run takes about 2 minutes.
- `test/million.test.js` runs a fixed 20,000 of them on every `npm test`.
