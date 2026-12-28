'use strict';
// Made from MENUS.md by scripts/build-menus.js. Do not edit by hand.
module.exports = [
 {
  "id": "main",
  "name": "Main menu",
  "path": [],
  "says": "Good {morning}, and welcome to Dialjet. How may I help? Say what you need, or press a key.{after 3 seconds of quiet, or on 0: Here are your choices. Email, 1. Getting around, 2. Shopping, 3. Calls and contacts, 4. Today, 5. Minyan and zmanim, 6. Money, 7. Help, 0. Or just say what you need, like Mincha near home, or when did Avi email me.}",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "email, packages and letters"
   },
   {
    "key": "2",
    "what": "getting around"
   },
   {
    "key": "3",
    "what": "shopping"
   },
   {
    "key": "4",
    "what": "calls and contacts"
   },
   {
    "key": "5",
    "what": "today"
   },
   {
    "key": "6",
    "what": "minyan and zmanim"
   },
   {
    "key": "7",
    "what": "money"
   },
   {
    "key": "0",
    "what": "help"
   }
  ]
 },
 {
  "id": "email",
  "name": "Email",
  "path": [
   "1"
  ],
  "says": "You have {count} new emails. To hear them, press 1. To write an email, press 2. To track your packages, press 3. To find emails from someone, press 4. For folders, press 5. To send a letter by mail or fax, press 6.{more} To go back, press star.",
  "help": "On an email, 1 is a summary and 2 reads it all.",
  "needs": "email",
  "keys": [
   {
    "key": "1",
    "what": "new emails"
   },
   {
    "key": "2",
    "what": "write an email"
   },
   {
    "key": "3",
    "what": "your packages"
   },
   {
    "key": "4",
    "what": "find emails from someone"
   },
   {
    "key": "5",
    "what": "your folders"
   },
   {
    "key": "6",
    "what": "send a letter by mail or fax"
   },
   {
    "key": "7",
    "what": "continue where you left off",
    "optional": true
   },
   {
    "key": "8",
    "what": "account alerts",
    "optional": true
   }
  ]
 },
 {
  "id": "around",
  "name": "Getting around",
  "path": [
   "2"
  ],
  "says": "Getting around. For directions, press 1. For places nearby, and trips and outings, press 2. To call a car or taxi, press 3. For flights, press 4. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "directions"
   },
   {
    "key": "2",
    "what": "places nearby"
   },
   {
    "key": "3",
    "what": "call a car or taxi"
   },
   {
    "key": "4",
    "what": "flights"
   }
  ]
 },
 {
  "id": "around-dir",
  "name": "Directions",
  "path": [
   "2",
   "1"
  ],
  "says": "Directions. Where do you want to go? Say the place or the address, like ShopRite in Lakewood. For your saved trip, press 1. To start from somewhere other than home, press 2. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "your saved trip"
   },
   {
    "key": "2",
    "what": "start from somewhere else"
   }
  ]
 },
 {
  "id": "around-near",
  "name": "Places nearby",
  "path": [
   "2",
   "2"
  ],
  "says": "Places nearby. What are you looking for? Say it, like gas, a pharmacy or kosher pizza. For the list, press 1. For trips, outings and things to do, press 2. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "the list"
   },
   {
    "key": "2",
    "what": "trips, outings and things to do"
   }
  ]
 },
 {
  "id": "around-car",
  "name": "Call a car or taxi",
  "path": [
   "2",
   "3"
  ],
  "says": "Call a car or taxi. For taxis and car services near you, press 1. For your saved car services, press 2. For Uber, press 3. To add a car service, press 4. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "taxis and car services near you"
   },
   {
    "key": "2",
    "what": "your saved car services"
   },
   {
    "key": "3",
    "what": "Uber"
   },
   {
    "key": "4",
    "what": "add a car service"
   }
  ]
 },
 {
  "id": "shop",
  "name": "Shopping",
  "path": [
   "3"
  ],
  "says": "Shopping. Say what you need, and I will find the best price. Or press 1 for a new order, 2 for your list, 3 for orders and packages, or 4 for stores and settings. To go back, press star.",
  "help": "Nothing is ordered until you hear the total and confirm it.",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "place a new order"
   },
   {
    "key": "2",
    "what": "my list"
   },
   {
    "key": "3",
    "what": "my orders and packages"
   },
   {
    "key": "4",
    "what": "stores and settings"
   }
  ]
 },
 {
  "id": "shop-new",
  "name": "Place a new order",
  "path": [
   "3",
   "1"
  ],
  "says": "New order. To say the item, press 1. To type a barcode, press 2. To order from your list, press 3. Or just say the item now. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "say the item"
   },
   {
    "key": "2",
    "what": "type a barcode"
   },
   {
    "key": "3",
    "what": "order from my list"
   }
  ]
 },
 {
  "id": "shop-list",
  "name": "My list",
  "path": [
   "3",
   "2"
  ],
  "says": "My list, {count}. To hear it, press 1. To add an item, press 2. To remove an item, press 3. To order everything, press 4. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "hear it"
   },
   {
    "key": "2",
    "what": "add an item"
   },
   {
    "key": "3",
    "what": "remove an item"
   },
   {
    "key": "4",
    "what": "order everything"
   }
  ]
 },
 {
  "id": "shop-orders",
  "name": "My orders and packages",
  "path": [
   "3",
   "3"
  ],
  "says": "My orders and packages. {orders}To hear where an order is, press 1. To cancel an order, press 2. {packages}To go back, press star.",
  "help": "Nothing is ordered or canceled until you confirm it.",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "where is my order"
   },
   {
    "key": "2",
    "what": "cancel an order"
   },
   {
    "key": "3",
    "what": "packages found in your email",
    "optional": true
   }
  ]
 },
 {
  "id": "shop-set",
  "name": "Stores and settings",
  "path": [
   "3",
   "4"
  ],
  "says": "Stores and settings. To hear which stores I compare, press 1. To hear your Zinc balance, press 2. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "the stores I compare"
   },
   {
    "key": "2",
    "what": "your Zinc balance"
   }
  ]
 },
 {
  "id": "calls",
  "name": "Calls and contacts",
  "path": [
   "4"
  ],
  "says": "Calls and contacts. To call a business, press 1. To find a business phone number, press 2. To reach a company by chat, phone or email, without logging in, press 3. For your address book, press 4. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "call a business"
   },
   {
    "key": "2",
    "what": "find a business phone number"
   },
   {
    "key": "3",
    "what": "reach a company without logging in"
   },
   {
    "key": "4",
    "what": "your address book"
   }
  ]
 },
 {
  "id": "calls-call",
  "name": "Call a business",
  "path": [
   "4",
   "1"
  ],
  "says": "Call a business. Say its name, like Main Street Pharmacy in Monsey. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": []
 },
 {
  "id": "calls-find",
  "name": "Find a business phone number",
  "path": [
   "4",
   "2"
  ],
  "says": "Find a phone number. Say the business name. Add the town if you know it, like Main Street Pharmacy in Monsey. For a company that is not in one place, like an airline or a bank, just say its name. To find who a phone number belongs to, press 1. To go back, press star.",
  "help": "Or just say the business name.",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "who a phone number belongs to"
   }
  ]
 },
 {
  "id": "calls-book",
  "name": "Address book",
  "path": [
   "4",
   "4"
  ],
  "says": "Address book. To add a person or place, press 1. To hear your contacts and change or remove one, press 2. To hear a phone number you saved on your website, press 3. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "add a person or place"
   },
   {
    "key": "2",
    "what": "hear, change or remove a contact"
   },
   {
    "key": "3",
    "what": "hear a phone number"
   }
  ]
 },
 {
  "id": "today",
  "name": "Today",
  "path": [
   "5"
  ],
  "says": "Today is {date}. For the weather, press 1. For the markets and dollar rates, press 2. For your calendar, press 3. For your to-do list, press 4. For your notes, press 5. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "weather"
   },
   {
    "key": "2",
    "what": "markets and dollar rates"
   },
   {
    "key": "3",
    "what": "your calendar"
   },
   {
    "key": "4",
    "what": "your to-do list"
   },
   {
    "key": "5",
    "what": "your notes"
   }
  ]
 },
 {
  "id": "today-calendar",
  "name": "Your calendar",
  "path": [
   "5",
   "3"
  ],
  "says": "Your calendar. {what is coming} To hear another day, press 1. To add something, press 2. To remove something, press 3. For reminder calls, press 4. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "hear another day"
   },
   {
    "key": "2",
    "what": "add something"
   },
   {
    "key": "3",
    "what": "remove something"
   },
   {
    "key": "4",
    "what": "reminder calls"
   }
  ]
 },
 {
  "id": "today-remind",
  "name": "Your reminders",
  "path": [
   "5",
   "3",
   "4"
  ],
  "says": "Your reminders. {what is set} To add one, press 1. To remove one, press 2. Reminder calls are {on or off}. To turn them {off or on}, press 3. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "add a reminder"
   },
   {
    "key": "2",
    "what": "remove a reminder"
   },
   {
    "key": "3",
    "what": "turn reminder calls on or off"
   }
  ]
 },
 {
  "id": "today-todo",
  "name": "Your to-do list",
  "path": [
   "5",
   "4"
  ],
  "says": "Your to-do list. {what is on it} To mark one done, press 1. To add something, press 2. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "mark one done"
   },
   {
    "key": "2",
    "what": "add something"
   }
  ]
 },
 {
  "id": "today-notes",
  "name": "Your notes",
  "path": [
   "5",
   "5"
  ],
  "says": "Your notes. {how many} To hear them, press 1. To add a note, press 2. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "hear your notes"
   },
   {
    "key": "2",
    "what": "add a note"
   },
   {
    "key": "3",
    "what": "a login code",
    "optional": true
   }
  ]
 },
 {
  "id": "minyan",
  "name": "Minyan and zmanim",
  "path": [
   "6"
  ],
  "says": "Minyan and zmanim, near home. For the next minyan, press 1. For Shacharis, Mincha or Maariv, press 2, 3 or 4. For today's zmanim, press 5. To find a shul or another city, just say its name. For help and more choices, press 0. To go back, press star.",
  "help": "Please call the shul to confirm times.",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "the next minyan"
   },
   {
    "key": "2",
    "what": "Shacharis"
   },
   {
    "key": "3",
    "what": "Mincha"
   },
   {
    "key": "4",
    "what": "Maariv"
   },
   {
    "key": "5",
    "what": "zmanim"
   },
   {
    "key": "6",
    "what": "a list of every shul",
    "inHelp": true
   },
   {
    "key": "7",
    "what": "another city or ZIP code",
    "inHelp": true
   },
   {
    "key": "9",
    "what": "type a shul's name",
    "inHelp": true
   }
  ]
 },
 {
  "id": "money",
  "name": "Money",
  "path": [
   "7"
  ],
  "says": "Money. For your balances, press 1. For spending and recent activity, press 2. For bills and budget, press 3. To pay someone through your bank's own phone line, press 4. {agent}To go back, press star.",
  "help": "Balances are read only. Dialjet never sends money.",
  "needs": "a linked bank (without one, 1 and 2 are left out, 3 is read only for bills on websites, and the menu ends with \"More features can be turned on from your website.\")",
  "keys": [
   {
    "key": "1",
    "what": "balances"
   },
   {
    "key": "2",
    "what": "spending and recent activity"
   },
   {
    "key": "3",
    "what": "bills and budget"
   },
   {
    "key": "4",
    "what": "pay someone"
   },
   {
    "key": "5",
    "what": "help from an agent",
    "optional": true
   }
  ]
 },
 {
  "id": "money-bal",
  "name": "Balances",
  "path": [
   "7",
   "1"
  ],
  "says": "{totals}Balances. For every account, press 1. For one bank, press 2. By type, like checking or credit cards, press 3. To go back, press star.",
  "help": "",
  "needs": "a linked bank",
  "keys": [
   {
    "key": "1",
    "what": "every account"
   },
   {
    "key": "2",
    "what": "one bank"
   },
   {
    "key": "3",
    "what": "by type"
   }
  ]
 },
 {
  "id": "money-spend",
  "name": "Spending and recent activity",
  "path": [
   "7",
   "2"
  ],
  "says": "Spending and recent activity. For this month's spending, press 1. For recent activity, press 2. For spending at one store, press 3. To ask a question about your money, press 4. To go back, press star.",
  "help": "",
  "needs": "a linked bank",
  "keys": [
   {
    "key": "1",
    "what": "this month's spending"
   },
   {
    "key": "2",
    "what": "recent activity"
   },
   {
    "key": "3",
    "what": "spending at one store"
   },
   {
    "key": "4",
    "what": "ask a question about your money"
   }
  ]
 },
 {
  "id": "money-bills",
  "name": "Bills and budget",
  "path": [
   "7",
   "3"
  ],
  "says": "Bills and budget. For bills coming up, press 1. For your budget, press 2. For credit cards, what you owe and when it is due, press 3. To go back, press star.",
  "help": "",
  "needs": "a linked bank",
  "keys": [
   {
    "key": "1",
    "what": "bills coming up"
   },
   {
    "key": "2",
    "what": "your budget"
   },
   {
    "key": "3",
    "what": "credit cards"
   }
  ]
 },
 {
  "id": "money-pay",
  "name": "Pay someone",
  "path": [
   "7",
   "4"
  ],
  "says": "Pay someone. Dialjet never sends money itself. To pay someone you saved, through Gelt or your bank, press 1. To call Gelt, press 2. To call your bank, press 3. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": [
   {
    "key": "1",
    "what": "someone you saved"
   },
   {
    "key": "2",
    "what": "call Gelt"
   },
   {
    "key": "3",
    "what": "call your bank"
   }
  ]
 },
 {
  "id": "help",
  "name": "Help",
  "path": [
   "0"
  ],
  "says": "Help. Email, 1. Getting around, 2. Shopping, 3. Calls and contacts, 4. Today, 5. Minyan and zmanim, 6. Money, 7. Star goes back, and star twice goes to the main menu. More features can be turned on from your website. To go back, press star.",
  "help": "",
  "needs": "",
  "keys": []
 }
];
