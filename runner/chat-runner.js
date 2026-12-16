'use strict';
// Dialdesk website chat: the hidden browser. Runs as a GitHub Action in the
// owner's private repository (runner/chat.yml), started by Dialdesk for one
// chat. It opens the company's chat page, finds the chat box, types what the
// caller says, and sends back what the chat answers. It never logs what is
// said, and it stops when the caller ends the chat, hangs up, or after 45
// minutes. It does not log in anywhere.
//
//   node chat-runner.js <site> <id> <k>
//   site: the Dialdesk address (https://.../shop is added), id and k: the chat.

const { chromium } = require('playwright-core');

const [SITE, ID, K] = process.argv.slice(2);
const MAX_MS = 45 * 60000;
const NO_CALLER_MS = 3 * 60000;
const LAUNCH = /\b(live chat|chat with (us|an? (agent|expert|specialist|person|representative))|chat now|start (a )?chat|chat online|message us|chat)\b/i;
const NOT_LAUNCH = /\b(chatgpt|chat history|whatsapp|facebook|messenger|privacy|cookie|terms|log ?in|sign ?in)\b/i;
const INPUT_HINT = /message|type|question|ask|chat|reply|write|help|enter/i;
const SKIP_LINE = /^(\d{1,2}:\d{2}\s*(am|pm)?|today|yesterday|just now|now|sent|delivered|read|seen|send|minimize|close|attach|.{0,3}|.* is typing.*|typing\.*|powered by .*|type (a|your) message.*|write a message.*)$/i;

const log = (step, extra = {}) => console.log(JSON.stringify({ step, ...extra })); // no chat text, ever
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function talk(params) {
  const body = new URLSearchParams({ id: ID, k: K, ...params });
  const res = await fetch(`${SITE.replace(/\/$/, '')}/shop`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return {}; }
}

// Every frame of the page, the page itself first.
const frames = (page) => page.frames();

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
      if (/search|zip|email|e-mail|phone|name|password|login|user|first|last/i.test(hint) && !/message/i.test(hint)) continue;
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

// A start form inside a chat window (not the page's own search boxes).
async function findForm(page) {
  for (const f of frames(page)) {
    if (f === page.mainFrame()) continue;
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

async function main() {
  if (!SITE || !/^[0-9a-f]{12}$/.test(ID || '') || !K) { log('bad-args'); process.exit(1); }
  const job = await talk({ p: 'chatjob' });
  if (!job.url) { log('no-job'); return; }
  const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', locale: 'en-US' });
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

  // Find the chat box, clicking up to 4 likely chat buttons.
  let input = await findInput(page);
  let formAt = input ? null : await findForm(page);
  for (let round = 0; !input && !formAt && round < 4; round++) {
    const ls = await launchers(page);
    if (!ls.length) { await sleep(4000); continue; }
    await ls[0].el.click({ timeout: 4000 }).catch(() => {});
    await sleep(6000);
    if (await robotWall(page)) return fail('robot');
    input = await findInput(page);
    if (!input) formAt = await findForm(page);
  }
  if (!input && !formAt) {
    const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 4000);
    return fail(/sign in to chat|log ?in to (start|chat|continue)|please sign in/i.test(body) ? 'login' : 'nochat');
  }
  log(input ? 'found-box' : 'found-form');

  // A start form (name, email, question) in the chat window.
  if (!formAt && input) { const f2 = await startForm(input.frame); if (f2.length && f2.length <= 6 && input.frame !== page.mainFrame()) formAt = { frame: input.frame, fields: f2 }; }
  const form = formAt ? formAt.fields : [];
  const formFrame = formAt ? formAt.frame : null;
  if (form.length) {
    log('form', { n: form.length });
    await talk({ p: 'chatsync', st: 'form', form: JSON.stringify(form.map((x) => x.label)) });
    const t0 = Date.now();
    let answers = null;
    while (Date.now() - t0 < 5 * 60000) {
      const r = await talk({ p: 'chatsync' });
      if (r.end) { await browser.close(); return; }
      if (r.form && r.form._done) { answers = r.form; break; }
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
