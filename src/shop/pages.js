'use strict';
// Two short public pages that answer common searches, in the guide's look
// (same style block). The Cloudflare Worker serves them at
// /gmail-on-a-kosher-phone and /landline from /shop?p=gmail and p=landline.
// Facts only from the guide and the phone menus.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const PAGES = {
  gmail: {
    path: '/gmail-on-a-kosher-phone',
    title: 'How to get Gmail on a kosher phone | Dialdesk',
    desc: 'Hear and reply to your Gmail from a kosher or basic phone with no internet on the phone. Call one number, type your PIN, press 1. About $2 a month.',
    body: `<h1>How to get Gmail on a kosher phone</h1>
<p class="lead">Many kosher and basic phones can't open email. Dialdesk lets you hear your Gmail from any phone, without a browser or an app.</p>
<h2>How it works</h2>
<p>You call your own Dialdesk number and type your PIN. Press 1 for email and packages. You hear your new emails as a short numbered list. Press a number to open one. You can hear a short summary or the whole email, reply by voice, or forward it.</p>
<h2>Is it safe?</h2>
<p>Dialdesk reads your Gmail with read-only access, so it can't delete or change your emails. Only someone with your 8-digit PIN gets past the first menu.</p>
<h2>What does it cost?</h2>
<p>About $2 a month for most people, paid straight to Twilio for your phone number and calls. Gmail is free. We don't make any money from Dialdesk.</p>
<h2>How do I set it up?</h2>
<p>You need a home computer once, for about 15 minutes. The free guide on the home page walks you through it, and Claude does the technical part.</p>
<p><a class="cta" href="/">Start the free setup</a></p>`,
    button: 'Start the free setup',
  },
  landline: {
    path: '/landline',
    title: 'Email, directions and weather on your landline | Dialdesk',
    desc: 'No smartphone needed. Call one number from your home phone, type your PIN, and press keys to hear email, get directions and check the weather. About $2 a month.',
    body: `<h1>Email, directions and weather on your landline</h1>
<p class="lead">You don't need a smartphone to hear your email or get directions. With Dialdesk, you call one number from your regular home phone, type your PIN, and press keys.</p>
<h2>What you can do</h2>
<ul>
<li><b>1</b> Email and packages: hear new emails and reply by voice, and hear where your deliveries are.</li>
<li><b>2</b> Getting around: directions by car, bus or walking, with live traffic.</li>
<li><b>5</b> Today: the weather forecast for any ZIP code.</li>
<li><b>6</b> Minyan and zmanim.</li>
<li><b>0</b> Help: explains the keys again.</li>
</ul>
<p>Every menu is short and spoken slowly. Star always goes back. Most things work with the keypad alone.</p>
<h2>Setting it up for a parent or grandparent</h2>
<p>A family member can do the setup once on a computer, in about 15 minutes. After that, your parent only needs their phone. It costs about $2 a month.</p>
<p><a class="cta" href="/">See the free guide</a></p>`,
    button: 'See the free guide',
  },
};

function render(key) {
  const p = PAGES[key];
  const guide = require('./guide');
  const style = (guide.match(/<style>[\s\S]*?<\/style>/) || [''])[0];
  const url = 'https://mydialdesk.com' + p.path;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#b3121c">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Dialdesk">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.desc)}">
${style}
<style>footer a{color:inherit}.cta{display:inline-block;background:var(--red);color:#fff;font-weight:800;padding:14px 22px;border-radius:10px;text-decoration:none}</style>
</head>
<body>
<header class="hero band"><div class="wrap"><div>
${p.body.split('</p>')[0]}</p>
<a class="btn" href="/">${esc(p.button)}</a>
</div></header>
<section class="band"><div class="wrap">
${p.body.split('</p>').slice(1).join('</p>')}
</div></section>
<footer class="band"><div class="wrap">
<p><a href="/">Dialdesk home</a> · <a href="${key === 'gmail' ? '/landline">Email on a landline' : '/gmail-on-a-kosher-phone">Gmail on a kosher phone'}</a></p>
</div></footer>
</body>
</html>
`;
}

module.exports = { PAGES, render };
