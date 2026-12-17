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
//   notes (said after the name, like an emergency line), last_verified, src.
//
// Checked December 17, 2026. Not on the list yet, because their contact
// pages could not be read: Verizon, JCP&L, UPS, AT&T, NJ MVC, Social
// Security. For those the phone searches the web instead.

const C = (o) => ({ aliases: [], guest_chat_url: '', direct_phone: '', phone_menu_steps: '', support_email: '', callback: '', notes: '', last_verified: '2026-12-17', ...o });

const COMPANIES = [
  C({ id: 'medicare', name: 'Medicare', aliases: ['medicare gov', '1 800 medicare'], category: 'health insurance', guest_chat_url: 'https://www.medicare.gov/talk-to-someone', direct_phone: '8006334227', notes: 'They answer 24 hours a day, 7 days a week, except some federal holidays', src: 'https://www.medicare.gov/talk-to-someone' }),
  C({ id: 'irs', name: 'the I R S', aliases: ['irs', 'i r s', 'internal revenue service', 'internal revenue'], category: 'taxes', direct_phone: '8008291040', notes: 'This is the line for individuals, 7 in the morning to 7 at night, local time', src: 'https://www.irs.gov/help/telephone-assistance' }),
  C({ id: 'njng', name: 'New Jersey Natural Gas', aliases: ['nj natural gas', 'njng', 'n j n g', 'new jersey natural gas', 'natural gas'], category: 'gas utility', direct_phone: '8002210051', notes: 'For a gas leak, leave the building first and call 8 0 0, 4 2 7, 5 3 2 5', src: 'https://www.njng.com/' }),
  C({ id: 'optimum', name: 'Optimum', aliases: ['optimum online', 'altice', 'cablevision'], category: 'cable, internet and phone', direct_phone: '9732306048', notes: 'This is their New Jersey line', src: 'https://www.optimum.net/support/contact-us/' }),
  C({ id: 'pseg', name: 'P S E and G', aliases: ['pseg', 'pse and g', 'p s e and g', 'p s e g', 'public service electric and gas', 'public service electric', 'public service'], category: 'electric and gas utility', direct_phone: '8004367734', notes: 'For a gas leak, leave the building first and call 8 0 0, 8 8 0, 7 7 3 4', src: 'https://nj.pseg.com/' }),
  C({ id: 'tmobile', name: 'T-Mobile', aliases: ['t mobile', 'tmobile', 'tee mobile'], category: 'cell phone', direct_phone: '8009378997', notes: 'Their live chat is only in their phone app', src: 'https://www.t-mobile.com/contact-us' }),
  C({ id: 'usps', name: 'the Post Office', aliases: ['usps', 'u s p s', 'post office', 'postal service', 'us postal service', 'united states postal service'], category: 'mail and packages', direct_phone: '8002758777', src: 'https://www.usps.com/help/contact-us.htm' }),
  C({ id: 'fedex', name: 'FedEx', aliases: ['fed ex', 'federal express', 'fedx'], category: 'packages', direct_phone: '8004633339', src: 'https://www.fedex.com/en-us/customer-support.html' }),
];

module.exports = { COMPANIES };
