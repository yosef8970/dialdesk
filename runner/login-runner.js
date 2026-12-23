'use strict';
// Dialdesk login helper: the hidden browser. Runs as a GitHub Action in the
// owner's PRIVATE repository (runner/login.yml), with the helper's private
// key in the repository secret DIALDESK_LOGIN_KEY. Dialdesk never has it.
//
// For each website the owner added: open the locked password with the key,
// sign in, read a few facts (amount due, due date, balance) and send back
// only those. Hard limits:
//   - the password is typed only on the website it was locked for (https);
//   - it stops at any code request (2FA) and at any robot check (CAPTCHA),
//     and never tries to get past one;
//   - it clicks only sign-in buttons. It never pays, transfers or sends;
//   - no AI sees the page. No password, page text or website is logged.
//
//   node login-runner.js ask <site> <jid>   prints n=<sites to check>
//   node login-runner.js run <site> <jid>

const crypto = require('crypto');
const fs = require('fs');

const [MODE, SITE, JID] = process.argv.slice(2);
const log = (step, extra = {}) => console.log(JSON.stringify({ step, ...extra })); // steps only, ever
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the key ----------
function readKey() {
  const raw = String(process.env.DIALDESK_LOGIN_KEY || '').trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    return {
      enc: crypto.createPrivateKey({ key: Buffer.from(j.e, 'base64'), format: 'der', type: 'pkcs8' }),
      sig: crypto.createPrivateKey({ key: Buffer.from(j.s, 'base64'), format: 'der', type: 'pkcs8' }),
    };
  } catch { return null; }
}
const KEY = readKey();

async function talk(p, extra = {}, body = '') {
  const t = String(Date.now());
  const sig = crypto.sign('sha256', Buffer.from(`${p}|${JID}|${t}|${body}`), { key: KEY.sig, dsaEncoding: 'ieee-p1363' }).toString('base64');
  const form = new URLSearchParams({ p, jid: JID, t, sig, ...extra });
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`${SITE.replace(/\/$/, '')}/shop`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
      if (res.status === 404) return { refused: true };
      if (res.ok) return JSON.parse(await res.text() || '{}');
    } catch { /* try again */ }
    await sleep(2000);
  }
  return { failed: true };
}
async function report(id, st, facts = [], acts = null) {
  const f = JSON.stringify(facts);
  if (acts) {
    const a = JSON.stringify(acts);
    await talk('siteres', { id, st, facts: f, acts: a }, `${id}|${st}|${f}|${a}`);
  } else await talk('siteres', { id, st, facts: f }, `${id}|${st}|${f}`);
  log('result', { st, acts: acts ? acts.a.length : 0, done: acts ? !!acts.done : false });
}

