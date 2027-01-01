# Dialjet phone menus

This file is the plan for every phone menu: each key, and the exact line the
phone says. `test/menusmd.test.js` checks that the phone says these lines and
that the website and the public guide list the same keys. Change this file
first, then the code.

## Rules on every menu

- At most 5 choices on a menu (the main menu has the 7 sections). At most 3
  levels below the main menu. The most used choice is 1.
- Every menu starts with where you are ("Shopping.", "Balances.").
- Every list is numbered, and you can also say the choice.
- Keys and voice both work on every screen. No screen is voice only.
- Star (`*`) goes back one step. Star twice, quickly, goes to the main menu.
- 0 is help: it repeats where you are and explains the choices.
- Pound (`#`) ends typing (a ZIP code, a barcode, a PIN).
- Calls by name only (owner, December 24). Dialjet never dials a phone
  number that was typed or said, and never saves one from the phone. It
  calls only: people and services saved on the website, said by name;
  businesses found by name on Google Maps or the checked company list;
  the bank's own line; Gelt; airlines. Digits where a name is expected:
  "Dialjet calls by name only. Please say the name of the
  business." AI, chatbot, chat, dating, adult, psychic, gambling, betting
  and party lines (one list, `src/blocklist.js`, with the old blocks in
  `src/decency.js`) are never called, saved or offered: "Dialjet can't
  call that line." Checked by `test/callbyname.test.js`.
