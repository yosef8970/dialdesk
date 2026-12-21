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
async function report(id, st, facts = []) {
  const f = JSON.stringify(facts);
  await talk('siteres', { id, st, facts: f }, `${id}|${st}|${f}`);
  log('result', { st });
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
// Same website: the last two parts of the name (secure.bank.com = bank.com).
const root = (h) => String(h || '').toLowerCase().split('.').slice(-2).join('.');
const sameSite = (url, h) => { try { const u = new URL(url); return u.protocol === 'https:' && root(u.hostname) === root(h); } catch { return false; } };

// ---------- the page ----------
const CODE_WORDS = /\b(verification code|security code|one[- ]time (?:pass)?code|enter (?:the|your|a) (?:\d-digit )?code|we (?:sent|texted|emailed) (?:you )?a code|text(?:ed)? you a code|2-step|two-step|two-factor|2fa|authenticator app|confirm it'?s you|verify (?:it'?s|your identity))\b/i;
const ROBOT_TITLE = /just a moment|attention required|are you a robot|access denied|verify you are human|captcha/i;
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
async function robotWall(page) {
  if (ROBOT_TITLE.test(await page.title().catch(() => ''))) return true;
  for (const f of page.frames()) {
    if (/recaptcha\/api2\/bframe|hcaptcha\.com\/.*challenge|challenges\.cloudflare\.com|arkoselabs|funcaptcha/.test(f.url())) {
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
const USER_SEL = 'input[autocomplete="username"], input[type="email"], input[name*="user" i], input[id*="user" i], input[name*="email" i], input[id*="email" i], input[name*="login" i], input[id*="login" i], input[name*="userid" i], input[type="text"], input[type="tel"], input:not([type])';

async function signIn(page, cred) {
  for (let round = 0; round < 4; round++) {
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await sleep(1500);
    if (await robotWall(page)) return 'robot';
    if (await codeAsked(page)) return 'code';
    const pw = await first(page, 'input[type="password"]');
    const user = await first(page, USER_SEL);
    if (pw) {
      // The password goes only to the website it was locked for.
      if (!sameSite(page.url(), cred.h)) return 'blocked';
      if (user && !(await user.inputValue().catch(() => ''))) await user.fill(cred.u, { timeout: 4000 }).catch(() => {});
      await pw.fill(cred.p, { timeout: 4000 });
      if (!(await clickSubmit(page))) await pw.press('Enter').catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await sleep(2500);
      if (await robotWall(page)) return 'robot';
      if (await codeAsked(page)) return 'code';
      const still = await first(page, 'input[type="password"]');
      if (still) return WRONG_WORDS.test(await pageText(page)) ? 'wrong' : 'nologin';
      return 'ok';
    }
    if (user && round < 3) {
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
const MONEY_LABELS = ['total amount due', 'amount due', 'minimum payment due', 'minimum payment', 'payment due', 'balance due', 'statement balance', 'new balance', 'current balance', 'available balance', 'account balance', 'total due', 'balance'];
const DATE_LABELS = ['payment due date', 'due date', 'due by', 'due on', 'pay by'];
const MONEY = /-?\$\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})?|-?\$\s?\d+(?:\.\d{2})?/;
const DATE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(?:,? \d{4})?\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/i;
const title = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
function readFacts(text) {
  const t = text.replace(/\u00a0/g, ' ');
  const low = t.toLowerCase();
  const out = []; const seen = new Set();
  const take = (labels, re) => {
    for (const l of labels) {
      let at = low.indexOf(l);
      while (at >= 0 && out.length < 6) {
        const after = t.slice(at + l.length, at + l.length + 70);
        const m = re.exec(after);
        if (m && !seen.has(l) && ![...seen].some((x) => x.includes(l))) {
          out.push({ l: title(l), v: m[0].replace(/\s+/g, ' ') });
          seen.add(l);
          break;
        }
        at = low.indexOf(l, at + l.length);
      }
    }
  };
  take(MONEY_LABELS, MONEY);
  take(DATE_LABELS, DATE);
  return out.slice(0, 6);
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
      const ctx = await browser.newContext({ userAgent: undefined, locale: 'en-US', timezoneId: 'America/New_York' });
      const page = await ctx.newPage();
      // Nothing is downloaded and no new window is followed.
      page.on('popup', (p) => p.close().catch(() => {}));
      let st = 'failed'; let facts = [];
      try {
        await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        st = await signIn(page, cred);
        if (st === 'ok') {
          if (s.read) { await page.goto(s.read, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); }
          await sleep(2500);
          if (await codeAsked(page)) st = 'code';
          else facts = readFacts(await pageText(page));
        }
      } catch { st = st === 'failed' ? 'failed' : st; }
      cred.p = ''; cred = null;
      await ctx.close().catch(() => {});
      await report(s.id, st, facts);
    }
  } finally { await browser.close().catch(() => {}); }
}

if (require.main === module) main().catch(() => { log('error'); process.exitCode = 1; });
module.exports = { readFacts, sameSite, unlock, signIn, pageText };
