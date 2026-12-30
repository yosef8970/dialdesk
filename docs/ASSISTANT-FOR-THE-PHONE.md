# The new lists and the Assistant, for the phone line

Everything the new My phone apps know is in shared files, so the phone line can
use the same thing. Nothing here belongs to one owner: every copy of Dialjet
gets it, and private things are read only from that owner's own storage.

## What to call

| For | Call | Gives |
|---|---|---|
| Any question | `require('./localask').answer(words, { store, now, today, tz, lat, lng, home })` | `null` (leave it to the AI), or `{ say, rows: [{ t, s }], act }`. `say` is one sentence. `rows` are read one by one. `act` is something to save: **always read `act.what` and `act.say` back and ask first.** |
| Next minyanim | `require('./shultimes').next(lat, lng, { p: 's', 'm' or 'a', km, now, day, extra })` | `list`, soonest first: `ms`, `p`, `shul.name`, `shul.address`, `shul.from`, `shul.date`. Empty on Shabbos and Yom Tov. |
| One shul's week | `named(name)`, then `week(shul.times)` | Rows of days, tefilla and times. |
| Trips | `require('./trips').find({ lat, lng, max, kind, area, cost, place, tag, q })` | Closest first, with drive time, price, hours, phone, source and year. |
| Families | `require('./families').search(await all(store), name, town)` | The owner's own families. By name only, never by a number (rule N2). |
| "um", "please" | `require('./organizer').plain(words)` | The same words without the small talk. |

## Suggested menus

- **Minyanim.** "The next Mincha near you is at 1:45 at ... For the next one,
  press 1. For the address, press 2. For its whole week, press 3. For another
  tefilla, press 4. For another town, press 5. To go back, press star."
- **Trips.** "For trips within an hour, press 1. Indoors, for a rainy day, 2.
  Free, 3. By kind, 4. In another area, 5." Then one trip at a time: name, town,
  drive. "For price and hours, press 1. For the address, 2. Next, 3."
- **Families.** "Say the family's name." Read up to three, never dialed.

## Rules that stay

- Always say "please confirm with the shul" after a time, and "call before you
  go", with the year, after a trip's price or hours.
- A shul with no address or ZIP never gets another shul's times (3f).
- What comes from the owner's own things is never sent to the AI.
- A trip with no place on the map (`lat` is `null`) is never "near" anyone.
  `src/outings.js` already leaves those out.

## Test results

5,000,000 different questions, every answer checked against the right one,
worked out apart (first full run):

| What was asked | Questions | Right | No answer (goes on to the AI) | Wrong | Crash |
|---|---|---|---|---|---|
| Reminders | 1,764,159 | 1,764,159 (100.000%) | 0 | 0 | 0 |
| Calendar, adding | 586,635 | 586,635 (100.000%) | 0 | 0 | 0 |
| Numbers | 522,151 | 522,151 (100.000%) | 0 | 0 | 0 |
| Trips | 384,941 | 384,941 (100.000%) | 0 | 0 | 0 |
| Minyanim | 330,304 | 330,304 (100.000%) | 0 | 0 | 0 |
| Notes | 292,991 | 292,991 (100.000%) | 0 | 0 | 0 |
| To do | 289,171 | 289,171 (100.000%) | 0 | 0 | 0 |
| Zmanim | 284,431 | 284,431 (100.000%) | 0 | 0 | 0 |
| Trick questions, to be left alone | 211,235 | 211,160 (99.964%) | 0 | 75 | 0 |
| For the ready answers or the AI | 202,639 | 202,639 (100.000%) | 0 | 0 | 0 |
| Lists | 82,317 | 82,317 (100.000%) | 0 | 0 | 0 |
| Calendar, asking | 49,026 | 49,026 (100.000%) | 0 | 0 | 0 |
| **All** | **5,000,000** | **4,999,925 (99.999%)** | 0 | 75 | 0 |

All 75 wrong ones were one question, "what is a good birthday gift for ...",
answered from the saved birthdays. Fixed after that run.

The second full run, on the final code, from another start:

| What was asked | Questions | Right | No answer (goes on to the AI) | Wrong | Crash |
|---|---|---|---|---|---|
| Reminders | 1,763,556 | 1,763,556 (100.000%) | 0 | 0 | 0 |
| Calendar, adding | 587,563 | 587,563 (100.000%) | 0 | 0 | 0 |
| Numbers | 522,344 | 522,344 (100.000%) | 0 | 0 | 0 |
| Trips | 385,028 | 385,028 (100.000%) | 0 | 0 | 0 |
| Minyanim | 330,487 | 330,487 (100.000%) | 0 | 0 | 0 |
| Notes | 293,209 | 293,209 (100.000%) | 0 | 0 | 0 |
| To do | 289,874 | 289,874 (100.000%) | 0 | 0 | 0 |
| Zmanim | 284,316 | 284,316 (100.000%) | 0 | 0 | 0 |
| Trick questions, to be left alone | 210,668 | 210,668 (100.000%) | 0 | 0 | 0 |
| For the ready answers or the AI | 201,555 | 201,555 (100.000%) | 0 | 0 | 0 |
| Lists | 82,052 | 82,052 (100.000%) | 0 | 0 | 0 |
| Calendar, asking | 49,348 | 49,348 (100.000%) | 0 | 0 | 0 |
| **All** | **5,000,000** | **5,000,000 (100.000%)** | 0 | 0 | 0 |

The questions are made from sentence patterns written for this test, so this
shows the rules hold together. It does not promise that every real person's
wording is understood. Before the fixes, the same kind of test scored 51%.

### The same questions on the phone line's own understanding

30,000 of the same questions, on what the phone uses today (`organizer.understand`,
then `intent.rules`):

| What was asked | Before | Now |
|---|---|---|
| Reminders | 59.3% | 100% |
| Adding to the calendar | 61.0% | 100% |
| Asking what is on the calendar | 17.1% | 100% |
| Notes | 58.9% | 100% |
| A saved person's number | 77.9% | 98.2% |
| To do, zmanim, minyanim | 100% | 100% |

The cause was small talk before the request ("um", "okay", "can you please").
"Can you please remind me" was answered with "I can not do that".

**Still open on the phone line, for the builder:**

1. Trips: only about 30% reach the outings menu; 41% go to the AI. Calling
   `localask.answer` before `intent.rules` fixes this.
2. Questions that are only near a topic are taken too quickly. "How long does
   Shacharis take" opens the minyan menu, "how do I explain sunset to a child"
   opens the zmanim, "what is the price of a lamp at the zoo" opens prices.
3. "Add flour and candles to my shopping list" opens candle lighting.

Run it: `node scripts/assistant-test.js` (all 5,000,000), or with a smaller
number. What was missed is written to `build/assistant-misses.tsv`. The script
exports `world`, `make` and `rng`, so a phone test can use the same questions.
