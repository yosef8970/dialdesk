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

FIVE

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
