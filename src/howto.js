'use strict';
// "How can I ... without a smartphone?" Ready answers, free, with no AI:
// My phone, Ask (src/shop/phoneapps.js), and by phone (src/ivr.js).
// Each: [question, extra words people use, answer, app in My phone].
// Plain words that can be read on a page or spoken. Anything not here goes
// to the Dialjet assistant (src/ask.js), if the owner connected the AI key.
// Checked December 28, 2026. No phone numbers of other companies here, so
// none can go out of date.
const LIST = [
  ['How can I create an email address without a smartphone?', 'make open new gmail email account sign up proton outlook address', 'On a computer, open proton.me and choose the free account. Proton does not need your phone number: if it asks whether you are a person, choose the picture puzzle or another email address. Gmail also works on a computer, at gmail.com, but Google may ask for a phone number that can get a code.', ''],
  ['How can I scan a QR code without a smartphone?', 'read qr code square barcode picture scanner upload', 'Open QR reader in My phone, on your Dialjet website. Choose a picture of the code, paste a screenshot, or hold the paper up to your computer\'s camera. It reads the code on your own computer and shows you what it says before anything opens.', 'qr'],
  ['How can I make a QR code?', 'create my own qr code print', 'Open QR reader in My phone, on your Dialjet website, and go to Make a code. Type the words or web address, and print the page.', 'qr'],
  ['How do I get login codes without a smartphone?', 'authenticator app two factor 2 step verification 2fa six digit code google authenticator proton pass security', 'Open Authenticator in My phone, on your Dialjet website. On the other website choose "authenticator app". Then upload the picture of its QR code, or type its setup key. Your 6 digit codes show in Authenticator. They stay only on that computer. To hear them when you call, turn on By phone there and read what it says first. Keep the website\'s backup codes on paper too.', 'auth'],
  ['Can I use Proton Pass or Proton Authenticator without a smartphone?', 'proton password manager', 'Yes, on a computer. Proton Authenticator is a free program for Windows, Mac and Linux, and Proton Pass works in the browser. They are Proton\'s own programs, so they open on Proton\'s website, proton.me. Dialjet\'s own Authenticator, in My phone, makes the same kind of codes.', 'auth'],
  ['How can I get a code by phone call instead of a text?', 'verification code text message sms landline voice call me', 'When a website offers to text a code, look for "Call me", "Get a call" or "Try another way". Many banks and large companies can say the code in a call to a regular phone. If there is no such choice, look for "authenticator app" or "email me a code", or call the company.', 'auth'],
  ['What are backup codes and how do I use them?', 'lost phone locked out recovery codes google', 'Backup codes are one-time codes that a website gives you to print. Google has them in your Google Account, under Security, 2-Step Verification. Keep the paper in a safe place. When you sign in, choose "Try another way" and type one code. Each code works one time.', ''],
  ['How can I get reminders on a flip phone?', 'remind me reminder call alarm notification regular phone landline', 'Open Reminders in My phone, turn on reminder calls and choose your phone. The first time, call Dialjet from that phone, press 5, 3, 4, then 3. Dialjet rings your phone at the time you chose and says the reminder. You can also call Dialjet and press 5, 3, then 4. Each call costs about 2 cents. It never calls on Shabbos or Yom Tov.', 'rem'],
  ['How can I get a wake-up call?', 'alarm clock wake me up morning', 'Open Reminders in My phone and choose Wake-up call, or call Dialjet and say "wake me up at 7". Your phone rings at that time. Reminder calls must be turned on first.', 'rem'],
  ['How can I be reminded to take medicine?', 'pills medication reminder daily', 'Open Reminders in My phone, choose Medicine, set the time and Every day. Your regular phone rings. It does not call on Shabbos or Yom Tov, so please use something else for those days, and do not depend on it alone for medicine that you must not miss.', 'rem'],
  ['How can I remember birthdays and yahrzeits?', 'birthday anniversary yahrzeit hebrew date remember', 'Open Birthdays in My phone and add the name and date. Choose the Hebrew or the English date. With reminder calls on, your phone rings that morning, and for a yahrzeit the day before.', 'days'],
  ['How can I get driving directions without a smartphone?', 'maps gps waze navigation route drive', 'Open Maps in My phone and type where you are going, then print the page. By phone, call Dialjet and press 2, then 1, and it reads the way step by step. For the car, a regular GPS device from a store works with no phone.', 'maps'],
  ['How can I get a taxi or Uber without a smartphone?', 'ride car service lyft order cab', 'By phone, call Dialjet and press 2, then 3, for car services near you. Uber has a phone line for rides, with the number on uber.com. Uber also opens on a computer, at m.uber.com. Your local car service takes regular calls.', ''],
  ['How can I pay for parking without a smartphone?', 'parkmobile parking meter pay by phone app', 'Look at the parking sign or meter for a phone number. ParkMobile has an automated phone line, and its number is on the sign. You need the zone number, your plate and a card. Many meters also take coins or a card. You can also pay on a computer at parkmobile.io.', ''],
  ['How can I deposit a check without a smartphone?', 'bank check deposit mobile deposit', 'Take it to a branch or to your bank\'s cash machine, or mail it to the bank. A few banks also take check pictures on their website from a computer: ask yours for "remote deposit". Dialjet cannot deposit a check, since only your bank can.', 'bank'],
  ['How can I check my bank balance without a smartphone?', 'bank account money balance see', 'Open Bank in My phone after you link your bank, or call Dialjet and press 7, then 1. Your bank\'s own website and phone line work too. Dialjet can only read: it cannot move money.', 'bank'],
  ['How can I send Zelle without a smartphone?', 'zelle send money pay person', 'Sign in to your own bank\'s website on a computer and look for "Send money with Zelle", if your bank has it there. Send only to people you know, because Zelle payments usually cannot be taken back.', 'bank'],
  ['How can I pay a bill without a smartphone?', 'pay bills electric gas water phone credit card', 'Most companies let you pay on their website, by their automated phone line, or by mail. The number and web address are on the bill. Your bank\'s website can also send bill payments.', 'bank'],
  ['How can I get a boarding pass without a smartphone?', 'airplane flight ticket check in airport boarding pass', 'Check in on the airline\'s website and print the pass if it offers that. If not, get a paper pass at the kiosk or the counter in the airport. Come a little early, and ask your airline before you fly, since the rules differ.', ''],
  ['How can I use tickets that are only on a phone?', 'digital ticket mobile ticket event museum train', 'Call or email the place and ask for a paper ticket, or to leave it at the ticket window. Many tickets also come by email and can be printed. Bring a photo ID.', ''],
  ['How can I track a package without a smartphone?', 'package delivery ups fedex usps amazon where is my order', 'Open Packages in My phone, or call Dialjet and press 1, then 3: it finds your packages in your shipping emails. On a computer, type the tracking number on the website of UPS, FedEx or USPS.', ''],
  ['How can I shop online without a smartphone?', 'buy order amazon walmart groceries store', 'Open Shopping in My phone. Search for an item, see the prices at different stores, add it to your cart and check out, all in one place.', 'shop'],
  ['How can I use coupons without a store\'s app?', 'digital coupons store app discount loyalty', 'Many stores let you add digital coupons on their website from a computer, to the phone number on your store card. Then type that number at the checkout. You can also ask at customer service for the digital price.', ''],
  ['How can I see a menu that is only a QR code?', 'restaurant menu qr', 'Ask for a printed menu. Restaurants usually have one or can read it to you. At home, a picture of the code can be read in QR reader, in My phone.', 'qr'],
  ['How can I send a text message without a smartphone?', 'text sms message send', 'A regular flip phone sends texts with its number keys. From a computer, email works for most things. Dialjet cannot send texts.', 'mail'],
  ['How can I get my email without a smartphone?', 'read email check mail gmail phone', 'Open Email in My phone, or call Dialjet and press 1: it reads your emails to you, and you can answer by voice.', 'mail'],
  ['How can I send an email by phone?', 'write email voice dictate', 'Call Dialjet, press 1, then 2. Say who it is for and say your email. It reads it back, and nothing is sent until you confirm.', 'mail'],
  ['How do I attach a file to an email?', 'attachment document picture send file', 'On a computer, in your email website, press the paper clip and choose the file. By phone, Dialjet can attach a file from an email that you got.', 'mail'],
  ['How can I take a picture of a document without a smartphone?', 'scan paper scanner document pdf copy', 'A home printer with a scanner makes a PDF on your computer. Libraries, copy shops and shipping stores scan papers too, and send them to your email. A regular digital camera also works.', 'photos'],
  ['How can I sign a paper that came by email?', 'signature docusign esign sign document', 'On a computer, open the link in the email and follow the steps. You can type your name as the signature. Open it only if you expected it. Or print it, sign it, and scan or fax it back.', ''],
  ['How can I send a fax or a letter?', 'fax mail letter send', 'Call Dialjet and press 1, then 6. Say what you want to write, hear it back, and confirm. It must be connected once on your website.', ''],
  ['How can I keep my passwords safe without a smartphone?', 'password manager passwords remember', 'Use a different password for each website. A notebook in a locked place is fine. A password manager in your computer\'s browser also works. Dialjet never keeps your passwords.', ''],
  ['How can I save phone numbers?', 'contacts address book phone number save', 'Open Contacts in My phone. You can hear a number when you are out: call Dialjet and say "what is Moshe\'s number".', 'people'],
  ['How can I keep a calendar?', 'appointments schedule calendar plan', 'Open Calendar in My phone, or call Dialjet and press 5, then 3. With reminder calls on, your phone rings before each appointment.', 'cal'],
  ['How can I write notes when I am out?', 'note memo record remember', 'Call Dialjet and press 5, then 5. Say your note. It is saved with your notes on your website.', 'notes'],
  ['How can I see the weather?', 'forecast rain snow temperature', 'Open Weather in My phone, or call Dialjet and press 5, then 1.', 'weather'],
  ['How can I hear zmanim and candle lighting times?', 'zmanim shkia candle lighting shabbos sunset times', 'Open Zmanim in My phone, or call Dialjet and press 6. The times are for your home ZIP code.', 'zmanim'],
  ['How can I convert a Hebrew date to an English date?', 'hebrew date convert calendar english', 'Open Converter in My phone and choose the day. It shows the Hebrew date. Birthdays, in My phone, follows the Hebrew date each year.', 'conv'],
  ['How can I convert measurements?', 'inches centimeters pounds kilos cups ounces miles kilometers celsius', 'Open Converter in My phone. It changes inches, pounds, cups, miles and degrees, and works out a tip.', 'conv'],
  ['How can I keep track of what I spend?', 'budget expenses money spending track', 'Open Spending in My phone and type what you spent. It adds up each month. If your bank is linked, Bank shows your charges by itself.', 'spend'],
  ['How can I make a shopping list?', 'grocery list items buy', 'Open Shopping in My phone and add items to your cart, or open Lists for a list that you print and take along.', 'shop'],
  ['How can I join a Zoom meeting without a smartphone?', 'zoom meeting video conference call in dial', 'Look in the invitation for "Dial by your location". Call that number from any phone and type the meeting number, then pound. On a computer, it opens in the browser.', ''],
  ['How can I see a doctor\'s portal without a smartphone?', 'mychart patient portal test results doctor', 'The portal opens on a computer. Ask the office for its web address and a sign-up letter. You can always ask for results by phone or on paper.', ''],
  ['How can I refill a prescription without an app?', 'pharmacy refill prescription medicine cvs walgreens', 'Call the pharmacy\'s number on the label. The automated line asks for the prescription number and takes the refill.', ''],
  ['How can I pay tolls without a smartphone?', 'ezpass e-zpass toll road', 'An E-ZPass tag works by itself. You can manage the account on its website, by phone or by mail. The phone number is on your statement.', ''],
  ['How can I take the bus or train without a smartphone?', 'subway bus transit ticket omny fare', 'Tap a bank card that has the tap sign, or buy a card or paper ticket at a machine or a store. By phone, Dialjet reads bus and train directions: press 2, then 1.', 'maps'],
  ['How can I find a store\'s phone number or hours?', 'business hours open number find place', 'Call Dialjet and say "call ShopRite" or "what time does ShopRite close". It finds the place near you.', ''],
  ['What if a website says I must download an app?', 'app only download app required no smartphone', 'Look for "Continue in browser" or "Use the website". If there is none, call the company and say that you have no smartphone. Banks, doctors and government offices have another way for you.', ''],
  ['How can I use an app that works only on a smartphone?', 'install android iphone app store computer', 'An app made only for smartphones does not run here. Ask the company for its website, a phone line or a paper form. Many of the same things are already in My phone, in the App Store.', 'store'],
  ['Which apps are in the App Store?', 'app store apps list what can i get', 'Email, Contacts, Calendar, Reminders, Maps, Weather, Zmanim, Notes, To do, Lists, Shopping, Bank, Voicemail, QR reader, Authenticator, Birthdays, Converter, Spending, Learning, Photos, Packages, Wallet, Recorder, Player, Health, Translate, Stocks and Puzzles. Dialjet made them all. There are no videos, no chats with strangers and no ads.', 'store'],
  ['How do I add or remove an app?', 'install uninstall delete app get remove', 'Open App Store in My phone. Press Get to add an app to your screen, or Remove to take it off. Nothing that you saved in it is lost.', 'store'],
  ['Who can see what I save in My phone?', 'private privacy secure safe data', 'Only you. It opens with your PIN and is kept in your own Dialjet, never mixed with anyone else\'s. Photos stay only in this computer\'s browser.', ''],
  ['How do I keep photos without a smartphone?', 'pictures photo album camera save', 'Put the pictures from your camera on the computer. Then open Photos in My phone and add them. They stay only in this computer\'s browser, so please keep a copy on a disk too.', 'photos'],
  ['How can I get voicemail?', 'voicemail messages missed call', 'Open Voicemail in My phone and turn it on. People who call your Dialjet line can then leave a message. You can listen there or when you call.', 'vm'],
  ['How do I know if a call or email is a scam?', 'scam fraud fake phishing suspicious', 'Do not hurry. A bank or the government does not ask for gift cards, a password or a login code. Hang up, and call the number on your card or bill. Never read a login code to someone who called you.', ''],
  ['How can I block spam calls?', 'robocalls spam block telemarketer', 'Ask your phone company about its free call blocking. You can register on the government\'s website, donotcall.gov, from a computer.', ''],
  ['How can I get government forms or benefits without a smartphone?', 'social security medicare irs government form benefits', 'Government offices take regular calls, mail and visits. Their websites, which end in .gov, work on a computer. If one asks for a code by text, look for the phone call choice, or call the office.', ''],
  ['How can I translate something?', 'translate language spanish yiddish hebrew english', 'Open Translate in My phone, or call Dialjet and ask, like "how do you say good morning in Spanish". It needs the AI assistant, about a cent or two each time.', 'trans'],
  ['How can I use a calculator?', 'math add calculate percent', 'Open Calculator in My phone. By phone, just ask, like "what is 18 percent of 240".', 'calc'],
  ['How can I set a timer?', 'timer stopwatch minutes countdown', 'Open Clock in My phone for a timer and a stopwatch. For 15 minutes or more, a reminder call also works on a regular phone.', 'clock'],
  ['How can I track my learning?', 'daf mishnayos sefer learning track progress', 'Open Learning in My phone. Add a sefer and how many pages or perakim it has, and press Done for each one. It shows how much is left.', 'learn'],
  ['How do I print something?', 'printer print page', 'On a computer, open the page and hold the Control key while you press P, or Command and P on a Mac. A library or copy shop can print from an email.', ''],
  ['How can I record my voice?', 'record voice memo recorder microphone audio', 'Open Recorder in My phone, press the red button and talk. The computer needs a microphone. The recording stays only on that computer, so save a copy of what matters.', 'recorder'],
  ['How can I listen to shiurim and other audio?', 'listen shiur mp3 audio player play', 'Get Player in the App Store, in My phone, and add audio files from your computer. It remembers where you were, and can go slower or faster.', 'player'],
  ['How can I keep my store and library cards?', 'loyalty card membership card library card wallet barcode', 'Open Wallet in My phone and type the number on the card. It makes the barcode, so you can print it. Never save a credit card there.', 'wallet'],
  ['How can I write down my blood pressure or weight?', 'health weight blood pressure sugar water walking log', 'Open Health in My phone, choose what to write down and type the number. You can print it or save it for your doctor.', 'health'],
  ['How can I see stock prices?', 'stocks market shares price', 'Get Stocks in the App Store, in My phone, or call Dialjet and press 5, then 2.', 'stocks'],
  ['How can I convert dollars to shekels?', 'currency exchange rate dollars shekels euros pounds money', 'Open Converter in My phone and choose Money, or call Dialjet and press 5, then 2.', 'conv'],
  ['How do I move my contacts from another phone?', 'import transfer contacts vcard csv old phone', 'On the other phone, or in your email account, save the contacts to a file. In My phone, open Contacts, press the arrow at the top and choose the file.', 'people'],
  ['How do I make the words bigger?', 'font size large text big letters see settings', 'Open Settings in My phone. Choose the size of the words, the background, and the 4 apps at the bottom.', 'set'],
  ['How do I save a copy of everything?', 'backup copy export download save data', 'Open Settings in My phone and choose Save a copy of everything. One file goes to your computer, with your notes, contacts, plans and lists.', 'set'],
  ['How do I take a screenshot on a computer?', 'screenshot picture of screen capture', 'On Windows, hold the Windows key and Shift, and press S, then mark the part you want. On a Mac, hold Command and Shift, and press 4. Then you can paste it, for example in QR reader.', 'qr'],
  ['How can I connect to Wi-Fi from a QR code?', 'wifi password network qr', 'Read the code in QR reader, in My phone. It shows the name of the network and its password, to type into your computer.', 'qr'],
];

