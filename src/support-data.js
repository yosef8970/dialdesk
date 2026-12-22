'use strict';
// Contact a company without logging in: our checked list.
//
// Every field below was read on the company's own website, on the page in
// src, on the date in last_verified. Leave a field empty ('') when that page
// does not say it: never fill one from memory. Phone menus change often, so
// phone_menu_steps is only filled when the company itself publishes them.
//   id, name, aliases (other ways people say it), category,
//   guest_chat_url (a chat the page says works without logging in),
//   direct_phone (10 digits, a human support line),
//   phone_menu_steps, support_email, callback (how to ask for one),
//   notes (said after the name, like an emergency line), last_verified, src,
//   from_search (true: the number came from a search and could not be read
//   on the company's own page from here; callers are told to double-check it,
//   src is the page to check it on, and last_verified stays empty).
//
// Checked December 17, 2026. The entries at the end, with an empty src, are
// ready to fill: their own contact pages could not be read from here, so
// they have no checked route yet and the phone searches the web for them
// instead. To fill one, copy each field from the company's own contact page
// and set src and last_verified to that page and the date you read it.

const C = (o) => ({ aliases: [], guest_chat_url: '', direct_phone: '', phone_menu_steps: '', support_email: '', callback: '', notes: '', last_verified: '2026-12-17', ...o });