// ---------- safe clicks (the owner chose these by phone) ----------
// Only buttons that turn on an offer or ask the company to call back.
// Never anything that pays, moves money, buys, sends, deletes or cancels,
// and never past a code or a robot check.
const SAFE = /^\s*(activate(?: offer| now)?|add (?:offer|to card)|save (?:offer|to card)|enroll(?: now)?|request (?:a )?call(?: ?back)?|call me(?: back)?|schedule (?:a )?call(?: ?back)?|get a call ?back)\s*$/i;
const safeLabel = (t) => SAFE.test(t) && !NEVER.test(t);
async function safeActs(page) {
  const out = [];
  const els = page.locator('button:visible, a:visible, [role="button"]:visible');
  const n = Math.min(await els.count().catch(() => 0), 400);
  for (let i = 0; i < n && out.length < 8; i++) {
    const el = els.nth(i);
    const l = (await el.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (!l || l.length > 40 || !safeLabel(l)) continue;
    // What the offer is: the nearest box's first line that is not the button.
    const c = await el.evaluate((e) => {
      let box = e.parentElement;
      for (let k = 0; k < 4 && box && (box.innerText || '').trim().length < 12; k++) box = box.parentElement;
      const lines = String((box && box.innerText) || '').split(/\n+/).map((x) => x.trim()).filter((x) => x && x !== (e.innerText || '').trim());
      return (lines[0] || '').slice(0, 80);
    }).catch(() => '');
    out.push({ l, c: c.replace(/\d[\d\s-]{6,}\d/g, '') });
  }
  return out;
}
// Clicks the one button the owner chose, if it is still there and still
// safe. True when clicked and no code or robot check came up.
async function clickChosen(page, want) {
  if (!want || !safeLabel(String(want.l || ''))) return false;
  const all = await safeActs(page);
  const at = all.findIndex((x) => x.l.toLowerCase() === String(want.l).toLowerCase() && (!want.c || x.c === want.c));
  if (at < 0) return false;
  const els = page.locator('button:visible, a:visible, [role="button"]:visible');
  const n = Math.min(await els.count().catch(() => 0), 400);
  let seen = -1;
  for (let i = 0; i < n; i++) {
    const el = els.nth(i);
    const l = (await el.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (!l || l.length > 40 || !safeLabel(l)) continue;
    seen++;
    if (seen !== at) continue;
    const href = await el.getAttribute('href').catch(() => null);
    // A link to another website is never followed.
    if (href && /^https?:/i.test(href) && !sameSite(href, new URL(page.url()).hostname)) return false;
    await el.click({ timeout: 4000 }).catch(() => {});
    await sleep(3500);
    return true;
  }
  return false;
}

// The locked password: AES-GCM under a key wrapped with RSA-OAEP (SHA-256),
// as the website's page script made it. Inside: { u, p, h }.
function unlock(ct, encKey = KEY && KEY.enc) {
  const j = JSON.parse(Buffer.from(ct, 'base64').toString('utf8'));
  const aes = crypto.privateDecrypt({ key: encKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(j.k, 'base64'));
  const d = Buffer.from(j.d, 'base64');
  const dec = crypto.createDecipheriv('aes-256-gcm', aes, Buffer.from(j.iv, 'base64'));
  dec.setAuthTag(d.subarray(d.length - 16));
  const out = JSON.parse(Buffer.concat([dec.update(d.subarray(0, d.length - 16)), dec.final()]).toString('utf8'));
  aes.fill(0);
  return out;
}
// Same website: the same registered name, by the Public Suffix List
// (tldts, pinned in login.yml), private suffixes included. So
// secure.bank.com = www.bank.com, but evil-phish.co.uk is not natwest.co.uk,
// evil.com.au is not bank.com.au, and attacker.github.io is not
// myutility.github.io (likewise pages.dev, herokuapp.com and the rest).
// Without the list, only the exact host name saved with the password counts.
let tldts = null;
try { tldts = require('tldts'); } catch { tldts = null; }
function regDomain(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!h || /^[\d.]+$/.test(h) || h.includes(':')) return null;
  if (!tldts) return h;
  return tldts.getDomain(h, { allowPrivateDomains: true }) || null;
}
const sameSite = (url, h) => {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const a = regDomain(u.hostname); const b = regDomain(h);
    return Boolean(a && b && a === b);
  } catch { return false; }
};

// ---------- the page ----------
const CODE_WORDS = /\b(verification code|security code|one[- ]time (?:pass)?code|enter (?:the|your|a) (?:\d-digit )?code|we (?:sent|texted|emailed) (?:you )?a code|text(?:ed)? you a code|2-step|two-step|two-factor|2fa|authenticator app|confirm it'?s you|verify (?:it'?s|your identity))\b/i;
const ROBOT_TITLE = /just a moment|attention required|are you a robot|access denied|verify you are human|captcha/i;
// Robot checks that keep an ordinary title (Amazon's "type the characters",
// the "Press & Hold" button): read on the page itself.
const ROBOT_WORDS = /make sure you(?:'|\u2019)?re not a robot|robot or human|press (?:&|and) hold|type the characters you see|enter the characters you see/i;
// What exactly a stop asked for (owner, A7), so the owner hears it: a card
// number, or an approval on the phone (a page with nothing to type). The
// helper stops at each; it types neither.
const CARD_WORDS = /\b(card number|last (?:4|four) digits of your (?:card|debit card|credit card)|enter your (?:debit|credit|atm) card|card'?s? (?:expiration|expiry)|cvv|cvc)\b/i;
const APPROVE_WORDS = /\b((?:approve|confirm) (?:the |this )?(?:sign[- ]?in|log[- ]?in|request)(?: on| from| in)? (?:your|the|our) (?:phone|device|mobile app|app)|check your (?:phone|device|mobile app|app) to (?:approve|continue|confirm|sign in)|(?:sent|send) a (?:push )?notification to your (?:phone|device)|tap (?:yes|approve|allow) on your (?:phone|device)|waiting for (?:your )?approval)\b/i;
function stopKind(text, codeSeen) {
  const t = String(text || '');
  if (codeSeen) return CARD_WORDS.test(t) ? 'card' : 'code';
  return APPROVE_WORDS.test(t) ? 'approve' : '';
}
const WRONG_WORDS = /\b(incorrect|invalid|wrong|doesn'?t match|does not match|not recognized|try again|locked)\b/i;
const SUBMIT = /^\s*(sign ?in|log ?in|login|continue|next|submit|sign on|log on)\s*$/i;
const NEVER = /\b(pay|transfer|send|withdraw|zelle|wire|buy|order|purchase|checkout|delete|close account|cancel)\b/i;

async function visible(loc) { try { return await loc.isVisible({ timeout: 300 }); } catch { return false; } }
async function first(page, sel) {
  for (const f of page.frames()) {
    const c = f.locator(sel);
    const n = Math.min(await c.count().catch(() => 0), 20);
    for (let i = 0; i < n; i++) if (await visible(c.nth(i))) return c.nth(i);
  }
  return null;
}
// Like first(), with the address of the frame the box is in: a box inside
// a frame from another website is never typed into.
async function firstWithFrame(page, sel) {
  for (const f of page.frames()) {
    const c = f.locator(sel);
    const n = Math.min(await c.count().catch(() => 0), 20);
    for (let i = 0; i < n; i++) if (await visible(c.nth(i))) return { el: c.nth(i), at: f.url() };
  }
  return null;
}
// Typing is allowed only when the page AND the frame holding the box are on
// the website the password was locked for.
const mayType = (page, box, h) => Boolean(box) && sameSite(page.url(), h) && sameSite(box.at, h);
async function robotWall(page) {
  if (ROBOT_TITLE.test(await page.title().catch(() => ''))) return true;
  for (const f of page.frames()) if (ROBOT_WORDS.test(await f.locator('body').innerText({ timeout: 3000 }).catch(() => ''))) return true;
  for (const f of page.frames()) {
    if (/recaptcha\/api2\/bframe|hcaptcha\.com\/.*challenge|challenges\.cloudflare\.com|arkoselabs|funcaptcha|px-captcha|perimeterx|captcha-delivery/.test(f.url())) {
      const el = await f.frameElement().catch(() => null);
      if (el && await el.isVisible().catch(() => false)) return true;
    }
  }
  return false;
}
async function pageText(page) {
  const parts = [];
  for (const f of page.frames()) parts.push(await f.locator('body').innerText({ timeout: 3000 }).catch(() => ''));
  return parts.join('\n').replace(/[ \t]+/g, ' ');
}
async function codeAsked(page) {
  if (await first(page, 'input[autocomplete="one-time-code"]')) return true;
  const t = await pageText(page);
  return CODE_WORDS.test(t) && !!(await first(page, 'input[type="text"], input[type="tel"], input[type="number"], input:not([type])'));
}
// A code, a card number or an approval asked for: which one, or ''.
async function askedFor(page) {
  const code = await codeAsked(page);
  // An approval page has nothing to type; a sign-in page that only offers
  // "or approve on your phone" next to the password box is not one.
  if (!code && await first(page, 'input[type="password"]')) return '';
  return stopKind(await pageText(page), code);
}
async function clickSubmit(page) {
  const b = await first(page, 'button[type="submit"], input[type="submit"]');
  if (b) {
    const label = ((await b.innerText().catch(() => '')) || (await b.getAttribute('value').catch(() => '')) || '').trim();
    if (!NEVER.test(label)) { await b.click({ timeout: 4000 }).catch(() => {}); return true; }
  }
  for (const f of page.frames()) {
    const c = f.locator('button, [role="button"], a');
    const n = Math.min(await c.count().catch(() => 0), 60);
    for (let i = 0; i < n; i++) {
      const el = c.nth(i);
      const label = (await el.innerText().catch(() => '')).trim();
      if (SUBMIT.test(label) && await visible(el)) { await el.click({ timeout: 4000 }).catch(() => {}); return true; }
    }
  }
  return false;
}
// While a password is on the page, no request that carries it may leave
// the website it was locked for: a form posting to another website, a
// script in a frame from another website, a beacon. Checked by registrable
// domain, in the URL and the body, plain, URL-encoded, form-encoded and
// base64.
function leakForms(secret) {
  const s = String(secret || '');
  if (s.length < 4) return [];
  const forms = new Set([s, encodeURIComponent(s), encodeURIComponent(s).replace(/%20/g, '+'), Buffer.from(s).toString('base64'), Buffer.from(s).toString('base64url')]);
  return [...forms];
}
function carries(text, forms) {
  if (!text) return false;
  let dec = text;
  try { dec = decodeURIComponent(text.replace(/\+/g, ' ')); } catch { dec = text; }
  return forms.some((f) => text.includes(f) || dec.includes(f));
}
const guarded = new WeakSet();
async function guardPage(page, cred) {
  if (guarded.has(page)) return;
  if (typeof page.route !== 'function') throw new Error('no guard');
  const forms = leakForms(cred.p);
  await page.route('**/*', async (route) => {
    const req = route.request();
    let body = '';
    try { body = req.postData() || ''; } catch { body = ''; }
    if (!sameSite(req.url(), cred.h) && cred.p && (carries(req.url(), forms) || carries(body, forms))) {
      cred.leakStopped = true;
      return route.abort('blockedbyclient').catch(() => {});
    }
    return route.fallback().catch(() => {});
  });
  guarded.add(page);
}
// Where a box's form sends what is typed: its action, and the formaction of
// any submit button in it. Every one must be on the locked website.
async function formGoesHome(box, h) {
  const targets = await box.el.evaluate((e) => {
    const f = e.form;
    if (!f) return [];
    const out = [f.action];
    for (const b of f.querySelectorAll('button, input[type="submit"], input[type="image"]')) if (b.hasAttribute('formaction')) out.push(b.formAction);
    return out;
  }).catch(() => null);
  if (!targets) return false;
  return targets.every((u) => sameSite(u, h));
}
const USER_SEL = 'input[autocomplete="username"], input[type="email"], input[name*="user" i], input[id*="user" i], input[name*="email" i], input[id*="email" i], input[name*="login" i], input[id*="login" i], input[name*="userid" i], input[type="text"], input[type="tel"], input:not([type])';

async function signIn(page, cred) {
  // No guard, no typing.
  try { await guardPage(page, cred); } catch { return 'blocked'; }
  for (let round = 0; round < 4; round++) {
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await sleep(1500);
    // Sent to another website (a redirect, a meta refresh): stop there.
    if (!sameSite(page.url(), cred.h)) return 'blocked';
    if (await robotWall(page)) return 'robot';
    { const k = await askedFor(page); if (k) return k; }
    const pwBox = await firstWithFrame(page, 'input[type="password"]');
    const userBox = await firstWithFrame(page, USER_SEL);
    const pw = pwBox && pwBox.el; const user = userBox && userBox.el;
    if (pw) {
      // The password (and the user name) go only to the website they were
      // locked for: the page and the frame holding each box.
      if (!mayType(page, pwBox, cred.h) || (user && !mayType(page, userBox, cred.h))) return 'blocked';
      if (!(await formGoesHome(pwBox, cred.h)) || (user && !(await formGoesHome(userBox, cred.h)))) return 'blocked';
      if (user && !(await user.inputValue().catch(() => ''))) await user.fill(cred.u, { timeout: 4000 }).catch(() => {});
      await pw.fill(cred.p, { timeout: 4000 });
      if (!(await clickSubmit(page))) await pw.press('Enter').catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await sleep(2500);
      if (await robotWall(page)) return 'robot';
      { const k = await askedFor(page); if (k) return k; }
      const still = await first(page, 'input[type="password"]');
      if (cred.leakStopped) return 'blocked';
      if (still) return WRONG_WORDS.test(await pageText(page)) ? 'wrong' : 'nologin';
      return 'ok';
    }
    if (user && round < 3) {
      // User name first, password on the next page: the same check first.
      if (!mayType(page, userBox, cred.h) || !(await formGoesHome(userBox, cred.h))) return 'blocked';
      await user.fill(cred.u, { timeout: 4000 }).catch(() => {});
      if (!(await clickSubmit(page))) await user.press('Enter').catch(() => {});
      continue;
    }
    // A "Sign in" link on the home page.
    let clicked = false;
    for (const f of page.frames()) {
      const c = f.locator('a, button');
      const n = Math.min(await c.count().catch(() => 0), 80);
      for (let i = 0; i < n && !clicked; i++) {
        const el = c.nth(i);
        if (/^\s*(sign ?in|log ?in|login|my account|sign on)\s*$/i.test(await el.innerText().catch(() => '')) && await visible(el)) { await el.click({ timeout: 4000 }).catch(() => {}); clicked = true; }
      }
    }
    if (!clicked) return 'nologin';
  }
  return 'nologin';
}

// ---------- the facts ----------
const MONEY_LABELS = ['past due amount', 'amount past due', 'past due', 'total amount due', 'amount due', 'minimum payment due', 'minimum payment', 'payment due', 'balance due', 'statement balance', 'new balance', 'current balance', 'available balance', 'account balance', 'total due', 'available credit', 'credit limit', 'last payment amount', 'last payment', 'rewards balance', 'cash back balance', 'pending charges', 'balance'];
const DATE_LABELS = ['payment due date', 'due date', 'due by', 'due on', 'pay by', 'last payment date', 'statement date', 'statement closing date'];
// "$1,234.56", "-$25.00", "($25.00)", "$25.00 CR", "142.37 USD", "142.37".
const MONEY = /\(?-?\$\s?\d{1,3}(?:,\d{3})+(?:\.\d{2})?\)?(?:\s?CR\b)?|\(?-?\$\s?\d+(?:\.\d{2})?\)?(?:\s?CR\b)?|(?<![\d.,/-])-?\d{1,3}(?:,\d{3})*\.\d{2}(?![\d/-])(?:\s?(?:USD|dollars)\b)?(?:\s?CR\b)?/i;
const DATE = /\b\d{4}-\d{2}-\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(?:,? \d{4})?\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/i;
const ALL_LABELS = MONEY_LABELS.concat(DATE_LABELS);
const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
// A credit written as ($25.00) or $25.00 CR becomes -$25.00.
function moneyValue(raw) {
  const v = raw.replace(/\s+/g, ' ').trim();
  const credit = /^\(.*\)$/.test(v) || /\bCR$/i.test(v);
  const plain = v.replace(/^\(|\)$/g, '').replace(/\s?CR$/i, '').trim();
  return credit && !plain.startsWith('-') ? '-' + plain : plain;
}
function readFacts(text) {
  const t = text.replace(/\u00a0/g, ' ').replace(/\u2212/g, '-');
  const low = t.toLowerCase();
  const out = []; const seen = new Set();
  const take = (labels, re, money) => {
    for (const l of labels) {
      let at = low.indexOf(l);
      while (at >= 0 && out.length < 10) {
        // The value is the first one after the label, up to 160 letters on,
        // but never past the next label (that value is the next label's).
        let after = t.slice(at + l.length, at + l.length + 160);
        const lowAfter = after.toLowerCase();
        const stop = ALL_LABELS.map((x) => lowAfter.indexOf(x)).filter((i) => i > 0).sort((p, q) => p - q)[0];
        if (stop) after = after.slice(0, stop);
        const m = re.exec(after);
        if (m && !seen.has(l) && ![...seen].some((x) => x.includes(l))) {
          out.push({ l: title(l), v: money ? moneyValue(m[0]) : m[0].replace(/\s+/g, ' ') });
          seen.add(l);
          break;
        }
        at = low.indexOf(l, at + l.length);
      }
    }
  };
  take(MONEY_LABELS, MONEY, true);
  take(DATE_LABELS, DATE, false);
  return out.slice(0, 10);
}

// ---------- run ----------
async function main() {
  if (!KEY) { log('no-key'); if (MODE === 'ask') fs.appendFileSync(process.env.GITHUB_OUTPUT || '/dev/null', 'n=0\n'); return; }
  const job = await talk('sitejob');
  if (job.refused) log('key-does-not-match');
  const sites = Array.isArray(job.sites) ? job.sites : [];
  if (MODE === 'ask') { fs.appendFileSync(process.env.GITHUB_OUTPUT || '/dev/null', `n=${sites.length}\n`); log('ask', { n: sites.length }); return; }
  if (!sites.length) return;
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  try {
    for (const s of sites) {
      let cred;
      try { cred = unlock(s.ct); } catch { await report(s.id, 'keybad'); continue; }
      if (!sameSite(s.url, cred.h) || (s.read && !sameSite(s.read, cred.h))) { cred = null; await report(s.id, 'blocked'); continue; }
      const ctx = await browser.newContext({ serviceWorkers: 'block', userAgent: undefined, locale: 'en-US', timezoneId: 'America/New_York' });
      const page = await ctx.newPage();
      // Nothing is downloaded and no new window is followed.
      page.on('popup', (p) => p.close().catch(() => {}));
      let st = 'failed'; let facts = []; let acts = null;
      try {
        await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        st = await signIn(page, cred);
        if (st === 'ok') {
          if (s.read) { await page.goto(s.read, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); }
          await sleep(2500);
          if (await codeAsked(page)) st = stopKind(await pageText(page), true);
          else {
            let done = '';
            if (s.click && await clickChosen(page, s.click)) {
              if (await codeAsked(page)) st = stopKind(await pageText(page), true);
              else if (await robotWall(page)) st = 'robot';
              else done = String(s.click.l);
            }
            if (st === 'ok') { facts = readFacts(await pageText(page)); acts = { a: await safeActs(page), done }; }
          }
        }
      } catch { st = st === 'failed' ? 'failed' : st; }
      cred.p = ''; cred = null;
      await ctx.close().catch(() => {});
      await report(s.id, st, facts, acts);
    }
  } finally { await browser.close().catch(() => {}); }
}

if (require.main === module) main().catch(() => { log('error'); process.exitCode = 1; });
module.exports = { stopKind, readFacts, safeLabel, safeActs, clickChosen, sameSite, regDomain, mayType, unlock, signIn, pageText, leakForms, carries };
