'use strict';
// Dialjet website chat: the hidden browser. Runs as a GitHub Action in the
// owner's private repository (runner/chat.yml), started by Dialjet for one
// chat. It opens the company's chat page, finds the chat box, types what the
// caller says, and sends back what the chat answers. It never logs what is
// said, and it stops when the caller ends the chat, hangs up, or after 45
// minutes. It does not log in anywhere. It can also book a ride on a car
// service's website (mode 'book'), never typing a card number.
//
//   node chat-runner.js <site> <id> <k>
//   site: the Dialjet address (https://.../shop is added), id and k: the chat.

const { chromium } = require('playwright-core');

const [SITE, ID, K] = process.argv.slice(2);
// Test mode: PROBE_URL=https://... node chat-runner.js. Opens the page,
// looks for the chat box, says what it found (button names, never chat
// text), types nothing and stops.
const PROBE = process.env.PROBE_URL || '';
let agentAsked = false; // the caller picked "connect to an agent"
const MAX_MS = 45 * 60000;
const NO_CALLER_MS = 3 * 60000;
const LAUNCH = /\b(live chat|chat with (us|an? (agent|expert|specialist|person|representative))|chat now|start (a )?chat|chat online|message us|chat|messaging|let'?s chat|need help\??|ask (a question|us)|virtual assistant|help bot)\b/i;
// Pages with the chat on them, for a site whose first page has none.
const HELP_LINK = /\b(contact us|contact|customer (service|care|support)|help center|help|support|get help)\b/i;
const NOT_LAUNCH = /\b(chatgpt|chat history|whatsapp|facebook|messenger|privacy|cookie|terms|log ?in|sign ?in)\b/i;
const INPUT_HINT = /message|type|question|ask|chat|reply|write|help|enter/i;
const SKIP_LINE = /^(\d{1,2}:\d{2}\s*(am|pm)?|today|yesterday|just now|now|sent|delivered|read|seen|send|minimize|close|attach|.{0,3}|.* is typing.*|typing\.*|powered by .*|type (a|your) message.*|write a message.*)$/i;

const log = (step, extra = {}) => console.log(JSON.stringify({ step, ...extra })); // no chat text, ever
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function talk(params) {
  if (PROBE) return params.p === 'chatjob' ? { url: PROBE } : {};
  const body = new URLSearchParams({ id: ID, k: K, ...params });
  const res = await fetch(`${SITE.replace(/\/$/, '')}/shop`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return {}; }
}

// Every frame of the page, the page itself first.
const frames = (page) => page.frames();
// A pop-up that stays empty (about:blank) is not the chat (owner, Dec 24,
// Snapfish): wait a moment for it to load, else close it and stay put.
async function realWindow(win) {
  if (!win) return null;
  await win.waitForLoadState('domcontentloaded', { timeout: 20000 }).catch(() => {});
  for (let i = 0; i < 5 && /^(about:blank|)$/.test(win.url()); i++) await sleep(1000);
  if (/^(about:blank|)$/.test(win.url())) { log('blank-window'); await win.close().catch(() => {}); return null; }
  return win;
}

async function visible(loc) {
  try { return await loc.isVisible({ timeout: 300 }); } catch { return false; }
}

async function robotWall(page) {
  const title = (await page.title().catch(() => '')) || '';
  if (/just a moment|attention required|are you a robot|access denied|verify you are human/i.test(title)) return true;
  for (const f of frames(page)) {
    if (/recaptcha\/api2\/bframe|hcaptcha\.com\/.*challenge|challenges\.cloudflare\.com/.test(f.url())) {
      const el = await f.frameElement().catch(() => null);
      if (el && await el.isVisible().catch(() => false)) return true;
    }
  }
  return false;
}

// The chat's message box: a visible text box that looks like a chat input.
async function findInput(page) {
  let best = null;
  for (const f of frames(page)) {
    const cands = f.locator('textarea, [contenteditable="true"], [role="textbox"], input[type="text"], input:not([type])');
    const n = Math.min(await cands.count().catch(() => 0), 30);
    for (let i = 0; i < n; i++) {
      const el = cands.nth(i);
      if (!(await visible(el))) continue;
      const hint = await el.evaluate((e) => {
        const lab = (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) || e.closest('label');
        return [e.getAttribute('placeholder'), e.getAttribute('aria-label'), e.getAttribute('name'), e.id, typeof e.className === 'string' ? e.className : '', lab ? lab.innerText : '', e.tagName].join(' ');
      }).catch(() => '');
      // After "Connect to live agent", some chats (Snapfish) use their one
      // box, called a search box, for the conversation.
      const chatBox = agentAsked && f !== page.mainFrame() && /chat/i.test(f.url()) && /search/i.test(hint) && !/zip|email|phone|password/i.test(hint);
      if (!chatBox && /search|zip|email|e-mail|phone|name|password|login|user|first|last/i.test(hint) && !/message/i.test(hint)) continue;
      const score = (INPUT_HINT.test(hint) ? 2 : 0) + (f !== page.mainFrame() ? 2 : 0) + (/textarea|contenteditable|textbox/i.test(hint) ? 1 : 0);
      if (!best || score > best.score) best = { el, frame: f, score };
    }
  }
  return best && best.score >= 2 ? best : null;
}

// Buttons or links that open a chat, best first.
async function launchers(page) {
  const out = [];
  for (const f of frames(page)) {
    const cands = f.locator('button, a, [role="button"], [aria-label*="chat" i], [title*="chat" i], [id*="chat" i], [class*="chat" i]');
    const n = Math.min(await cands.count().catch(() => 0), 300);
    for (let i = 0; i < n; i++) {
      const el = cands.nth(i);
      const label = await el.evaluate((e) => [e.innerText || '', e.getAttribute('aria-label') || '', e.getAttribute('title') || '', e.id || '', typeof e.className === 'string' ? e.className : ''].join(' | ').replace(/\s+/g, ' ').slice(0, 300)).catch(() => '');
      if (!LAUNCH.test(label) || NOT_LAUNCH.test(label)) continue;
      if (!(await visible(el))) continue;
      const text = label.split(' | ')[0];
      const score = (/live chat|chat with|chat now|start (a )?chat|message us/i.test(label) ? 3 : 1) + (text.length < 40 ? 1 : 0) + (f !== page.mainFrame() ? 1 : 0);
      out.push({ el, score });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

// Topic buttons a chat shows before its message box (Snapfish: Where is my
// Order, Change My Order... Something Else). The chat window's frame with
// 2 to 12 such buttons, or null. Labels are the site's own button names.
const CHOICE_SEL = 'button:visible, [role="button"]:visible, [role="option"]:visible, [role="menuitem"]:visible';
const NOT_CHOICE = /^(privacy|terms|cookie|close|minimi[sz]e|maximi[sz]e|send|submit|search|menu|back|x|chat|help|start chat|end chat|download|print|attach|emoji|accept|reject|ok|yes, accept)/i;
async function findChoices(page) {
  let best = null;
  for (const f of frames(page)) {
    // Only a chat window: its own frame, or a window opened for the chat.
    if (f === page.mainFrame() && !/chat|messag|support|help/i.test(page.url())) continue;
    // A chat window in a frame whose address says nothing (owner, Dec 23:
    // the menu was inside an iframe): a visible frame whose words sound
    // like a chat counts too.
    if (f !== page.mainFrame() && !/chat|messag|bot|assist|support|help/i.test(f.url())) {
      const shown = await f.frameElement().then((e) => e.isVisible()).catch(() => false);
      const words = shown ? await f.locator('body').innerText({ timeout: 2000 }).catch(() => '') : '';
      if (!/\b(chat|agent|assistant|support|help|how can (we|i) help|choose|select (an |one )?option|what can (we|i) help)\b/i.test(words)) continue;
    }
    const els = f.locator(CHOICE_SEL);
    const n = Math.min(await els.count().catch(() => 0), 30);
    const labels = [];
    for (let i = 0; i < n; i++) {
      const t = (await els.nth(i).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      if (t.length < 2 || t.length > 50 || NOT_CHOICE.test(t) || labels.includes(t)) continue;
      labels.push(t);
    }
    if (labels.length >= 2 && labels.length <= 12 && (!best || labels.length > best.labels.length)) best = { frame: f, labels };
  }
  return best;
}

// Test mode only: the boxes and buttons on screen, by their labels.
async function dump(page) {
  // The boxes on screen, by their labels only (never what is typed).
  for (const f of frames(page)) {
    const boxes = await f.locator('input:not([type="hidden"]), textarea, select, [contenteditable="true"], [role="textbox"]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => [e.tagName, e.type || '', e.getAttribute('placeholder') || '', e.getAttribute('aria-label') || '', e.name || '', e.id || ''].join('|').slice(0, 120)).slice(0, 25)).catch(() => []);
    if (boxes.length) log('boxes', { frame: (() => { try { return new URL(f.url()).pathname.slice(0, 60); } catch { return ''; } })(), boxes });
  }
  for (const f of frames(page)) {
    const btns = await f.locator('button, a, [role="button"], [role="option"], li').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => `${e.tagName}:${(e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40)}`).filter((x) => x.length > 3).slice(0, 40)).catch(() => []);
    if (btns.length) log('buttons', { frame: (() => { try { return new URL(f.url()).pathname.slice(0, 60); } catch { return ''; } })(), btns });
  }
}

// The site's own Contact us or Help page (same site), or null.
async function helpPage(page, tried = new Set()) {
  const here = new URL(page.url());
  const base = here.hostname.split('.').slice(-2).join('.');
  const links = await page.locator('a[href]').evaluateAll((els) => els.map((e) => ({ href: e.href, text: (e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60) }))).catch(() => []);
  const ok = links.filter((l) => { try { const u = new URL(l.href); return /^https?:$/.test(u.protocol) && u.hostname.endsWith(base) && u.href !== here.href && (HELP_LINK.test(l.text) || /contact|help|support|customer-?service/i.test(u.pathname + u.hostname.split('.')[0])); } catch { return false; } });
  const rank = (l) => (/contact/i.test(l.text + l.href) ? 0 : /chat/i.test(l.href) ? 0 : /help|support/i.test(l.text + l.href) ? 1 : 2);
  ok.sort((a, b) => rank(a) - rank(b));
  // Up to 3 different pages, best first (a contact page, then help).
  return [...new Set(ok.map((l) => l.href.split('#')[0]))].filter((h) => !tried.has(h)).slice(0, 3);
}

// A start form inside a chat window (not the page's own search boxes).
// A sign-in page or box: never filled in (Dialjet does not log in).
async function isLogin(f) {
  if (/oauth|\/login|\/signin|sign-in|\/auth\b|\/account\/login/i.test(f.url())) return true;
  return (await f.locator('input[type="password"]').count().catch(() => 0)) > 0;
}
async function loginShown(page) {
  for (const f of frames(page)) if (await isLogin(f) && (f === page.mainFrame() || await f.frameElement().then((e) => e.isVisible()).catch(() => false))) return true;
  return false;
}

async function findForm(page) {
  for (const f of frames(page)) {
    if (f === page.mainFrame()) continue;
    if (await isLogin(f)) continue;
    const fields = await startForm(f);
    if (fields.length && fields.length <= 6) return { frame: f, fields };
  }
  return null;
}

// The start form some chats show first (name, email...), next to the box.
async function startForm(frame) {
  const fields = [];
  const cands = frame.locator('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]), select');
  const n = Math.min(await cands.count().catch(() => 0), 12);
  for (let i = 0; i < n; i++) {
    const el = cands.nth(i);
    if (!(await visible(el))) continue;
    const label = await el.evaluate((e) => {
      const byFor = e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`);
      const t = (byFor && byFor.innerText) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || (e.closest('label') && e.closest('label').innerText) || e.getAttribute('name') || '';
      return t.replace(/\s+/g, ' ').replace(/\*/g, '').trim().slice(0, 50);
    }).catch(() => '');
    if (!label || /password|card|ssn|social|pin\b|search|message|type your/i.test(label)) continue;
    fields.push({ el, label });
  }
  return fields;
}

function textNear(frame, input) {
  // The text of the chat window: the input's nearest big ancestor.
  return input.evaluate((e) => {
    let box = e;
    for (let i = 0; i < 12 && box.parentElement; i++) {
      box = box.parentElement;
      const r = box.getBoundingClientRect();
      if (r.height > 320 && box.innerText && box.innerText.length > 20) break;
    }
    return box.innerText || '';
  }).catch(() => (frame === frame.page().mainFrame() ? '' : frame.locator('body').innerText().catch(() => '')));
}

async function type(input, text) {
  const { el, frame } = input;
  await el.click({ timeout: 3000 }).catch(() => {});
  const editable = await el.evaluate((e) => e.isContentEditable).catch(() => false);
  if (editable) await el.page().keyboard.type(text, { delay: 15 });
  else await el.fill(text).catch(async () => { await el.page().keyboard.type(text, { delay: 15 }); });
  await el.press('Enter').catch(() => {});
  await sleep(700);
  const left = await el.evaluate((e) => (e.isContentEditable ? e.innerText : e.value) || '').catch(() => '');
  if (left.trim()) {
    const send = frame.locator('button[aria-label*="send" i], button[title*="send" i], button:has-text("Send"), [type="submit"]');
    if (await send.count().catch(() => 0)) await send.first().click({ timeout: 2000 }).catch(() => {});
  }
}

// ---------- booking a ride on a car service's website ----------
// Fills in the booking form: the caller's name and phone number from
// Dialjet, everything else asked on the phone. Always picks paying the
// driver (cash). Never types a card number, never logs in: if the site asks
// for either, it stops. Nothing is booked until the caller presses 1.
const BOOK_LINK = /\b(book (a |your )?(ride|car|taxi|trip|now|online)|book now|reserve( now| a ride)?|reservations?|schedule a (ride|pickup)|request a (ride|car)|order a (ride|car|taxi)|online booking|book)\b/i;
const NOT_BOOK = /\b(facebook|twitter|instagram|log ?in|sign ?in|sign up|register|account|app store|google play|privacy|terms|cookie|career|job|driver sign|become a driver)\b/i;
const RIDE_FIELD = /pick ?-?up|drop ?-?off|destination|from|where|address|date|time|passenger|when/i;
const SKIP_FIELD = /search|newsletter|subscribe|coupon|promo|gift|captcha|comment|message|note|special|instruction/i;
const CARD = /card ?number|credit|debit|cc-?(num|number|csc|exp)|cvv|cvc|csc|security code|expir|exp(iry)? ?date|billing|routing|account number|bank/i;
const PAY = /pay|payment|method/i;
const CASH = /cash|pay (the )?driver|driver|in (the )?car|on arrival|pay later|in person/i;
const NEXT = /^(next|continue|proceed|get (a )?quote|see (prices|price|rates)|check (price|availability)|search)\b/i;
const FINAL = /book|reserve|confirm|submit|request|send|place|schedule|order|finish|done/i;
const NAME = /^(full |your |passenger |contact )?name\b|^name$/i;
const FIRST = /first ?name|given/i; const LAST = /last ?name|surname|family/i;
const PHONE_F = /phone|mobile|cell|tel\b/i;

async function fieldLabel(el) {
  return el.evaluate((e) => {
    const byFor = e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`);
    let t = (byFor && byFor.innerText) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || (e.closest('label') && e.closest('label').innerText) || '';
    if (!t) { const fs = e.closest('fieldset'); const lg = fs && fs.querySelector('legend'); t = (lg && lg.innerText) || ''; }
    if (!t) { const prev = e.previousElementSibling; if (prev && prev.innerText && prev.innerText.length < 60) t = prev.innerText; }
    if (!t) t = e.getAttribute('name') || e.id || '';
    return t.replace(/\s+/g, ' ').replace(/\*/g, '').replace(/[_-]+/g, ' ').trim().slice(0, 60);
  }).catch(() => '');
}

// Everything visible to fill in, in one frame.
async function bookFields(frame) {
  const out = [];
  const cands = frame.locator('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]):not([type="file"]), select, textarea');
  const n = Math.min(await cands.count().catch(() => 0), 40);
  const radios = new Map();
  for (let i = 0; i < n; i++) {
    const el = cands.nth(i);
    const info = await el.evaluate((e) => ({ tag: e.tagName, type: (e.getAttribute('type') || '').toLowerCase(), name: e.getAttribute('name') || '', ac: e.getAttribute('autocomplete') || '', value: e.value || '', checked: !!e.checked, opts: e.tagName === 'SELECT' ? [...e.options].map((o) => o.text.trim()) : [] })).catch(() => null);
    if (!info) continue;
    if (info.type === 'radio') {
      if (!(await visible(el))) continue;
      const lab = await el.evaluate((e) => { const l = (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) || e.closest('label'); return ((l && l.innerText) || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 40); }).catch(() => '');
      const g = radios.get(info.name) || { kind: 'radio', name: info.name, els: [], o: [] };
      g.els.push(el); g.o.push(lab);
      radios.set(info.name, g);
      continue;
    }
    if (info.type === 'checkbox') continue;
    if (!(await visible(el))) continue;
    const label = await fieldLabel(el);
    if (info.type === 'password') return { danger: 'login' };
    if (CARD.test(label + ' ' + info.name + ' ' + info.ac) && !PAY.test(label) || /^cc-/.test(info.ac)) return { danger: 'card' };
    if (!label || SKIP_FIELD.test(label)) continue;
    const t = info.tag === 'SELECT' ? 'select' : info.type === 'date' ? 'date' : info.type === 'time' ? 'time' : info.type === 'datetime-local' ? 'datetime' : 'text';
    out.push({ el, kind: t, l: label, o: info.opts.filter((x) => x && !/^(select|choose|--|please)/i.test(x)), value: info.value });
  }
  for (const g of radios.values()) {
    const label = (await g.els[0].evaluate((e) => { const fs = e.closest('fieldset'); const lg = fs && fs.querySelector('legend'); return (lg && lg.innerText) || e.getAttribute('name') || ''; }).catch(() => g.name)).replace(/\s+/g, ' ').trim().slice(0, 60);
    out.push({ kind: 'radio', l: label || g.name, o: g.o, els: g.els });
  }
  return { fields: out };
}

async function findBooking(page) {
  for (let round = 0; round < 3; round++) {
    let best = null;
    for (const f of frames(page)) {
      const r = await bookFields(f);
      if (r.danger) return { danger: r.danger };
      const score = r.fields.filter((x) => RIDE_FIELD.test(x.l)).length;
      if (r.fields.length >= 2 && score >= 2 && (!best || score > best.score)) best = { frame: f, fields: r.fields, score };
    }
    if (best) return best;
    // Not on this page: click a "Book a ride" link or button.
    let clicked = false;
    for (const f of frames(page)) {
      const cands = f.locator('a, button, [role="button"]');
      const n = Math.min(await cands.count().catch(() => 0), 300);
      for (let i = 0; i < n && !clicked; i++) {
        const el = cands.nth(i);
        const label = await el.evaluate((e) => [e.innerText || '', e.getAttribute('aria-label') || '', e.getAttribute('title') || ''].join(' ').replace(/\s+/g, ' ').trim().slice(0, 80)).catch(() => '');
        if (!label || !BOOK_LINK.test(label) || NOT_BOOK.test(label) || label.length > 60) continue;
        if (!(await visible(el))) continue;
        await el.click({ timeout: 4000 }).catch(() => {});
        clicked = true;
      }
      if (clicked) break;
    }
    if (!clicked) return null;
    await sleep(5000);
    if (await robotWall(page)) return { danger: 'robot' };
  }
  return null;
}

async function setValue(fd, v) {
  if (fd.kind === 'radio') {
    const i = fd.o.findIndex((x) => x === v);
    if (i >= 0) await fd.els[i].check({ timeout: 3000 }).catch(() => fd.els[i].click({ timeout: 3000 }).catch(() => {}));
    return;
  }
  if (fd.kind === 'select') { await fd.el.selectOption({ label: v }).catch(() => {}); return; }
  await fd.el.fill(v).catch(async () => { await fd.el.click().catch(() => {}); await fd.el.page().keyboard.type(v, { delay: 20 }); });
  if (/address|pick|drop|from|to\b|destination|where/i.test(fd.l)) {
    // Address boxes often show suggestions: take the first one.
    await sleep(1500);
    const sug = fd.el.page().locator('.pac-item, [role="option"], [role="listbox"] li');
    if (await sug.count().catch(() => 0) && await visible(sug.first())) await sug.first().click({ timeout: 2000 }).catch(() => {});
  }
}

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function sayable(v) {
  let m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${MONTH[Number(m[2]) - 1]} ${Number(m[3])}`;
  m = String(v).match(/^(\d{2}):(\d{2})$/);
  if (m) { const h = Number(m[1]); return `${h % 12 || 12}${m[2] === '00' ? '' : ':' + m[2]} ${h < 12 ? 'AM' : 'PM'}`; }
  return v;
}

async function book(page, browser, job) {
  const pre = job.pre || {};
  const fail = async (why) => { log('failed', { why }); await talk({ p: 'chatsync', st: 'failed', why }); await browser.close(); };
  const seen = new Set((await page.locator('body').innerText().catch(() => '')).split('\n').map((x) => x.trim()).filter(Boolean));
  let at = await findBooking(page);
  if (!at) {
    const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 5000);
    return fail(/sign in|log ?in|create an account/i.test(body) && /book/i.test(body) ? 'login' : 'noform');
  }
  if (at.danger) return fail(at.danger);
  log('found-form', { n: at.fields.length });
  let reviews = 0;
  const done = new Set();
  const summary = [];
  for (let step = 1; step <= 4; step++) {
    const ask = [];
    for (const fd of at.fields) {
      const key = fd.l.toLowerCase();
      if (done.has(key)) continue;
      // Payment: always pay the driver. A site that only takes cards: stop.
      if ((fd.kind === 'select' || fd.kind === 'radio') && (PAY.test(fd.l) || fd.o.some((o) => CASH.test(o)) && fd.o.some((o) => /card|credit|paypal/i.test(o)))) {
        const cash = fd.o.find((o) => CASH.test(o));
        if (!cash) return fail('card');
        await setValue(fd, cash); done.add(key); continue;
      }
      if (FIRST.test(fd.l) && pre.name) { await setValue(fd, pre.name.split(' ')[0]); done.add(key); summary.push(`${fd.l}: ${pre.name.split(' ')[0]}`); continue; }
      if (LAST.test(fd.l) && pre.name && pre.name.includes(' ')) { await setValue(fd, pre.name.split(' ').slice(1).join(' ')); done.add(key); summary.push(`${fd.l}: ${pre.name.split(' ').slice(1).join(' ')}`); continue; }
      if (NAME.test(fd.l) && pre.name) { await setValue(fd, pre.name); done.add(key); summary.push(`${fd.l}: ${pre.name}`); continue; }
      if (PHONE_F.test(fd.l) && /^\d{10}$/.test(pre.phone || '')) { await setValue(fd, pre.phone); done.add(key); summary.push(`${fd.l}: ${pre.phone.split('').join(' ')}`); continue; }
      if (fd.kind === 'text' && fd.value && !RIDE_FIELD.test(fd.l)) { done.add(key); continue; }
      if ((fd.kind === 'select' || fd.kind === 'radio') && !fd.o.length) { done.add(key); continue; }
      if (fd.kind === 'datetime') { ask.push({ fd, q: { l: fd.l + ', the day', t: 'date' }, part: 'd' }, { fd, q: { l: fd.l + ', the time', t: 'time' }, part: 't' }); continue; }
      ask.push({ fd, q: { l: fd.l, t: fd.kind === 'radio' ? 'select' : fd.kind, o: fd.o.slice(0, 9) } });
    }
    if (ask.length) {
      await talk({ p: 'chatsync', st: 'form', fs: String(step), form: JSON.stringify(ask.slice(0, 12).map((a) => a.q)) });
      const t0 = Date.now();
      let answers = null;
      while (Date.now() - t0 < 8 * 60000) {
        const r = await talk({ p: 'chatsync' });
        if (r.end) { await browser.close(); return; }
        if (r.form && Number(r.form._done) >= step) { answers = r.form; break; }
        await sleep(2500);
      }
      if (!answers) return fail('time');
      const dt = {};
      for (const a of ask.slice(0, 12)) {
        const v = String(answers[a.q.l] || '');
        if (!v) continue;
        if (a.part) { dt[a.fd.l] = dt[a.fd.l] || { fd: a.fd }; dt[a.fd.l][a.part] = v; continue; }
        await setValue(a.fd, v); done.add(a.fd.l.toLowerCase());
        summary.push(`${a.fd.l}: ${sayable(v)}`);
      }
      for (const x of Object.values(dt)) if (x.d) { const v = `${x.d}T${x.t || '12:00'}`; await setValue(x.fd, v); done.add(x.fd.l.toLowerCase()); summary.push(`${x.fd.l}: ${sayable(x.d)} at ${sayable(x.t || '12:00')}`); }
    }
    // The button that goes on.
    const btns = at.frame.locator('button, input[type="submit"], [role="button"], a.button, a.btn');
    const n = Math.min(await btns.count().catch(() => 0), 60);
    let next = null; let fin = null;
    for (let i = 0; i < n; i++) {
      const b = btns.nth(i);
      if (!(await visible(b))) continue;
      const label = (await b.evaluate((e) => (e.innerText || e.value || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim()).catch(() => '')).slice(0, 40);
      if (!label || NOT_BOOK.test(label)) continue;
      if (NEXT.test(label) && !next) next = b;
      else if (FINAL.test(label) && !fin) fin = b;
    }
    if (next && !fin) {
      await next.click({ timeout: 4000 }).catch(() => {});
      await sleep(5000);
    } else if (fin) {
      // Read it back to the caller; book only after they press 1.
      reviews += 1;
      await talk({ p: 'chatsync', st: 'review', out: JSON.stringify([summary.join('. ').slice(0, 900) || 'The form is filled in.']) });
      const t0 = Date.now();
      let go = false;
      while (Date.now() - t0 < 5 * 60000) {
        const r = await talk({ p: 'chatsync' });
        if (r.end) { await browser.close(); return; }
        if (r.form && Number(r.form._go) >= reviews) { go = true; break; }
        await sleep(2000);
      }
      if (!go) return fail('time');
      await fin.click({ timeout: 4000 }).catch(() => {});
      log('submitted');
      await sleep(8000);
    } else return fail('notdone');
    if (await robotWall(page)) return fail('robot');
    // What came next: card or log-in (stop), more questions, or the answer.
    const nx = await findBooking(page).catch(() => null);
    if (nx && nx.danger) return fail(nx.danger);
    const stillBad = await at.frame.locator(':invalid:visible').count().catch(() => 0);
    if (fin && stillBad) return fail('notdone');
    if (nx && nx.fields && nx.fields.some((x) => !done.has(x.l.toLowerCase()) && !x.value)) { at = nx; continue; }
    if (fin) {
      const now = (await page.locator('body').innerText().catch(() => '')).split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && !seen.has(x));
      const best = now.filter((x) => /confirm|thank|booked|reserv|received|success|scheduled|driver|reference|number/i.test(x));
      await talk({ p: 'chatsync', st: 'closed', out: JSON.stringify([(best.length ? best : now).slice(0, 4).join(' ').slice(0, 900) || 'The booking was sent.']) });
      log('done');
      await browser.close();
      return;
    }
    if (nx && nx.fields) at = nx;
  }
  return fail('notdone');
}

async function main() {
  if (!PROBE && (!SITE || !/^[0-9a-f]{12}$/.test(ID || '') || !K)) { log('bad-args'); process.exit(1); }
  const job = await talk({ p: 'chatjob' });
  if (!job.url) { log('no-job'); return; }
  const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH || undefined, headless: true });
  let page = await browser.newPage({ viewport: { width: 1280, height: 900 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', locale: 'en-US' });
  const fail = async (why) => { log('failed', { why }); await talk({ p: 'chatsync', st: 'failed', why }); await browser.close(); };
  try {
    await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  } catch { return fail('error'); }
  await sleep(5000);
  if (await robotWall(page)) return fail('robot');
  // Close cookie banners that cover the page.
  for (const f of frames(page)) {
    const ok = f.locator('button:has-text("Accept"), button:has-text("I agree"), button:has-text("Got it"), button:has-text("OK")');
    if (await ok.count().catch(() => 0) && await visible(ok.first())) await ok.first().click({ timeout: 1500 }).catch(() => {});
  }
  if (job.mode === 'book') return book(page, browser, job);

  // Find the chat box, clicking up to 6 likely chat buttons. Chat buttons
  // often load late; with none after 2 tries, the site's Contact us or
  // Help page is opened (one of them), where most chats are.
  let input = await findInput(page);
  let formAt = input ? null : await findForm(page);
  // Up to 2 of the site's own help or contact pages are tried, when the
  // page has no chat button.
  let moved = 0;
  const pagesSeen = new Set([page.url().split('#')[0]]);
  let tried = 0;
  for (let round = 0; !input && !formAt && round < 8; round++) {
    const ls = await launchers(page);
    if (!ls.length && round >= 2 && moved < 2) {
      moved++;
      const to = (await helpPage(page, pagesSeen))[0];
      if (to) pagesSeen.add(to);
      if (to) {
        log('help-page');
        await page.goto(to, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await sleep(6000);
        if (await robotWall(page)) return fail('robot');
        input = await findInput(page);
        if (!input) formAt = await findForm(page);
        continue;
      }
    }
    if (!ls.length) { await sleep(4000); continue; }
    // A different button each time (the first one may do nothing).
    const pick = ls[tried++ % ls.length];
    if (PROBE) log('click', { label: (await pick.el.evaluate((e) => (e.innerText || e.getAttribute('aria-label') || e.getAttribute('title') || e.id || '').replace(/\s+/g, ' ').trim().slice(0, 50)).catch(() => '')), of: ls.length, tag: await pick.el.evaluate((e) => `${e.tagName} ${(e.getAttribute('href') || '').slice(0, 80)} ${e.getAttribute('target') || ''} ${(e.getAttribute('onclick') || '').slice(0, 60)}`).catch(() => '') });
    // Many chats open in a new window: follow it.
    const popup = page.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
    await pick.el.click({ timeout: 4000 }).catch(() => {});
    const win = await realWindow(await popup);
    if (win) {
      log('new-window', { host: (() => { try { return new URL(win.url()).hostname; } catch { return ''; } })() });
      page = win;
    }
    // A "Start chat" button often loads the chat window slowly.
    await sleep(/start/i.test(await pick.el.innerText().catch(() => '')) ? 12000 : 6000);
    if (await robotWall(page)) return fail('robot');
    input = await findInput(page);
    if (!input) formAt = await findForm(page);
    if (!input && !formAt && await findChoices(page)) break;
  }
  // Topic buttons first: the caller picks each by key, until the message
  // box shows (up to 5 levels).
  let asked = 0;
  const needsLogin = [];
  const deadEnds = [];
  let prevLabels = [];
  let lastWhy = '';
  // After a topic that asks for a sign-in, the topic buttons are often gone:
  // the chat is opened again from the same page (owner, Dec 23: Snapfish).
  const chatPage = page.url();
  let reopened = 0;
  async function reopen() {
    reopened++;
    log('reopen', { n: reopened });
    await page.goto(chatPage, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await sleep(6000);
    for (let t = 0; t < 4; t++) {
      const c0 = await findChoices(page);
      if (c0) return c0;
      const ls = await launchers(page);
      if (ls.length) await ls[t % ls.length].el.click({ timeout: 4000 }).catch(() => {});
      await sleep(6000);
    }
    return findChoices(page);
  }
  for (let level = 1; !input && !formAt && level <= 6; level++) {
    asked = level;
    let ch = await findChoices(page);
    if (!ch && (lastWhy === 'login' || lastWhy === 'dead') && reopened < 2) { ch = await reopen(); prevLabels = []; }
    if (!ch) break;
    // After a pick, the buttons that are new (Snapfish: "Yes! Connect to
    // live agent", "No thanks"); else the same list, less the dead ends.
    const fresh = prevLabels.length ? ch.labels.filter((x) => !prevLabels.includes(x)) : [];
    const opts = (fresh.length ? fresh : ch.labels).filter((x) => !needsLogin.includes(x) && !deadEnds.includes(x)).slice(0, 8);
    // Every choice tried: a sign-in only if one of them really asked for one.
    if (!opts.length) return fail(needsLogin.length ? 'login' : 'dead');
    log('choices', { n: opts.length, level });
    const q = lastWhy === 'login' ? 'another topic, because that one needs a sign-in, which I do not do' : lastWhy === 'dead' ? 'another topic, because that one did not open anything' : level === 1 ? 'a topic' : 'the next step';
    lastWhy = '';
    let pickTxt = '';
    if (PROBE) {
      // Test mode clicks the topic named in PROBE_PICK (one per level, by |),
      // or stops here.
      const want = (process.env.PROBE_PICK || '').split('|')[level - 1] || '';
      pickTxt = opts.find((o) => o.toLowerCase() === want.toLowerCase()) || '';
      log('probe-choices', { opts, pick: pickTxt });
      if (!pickTxt) { await browser.close(); return; }
    } else await talk({ p: 'chatsync', st: 'form', form: JSON.stringify([{ l: q, t: 'select', o: opts }]), fs: String(level) });
    for (const t0 = Date.now(); !pickTxt && Date.now() - t0 < 5 * 60000;) {
      const r = await talk({ p: 'chatsync' });
      if (r.end) { await browser.close(); return; }
      if (r.form && Number(r.form._done) >= level && r.form[q]) { pickTxt = String(r.form[q]); break; }
      await sleep(2500);
    }
    if (!pickTxt) return fail('time');
    const all = ch.frame.locator(CHOICE_SEL);
    const exact = all.filter({ hasText: new RegExp(`^\\s*${pickTxt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') });
    const btn = (await exact.count().catch(() => 0)) ? exact.first() : all.filter({ hasText: pickTxt }).first();
    const loginBefore = await loginShown(page);
    const popup = page.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
    await btn.click({ timeout: 4000 }).catch(() => {});
    const win = await realWindow(await popup);
    if (win) {
      log('new-window', { host: (() => { try { return new URL(win.url()).hostname; } catch { return ''; } })() });
      if (await isLogin(win.mainFrame())) { await win.close().catch(() => {}); } else page = win;
    }
    await sleep(6000);
    if (PROBE) await dump(page);
    if (/agent|live|representative|human|person|specialist|chat with/i.test(pickTxt)) agentAsked = true;
    // A topic that needs a sign-in: say so, and offer the other topics.
    if ((win && page !== win) || (!loginBefore && await loginShown(page))) {
      log('topic-login');
      needsLogin.push(pickTxt);
      lastWhy = 'login';
      if (PROBE) { log('probe-done', { login: pickTxt }); await browser.close(); return; }
      await page.keyboard.press('Escape').catch(() => {});
      continue;
    }
    let changed = false;
    for (let i = 0; i < 3 && !(input = await findInput(page)); i++) {
      if (await findChoices(page).then((c) => c && c.labels.join('|') !== ch.labels.join('|'))) { changed = true; break; }
      await sleep(3000);
    }
    if (!input) formAt = await findForm(page);
    if (!input && !formAt && !changed && !win) { log('topic-dead'); deadEnds.push(pickTxt); lastWhy = 'dead'; continue; }
    prevLabels = ch.labels;
  }
  if (!input && !formAt) {
    // For the log: what the page had, never any text from it.
    if (PROBE) await dump(page);
    log('no-chat-seen', { frames: frames(page).length, hosts: [...new Set(frames(page).map((f) => { try { return new URL(f.url()).hostname; } catch { return ''; } }).filter(Boolean))].slice(0, 12), moved });
    const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 4000);
    return fail(/sign in to chat|log ?in to (start|chat|continue)|please sign in/i.test(body) ? 'login' : 'nochat');
  }
  log(input ? 'found-box' : 'found-form');
  if (PROBE && formAt) log('form-fields', { labels: formAt.fields.map((x) => x.label) });
  if (PROBE) { log('probe-done', { url: page.url().slice(0, 120), frame: input ? (() => { try { return new URL(input.frame.url()).hostname; } catch { return ''; } })() : '' }); await browser.close(); return; }

  // A start form (name, email, question) in the chat window.
  if (!formAt && input) { const f2 = await startForm(input.frame); if (f2.length && f2.length <= 6 && input.frame !== page.mainFrame()) formAt = { frame: input.frame, fields: f2 }; }
  const form = formAt ? formAt.fields : [];
  const formFrame = formAt ? formAt.frame : null;
  if (form.length) {
    log('form', { n: form.length });
    const fsn = asked + 1;
    await talk({ p: 'chatsync', st: 'form', form: JSON.stringify(form.map((x) => x.label)), fs: String(fsn) });
    const t0 = Date.now();
    let answers = null;
    while (Date.now() - t0 < 5 * 60000) {
      const r = await talk({ p: 'chatsync' });
      if (r.end) { await browser.close(); return; }
      if (r.form && Number(r.form._done) >= fsn) { answers = r.form; break; }
      await sleep(2500);
    }
    if (!answers) return fail('time');
    for (const f of form) {
      const v = answers[f.label];
      if (!v) continue;
      const tag = await f.el.evaluate((e) => e.tagName).catch(() => '');
      if (tag === 'SELECT') await f.el.selectOption({ label: v }).catch(() => {});
      else await f.el.fill(v).catch(() => {});
    }
    const go = formFrame.locator('button:has-text("Start"), button:has-text("Chat"), button:has-text("Submit"), button:has-text("Continue"), button:has-text("Next"), [type="submit"]');
    if (await go.count().catch(() => 0)) await go.first().click({ timeout: 3000 }).catch(() => {});
    await sleep(5000);
    for (let i = 0; i < 4 && !(input = await findInput(page)); i++) await sleep(3000);
    if (!input) return fail('nochat');
  }

  // Remember what is already on screen; only new lines are sent on.
  const seen = new Set();
  const lines = (t) => String(t || '').split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && !SKIP_LINE.test(x));
  for (const l of lines(await textNear(input.frame, input.el))) seen.add(l);
  // The greeting that is already there is worth hearing.
  const greet = [...seen].filter((l) => l.length > 15 && /[a-z]/i.test(l)).slice(-3);
  await talk({ p: 'chatsync', st: 'ready', out: JSON.stringify(greet.length ? [greet.join(' ')] : []) });
  log('ready');

  const start = Date.now();
  let sent = 0;
  const mine = new Set();
  while (Date.now() - start < MAX_MS) {
    await sleep(2500);
    const r = await talk({ p: 'chatsync' });
    if (r.end) break;
    if (r.ping && Date.now() - r.ping > NO_CALLER_MS) { log('caller-gone'); break; }
    const said = Array.isArray(r.in) ? r.in : [];
    while (sent < said.length) {
      const text = said[sent++];
      mine.add(text.replace(/\s+/g, ' ').trim());
      const fresh = (await findInput(page)) || input;
      await type(fresh, text);
      log('typed');
    }
    const box = (await findInput(page)) || input;
    const now = lines(await textNear(box.frame, box.el));
    const news = [];
    for (const l of now) {
      if (seen.has(l)) continue;
      seen.add(l);
      if (mine.has(l) || [...mine].some((m) => m && l.includes(m) && l.length < m.length + 25)) continue;
      news.push(l);
    }
    if (news.length) { await talk({ p: 'chatsync', out: JSON.stringify([news.join(' ').slice(0, 1500)]) }); log('heard', { n: news.length }); }
    if (/chat (has )?ended|conversation (has )?ended|agent has left|this chat is closed/i.test(news.join(' '))) {
      await talk({ p: 'chatsync', st: 'closed' });
      break;
    }
  }
  await talk({ p: 'chatsync', st: 'closed' }).catch(() => {});
  await browser.close();
  log('done');
}

main().catch(async (e) => {
  log('crash', { kind: e && e.name });
  try { await talk({ p: 'chatsync', st: 'failed', why: 'error' }); } catch { /* nothing */ }
  process.exit(0);
});