const COMPANIES = [
  // Read December 22, 2026 by the chat browser itself (from GitHub, which
  // can open the site): the chat on the help site starts with topic
  // buttons; "Problem With My Order" offers "Yes! Connect to live agent"
  // with no sign-in ("Where is my Order" asks for one).
  C({ id: 'snapfish', name: 'Snapfish', aliases: ['snap fish', 'snapfish photos', 'snapfish prints'], category: 'photo prints and gifts', guest_chat_url: 'https://support.snapfish.com/', notes: 'In the chat, choose Problem With My Order, then Connect to live agent. Where is my Order needs a sign-in.', last_verified: '2026-12-22', src: 'https://support.snapfish.com/' }),
  C({ id: 'medicare', name: 'Medicare', aliases: ['medicare gov', '1 800 medicare'], category: 'health insurance', guest_chat_url: 'https://www.medicare.gov/talk-to-someone', direct_phone: '8006334227', notes: 'They answer 24 hours a day, 7 days a week, except some federal holidays', src: 'https://www.medicare.gov/talk-to-someone' }),
  C({ id: 'irs', name: 'the I R S', aliases: ['irs', 'i r s', 'internal revenue service', 'internal revenue'], category: 'taxes', direct_phone: '8008291040', notes: 'This is the line for individuals, 7 in the morning to 7 at night, local time', src: 'https://www.irs.gov/help/telephone-assistance' }),
  C({ id: 'njng', name: 'New Jersey Natural Gas', aliases: ['nj natural gas', 'njng', 'n j n g', 'new jersey natural gas', 'natural gas'], category: 'gas utility', direct_phone: '8002210051', notes: 'For a gas leak, leave the building first and call 8 0 0, 4 2 7, 5 3 2 5', src: 'https://www.njng.com/' }),
  C({ id: 'optimum', name: 'Optimum', aliases: ['optimum online', 'altice', 'cablevision'], category: 'cable, internet and phone', direct_phone: '9732306048', notes: 'This is their New Jersey line', src: 'https://www.optimum.net/support/contact-us/' }),
  C({ id: 'pseg', name: 'P S E and G', aliases: ['pseg', 'pse and g', 'p s e and g', 'p s e g', 'public service electric and gas', 'public service electric', 'public service'], category: 'electric and gas utility', direct_phone: '8004367734', notes: 'For a gas leak, leave the building first and call 8 0 0, 8 8 0, 7 7 3 4', src: 'https://nj.pseg.com/' }),
  C({ id: 'tmobile', name: 'T-Mobile', aliases: ['t mobile', 'tmobile', 'tee mobile'], category: 'cell phone', direct_phone: '8009378997', notes: 'Their live chat is only in their phone app', src: 'https://www.t-mobile.com/contact-us' }),
  C({ id: 'usps', name: 'the Post Office', aliases: ['usps', 'u s p s', 'post office', 'postal service', 'us postal service', 'united states postal service'], category: 'mail and packages', direct_phone: '8002758777', src: 'https://www.usps.com/help/contact-us.htm' }),
  C({ id: 'coned', name: 'Con Edison', aliases: ['con ed', 'coned', 'con edison', 'consolidated edison'], category: 'electric, gas and steam utility', direct_phone: '8007526633', notes: 'For a gas leak or carbon monoxide, leave the building first and call 9 1 1 or this same number', src: 'https://www.coned.com/en/contact-us' }),
  C({ id: 'oru', name: 'Orange and Rockland', aliases: ['o and r', 'orange and rockland', 'orange rockland', 'oru'], category: 'electric and gas utility', direct_phone: '8774344100', notes: 'For a gas leak, leave the building first and call 9 1 1 or 8 0 0, 5 3 3, 5 3 2 5', src: 'https://www.oru.com/en/contact-us' }),
  C({ id: 'jcpl', name: 'J C P and L', aliases: ['jcpl', 'jcp and l', 'j c p and l', 'j c p l', 'jersey central', 'jersey central power and light', 'jersey central power'], category: 'electric utility', direct_phone: '8006623115', notes: 'This is their Customer Care Center. To report a power outage, call 8 8 8, 5 4 4, 4 8 7 7', src: 'https://www.firstenergycorp.com/help/billingpayments/assistance_serviceprogram/jersey_central_powerlight.html' }),
  C({ id: 'ezpassnj', name: 'New Jersey E-ZPass', aliases: ['ez pass', 'e z pass', 'ezpass', 'e zpass', 'easy pass', 'nj ez pass', 'new jersey ez pass', 'new jersey e z pass'], category: 'tolls', direct_phone: '8882886865', notes: 'Their phone system is automated first, and it can connect you to a person', src: 'https://www.ezpassnj.com/en/home/index.shtml' }),
  C({ id: 'delta', name: 'Delta Air Lines', aliases: ['delta', 'delta airlines', 'delta air lines'], category: 'airline', direct_phone: '8002211212', notes: 'This is their reservations line', src: 'https://www.delta.com/us/en/need-help/overview' }),
  C({ id: 'walmart', name: 'Walmart', aliases: ['walmart', 'wal mart'], category: 'shopping', direct_phone: '8009256278', src: 'https://corporate.walmart.com/about/contact' }),
  C({ id: 'jetblue', name: 'JetBlue', aliases: ['jetblue', 'jet blue'], category: 'airline', direct_phone: '8005382583', notes: 'Their customer support line', src: 'https://www.jetblue.com/customer-assurance/customer-service-plan' }),
  // From a search (Gemini, December 2026), not yet read on their own page: callers hear "please double-check".
  C({ id: 'verizon', name: 'Verizon', aliases: ['verizon', 'verizon fios', 'fios', 'verizon wireless'], category: 'phone and internet', direct_phone: '8009220204', notes: 'This is their wireless line', from_search: true, last_verified: '', src: 'https://www.verizon.com/support/contact-us' }),
  C({ id: 'ups', name: 'U P S', aliases: ['ups', 'u p s', 'united parcel service', 'united parcel'], category: 'packages', direct_phone: '8007425877', from_search: true, last_verified: '', src: 'https://www.ups.com/us/en/support/contact-us' }),
  C({ id: 'njaw', name: 'New Jersey American Water', aliases: ['nj american water', 'new jersey american water', 'american water', 'njaw'], category: 'water utility', direct_phone: '8002721325', notes: 'They answer 24 hours a day for emergencies', last_verified: '2026-12-17', src: 'https://www.amwater.com/njaw/' }),
  C({ id: 'xfinity', name: 'Xfinity', aliases: ['xfinity', 'comcast', 'comcast xfinity'], category: 'cable and internet', direct_phone: '8009346489', last_verified: '2026-12-20', src: 'https://www.xfinity.com/support/contact-us' }),
  C({ id: 'ezpassny', name: 'New York E-ZPass', aliases: ['new york ez pass', 'ny ez pass', 'new york e z pass', 'new york e zpass', 'ez pass new york', 'e z pass new york'], category: 'tolls', direct_phone: '8003338655', from_search: true, last_verified: '', src: 'https://www.e-zpassny.com/tbm/ways-to-pay' }),
  C({ id: 'united', name: 'United Airlines', aliases: ['united airlines', 'united air lines', 'united'], category: 'airline', direct_phone: '8008648331', from_search: true, last_verified: '', src: 'https://www.united.com/en/us/fly/help/contact-reservations.html' }),
  C({ id: 'ssa', name: 'Social Security', aliases: ['social security', 'social security administration', 's s a'], category: 'government benefits', direct_phone: '8007721213', from_search: true, last_verified: '', src: 'https://www.ssa.gov/agency/contact/phone.html' }),
  C({ id: 'fedex', name: 'FedEx', aliases: ['fed ex', 'federal express', 'fedx'], category: 'packages', direct_phone: '8004633339', src: 'https://www.fedex.com/en-us/customer-support.html' }),

  // Ready to fill: no checked route yet (see the note at the top).
  ...[
    ['amazon', 'Amazon', ['amazon', 'amazon com'], 'shopping'],
  ].map(([id, name, aliases, category]) => C({ id, name, aliases, category, last_verified: '', src: '' })),
];

module.exports = { COMPANIES };
