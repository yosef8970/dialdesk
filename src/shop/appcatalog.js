'use strict';
// Well-known apps that also work as a website on a computer. Used by the
// public page (/apps, src/shop/pages.js) and by "Add well-known apps" in the
// private App Center (src/shop/apps.js). Names and official addresses only:
// no company's logo. Practical apps only.
const CATALOG = [
  ['Getting around', [
    ['Google Maps', 'https://www.google.com/maps', 'Directions, traffic and places'],
    ['Waze', 'https://www.waze.com/live-map', 'Live traffic map'],
    ['Uber', 'https://m.uber.com/', 'Order a ride'],
    ['Lyft', 'https://ride.lyft.com/', 'Order a ride'],
    ['ParkMobile', 'https://parkmobile.io/', 'Pay for parking'],
  ]],
  ['Email, calendar and files', [
    ['Gmail', 'https://mail.google.com/', 'Email'],
    ['Outlook', 'https://outlook.live.com/', 'Email'],
    ['Google Calendar', 'https://calendar.google.com/', 'Your appointments'],
    ['Google Drive', 'https://drive.google.com/', 'Your files'],
    ['Dropbox', 'https://www.dropbox.com/', 'Your files'],
  ]],
  ['Calls and meetings', [
    ['SmartList', 'https://smartlistlocal.com/', 'Community phone book'],
    ['Google Voice', 'https://voice.google.com/', 'Calls, texts and voicemail'],
    ['Zoom', 'https://app.zoom.us/wc', 'Join a meeting in the browser'],
  ]],
  ['Shopping and deliveries', [
    ['Amazon', 'https://www.amazon.com/', 'Shopping'],
    ['Walmart', 'https://www.walmart.com/', 'Shopping and groceries'],
    ['Instacart', 'https://www.instacart.com/', 'Groceries delivered'],
    ['USPS', 'https://www.usps.com/', 'Mail and packages'],
    ['UPS', 'https://www.ups.com/', 'Packages'],
    ['FedEx', 'https://www.fedex.com/', 'Packages'],
  ]],
  ['Banks and cards', [
    ['Chase', 'https://www.chase.com/', 'Balances, transfers and bills'],
    ['Bank of America', 'https://www.bankofamerica.com/', 'Balances, transfers and bills'],
    ['Wells Fargo', 'https://www.wellsfargo.com/', 'Balances, transfers and bills'],
    ['Citi', 'https://www.citi.com/', 'Balances, transfers and bills'],
    ['Capital One', 'https://www.capitalone.com/', 'Balances, transfers and bills'],
    ['TD Bank', 'https://www.td.com/us/en/personal-banking', 'Balances, transfers and bills'],
    ['PNC Bank', 'https://www.pnc.com/', 'Balances, transfers and bills'],
    ['U.S. Bank', 'https://www.usbank.com/', 'Balances, transfers and bills'],
    ['M&T Bank', 'https://www.mtb.com/', 'Balances, transfers and bills'],
    ['Citizens Bank', 'https://www.citizensbank.com/', 'Balances, transfers and bills'],
    ['Santander', 'https://www.santanderbank.com/', 'Balances, transfers and bills'],
    ['Valley Bank', 'https://www.valley.com/', 'Balances, transfers and bills'],
    ['American Express', 'https://www.americanexpress.com/', 'Your card account'],
    ['Discover', 'https://www.discover.com/', 'Your card account'],
  ]],
  ['Money and everyday tools', [
    ['PayPal', 'https://www.paypal.com/', 'Pay and get paid'],
    ['Google Translate', 'https://translate.google.com/', 'Translate words and pages'],
  ]],
];
// What to know about checks: said the same on both pages.
const CHECKS = 'Most banks take a photo of a check only in their phone app, not on their website. Without a smartphone, you can deposit a check at the bank\'s ATM or branch, and many banks also accept checks by mail. For a business account, ask your bank about a desktop check scanner (called remote deposit), which works from a computer.';
module.exports = { CATALOG, CHECKS };