- What you say is said back before anything happens ("ShopRite. If that is
  not right, press 2."). Nothing is ordered, sent, called or paid before you
  press a key to confirm.

How to read the blocks below: `Path` is the keys pressed after the PIN.
`Says` is the line the phone says; a part in {braces} changes (a date, a
count). `Needs` means the menu needs a connection (a linked bank, email)
and is checked in that section's own tests. Each key line is
`- key: choice`, written the way the website writes it. A key marked
`(optional)` is said only when it is set up; a key marked `(in help)` is
said in that menu's help, not in its first line. `Help` is a short note
said first in that menu's help. Every help (0) is built from this file:
the note, then each key, so a help can never be out of date. No other key
works: `test/crawl.test.js` presses every key and fails on one not listed.
Star twice, quickly, goes to the main menu (said in the main menu's help).

## main: Main menu

Path: (after the PIN)
Says: Good {morning}, and welcome to Dialjet. How may I help? Say what you need, or press a key.{after 3 seconds of quiet, or on 0: Here are your choices. Email, 1. Getting around, 2. Shopping, 3. Calls and contacts, 4. Today, 5. Minyan and zmanim, 6. Money, 7. Help, 0. Or just say what you need, like Mincha near home, or when did Avi email me.}

- 1: email, packages and letters
- 2: getting around
- 3: shopping
- 4: calls and contacts
- 5: today
- 6: minyan and zmanim
- 7: money
- 0: help

Spoken at the welcome (Part C): a question is answered (emails from someone, when someone last wrote, whether they replied, what they wrote about, the markets, a balance after the confirmation PIN, flights, Shabbos, the next Mincha, the list). An action is sent to its menu with the details filled in, after "I'm transferring you to Shopping" (or Car service, Company chat, Calls, Write an email); nothing is ordered, added, removed, sent or dialed from the welcome. Two requests in one sentence, or an unclear one, get a question. What was heard is said back, and a request it is not sure of is asked about first (Part B).

## email: Email

Path: 1
Needs: email
Says: You have {count} new emails. To hear them, press 1. To write an email, press 2. To track your packages, press 3. To find emails from someone, press 4. For folders, press 5. To send a letter by mail or fax, press 6.{more} To go back, press star.
Help: On an email, 1 is a summary and 2 reads it all.

The Email menu stays as it is (the owner's model for the other menus).

- 1: new emails
- 2: write an email
- 3: your packages
- 4: find emails from someone
- 5: your folders
- 6: send a letter by mail or fax
- 7: continue where you left off (optional)
- 8: account alerts (optional)

An optional key is said only when it is turned on; until then it answers "That key is not an option" (`test/answers.test.js`).

Writing an email (2) asks who it is to first, then the message (owner, December 24): "Who is it to? Say the name, or press: For Jane, press 1. To add someone new, press 0." A whole sentence like "email Jane that I will be late" fills in both. A name with no email address offers to add one right there; it can be spelled letter by letter. After the message it is written up and read back at once: "To send it to Jane, press 1. To add more, press 3." (`test/emailwrite.test.js`)

## around: Getting around

Path: 2
Says: Getting around. For directions, press 1. For places nearby, and trips and outings, press 2. To call a car or taxi, press 3. For flights, press 4. To go back, press star.

- 1: directions
- 2: places nearby
- 3: call a car or taxi
- 4: flights

### around-dir: Directions

Path: 2 1
Says: Directions. Where do you want to go? Say the place or the address, like ShopRite in Lakewood. For your saved trip, press 1. To start from somewhere other than home, press 2. To go back, press star.

With no home address set, it asks where you start from first; there, say
"my saved trip", or press 9 then pound. Places nearby with no home asks
near which place first: say a town or type a ZIP code.

- 1: your saved trip
- 2: start from somewhere else

### around-near: Places nearby

Path: 2 2
Says: Places nearby. What are you looking for? Say it, like gas, a pharmacy or kosher pizza. For the list, press 1. For trips, outings and things to do, press 2. To go back, press star.

- 1: the list
- 2: trips, outings and things to do

### around-car: Call a car or taxi

Path: 2 3
Says: Call a car or taxi. For taxis and car services near you, press 1. For your saved car services, press 2. For Uber, press 3. To add a car service, press 4. To go back, press star.

- 1: taxis and car services near you
- 2: your saved car services
- 3: Uber
- 4: add a car service

## shop: Shopping

Path: 3
Says: Shopping. Say what you need, and I will find the best price. Or press 1 for a new order, 2 for your list, 3 for orders and packages, or 4 for stores and settings. To go back, press star.
Help: Nothing is ordered until you hear the total and confirm it.

- 1: place a new order
- 2: my list
- 3: my orders and packages
- 4: stores and settings

An item said with no brand gives choices, never one brand picked for the
caller: up to 4 at a time, each with its price and stores, "For {product},
{price} at {store}, press 1." 8 hears more. Saying what matters re-sorts
them: "the cheapest" (price of each piece), "the most popular" (most
reviews), "the best rated", or "good quality but not too expensive" (well
rated, then the lowest price). A number opens that product: 1 adds it to
the list, 2 orders it now, 9 goes back to the choices. Holders, cases and
other add-ons are left out unless asked for (`test/combined.test.js`).

Questions work here, at the welcome and in the assistant: "what sizes does
Pampers come in", "who makes Tide", "when did Heinz start", "which brand of
ketchup is the most popular", "compare Heinz and Hunt's ketchup", "is there a
recall on strollers". What is not on file goes to the assistant. Nothing here
says a food is kosher (`test/fixword.test.js`).

A shul is found by its name from the list of 4,467 shuls, with or without
Google Maps, by sound and by town (`src/shulfind.js`). When the name was not
surely heard: "Did you mean Zichron Yida, in Brooklyn? If yes, press 1." A
name in many places is read closest first, the plain name before longer ones
(`test/shulfind.test.js`, `scripts/shul-million.js`).

One wrong word is fixed by saying the right one ("Pampers", "no, Pampers",
"not members, Pampers"). When it is not clear which word, it asks. When
Dialjet is not sure of what it heard, it says it back with "If that is not
what you meant, press star."; star asks which word is wrong.

### shop-new: Place a new order

Path: 3 1
Says: New order. To say the item, press 1. To type a barcode, press 2. To order from your list, press 3. Or just say the item now. To go back, press star.

- 1: say the item
- 2: type a barcode
- 3: order from my list

### shop-list: My list

Path: 3 2
Says: My list, {count}. To hear it, press 1. To add an item, press 2. To remove an item, press 3. To order everything, press 4. To go back, press star.

- 1: hear it
- 2: add an item
- 3: remove an item
- 4: order everything

### shop-orders: My orders and packages

Path: 3 3
Says: My orders and packages. {orders}To hear where an order is, press 1. To cancel an order, press 2. {packages}To go back, press star.
Help: Nothing is ordered or canceled until you confirm it.

The packages list says each package and its key: "For the desk lamp, from
Amazon, out for delivery, expected today, press 1." A package says every
key that works for it at once (2 where it is now, 6 call the carrier, 7
the tracking number, 1 the email, 3 next, 4 the one before, 9 the list),
none hidden behind 0.

Packages and orders have one home: this screen. Key 3 reads the packages
found in your email (it is there when email is connected). Email, 3 opens
the same packages list, so the Email menu keeps its layout.

- 1: where is my order
- 2: cancel an order
- 3: packages found in your email (optional)

### shop-set: Stores and settings

Path: 3 4
Says: Stores and settings. To hear which stores I compare, press 1. To hear your Zinc balance, press 2. To go back, press star.

Stores near you are in Getting around, places nearby (one home for each thing). You can also just say "what is my Zinc balance" anywhere.

- 1: the stores I compare
- 2: your Zinc balance

## calls: Calls and contacts

Path: 4
Says: Calls and contacts. To call a business, press 1. To find a business phone number, press 2. To reach a company by chat, phone or email, without logging in, press 3. For your address book, press 4. To go back, press star.

- 1: call a business
- 2: find a business phone number
- 3: reach a company without logging in
- 4: your address book

### calls-call: Call a business

Path: 4 1
Says: Call a business. Say its name, like Main Street Pharmacy in Monsey. To go back, press star.

### calls-find: Find a business phone number

Path: 4 2
Says: Find a phone number. Say the business name. Add the town if you know it, like Main Street Pharmacy in Monsey. For a company that is not in one place, like an airline or a bank, just say its name. To find who a phone number belongs to, press 1. To go back, press star.
Help: Or just say the business name.

It reads the numbers it finds, and each one can be called with one key.

- 1: who a phone number belongs to

### calls-book: Address book

Path: 4 4
Says: Address book. To add a person or place, press 1. To hear your contacts and change or remove one, press 2. To hear a phone number you saved on your website, press 3. To go back, press star.

- 1: add a person or place
- 2: hear, change or remove a contact
- 3: hear a phone number

## today: Today

Path: 5
Says: Today is {date}. For the weather, press 1. For the markets and dollar rates, press 2. For your calendar, press 3. For your to-do list, press 4. For your notes, press 5. To go back, press star.

- 1: weather
- 2: markets and dollar rates
- 3: your calendar
- 4: your to-do list
- 5: your notes

The calendar, to-do list and notes are the same ones as in My phone on the
website. Or just say it from the main menu: "What do I have tomorrow?", "Add
dentist to my calendar, Tuesday at 3", "Take a note", "What is Avi's number?".
A new one is read back and saved only after pressing 1.

### today-calendar: Your calendar

Path: 5 3
Says: Your calendar. {what is coming} To hear another day, press 1. To add something, press 2. To remove something, press 3. For reminder calls, press 4. To go back, press star.

- 1: hear another day
- 2: add something
- 3: remove something
- 4: reminder calls

### today-remind: Your reminders

Path: 5 3 4
Says: Your reminders. {what is set} To add one, press 1. To remove one, press 2. Reminder calls are {on or off}. To turn them {off or on}, press 3. To go back, press star.

- 1: add a reminder
- 2: remove a reminder
- 3: turn reminder calls on or off

Dialjet rings the owner's phone at the time of a reminder (about 2 cents),
never on Shabbos or Yom Tov. By phone it can only ring the phone that is
calling, never a number that was typed or said. Or just say it: "Remind me to
call the school tomorrow at 3", "Wake me up at 7".

### today-todo: Your to-do list

Path: 5 4
Says: Your to-do list. {what is on it} To mark one done, press 1. To add something, press 2. To go back, press star.

- 1: mark one done
- 2: add something

### today-notes: Your notes

Path: 5 5
Says: Your notes. {how many} To hear them, press 1. To add a note, press 2. To go back, press star.

- 1: hear your notes
- 2: add a note
- 3: a login code (optional)

Login codes are off until the owner turns on "Hear codes by phone" on the
website (My phone, Authenticator). A code is read only to a trusted number,
and only after the confirmation PIN each time. Or just say "my login code
for Google".

## minyan: Minyan and zmanim

Path: 6
Says: Minyan and zmanim, near home. For the next minyan, press 1. For Shacharis, Mincha or Maariv, press 2, 3 or 4. For today's zmanim, press 5. To find a shul or another city, just say its name. For help and more choices, press 0. To go back, press star.
Help: Please call the shul to confirm times.

- 1: the next minyan
- 2: Shacharis
- 3: Mincha
- 4: Maariv
- 5: zmanim
- 6: a list of every shul (in help)
- 7: another city or ZIP code (in help)
- 9: type a shul's name (in help)

## money: Money

Path: 7
Needs: a linked bank (without one, 1 and 2 are left out, 3 is read only for bills on websites, and the menu ends with "More features can be turned on from your website.")
Says: Money. For your balances, press 1. For spending and recent activity, press 2. For bills and budget, press 3. To pay someone through your bank's own phone line, press 4. {agent}To go back, press star.
Help: Balances are read only. Dialjet never sends money.

A choice that is not set up is not read (flights without its key, the bank
choices without a linked bank); pressing it says what is off and "More
features can be turned on from your website." Bills on websites (the login
helper) are in 3, Bills and budget; there is no hidden key.

Balances, spending and bills ask for the confirmation PIN first. Key 5, an
agent like Shopasgo, is read only when agents are turned on.

- 1: balances
- 2: spending and recent activity
- 3: bills and budget
- 4: pay someone
- 5: help from an agent (optional)

### money-bal: Balances

Path: 7 1
Needs: a linked bank
Says: {totals}Balances. For every account, press 1. For one bank, press 2. By type, like checking or credit cards, press 3. To go back, press star.

- 1: every account
- 2: one bank
- 3: by type

### money-spend: Spending and recent activity

Path: 7 2
Needs: a linked bank
Says: Spending and recent activity. For this month's spending, press 1. For recent activity, press 2. For spending at one store, press 3. To ask a question about your money, press 4. To go back, press star.

- 1: this month's spending
- 2: recent activity
- 3: spending at one store
- 4: ask a question about your money

### money-bills: Bills and budget

Path: 7 3
Needs: a linked bank
Says: Bills and budget. For bills coming up, press 1. For your budget, press 2. For credit cards, what you owe and when it is due, press 3. To go back, press star.

- 1: bills coming up
- 2: your budget
- 3: credit cards

### money-pay: Pay someone

Path: 7 4
Says: Pay someone. Dialjet never sends money itself. To pay someone you saved, through Gelt or your bank, press 1. To call Gelt, press 2. To call your bank, press 3. To go back, press star.

- 1: someone you saved
- 2: call Gelt
- 3: call your bank

## help: Help

Path: 0
Says: Help. Email, 1. Getting around, 2. Shopping, 3. Calls and contacts, 4. Today, 5. Minyan and zmanim, 6. Money, 7. Star goes back, and star twice goes to the main menu. More features can be turned on from your website. To go back, press star.

One short level, under 20 seconds. Each menu's own 0 explains that menu.