const STOP = new Set('a an and are be by can could do does for from get have how i if in is it me my of on or our please should so tell that the there this to use using was way we what when where which who will with without would you your smartphone smartphones smart phone no not dont any out thing thig something help need want'.split(' '));
const SAME = { 'e-mail': 'email', mail: 'email', scanning: 'scan', scanner: 'scan', codes: 'code', qrcode: 'qr', barcode: 'qr', creating: 'create', make: 'create', open: 'create', new: 'create', start: 'create', add: 'create', cheque: 'check', depositing: 'deposit', reminders: 'reminder', remind: 'reminder', birthdays: 'birthday', yartzeit: 'yahrzeit', yortzeit: 'yahrzeit', taxi: 'ride', cab: 'ride', uber: 'ride', lyft: 'ride', identicator: 'authenticator', identicater: 'authenticator', indenticator: 'authenticator', authenticater: 'authenticator', cod: 'code', creat: 'create', scaning: 'scan', authentication: 'authenticator', authenticate: 'authenticator', '2fa': 'authenticator', pictures: 'photo', picture: 'photo', photos: 'photo', pics: 'photo', tickets: 'ticket', packages: 'package', wifi: 'wi-fi', apps: 'app', bills: 'bill', texts: 'text', sms: 'text', passwords: 'password', notes: 'note', coupons: 'coupon' };
const words = (t) => [...new Set(String(t || '').toLowerCase().replace(/[’']/g, '').replace(/\be mail\b/g, 'email').replace(/\bq\.? ?r\b/g, 'qr').replace(/[^a-z0-9 -]/g, ' ').split(/\s+/).filter(Boolean).map((w) => SAME[w] || w).filter((w) => !STOP.has(w)))];
const ROWS = LIST.map(([q, more, a, app]) => ({ q, a, app, head: words(q), all: words(`${q} ${more}`) }));
const DF = {};
for (const r of ROWS) for (const w of r.all) DF[w] = (DF[w] || 0) + 1;
const weigh = (w) => Math.log(1 + ROWS.length / (DF[w] || 0.6));
// A letter or two wrong ("addrass", "authentcator") still counts.
function near(a, b) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 2) return false;
  const lim = Math.min(a.length, b.length) > 7 ? 2 : 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const n = [i]; for (let j = 1; j <= b.length; j++) n[j] = Math.min(row[j] + 1, n[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = n; }
  return row[b.length] <= lim;
}
// The answers that fit, best first. `sure`: most of what was asked is in it.
function find(text, max = 4) {
  const ws = words(text);
  if (!ws.length) return [];
  const known = ws.map((w) => (DF[w] ? w : Object.keys(DF).find((k) => near(w, k)) || w));
  const total = known.reduce((n, w) => n + weigh(w), 0);
  return ROWS.map((r) => {
    const hit = known.filter((w) => r.all.includes(w));
    const got = hit.reduce((n, w) => n + weigh(w), 0);
    const title = hit.filter((w) => r.head.includes(w)).length;
    return { q: r.q, a: r.a, app: r.app, part: got / total, score: got + title * 0.5, title };
  }).filter((r) => r.part >= 0.34).sort((x, y) => y.score - x.score).slice(0, max).map((r) => ({ ...r, sure: r.part >= 0.75 && r.title >= Math.min(2, ws.length) }));
}
// By phone: only a "how can I" question that a ready answer really fits.
function spoken(text) {
  if (!/\b(how (can|do|could|would|should|to)|is there a way)\b/i.test(String(text)) || !/\b(smart ?phone|q\.? ?r\.? code|authenticator|flip phone|regular phone|without an? (app|phone))\b/i.test(String(text))) return null;
  const r = find(text, 1)[0];
  return r && r.sure ? r : null;
}
module.exports = { LIST, find, spoken };
