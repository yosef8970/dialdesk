'use strict';
const { AsyncLocalStorage } = require('async_hooks');
const { sectionOf, sectionFix, sameSaid, soundsLike } = require('./heard');
const heard = require('./heard');
const { hasCard, hasSSN, luhn, CARD_SAY, SSN_SAY } = require('./cardcheck');
// Dialjet call flow. One webhook, POST /voice?t=<signed session token>.
// handle() turns one Twilio request into one TwiML document.
//
// Keypad conventions everywhere: 0 help, * back, # finishes an entry.
// Nothing personal is said before the PIN is accepted.

const T = require('./twiml');
const menumap = require('./menumap');
const session = require('./session');
const { SECTIONS, NEW_MAIL } = require('./gmail');
const { chunk, speakNumbers } = require('./clean');
const { paged } = require('./paged');
const { findPackages, detect, speakPackage, shortPackage, carrierOf, CARRIER_PHONES } = require('./packages');
const { speakLive } = require('./track');
const intent = require('./intent');
const net = require('./net');
const { speakPeriod } = require('./weather');
const { lookupZip, sayDigits, findTown, nearestZip } = require('./zips');
const decency = require('./decency');
const blocklist = require('./blocklist');
const { createGuard, stepUpFresh } = require('./security');
const { createAudit } = require('./connectors/audit');
const alertsLib = require('./connectors/alerts');
const { createRegistry } = require('./connectors');

const MAX_PIN_TRIES = 3;
const MAX_SILENCE = 3;

// Kinds that may be asked about together ("order milk and call a taxi").
const MIX_KINDS = new Set(['shop', 'bestprice', 'unlist', 'list', 'car', 'call', 'find', 'chat', 'support', 'writemail', 'letter', 'money', 'agent', 'email', 'mailfrom', 'weather', 'markets', 'stock', 'flights', 'directions', 'minyan', 'zmanim', 'balance', 'packages', 'orders', 'nearby', 'outings', 'today']);
// The phone's split of two requests in one sentence (also used by the scorer).
function mixParts(speech) {
  const parts = String(speech).split(/\s*(?:,\s*)?\b(?:and then|and also|and|then|also|plus)\b\s*/i).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 2);
  if (parts.length < 2) return null;
  // "Add flour and candles to my shopping list" is one request with two items.
  const whole = intent.rules(speech);
  if (whole.do === 'shop' && Array.isArray(whole.items) && /\b(?:list|cart)\b/i.test(speech)) return null;
  const a = intent.rules(parts[0]), b = intent.rules(parts[1]);
  return a.do && b.do && a.do !== b.do && MIX_KINDS.has(a.do) && MIX_KINDS.has(b.do) ? [parts[0], parts[1], a.do, b.do] : null;
}
function createIvr(deps) {
  const cfg = deps.config;
  const confirmLib = require('./confirm');
  // Screens where a name can also be typed on the keypad.
  const CAN_TYPE = /^(mncity|mnsay|balbk)$/;
  const log = deps.log || (() => {});
  // Banks, Gelt, payments, carriers and company support lines: on, unless
  // the owner sets DIALDESK_LIVE_AGENTS=off. Concierge and errand agents
  // (like Shopasgo) are a separate switch, off unless DIALDESK_CONCIERGE=on.
  const DESK = cfg.liveAgents !== false;
  const AGENTS = DESK && !!cfg.concierge;
  // Website chat with a company's own customer support stays on (the
  // owner wants it). Only concierge and errand agents are behind AGENTS.
  const CHAT_ON = () => !!(deps.webchat && deps.ask && deps.store);
  const now = deps.now || (() => Date.now());
  // Security trail and the PIN guard (src/security.js).
  const auditLog = deps.audit || createAudit({ store: deps.store, now });
  const audit = (e, m) => { auditLog.record(e, m); };
  const guard = createGuard({
    store: deps.store, secret: cfg.sessionSecret, now, allow: cfg.allowCallers || [], audit,
    trusted: async () => {
      const sec = await securityBox();
      return [...(cfg.trustedCallers || []), ...(sec && Array.isArray(sec.trusted) ? sec.trusted : [])];
    },
  });
  // The website's Security box (pause, caller list, trusted numbers): read
  // once and kept 15 seconds, so a PIN step reads it one time, not twice.
  let secCache = null;
  async function securityBox() {
    if (!deps.store) return null;
    const t = Date.now();
    if (secCache && t - secCache.at < (cfg.secCacheMs ?? 15000)) return secCache.v;
    const v = await Promise.race([deps.store.get('security').catch(() => null), new Promise((r) => setTimeout(() => r(null), 2500))]);
    secCache = { at: t, v };
    return v;
  }
  // Actions that send, order, or move something: "1" on these screens asks
  // for the confirmation PIN, unless it was entered in the last 5 minutes.
  const STEP_UP = /^(obq|lok|mlok|fwdok|rconf|shc|payok|srmok)$/;
  const stepUpHash = cfg.stepUpHash || cfg.pinHash;
  const SU_KEY = (s) => 'su:' + s.c;

  const url = (state) => {
    const st = withBack(state);
    let t = session.encode(cfg.sessionSecret, st, now());
    // A link stays short: if the screens to go back to make it long, they are left out.
    if (t.length > 2500 && st && st.bs) t = session.encode(cfg.sessionSecret, { ...st, bs: undefined }, now());
    return `${cfg.baseUrl}/voice?t=${encodeURIComponent(t)}`;
  };

  // ---------- star goes back one step ----------
  // Each screen remembers the screens before it (state "bs", newest first,
  // at most 4, kept small because it rides in the call's URL). A key or a
  // spoken answer that opens a different screen adds the screen it came
  // from; star opens it again. The main menu starts over. Screens whose
  // drawing does something (places a call, sends), and prompts that only
  // ask for a ZIP code, a name or an amount, are never kept.
  const backCtx = new AsyncLocalStorage();
  const NO_BACK = /^(obs|obk|obg|obi|obz|obq|obd|obx|oby|obw|prepw|alload|balload|balask|balaskgo|siw|siwk|balamt|balst|su|sdh|carat|carhow|lok|mlok|fwdok|rconf|payok|shc|shw|shpl|shpq|wcw|wcs|wcfind|askrun|uq|uqgo|fw|pklive|pkgload|taxiload|tdload|hdm|code|paused|pin|idx|wxzip|znzip|tzip|pfsay|tripat|pktype|payamt|abname|abaddr|abmail|abnum|caradd|carnum|agtadd|agtnum|mlsay|mlmore|reply|shv|shq|shy|sha|shx|tdsq|say|wc|wcsay|wcf|mnsay|mnkey|mnwhat|mnwc|asksay|askans|abkind)$/;
  // Screens where a spoken item or shul name is expected, and the section each is in.
  const OFF_TOPIC_FROM = { sh: 'shop', shpo: 'shop', mncity: 'minyan' };
  const SECTION_OF = { email: 'mail', mailfrom: 'mail', packages: 'mail', weather: 'today', today: 'today', markets: 'today', stock: 'today', zmanim: 'minyan', minyan: 'minyan', flights: 'go', car: 'go', directions: 'go', outings: 'go', balance: 'money', money: 'money', letter: 'mail', writemail: 'mail', alerts: 'mail', shop: 'shop', list: 'shop', unlist: 'shop', bestprice: 'shop', orders: 'shop' };
  // A question or a request, not a name: "candles" stays an item.
  const ASKED = /\b(what|when|where|who|how|is there|do i|did i|have i|any|call|read|check|tell me|find|get me|take me|directions?|go to|my|i need|i want|order|add|put|remove|delete)\b/i;
  const BACK_DROP = ['bs', 'kq', 'sd', 'n', 'c', 'st', 'auth', 'r', 'go', 'gr', 'rt', 'rtd', 'fs', 'hl', 'hr', 'lh', 'sk', 'sx', 'hv', 'ho', 'hd', 'hm'];
  function snapOf(st) {
    if (!st || !st.s || NO_BACK.test(st.s)) return null;
    const o = {};
    for (const [k, v] of Object.entries(st)) if (!BACK_DROP.includes(k) && v !== undefined) o[k] = v;
    // Too big to carry: a mark, so star is left to the screen itself.
    return JSON.stringify(o).length <= 600 ? o : { x: st.s };
  }
  function withBack(state0) {
    const b = backCtx.getStore();
    if (!b || !state0 || !state0.auth) return state0;
    // The time star was pressed, so star again right away goes to the main menu.
    const state = b.starAt ? { ...state0, sx: b.starAt } : state0.sx ? { ...state0, sx: undefined } : state0;
    if (state.kq && state.kq.length) return state;
    if (state.s === 'main') return state.bs ? { ...state, bs: undefined } : state;
    let bs = b.inBs;
    if (b.pop) bs = b.pop;
    else if (b.snap && state.s !== b.snap.s) {
      bs = [b.snap, ...(b.inBs || [])].slice(0, 4);
      while (bs.length > 1 && JSON.stringify(bs).length > 1000) bs = bs.slice(0, -1);
    }
    // Back on a screen already in the list (a "back to the list" key, say):
    // the screens after it are forgotten, so star never goes in circles.
    // (Same screen and step: Getting around keeps many steps on one screen.)
    const seen = bs ? bs.findIndex((e) => (e.s || e.x) === state.s && (e.d || '') === (state.d || '')) : -1;
    if (seen >= 0) bs = bs.slice(seen + 1);
    // Coming into a section part way (a shul's directions, Trips' outings):
    // that screen is marked, so star there goes back where the caller was.
    let ent = state.ent;
    if (b.snap && state.s !== b.snap.s && !b.pop) ent = state.d ? `${state.s}:${state.d}` : undefined;
    return { ...state, ent, bs: bs && bs.length ? bs : undefined };
  }
  const speak = (state, text) => T.say(text, { voice: cfg.voice, rate: state.r ?? cfg.defaultRate ?? 2, volume: state.v || 0, hebrewVoice: cfg.hebrewVoice, dialect: cfg.pron, fixes: cfg.pronFixes });

  // Screens where answers are long (addresses, emails, questions, messages).
  const LONG_SAY = /^(obs|msg|reply|fwd|ask|asksay|askans|balask|balaskgo|abaddr|abmail|dir|carat|tripat|ml|mlsay|mlm|wcsay|wcw|wcs|pfsay|mattsay|lsay|ltsay|say|main|sr|wc|shan|shab|shaf)$/;
  // Screens read letter by letter: an email address, a tracking number.
  const SPELL_SAY = /^(abmail|pktype)$/;
  // A prompt the caller can interrupt with one key. Silence comes back to
  // us too (actionOnEmptyResult) so it can be counted.
  function menu(state, text, extra = {}) {
    // Help (0): what this menu says, read quietly to build its help.
    if (helpCapture) { helpCapture.text = String(text); helpCapture.state = state; helpCapture.extra = extra; return ''; }
    if (spokeNow) text = String(text).replace(/^That key is not an option\. /, 'I did not catch that. ').replace(/^That key is not an option\.$/, 'I did not catch that.');
    // A spoken request plays its keys one by one: each menu
    // on the way is skipped silently. A wrong key stops it, so the caller
    // hears where it stopped.
    if (state.kq && state.kq.length) {
      if (!/^(That key is not an option|I could not|I did not)/.test(text)) return T.response(T.redirect(url({ ...state, sd: state.sd || saidHead || undefined })));
      state = { ...state, kq: undefined };
    }
    // A spoken request already said the menu's name ("Weather."): say it once.
    if (state.sd || saidHead) {
      const head = String(state.sd || saidHead).trim().toLowerCase();
      saidHead = '';
      if (head && String(text).trim().toLowerCase().startsWith(head)) text = String(text).trim().slice(head.length).trim() || text;
      state = { ...state, sd: undefined };
    }
    // A connected call that did not go through: say why first (tester list 8).
    if (dialNote) { text = `${dialNote} ${text}`; dialNote = ''; }
    const retryLine = shortRetry && !!preNote;
    if (shortRetry && preNote) {
      text = preNote.trim() + (/^(main|say)$/.test(state.s || '') || /press (star|0)/.test(preNote) ? '' : ' Or press star to go back.');
      preNote = '';
    }
    shortRetry = false;
    let keysOnly = !extra.input || extra.input === 'dtmf';
    // "ls" (words pick a key) belongs to this screen only, never the next.
    if (state.ls) state = { ...state, ls: undefined };
    // A screen that asks the caller to say something listens for speech
    // (owner, Dec 24, A1): "Please say what you need again" never waits
    // for keys only. The main menu always listens.
    if (keysOnly && (extra.numDigits ?? 1) === 1 && !/^(pin|su|dialc|cbo)$/.test(state.s || '')) {
      if (state.s === 'main') { extra = { ...extra, input: 'dtmf speech', timeout: extra.timeout ?? 8, speechTimeout: 2, hints: extra.hints || SAY_HINTS }; keysOnly = false; }
      // Every one-key menu also listens (owner, Dec 24: "as long as you
      // talk it should listen"): "repeat", "go back", a key's name
      // ("packages") or a whole request all work. Typed numbers (a PIN, a
      // ZIP) stay keys only.
      else if (!listenNext) { extra = { ...extra, input: 'dtmf speech', timeout: extra.timeout ?? 6, speechTimeout: 2 }; state = { ...state, ls: 1 }; keysOnly = false; if (retryLine) extra.timeout = Math.max(extra.timeout, 8); }
    }
    if (listenNext && keysOnly && (extra.numDigits ?? 1) === 1 && !/^(pin|su|hc|dialc|cbo)$/.test(state.s || '')) {
      extra = { ...extra, input: 'dtmf speech', timeout: 10, speechTimeout: 2 };
      state = { ...state, ls: 1 };
      text = `I did not hear a key. You can press a key, or say what you want. ${text}`;
    }
    listenNext = false;
    // Room to speak (tester S2, src/twiml.js): never "auto"; 2 seconds of
    // quiet ends an answer, 3 for long answers, 8 seconds to start.
    // An email address or tracking number is read letter by letter; after a
    // miss on a name screen the caller may spell it, so every letter is heard.
    if (extra.input && extra.input.includes('speech')) {
      const sc = state.s || '';
      if (LONG_SAY.test(sc) && !extra.long) extra = { ...extra, long: true };
      if (!extra.speechKind && (SPELL_SAY.test(sc) || (state.hm && confirmLib.kindOf(state) && confirmLib.kindOf(state) !== 'request'))) extra = { ...extra, speechKind: 'spell' };
      if (/^(mn|zn)/.test(sc)) extra = { ...extra, hebrew: true };
      if (extra.speechTimeout === 'auto') extra = { ...extra, speechTimeout: undefined };
    }
    text = withHeard(text);
    if (state.s === 'main' && extra.finishOnKey === undefined) extra = { ...extra, finishOnKey: '' };
    // No screen is speech only (owner, Dec 23): keys always work too, so
    // star always goes back.
    if (extra.input === 'speech') extra = { ...extra, input: 'dtmf speech' };
    if (noSpeechNow) { extra = { ...extra, input: 'dtmf', hints: undefined, speechTimeout: undefined, speechKind: undefined, long: undefined, hebrew: undefined }; state = { ...state, ls: undefined }; }
    // If Twilio's speech listener fails, it goes on to the next verb: the
    // same screen again, keys only (owner, 8c), never a dead call.
    const backup = extra.input && extra.input.includes('speech') ? [T.redirect(url({ ...state, ko: 1 }))] : [];
    return T.response(T.gather(speak(state, text), { action: url(keysOnly && (extra.input || 'dtmf') === 'dtmf' && (extra.numDigits ?? 1) === 1 && /press \d/i.test(text) && !NO_BACK.test(state.s || '') ? { ...state, gk: 1 } : state), numDigits: extra.numDigits ?? 1, timeout: extra.timeout ?? 6, finishOnKey: extra.finishOnKey, actionOnEmptyResult: true, input: extra.input, speechTimeout: extra.speechTimeout, hints: extra.hints, speechKind: extra.speechKind, long: extra.long, hebrew: extra.hebrew, quick: extra.quick }), ...backup);
  }

  // The website's call log (owner, 7e): only the kind of thing done.
  const act = (s, kind) => {
    if (!(deps.store && s && s.c && s.auth)) return;
    Promise.resolve().then(() => require('./activity').record(deps.store, { call: s.c, start: s.st, at: now(), kind })).catch(() => {});
    // Owner, 6f (off by default): a short email when a call did something.
    // Only what was done and when, nothing more.
    const what = { order: 'An order was placed', sent: 'An email was sent', letter: 'A letter or fax was sent' }[kind];
    if (what && deps.gmail && deps.gmail.send) Promise.resolve().then(async () => {
      const b = await require('./voicemail').box(deps.store);
      const r = (await deps.store.get('recap').catch(() => null)) || {};
      if (r.on && b.email) await deps.gmail.send(b.email, 'Dialjet: ' + what.toLowerCase(), `${what} from your Dialjet line, ${require('./voicemail').when(now())}. Your website's Call log shows each call.`);
    }).catch(() => {});
  };
  function goodbye(state, text = 'Goodbye.') {
    act(state, 'end');
    return T.response(speak(state || {}, text), T.hangup());
  }

  // Twilio gives each request about 10 seconds. Slow services (the Gmail
  // script waking up) get a "One moment" and a second try instead of a hang-up.
  let started = Date.now();
  // The menu name a spoken request already said ("Weather."), for this request.
  let saidHead = '';
  let dialNote = '';
  // What the caller just said, said back first ("I heard ShopRite."), and a
  // line to say before a screen asked again (src/confirm.js).
  let heardNote = '';
  let preNote = '';
  // This request came from a failed speech listener: keys only now (8c).
  let noSpeechNow = false;
  let helpCapture = null;
  // A missed answer: the short line only, not the whole screen again
  // (owner, Dec 23: "it restarts the list"). Silence on a keys-only menu:
  // the next try listens for words too.
  let shortRetry = false;
  let listenNext = false;
  // Spoken, not pressed: a wrong answer never says "key" (owner, A5).
  let spokeNow = false;
  const DIAL_NOTE = { busy: 'The line was busy.', 'no-answer': 'No one answered.', failed: 'The call did not go through.', canceled: 'The call did not go through.' };
  const late = () => Date.now() - started > 4000;
  const goOn = (state, text = 'One moment.') => T.response(speak(state, withHeard(text)), T.redirect(url(state)));
  // "I heard X." first, unless the answer already says X; a line asked again.
  const squash = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const HEARD_SKIP_SAID = /^(read .*|hear .*|what .*|things to do.*|yes|yeah|yep|ok|okay|no|nope|um+|uh+|hmm+|thanks?( you)?( very much)?|that s all|that is all|i m done|done|nothing( else)?|remove .*|take off .*|delete .*)$/;
  const HEARD_SKIP_TEXT = /^(i heard|did you|did you mean|sorry|i am sorry|removed|added|for an emergency)|did not catch|cannot help/;
  function withHeard(text) {
    let t = String(text);
    if (preNote) {
      let body = String(t).trim();
      const to = /^I'm transferring you to (.+?)\.\s*$/.exec(preNote.trim());
      if (to && body.toLowerCase().startsWith(to[1].toLowerCase() + '.')) body = body.slice(to[1].length + 1).trim();
      t = `${preNote.trim()} ${body}`.trim(); preNote = '';
    }
    // Not said back: filler ("yes", "thank you"), a refusal, a line that
    // already asks about the words, or one that says what was done with them.
    if (heardNote) {
      const h = squash(heardNote), q = squash(t);
      if (h && !q.includes(h) && !HEARD_SKIP_SAID.test(h) && !HEARD_SKIP_TEXT.test(q)) t = `${confirmLib.sayBack(heardNote)}${t}`;
      heardNote = '';
    }
    return t;
  }

  // Each phone request: outside requests stop about 8 seconds in (net.js),
  // and if the answer is still not ready at 8.7 seconds the caller hears that
  // a service is slow and is back at the main menu, never "an application
  // error has occurred" (Twilio stops a Function after 10 seconds).
  const SLOW_SAY = 'That took too long. Please try again.';
  // Screens where speech is answered at once (no AI, no lookups).
  const SPEECH_NOW = /^(obs|pin|su|wcs|wcw)$/;
  // Spoken requests the menu words settle, with no need to wait for the AI.
  const QUICK_SAY = new Set(['email', 'writemail', 'main', 'help', 'hangup', 'today', 'repeat', 'clock', 'hello', 'cant', 'secret', 'trick', 'dont', 'holiday', 'jumble']);
  // The waiting sound (owner, R3, src/prep.js): a lookup started as a
  // second request saves its answer here; the call checks after each sound.
  let curCall = {};
  let curConf = 0; // how sure the phone was of these words, 0 when not told
  const PREP_KEY = (k) => 'prep:' + k;
  async function prepRun(req) {
    const key = String(req.prep);
    const rest = { ...req }; delete rest.prep;
    let x = null;
    try {
      const ctx = {};
      x = await Promise.race([net.within(Date.now() + 8500, () => backCtx.run(ctx, () => handleIn(rest))), new Promise((r) => setTimeout(() => r(null), 9000))]);
    } catch { x = null; }
    if (typeof x === 'string' && deps.store) await deps.store.set(PREP_KEY(key), { x }, 300).catch(() => {});
    return T.response();
  }
  async function goOnWait(state, text, star = '') {
    const say1 = (st) => (star ? starFixes(st, star) + (text ? speak(st, text) : '') : speak(st, withHeard(text)));
    if (star && (!cfg.waitUrl || !deps.prep || !deps.store || !curCall.sid)) return T.response(say1(state), T.redirect(url(state)));
    if (!cfg.waitUrl || !deps.prep || !deps.store || !curCall.sid) return goOn(state, text);
    const key = require('crypto').randomBytes(8).toString('hex');
    const t = new URL(url(state)).searchParams.get('t');
    const sent = await deps.prep({ t, CallSid: curCall.sid, From: curCall.from, To: curCall.to, AccountSid: curCall.acct, prep: key }).catch(() => false);
    if (!sent) return star ? T.response(say1(state), T.redirect(url(state))) : goOn(state, text);
    return T.response(say1(state), `<Play>${T.esc(cfg.waitUrl)}</Play>`, T.redirect(url({ ...state, s: 'prepw', pv: state.s, pk: key, pw: 0, go: 1 })));
  }
  // What was heard, said back; star right then means it was not that (owner, Jan 1).
  const NOT_THAT = ' If that is not what you meant, press star.';
  function starFixes(state, text) {
    return T.gather(speak(state, withHeard(text) + NOT_THAT), { action: url({ ...state, s: 'uq', uq: state.s, go: undefined }), numDigits: 1, timeout: 2, quick: true, finishOnKey: '', actionOnEmptyResult: false, input: 'dtmf speech', speechTimeout: 2 });
  }
  const wordKind = (w) => {
    const t = String(w).toLowerCase();
    if (t.length < 3) return '';
    if (/^(mincha|maariv|shacharis|shkia|netz|candle lighting)$/.test(t)) return 'daven';
    if (/^(today|tonight|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|shabbos)$/.test(t)) return 'day';
    try { if (require('./clarify').isTown(t)) return 'town'; } catch { /* no list */ }
    return intent.shopItemLike(t) || require('./products').isBrand(t) ? 'item' : '';
  };
  // A menu word on its own ("weather") is a request, not a correction.
  const wordBusy = (w) => !/^(shop|bestprice|ask|call|find|nearby|directions)$/.test(intent.rules(w).do);
  // The mended sentence, done as if he had said it that way.
  async function fixedGo(s, r, last) {
    log('say', { do: 'fix-word' });
    await deps.store.set('said:' + s.c, { ...last, t: r.text }, 300).catch(() => {});
    preNote = `I changed ${r.from} to ${r.to}. `;
    const s1 = { ...s, ft: undefined, ff: undefined, fx: undefined };
    return last.ask ? askHeard({ ...s1, s: 'asksay' }, r.text, '') : sayHeard(mainOf(s1), r.text, '');
  }
  const FW_SAY = { input: 'dtmf speech', timeout: 8, speechTimeout: 2 };
  function fixAsk(s, r, last, pre = '') {
    const was = `I heard: ${last.t}.`;
    if (r.ask === 'what') return menu({ ...mainOf(s), s: 'fw', ff: r.from.slice(0, 40), fx: s.fx }, `${pre}Not ${r.from}. What is the right word? To go back, press star.`, FW_SAY);
    if (r.ask === 'which') return menu({ ...mainOf(s), s: 'fw', ft: r.to.slice(0, 40), fx: s.fx }, `${pre}${was} Which word should be ${r.to}? To go back, press star.`, FW_SAY);
    return menu({ ...mainOf(s), s: 'fw', fx: s.fx }, `${pre}${was} Which word is wrong? Say only the right word, or say it all again. To go back, press star.`, FW_SAY);
  }
  // The answer on that screen. null: a new request, done the usual way.
  async function fixWord(s, FW, heard, k, last) {
    if (!last || !last.t) return null;
    if (k === '*') return render(mainOf(s));
    if (!heard || k) return (s.fx || 0) >= 2 ? render(mainOf(s)) : fixAsk({ ...s, fx: (s.fx || 0) + 1 }, s.ff ? { ask: 'what', from: s.ff } : s.ft ? { ask: 'which', to: s.ft } : { ask: 'any' }, last, k ? 'That key is not an option. ' : 'I did not hear you. ');
    const said = FW.read(heard);
    const whole = FW.norm(heard).split(' ').length;
    if (s.ft) { const r = FW.put(last.t, said && said.from ? said.from : heard, s.ft, { kind: wordKind }); if (r) return fixedGo(s, r, last); }
    if (s.ff && said && said.to && said.to.split(' ').length <= 4 && whole <= 8) { const r = FW.put(last.t, s.ff, said.to, { kind: wordKind }); if (r) return fixedGo(s, r, last); }
    const r = FW.fix(last.t, heard, { bare: true, kind: wordKind, told: !s.ft && !s.ff });
    if (r && r.text) return fixedGo(s, r, last);
    if (whole >= 4 || (s.fx || 0) >= 2) return null;
    if (r && r.ask) return fixAsk({ ...s, fx: (s.fx || 0) + 1 }, r, last);
    return !s.ft && said && said.to ? fixAsk({ ...s, fx: (s.fx || 0) + 1 }, { ask: 'which', to: said.to }, last) : null;
  }
  async function prepWait(s) {
    const r = deps.store && /^[0-9a-f]{16}$/.test(String(s.pk || '')) ? await deps.store.get(PREP_KEY(s.pk)).catch(() => null) : null;
    if (r && typeof r.x === 'string') { deps.store.set(PREP_KEY(s.pk), { used: 1 }, 60).catch(() => {}); return r.x; }
    const w = (s.pw || 0) + 1;
    if (w <= 3 && cfg.waitUrl) return T.response(`<Play>${T.esc(cfg.waitUrl)}</Play>`, T.redirect(url({ ...s, pw: w, go: 1 })));
    // Not there in time: do the lookup here, the old way.
    log('prep-fallback', { step: s.pv || '' });
    return render({ ...s, s: s.pv, pv: undefined, pk: undefined, pw: undefined, go: 1 });
  }
  function handle(req) {
    if (req && req.prep && /^[0-9a-f]{16}$/.test(String(req.prep)) && deps.store) return prepRun(req);
    const ctx = {};
    const t0 = Date.now();
    const work = net.within(t0 + 8000, () => backCtx.run(ctx, () => handleIn(req)));
    let timer;
    const guard = new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.max(1000, 8500 - (Date.now() - t0))); });
    return Promise.race([work, guard]).then((r) => {
      clearTimeout(timer);
      if (r !== null) return r;
      log('slow-answer', { step: ctx.cur ? ctx.cur.s : '' });
      if (!ctx.cur) return goodbye({}, 'Sorry, something is slow right now. Please call again in a minute. Goodbye.');
      const st = { ...ctx.cur, bs: undefined, kq: undefined, go: undefined, rt: undefined };
      return menu({ ...st, s: 'main' }, `${SLOW_SAY} Main menu. ${MAIN_KEYS}`);
    }, (e) => {
      clearTimeout(timer);
      // One screen failing never ends a signed-in call (owner, 10a): back to
      // the main menu. Only the PIN step (configuration) may end the call.
      if (!ctx.cur || (e && e.kind === 'config')) throw e;
      const at = (/([\w.-]+\.js):(\d+)/.exec(String((e && e.stack) || '').split('\n').slice(1).join(' ')) || []).slice(1, 3).join(':');
      log('screen-error', { step: ctx.cur.s || '', kind: (e && (e.kind || e.name)) || 'error', at });
      const st = { ...ctx.cur, bs: undefined, kq: undefined, go: undefined, rt: undefined, sp: undefined };
      return menu({ ...st, s: 'main' }, `Sorry, something went wrong with that. Main menu. ${MAIN_KEYS}`);
    });
  }
  async function handleIn(req) {
    started = Date.now();
    saidHead = '';
    curConf = Number(req.Confidence) || 0;
    heardNote = ''; preNote = ''; shortRetry = false; listenNext = false; noSpeechNow = false;
    spokeNow = !String(req.Digits ?? '').trim() && !!String(req.SpeechResult || '').trim();
    dialNote = req.t ? DIAL_NOTE[String(req.DialCallStatus || '')] || '' : '';
    const callSid = String(req.CallSid || '');
    curCall = { sid: callSid, from: String(req.From || ''), to: String(req.To || ''), acct: String(req.AccountSid || '') };
    let digits = String(req.Digits ?? '').trim();
    let speech = String(req.SpeechResult ?? '').trim();
    // A name spelled letter by letter: one word (owner, Dec 23).
    if (speech) speech = require('./heard').joinSpelled(speech);
    if (!/^CA[0-9a-f]{32}$/i.test(callSid)) {
      log('reject', { reason: 'no-callsid' });
      return goodbye({});
    }

    // First request of a call: no token yet. The greeting goes out at once,
    // with no storage reads (functions/voice.protected.js answers it even
    // before this code loads). The checks run when the PIN arrives (p=1).
    if (!req.t && String(req.p || '') !== '1') {
      log('call-start', {});
      if (cfg.kill) { log('killed', {}); return goodbye({}, 'Dialjet is turned off right now. Goodbye.'); }
      // Wake the email script while the caller types the PIN (not waited for).
      if (deps.gmail && deps.gmail.ping) Promise.resolve().then(() => deps.gmail.ping()).catch(() => {});
      return firstGreeting(cfg);
    }
    if (!req.t) {
      if (cfg.kill) { log('killed', {}); return goodbye({}, 'Dialjet is turned off right now. Goodbye.'); }
      const from = String(req.From || '');
      // Pause switch, caller list and lockouts, all at once.
      const [sec, lk] = await Promise.all([securityBox(), guard.lockState(from).catch(() => ({ locked: false }))]);
      if (sec && sec.paused) { log('paused', {}); return goodbye({}, 'Dialjet is paused right now. Goodbye.'); }
      const webAllow = sec && Array.isArray(sec.allow) ? sec.allow : [];
      const allowedNow = webAllow.length ? webAllow.includes(require('./security').norm(from)) || ((cfg.allowCallers || []).length && guard.callerAllowed(from)) : guard.callerAllowed(from);
      if (!allowedNow) { log('caller-not-allowed', {}); audit('caller-not-allowed', {}); return goodbye({}, 'This line is private. Goodbye.'); }
      if (lk.locked) { log('pin-locked', { minutes: lk.minutes }); return goodbye({}, `Too many wrong PINs. Please call again in ${lk.minutes} minute${lk.minutes === 1 ? '' : 's'}. Goodbye.`); }
      return pinStep({ c: callSid, s: 'pin', a: 0, n: 0, st: now() }, digits, from, { checked: true });
    }

    const d = session.decode(cfg.sessionSecret, req.t, callSid, now());
    if (!d.ok) {
      log('session-rejected', { reason: d.reason });
      return goodbye({}, d.reason.includes('expired') ? 'Your session has expired. Please call again. Goodbye.' : 'Goodbye.');
    }
    let st = d.state;
    if (st.ko) {
      st = { ...st, ko: undefined };
      if (!digits && !speech) { noSpeechNow = true; log('gather-failed', { step: st.s || '', code: String(req.ErrorCode || '').slice(0, 6) }); }
    }
    // A keys-only menu's own timeout (not a redirect after "One moment").
    const gk = !!st.gk;
    if (st.gk) st = { ...st, gk: undefined };
    // The call key screen takes only a real key press: never words, a
    // remembered key or a key from an earlier screen (owner, V1).
    if (st.s === 'dialc') { speech = ''; digits = /^[0-9*#]$/.test(String(req.Digits ?? '').trim()) ? String(req.Digits).trim() : ''; st = { ...st, rt: undefined, go: undefined, sp: undefined, ls: undefined }; }
    saidHead = st.sd || '';
    const bctx = backCtx.getStore();
    if (bctx) bctx.inBs = Array.isArray(st.bs) ? st.bs : undefined;
    if (bctx && st.auth) bctx.cur = st;

    if (cfg.kill) return goodbye(st, 'Dialjet is turned off right now. Goodbye.');
    if (st.s === 'pin') return pinStep(st, digits, String(req.From || ''));
    if (st.s === 'vmrec' && !st.auth) {
      const VM = require('./voicemail');
      const m = deps.store ? await VM.add(deps.store, { url: req.RecordingUrl, secs: req.RecordingDuration, from: req.From, at: now() }).catch(() => null) : null;
      log('voicemail', { step: m ? 'saved' : 'empty' });
      if (m && deps.gmail && deps.gmail.send) {
        const b = await VM.box(deps.store).catch(() => ({}));
        if (b.email) Promise.resolve().then(() => deps.gmail.send(b.email, 'New Dialjet message', `You have a new message on your Dialjet line, ${m.secs} seconds long, ${VM.fromSay(m)}, at ${VM.when(m.at)}. To hear it, call your line and say "my voicemail", or open your website: Calls and contacts, Messages.`)).catch(() => {});
      }
      return goodbye({}, m ? 'Thank you. Your message was saved. Goodbye.' : 'Goodbye.');
    }
    if (!st.auth) {
      log('session-rejected', { reason: 'not-authenticated' });
      return goodbye(st);
    }

    // A spoken request (3 words or more) may need the AI, maps or the web:
    // "One moment" first, then the next request works on it with the full
    // time, so the caller never sits in silence.
    // Not when there is no AI key (nothing slow to wait for), and not for a
    // sentence the menu words already settle ("read my email", "send an
    // email to Rivka"): those answer right away (tester list 6).
    if (speech && !st.sp && !st.kq && speech.split(/\s+/).length >= 3 && !SPEECH_NOW.test(st.s) && deps.hasAi && !QUICK_SAY.has(intent.rules(speech).do)) {
      return goOn({ ...st, n: 0, sp: speech.slice(0, 300), spc: req.Confidence || undefined });
    }
    if (!digits && !speech && st.sp) { speech = st.sp; if (st.spc) req = { ...req, Confidence: st.spc }; st = { ...st, sp: undefined, spc: undefined }; }
    else if (st.sp) st = { ...st, sp: undefined };
    // Coming back after "One moment": try the same key again, or go on.
    if (!digits && !speech && st.rt) { digits = st.rt; st = { ...st, rt: undefined, rtd: 1 }; }
    else if (!digits && !speech && st.go) {
      // A fresh request after "One moment", so slow services (like waking the Gmail script) get the full time.
      const retried = st.gr;
      const next = { ...st, go: undefined, gr: undefined, n: 0 };
      try {
        return await render(next);
      } catch (e) {
        log('error', { step: next.s, kind: e.kind || 'internal', status: e.status || 0, after: 'wait' });
        if (e.kind === 'api' && !retried) return goOn({ ...st, gr: 1 }, 'Still loading. One more moment.');
        if (e.kind === 'not-connected') return menu({ ...next, s: 'main' }, notConnected(next.s) + MAIN_KEYS);
        if (e.kind === 'slow' || net.wasSlow()) return menu({ ...next, s: 'main' }, slowText(next.s) + 'Back at the main menu. ' + MAIN_KEYS);
        if (isMail(next.s, e)) return mailDown(next);
        return menu({ ...next, s: 'main' }, 'Sorry, that service is slow to answer right now. Please try again in a minute. Back at the main menu. ' + MAIN_KEYS);
      }
    }
    else if (!digits && !speech && st.kq && st.kq.length) {
      const [k1, ...rest] = st.kq;
      st = { ...st, kq: rest.length ? rest : undefined };
      if (backCtx.getStore()) backCtx.getStore().q = 1;
      if (k1 === '~') {
        const said = (deps.store && await deps.store.get(SAY_KEY(st)).catch(() => null)) || {};
        speech = String(said.t || ''); st = { ...st, sk: 1 };
        // More to say later in the same request ("from Newark", then "to Tel Aviv").
        if (Array.isArray(said.q) && said.q.length && deps.store) await deps.store.set(SAY_KEY(st), { t: said.q[0], q: said.q.slice(1) }, 300).catch(() => {});
      }
      else digits = k1;
      if (!digits && !speech) st = { ...st, kq: undefined };
    }
    else if (st.rtd) st = { ...st, rtd: undefined };
    // While reading, silence means "keep going": play the next part.
    if (st.s === 'read' && !digits && !speech) {
      return readPart({ ...st, n: 0, k: (st.k || 0) + 1 });
    }
    // The shopping assistant coming back after "one moment" (no key expected).
    if ((st.s === 'shw' || st.s === 'shbw' || st.s === 'shpl' || st.s === 'shpq') && shopPhone) return shopPhone.key({ ...st, n: 0 }, '', '', ctx);
    // Website chat: quiet time is waiting for the agent, not silence.
    if ((st.s === 'wcs' || st.s === 'wcw') && !digits && !speech) return chatWait({ ...st, n: 0 });
    // Silence handling for every authenticated menu.
    if (!digits && !speech) {
      const n = (st.n || 0) + 1;
      // Owner, 6c: "Are you still there?" once before hanging up.
      if (n >= MAX_SILENCE && !st.still) {
        log('say', { step: 'still-there' });
        return menu({ ...st, n, still: 1 }, 'Are you still there? To keep going, press any key or say yes.', { input: 'dtmf speech', numDigits: 1, timeout: 8, speechTimeout: 'auto', hints: 'yes, yeah, I am here' });
      }
      if (n >= MAX_SILENCE) {
        log('hangup', { reason: 'silence' });
        return goodbye(st, 'I did not hear anything. Goodbye.');
      }
      if (n === 1 && gk) listenNext = true;
      return render({ ...st, n }, { reprompt: true });
    }
    if (st.still) {
      st = { ...st, still: undefined, n: 0 };
      if (!digits || /^(?:yes|yeah|yep|i'?m here|i am here|still here|here)\b/i.test(String(speech || '').trim()) || digits) return render(st, { reprompt: true });
    }
    // Star twice, quickly: the main menu, from anywhere.
    const star2 = Number(cfg.starTwiceMs) || 0;
    if (digits === '*' && star2 && st.s !== 'main' && st.sx && Date.now() - Number(st.sx) <= star2) {
      if (bctx) bctx.pop = [];
      log('back', { from: st.s, to: 'main', twice: 1 });
      return render(mainOf(st));
    }
    if (digits === '*' && bctx) bctx.starAt = Date.now();
    // Star right after help (0): back to the same menu, not the one before.
    if (digits === '*' && st.hp && st.s !== 'main') {
      log('back', { from: st.s, to: st.s, help: 1 });
      return render({ ...st, n: 0, hp: undefined });
    }
    let s = { ...st, n: 0, hp: undefined };
    // Star: the screen before this one, if there is one.
    // On a prompt or a "press 1 to confirm" screen, star keeps its own
    // meaning (cancel); so does a screen too big to remember.
    if (digits === '*' && bctx && bctx.inBs && bctx.inBs.length && !bctx.q) {
      const [prev, ...rest] = bctx.inBs;
      const entry = st.ent && st.ent === `${st.s}:${st.d}`;
      if (!prev.x && !NO_BACK.test(st.s || '') && st.s !== 'bal' && !/^bal(ac|each|bl|more|err|find|bg|bgl|warn|pl|mv|mvf|mvt|mva|cs|ca|cat)$/.test(st.s || '') && (entry || !/^(dir|mn|fl|sr)/.test(st.s || '')) && !(st.s === 'dir' && st.fh)) {
        // ("From home to X. To start somewhere else, press star": that star is its own.)
        bctx.pop = rest;
        log('back', { from: st.s, to: prev.s });
        try { return await render({ ...prev, c: st.c, st: st.st, auth: st.auth, r: st.r, v: st.v, n: 0, su: st.su || prev.su }); } catch { bctx.pop = undefined; }
      }
    }
    // Any other key or answer: this screen is the one to come back to.
    if (bctx && digits !== '0' && digits !== '*' && !bctx.q) bctx.snap = snapOf(st);
    // A card number is never taken: not stored, not sent, not repeated.
    if (speech && hasCard(speech)) {
      log('card-refused', {});
      return goOn({ ...s, go: 1, kq: undefined }, CARD_SAY);
    }
    // A Social Security number is never taken either: not saved, not searched.
    if (speech && hasSSN(speech)) {
      log('ssn-refused', {});
      return goOn({ ...s, go: 1, kq: undefined }, SSN_SAY);
    }
    // A card number typed on the keys (15 to 19 digits) is dropped too.
    // Tracking numbers (typed on the package screen) are left alone.
    if (digits && /^\d{15,19}$/.test(digits) && s.s !== 'pktype' && luhn(digits)) {
      log('card-refused', { typed: true });
      return goOn({ ...s, go: 1, kq: undefined }, CARD_SAY);
    }
    // Filler at the start and end ("um", "okay so", "hey Dialjet", "real
    // quick", "thanks") comes off first (tester T1, T24, T25), except while
    // dictating a message or typing to a company's chat.
    if (speech && !/^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody)$/.test(s.s || '')) speech = heard.stripFillers(speech);
    // Emergencies first, on every screen, before anything else (owner, T32).
    if (speech && s.s !== 'emerg') {
      const em = require('./emergency').detect(speech, { dictating: /^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody|asksay)$/.test(s.s || '') });
      if (em) return emergencyAnswer(s, { ...em, said: speech });
      const rd = !/^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody|asksay)$/.test(s.s || '') && require('./emergency').roadside(speech);
      if (rd) return emergencyAnswer(s, rd);
    }
    // The global words in any wording ("a dank, gut Shabbos", "take me back
    // to the list", "stop, never mind"): turned into the words every screen
    // already knows (owner, P1 step 3). Not while dictating or in a chat.
    if (speech && !/^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody|asksay)$/.test(s.s || '')) {
      // "Gut Shabbos" as the first words of the call is a hello, not a goodbye (owner, Dec 30).
      const hello = s.fs && (!s.s || s.s === 'main') ? require('./clarify').greeting(speech) : '';
      if (hello) { log('say', { do: 'greeting' }); return menu({ ...s, fs: 1 }, `${hello} How may I help you?`, START_OPTS()); }
      const g = require('./pipeline').command(speech);
      if (g && !(g === 'goodbye' && !require('./pipeline').strongBye(speech) && /^sh/.test(s.s || ''))) { log('global', { w: g }); speech = require('./pipeline').SAY[g]; }
    }
    // One word to fix (owner, Jan 1, src/fixword.js): after "how much are
    // members", he says "pampers", "no, pampers" or "not members, pampers".
    if (s.auth && deps.store && !(req.sp || st.sp) && (speech || s.s === 'fw') && !/^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody|pin|su|hc|hdm)$/.test(s.s || '')) {
      const FW = require('./fixword');
      const heard = String(req.SpeechResult || speech || '');
      const key = 'said:' + s.c;
      // Right after his words were said back he may press star, or just say it.
      if (s.s === 'uq' && !digits) {
        if (/^(?:yes|yeah|yep|right|correct|that'?s right|okay|ok|good|sure)\b/i.test(heard.trim())) return goOn({ ...s, s: s.uq || 'main', uq: undefined, go: 1 });
        const last = await deps.store.get(key).catch(() => null);
        if (!last || !last.t) return sayWhat(mainOf(s), 'Sorry about that. What did you want? ', true);
        if (/^(?:no|nope|wrong|star|not that|nah)\W*$/i.test(heard.trim()) || require('./clarify').wrong(heard)) { log('say', { do: 'not-that' }); return fixAsk(s, { ask: 'any' }, last); }
        s = { ...s, s: 'fw', uq: undefined };
      }
      if (s.s === 'fw') {
        const r = await fixWord(s, FW, heard, digits, await deps.store.get(key).catch(() => null));
        if (r) return r;
        s = { ...mainOf(s), n: 0 };
      } else if (!digits && speech) {
        if (FW.maybe(heard)) {
          const last = await deps.store.get(key).catch(() => null);
          const onShop = /^sh/.test(s.s || '');
          // Said alone ("pampers"), only where a request is expected, and
          // only when it sounds like a word he just said.
          const r = last && last.t ? FW.fix(last.t, heard, { bare: !onShop && /^(main|say|info|asksay|askans)?$/.test(s.s || ''), kind: wordKind, busy: wordBusy }) : null;
          if (r && r.text) return fixedGo(s, r, last);
          // A question back only where he says what he wants: another screen has
          // words of its own ("no answer" gives the next number).
          if (r && r.ask && (onShop || /^(main|say|info|asksay|askans)?$/.test(s.s || ''))) { log('say', { do: 'fix-ask' }); return fixAsk(s, r, last); }
        }
        if (!s.s || /^(main|say|info|asksay|askans|sh|shpc|shpo|shpi|shns)$/.test(s.s)) {
          const conf = Number(req.Confidence);
          const keep = { t: FW.norm(heard).slice(0, 300), ask: /^ask/.test(s.s || '') ? 1 : undefined, c: conf || undefined };
          if (keep.t.split(' ').length >= 2 && !/(?:\d ?){4}/.test(keep.t)) { // (never a number: it could be a code)
            await deps.store.set(key, keep, 300).catch(() => {});
            // Really not sure of a whole request: said back first, and star fixes it.
            if (conf > confirmLib.SURE && conf < 0.4 && /^(main|say)?$/.test(s.s || '') && !is911(speech) && keep.t.split(' ').length >= 3) {
              log('heard', { tier: 'reflect' });
              const next = { ...mainOf(s), s: 'uqgo', go: 1 };
              return T.response(starFixes(next, `I heard: ${speech.replace(/[.?!]+$/, '')}.`), T.redirect(url(next)));
            }
          }
        }
      }
    }
    // "That's wrong" after an answer: marked in his private report, and asked
    // again. "Until what time?", "what about Lakewood?": the rest of his last
    // question (owner, Dec 30). Not where words are typed out or a code is said.
    if (speech && s.auth && !digits && !/^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody|asksay|askans|pin|su|wx)$/.test(s.s || '')) {
      const cl = require('./clarify');
      if (cl.wrong(speech)) {
        const kept = await require('./turnlog').flagLast(deps.store, now()).catch(() => false);
        log('say', { do: 'wrong' });
        return sayWhat(mainOf(s), `Sorry about that. ${kept ? 'I saved it so it can be fixed. ' : ''}What did you want? Say it in other words. `, true);
      }
      // The words as heard: "and" at the start is dropped as a filler by now.
      const said = String(req.SpeechResult || speech);
      if (deps.store && /^(?:and|so|what|how|until|till|the la|when is the last|biz|ביז)(?![\p{L}])/iu.test(said) && said.trim().split(/\s+/).length <= 7) {
        const full = cl.follow(said, await deps.store.get('lastq:' + s.c).catch(() => null));
        if (full) { log('say', { do: 'follow' }); return sayHeard(mainOf(s), full, ''); }
      }
    }
    // The owner's private record of this turn (V6b), for his report.
    if (speech && !require('./turnlog').DICTATING.test(s.s || '')) {
      let did = 'screen';
      if (!s.s || s.s === 'main') { try { const q = require('./intent').rules(speech); did = q.do === 'ask' && q.guess ? 'not understood' : q.do; } catch { did = 'screen'; } }
      if (/^(goodbye|main menu|go back|cancel|repeat|slower|faster|louder|help|operator)$/.test(speech)) did = speech;
      require('./turnlog').record(deps.store, { at: now(), screen: s.s || 'main', heard: req.SpeechResult || speech, conf: req.Confidence, did, model: T.speechModel(SPELL_SAY.test(s.s || '') ? 'spell' : '') || 'default' }).catch(() => {});
    }
    // Each section's own words (src/heard.js): the first time, a word the
    // phone often mishears becomes that section's word ("school" is "shul"
    // in the minyan section). Said the same way again, the caller is asked.
    if (speech) {
      const raw1 = s.hr; s = { ...s, hr: undefined };
      const sec = sectionOf(s.s);
      if (sec && raw1) s = { ...s, hr: 1, lh: undefined };
      else if (sec) {
        const f = sectionFix(sec, speech);
        if (!f.pairs.length) s = { ...s, lh: undefined };
        else if (s.lh && sameSaid(speech, s.lh) && deps.store) {
          await deps.store.set('hdm:' + s.c, { back: { ...s, lh: undefined }, fix: f.text, raw: speech, pair: f.pairs[0] }, 600).catch(() => {});
          return heardAsk({ ...s, s: 'hdm', lh: undefined });
        } else { s = { ...s, lh: speech.slice(0, 80) }; speech = f.text; }
      }
    }
    // Words about the voice itself, on any screen but a chat (Part E).
    if (speech && !/^(asksay|askans|wcs|wcw|wcsay)$/.test(s.s || '')) {
      const w = speech.toLowerCase().replace(/[^a-z ]/g, '').trim();
      // "That word was wrong" (Part E): the line this screen says is saved
      // in the owner's own storage, to fix on the website. Nothing leaves.
      if (/^(that|a) word (was|is) wrong$|^(you )?said (it|that) wrong$|^wrong (word|pronunciation)$|^that was pronounced wrong$/.test(w) && deps.store) {
        const tw = String(await render({ ...s, fs: undefined }).catch(() => '') || '');
        const line = [...tw.matchAll(/<Say[^>]*>([\s\S]*?)<\/Say>/g)].map((x) => x[1].replace(/<[^>]+>/g, '')).join(' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
        const ok = line ? await require('./hebrew-words').reportWord(deps.store, { line: line.slice(0, 600), at: now(), dialect: cfg.pron }).catch(() => false) : false;
        log('pron-report', { ok: !!ok });
        preNote = ok ? 'Thanks, I saved that line. You can fix the word on your website, under Settings, Pronunciation. ' : 'I could not save that right now. ';
        return render({ ...s, fs: undefined });
      }
      // A test the owner can ask for: 20 hard shul names, the Hebrew date
      // and today's zmanim, to check the voice by ear.
      else if (/^(pronunciation|pronounce) test$/.test(w)) {
        let t = '';
        try { t = require('./hebrew-words').testScript({ lat: cfg.homeLat, lng: cfg.homeLng, nowMs: now() }); } catch { t = ''; }
        return menu(mainOf(s), `${t || 'The test is not available right now.'} ${MAIN_KEYS}`);
      }
    }
    // Plain words that work on every screen that listens: "go back",
    if (speech && !/^(asksay|askans|wcs|wcw|wcsay|say|reply|obs|mlsay|ltsay|lsay|read|mread)$/.test(s.s || '')) {
      // "Speak slower" / "faster" / "louder", on any screen, remembered
      // for the next call (owner, 6g). Twilio has no volume setting for
      // speech, so "louder" says that and slows down a little instead.
      const w = speech.toLowerCase().replace(/[^a-z ]/g, '').trim();
      const pc = /^(?:(?:can you |could you |please )?(?:speak|talk|go|say (?:it|that))? ?(?:a (?:little|bit) )?(slower|more slowly|slow down|faster|quicker|speed up|louder|softer|quieter)(?: please)?|(slow down|speed up)(?: please)?)$/.exec(w);
      if (pc) {
        const k = pc[1] || pc[2];
        const r0 = s.r ?? cfg.defaultRate ?? 2;
        const v0 = s.v || 0;
        let r1 = r0, v1 = v0, said;
        if (/^(louder|softer|quieter)$/.test(k)) {
          v1 = k === 'louder' ? Math.min(2, v0 + 1) : Math.max(0, v0 - 1);
          said = v1 === v0 ? (k === 'louder' ? 'This is already the loudest. ' : 'This is already the normal volume. ') : k === 'louder' ? 'OK, louder. ' : 'OK, softer. ';
        } else {
          const slow = /slow/.test(k);
          r1 = slow ? Math.max(0, r0 - 1) : Math.min(3, r0 + 1);
          said = r1 === r0 ? (slow ? 'This is already the slowest. ' : 'This is already the fastest. ') : slow ? 'OK, slower. ' : 'OK, faster. ';
        }
        if (deps.store) deps.store.set('speech-pace', { r: r1, v: v1 }).catch(() => {});
        preNote = said;
        try { return await render({ ...s, r: r1, v: v1 || undefined, n: 0 }); } catch { preNote = ''; return menu({ ...s, r: r1, v: v1 || undefined, n: 0 }, said + 'To go back, press star.'); }
      }
    }
    // "main menu", "hang up". A chat or a question to the AI keeps its words.
    if (speech && !/^(asksay|askans|wcs|wcw|wcsay|say|main)$/.test(s.s || '')) {
      let w = speech.toLowerCase().replace(/[^a-z ]/g, '').trim();
      const cancelWord = /^(cancel|stop|never ?mind|forget it|cancel that)( please)?$/.test(w) || /^(no )?(wait )?(dont|do not)( do (it|that)| send( it)?| call| order( it)?| buy( it)?| delete( it)?)?( please)?$/.test(w); // owner, T28
      // While dictating (a reply, an email, a letter), "never mind" is that
      // screen's own star: "Not sent." Elsewhere it goes back one step.
      if (cancelWord && /^(reply|obs|mlsay|ltsay|lsay)$/.test(s.s || '')) { digits = '*'; speech = ''; w = ''; }
      else if (cancelWord && s.s !== 'msg' && s.s !== 'elist') w = 'go back';
      if (/^(please )?(go )?back( please)?$|^previous( menu)?$/.test(w)) { digits = '*'; speech = ''; if (bctx && bctx.inBs && bctx.inBs.length && !bctx.q && !bctx.inBs[0].x) { bctx.pop = bctx.inBs.slice(1); return render({ ...bctx.inBs[0], c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0 }); } }
      else if (/^(the )?main menu$|^start over$|^go (to the )?main menu$/.test(w)) return render(mainOf(s));
      // "Repeat", "what", "huh": this screen again. "Cancel", "stop": back.
      else if (/^(repeat( that)?|what|huh|pardon|say (that|it) again|again|come again|i did not hear|i didnt hear)( please)?$/.test(w)) return render({ ...s, fs: undefined });
      else if (/^(hang up|good ?bye|bye)$/.test(w)) { log('hangup', { reason: 'caller' }); return goodbye(s); }
      // "Help", and the weather, work on every prompt before the words are
      // used as a name, a place or an item (owner, R4, R10, R11).
      else if (!/^(reply|obs|mlsay|ltsay|lsay)$/.test(s.s || '') && /^(help|i need help|help me|what are (my|the) choices|what can i (say|do)|options)( please)?$/.test(w)) { digits = '0'; speech = ''; }
      else if (!/^(reply|obs|mlsay|ltsay|lsay)$/.test(s.s || '') && /^(whats |what is )?(the )?(weather|whether)( (today|tomorrow|this week|now))?( like)?$/.test(w)) return sayHeard(mainOf(s), speech, '');
      // A day said on the weather screen ("and tomorrow?", "what about Shabbos"): that day's weather (tester, Dec 28).
      else if (s.s === 'wx' && /^(?:and |what about |how about |and what about )?(?:for )?(tomorrow|to morrow|today|tonight|the day after tomorrow|shabbos|sunday|monday|tuesday|wednesday|thursday|friday|saturday|this week|next week)( please)?$/.test(w)) return sayHeard(mainOf(s), `what is the weather ${w.replace(/^(?:and |what about |how about |and what about )?(?:for )?/, '').replace(/ please$/, '').replace(/^to morrow$/, 'tomorrow')}`, '');
    }
    // Short follow-ups on a screen with choices (night tests): "the second
    // one" on a numbered list, "next", "summary", "reply", "the cheapest",
    // "remove the milk": the key that screen names for it.
    if (speech && !digits && s.s && s.s !== 'main' && !/^(reply|obs|mlsay|ltsay|lsay|wcs|wcw|wcsay|ewbody|asksay)$/.test(s.s) && !confirmLib.kindOf(s)) {
      const fw = String(speech).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s+(please|bees|thanks)$/, '');
      const ORD = { first: '1', '1st': '1', second: '2', '2nd': '2', third: '3', '3rd': '3', fourth: '4', '4th': '4', fifth: '5', '5th': '5' };
      const om = fw.match(/^(?:the |open |read |play |hear )?(?:the )?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th)(?: one| message| email| story| package| item| choice| result)?$/);
      const vocab = /^(?:the )?(?:read them|read it|read them to me|read my emails|hear them|play them|next(?: one)?|previous(?: one)?|summary|the summary|read (?:it|all|all of it|the whole thing)|reply|forward(?: it)?|delete(?: it)?|archive(?: it)?|more|details|the details|cheapest|the cheapest|the earliest|earliest|nonstop|is it nonstop|the nonstop|directions|hours|remove (?:the )?[a-z ]{2,20}|take off (?:the )?[a-z ]{2,20})$/;
      if (om || vocab.test(fw)) {
        const cap = {};
        helpCapture = cap;
        try { await render({ ...s }); } catch { cap.text = ''; } finally { helpCapture = null; }
        const pt = cap.text || '';
        let k = '';
        if (om && (/press a number/i.test(pt) || /(?:^|[.?!]\s+)1\. [A-Z]/.test(pt))) k = ORD[om[1]];
        else if (/^(?:read them|read it|read them to me|read my emails|hear them|play them)$/.test(fw)) { const m2 = pt.match(/(?:To|For) (?:hear|read|play) (?:them|it|your (?:new )?emails?|the messages?)[^.?!]*?,? press (\d)/i); k = m2 ? m2[1] : ''; }
        else if (!om) k = require('./menumap').keyFromWords(pt, fw);
        if (k) s = { ...s, ls: undefined };
        log('follow-key', { found: !!k });
        if (k) { digits = k; speech = ''; }
      }
    }
    // Words said after silence on a keys-only menu: the key they name
    // ("packages" is 3), else the request as if said at the welcome.
    if (speech && !digits && st.ls && !confirmLib.kindOf(s)) {
      const cap = {};
      helpCapture = cap;
      try { await render({ ...s, ls: undefined }); } catch { cap.text = ''; } finally { helpCapture = null; }
      const k = require('./menumap').keyFromWords(cap.text || '', speech);
      log('said-key', { found: !!k });
      if (k) { digits = k; speech = ''; s = { ...s, ls: undefined }; }
      else {
        // One or two words that ask for nothing ("purple"): not caught,
        // and this screen again, instead of a guess.
        const r0 = intent.rules(speech);
        if (r0.do === 'ask' && r0.guess && speech.trim().split(/\s+/).length <= 2) { preNote = 'I did not catch that. '; return render({ ...s, ls: undefined, fs: undefined }); }
        return sayHeard(mainOf(s), speech, '');
      }
    }
    // "Did you say X?" (src/confirm.js): 1 goes on with X, 2 asks again and
    // X is never offered again on this call. Anything said is a new answer.
    if (s.s === 'hc') {
      const back = { ...s, s: s.ho, d: s.hd, hv: undefined, ho: undefined, hd: undefined, hvi: undefined };
      const kind = confirmLib.kindOf(back) || 'it';
      // "Yes" or "no" said aloud works like 1 or 2.
      if (speech && !digits) {
        const W = require('./whatitem'), a = W.reply(speech);
        if (a === 'yes') { digits = '1'; speech = ''; } else if (a === 'no') { digits = '2'; speech = ''; }
        else if (a.changed) { speech = a.say; if (s.hvi && shopPhone && shopPhone.priceSaid && (W.listed(a.say) || W.known(a.say) === 'all') && intent.rules(a.say).do !== 'minyan') return shopPhone.priceSaid({ ...mainOf(back), hm: undefined }, ctx, a.say, true); return sayHeard({ ...mainOf(back), hm: undefined }, speech, ''); }
      }
      if (speech && !digits) {
        const yn = speech.toLowerCase().replace(/[^a-z ]/g, '').trim();
        if (/^(yes|yeah|yep|yup|correct|right|thats right|that is right|yes please|sure|exactly)$/.test(yn)) { digits = '1'; speech = ''; }
        else if (/^(no|nope|wrong|not right|thats wrong|no thats wrong|incorrect)$/.test(yn)) { digits = '2'; speech = ''; }
      }
      // Yes, it is something to buy: its price.
      if (digits === '1' && s.hv && s.hvi && shopPhone && shopPhone.priceSaid) return shopPhone.priceSaid({ ...mainOf(back), hm: undefined }, ctx, s.hv, true);
      if (digits === '1' && s.hv) { heardNote = s.hv; return route({ ...back, hm: undefined }, '', s.hv, String(req.From || ''), String(req.To || '')); }
      if (digits === '2') { preNote = confirmLib.afterNo(s.hv || '', kind); shortRetry = true; return render({ ...back, hn: confirmLib.remember(s.hv, s.hn), hm: (s.hm || 0) + 1 }); }
      if (speech) s = back;
      else return menu(s, `That key is not an option. ${confirmLib.askYesNo(s.hv || '')}`, { input: 'dtmf speech', hints: 'yes,no,yeah,correct,right,wrong', speechTimeout: 2 });
    }
    // What the caller said on a screen that listens for a name, a place, an
    // item or a bank: sure, ask, or ask again (owner, Dec 23, Part B).
    const kind = speech && !digits ? confirmLib.kindOf(s) : '';
    if (kind) {
      const t = confirmLib.tier(speech, req.Confidence);
      const no = confirmLib.rejected(speech, s.hn);
      if (t === 'unsure' || no) {
        const miss = (s.hm || 0) + 1;
        log('heard', { tier: no ? 'again' : t, miss });
        preNote = no ? confirmLib.sameAgain(speech) : confirmLib.again(miss, kind, CAN_TYPE.test(s.s || ''));
        shortRetry = true;
        return render({ ...s, hm: miss });
      }
      if (t === 'maybe' || t === 'long') {
        log('heard', { tier: t });
        return menu({ ...s, s: 'hc', ho: s.s, hd: s.d, hv: speech.slice(0, 120) }, confirmLib.askYesNo(speech, t), { input: 'dtmf speech', hints: 'yes,no,yeah,correct,right,wrong', speechTimeout: 2 });
      }
      // At the welcome the answer itself shows what was heard.
      if (kind !== 'request') heardNote = speech;
      s = { ...s, hm: undefined };
    }
    // Asked in the wrong place ("what's the weather" in Shopping): sent to
    // the right menu, as if said at the main menu. Star comes back here.
    if (speech && OFF_TOPIC_FROM[s.s]) {
      const it = intent.rules(speech);
      const sec = SECTION_OF[it.do];
      if (sec && sec !== OFF_TOPIC_FROM[s.s] && ASKED.test(speech)) { log('say', { from: s.s, to: it.do }); return sayHeard(s, speech, ''); }
    }
    if (deps.store && BOOK_STATES.test(s.s || '')) { try { await loadBook(); } catch { /* website lists only */ } }
    if (digits === '0' && s.s !== 'idx' && s.s !== 'su' && s.s !== 'balamt') {
      // A menu in MENUS.md: its help is built from MENUS.md (owner, R2).
      if (s.s !== 'main' && !/^bal/.test(s.s || '')) {
        const cap = {};
        helpCapture = cap;
        try { await render({ ...s, hp: undefined }); } catch { cap.text = ''; } finally { helpCapture = null; }
        const h = cap.text && require('./menumap').helpFor(cap.text);
        // Help keeps listening the way the menu did (a spoken item still works).
        if (h) return menu({ ...cap.state, hp: 1 }, h, cap.extra || {});
      }
      return render({ ...s, hp: 1 }, { help: true });
    }
    // Sending, ordering or paying: the confirmation PIN first.
    if (digits === '1' && STEP_UP.test(s.s || '') && !(s.s === 'obq' && !(await guard.isTrusted(String(req.From || '')))) && !stepUpFresh(s, now()) && deps.store) {
      await deps.store.set(SU_KEY(s), { back: { ...s, bs: undefined } }, 600);
      return stepUpAsk({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'su', sa: 0 });
    }

    try {
      return await route(s, digits, speech, String(req.From || ''), String(req.To || ''));
    } catch (e) {
      log('error', { step: s.s, kind: e.kind || 'internal', status: e.status || 0 });
      if (e.kind === 'api' && !s.rtd && digits) return goOn({ ...s, rt: digits });
      if (e.kind === 'not-connected') return menu({ ...s, s: 'main', rtd: undefined }, notConnected(s.s, digits) + MAIN_KEYS);
      if (e.kind === 'slow' || net.wasSlow()) return menu({ ...s, s: 'main', rtd: undefined }, slowText(s.s) + 'Back at the main menu. ' + MAIN_KEYS);
      if (isMail(s.s, e)) return mailDown({ ...s, rtd: undefined });
      return menu({ ...s, s: 'main', rtd: undefined }, (e.kind === 'api' ? 'Sorry, that service is slow to answer right now. Please try again in a minute. ' : 'Sorry, something went wrong reaching that service. ') + 'Back at the main menu. ' + MAIN_KEYS);
    }
  }

  // An outside service did not answer in time (net.js): say which one.
  function slowText(step) {
    const what = /^wx|^td/.test(step || '') ? 'The weather service' : /^(e|read|reply|fwd|pk|ml)/.test(step || '') ? 'Email' : 'The search';
    return `${what} is slow right now. Please try again in a minute. `;
  }

  // Email is not connected yet (a fresh line): say so, not "slow".
  function notConnected(step, k = '') {
    const pk = /^pk/.test(step || '') || (step === 'emenu' && k === '4');
    return (pk ? 'Packages are found in your shipping emails, and email' : 'Email') + ' is not connected yet. To add it, open your Dialjet website, sign in, and go to the Connections page. Back at the main menu. ';
  }

  // ---------- confirmation PIN (step-up) ----------
  const shutSay = (min) => `There were too many wrong PINs, so confirming is turned off for ${min} ${min === 1 ? 'minute' : 'minutes'}.`;
  async function stepUpAsk(s, pre = '') {
    const off = await guard.confirmLocked();
    if (off) return menu({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'main' }, `Not confirmed. ${shutSay(off)} Main menu. ${MAIN_KEYS}`);
    const how = cfg.pinLength ? 'enter your confirmation PIN.' : 'enter your confirmation PIN, then press pound.';
    return menu(s, `${pre}To confirm, ${how} To cancel, press star.`, { numDigits: cfg.pinLength || 12, finishOnKey: '#', timeout: 10 });
  }
  async function stepUpKey(s, digits, from) {
    const saved = (await deps.store.get(SU_KEY(s)).catch(() => null)) || {};
    const back = saved.back;
    if (!back) return menu({ ...s, s: 'main', sa: undefined }, 'Nothing is waiting to be confirmed. ' + MAIN_KEYS);
    if (digits === '*') { audit('stepup-cancel', {}); return render({ ...back, n: 0 }); }
    const shut = async (min) => {
      await deps.store.set(SU_KEY(s), {}, 60).catch(() => {});
      return menu({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'main' }, `Not confirmed. ${shutSay(min)} Main menu. ${MAIN_KEYS}`);
    };
    const locked = await guard.confirmLocked();
    if (locked) return shut(locked);
    if (digits && session.checkPin(digits, stepUpHash)) {
      await guard.confirmOk();
      audit('stepup-ok', {});
      await deps.store.set(SU_KEY(s), {}, 60).catch(() => {});
      return route({ ...back, su: now(), n: 0 }, saved.k || '1', '', from);
    }
    const sa = (s.sa || 0) + 1;
    log('stepup-fail', { attempt: sa });
    audit('stepup-fail', { attempt: sa });
    const now60 = digits ? await guard.confirmFailed() : 0;
    if (now60) return shut(now60);
    if (sa >= 2) {
      await deps.store.set(SU_KEY(s), {}, 60).catch(() => {});
      return menu({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'main' }, 'Not confirmed, so nothing was sent. Main menu. ' + MAIN_KEYS);
    }
    return stepUpAsk({ ...s, sa }, 'That PIN is not correct. ');
  }

  // ---------- account alerts (Tier 1C, src/connectors/alerts) ----------
  // Fixed keys: Zelle 1, bank and card 2, bills 3, orders 4, travel 5.
  // Only the kinds turned on (website, Accounts page) are offered.
  async function alertRegistry() {
    const a = await alertsLib.accountSettings(deps.store);
    const env = {
      DIALDESK_KILL: cfg.kill ? '1' : '',
      DIALDESK_ACCOUNTS_OFF: a.off ? '1' : '',
      DIALDESK_CONNECTORS: JSON.stringify(a.on.map((k) => 'alerts.' + k)),
    };
    return createRegistry({ env, connectors: alertsLib.alertConnectors(), ctx: { store: deps.store }, now, log, audit });
  }
  const AL_BACK = (s) => (s.ab === 'main' ? render({ ...s, s: 'main', ab: undefined }) : emailHome({ ...s, ab: undefined }));
  async function alertsMenu(s, pre = '') {
    const reg = await alertRegistry();
    if (reg.off) return menu({ ...s, s: 'main' }, pre + 'Account alerts are turned off on your website. ' + MAIN_KEYS);
    const on = reg.enabled();
    if (!on.length) return menu({ ...s, s: 'emenu' }, pre + 'Account alerts are not turned on yet. To choose them, open your Dialjet website and go to Email and packages, Account alerts. Once they are on, press 8 here, then 8 again, to choose which alerts ring your phone. To go back, press star.');
    const saved = await alertsLib.savedAlerts(deps.store);
    if (!saved.t && deps.gmail) return goOn({ ...s, s: 'alload', go: 1 }, `${pre}One moment, I am checking your email for alerts.`);
    const keys = on.map((c) => `${c.title}, press ${alertsLib.KINDS.indexOf(c.kind) + 1}.`).join(' ');
    return menu({ ...s, s: 'al', ak: undefined, ai: undefined }, `${pre}Account alerts. ${keys} To check your email for new alerts, press 9. To choose which alerts ring your phone, press 8. To go back, press star.`);
  }
  async function alertsLoad(s) {
    try {
      const r = await alertsLib.refreshAlerts({ gmail: deps.gmail, store: deps.store, now, deadline: Date.now() + 6500, log });
      return alertsMenu({ ...s, s: 'al' }, r.ok ? 'Checked. ' : '');
    } catch (e) {
      if (e.kind === 'not-connected') return menu({ ...s, s: 'main' }, notConnected('emenu') + MAIN_KEYS);
      return menu({ ...s, s: 'al' }, 'Email is slow right now, so I could not check for new alerts. To hear the alerts I already have, press a number. To go back, press star.');
    }
  }
  async function alertsKey(s, k, from = '', line = '') {
    if (k === '*') return AL_BACK(s);
    if (k === '9') return goOn({ ...s, s: 'alload', go: 1 }, 'One moment, I am checking your email for alerts.');
    if (k === '8') {
      if (!stepUpFresh(s, now())) {
        await deps.store.set(SU_KEY(s), { back: { ...s, s: 'al', bs: undefined }, k }, 600);
        return stepUpAsk({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'su', sa: 0 }, 'Alert calls are a setting that can cost money. ');
      }
      return callsMenu({ ...s, s: 'alc' }, '', from, line);
    }
    const kind = alertsLib.KINDS[Number(k) - 1];
    if (!kind) return alertsMenu(s, 'That key is not an option. ');
    const reg = await alertRegistry();
    const out = await reg.list('alerts.' + kind, s);
    if (out.stepUp) {
      await deps.store.set(SU_KEY(s), { back: { ...s, s: 'al', bs: undefined }, k }, 600);
      return stepUpAsk({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'su', sa: 0 }, 'Money alerts are private. ');
    }
    if (!out.ok) return alertsMenu(s, (out.say || '') + ' ');
    return alertOne({ ...s, s: 'ali', ak: kind, ai: 0, su: s.su }, out.items, true);
  }
  // ---------- alert calls (src/alertcalls.js) ----------
  const callsLib = require('./alertcalls');
  const CALL_KINDS = callsLib.KINDS;
  const callName = (k) => ({ zelle: 'Zelle', bank: 'bank and card alerts', bills: 'bills and autopay', orders: 'orders and shipping', travel: 'travel', money: 'money warnings, like a card payment your accounts will not cover' })[k] || k;
  async function callsMenu(s, pre = '', from = '') {
    const set = await callsLib.settings(deps.store);
    const mine = callsLib.usNumber(from);
    if (!set.on) {
      return menu({ ...s, s: 'alc' }, `${pre}Alert calls are off. They ring your phone for the alerts you choose, about 2 cents a call, up to 3 calls a day and 10 a month, and 20 a month with reminders, never at night, on Shabbos or on Yom Tov. A call can come a few hours after the email. ${mine ? `To turn them on and ring the phone you are calling from, ending in ${callsLib.said4(mine)}, press 1. ` : 'To turn them on, call from your own phone, or type the number on your website, on the Alerts page. '}To go back, press star.`);
    }
    const list = CALL_KINDS.map((k, i) => `${callName(k)}, ${set.kinds.includes(k) ? 'on' : 'off'}, press ${i + 1}.`).join(' ');
    return menu({ ...s, s: 'alc' }, `${pre}Alert calls are on, to your phone ending in ${callsLib.said4(set.to)}. To turn one kind on or off: ${list} ${mine && mine !== set.to ? `To ring the phone you are calling from instead, press 7. ` : ''}To turn alert calls off, press 9. To go back, press star.`);
  }
  async function callsKey(s, k, from = '', line = '') {
    if (k === '*') return alertsMenu({ ...s, s: 'al' });
    if (!stepUpFresh(s, now())) return alertsMenu({ ...s, s: 'al' });
    const set = await callsLib.settings(deps.store);
    const mine = callsLib.usNumber(from);
    const ln = callsLib.usNumber(line);
    if (!set.on) {
      if (k !== '1' || !mine) return callsMenu(s, k === '1' ? '' : 'That key is not an option. ', from);
      await callsLib.save(deps.store, { ...set, on: true, to: mine, from: ln || set.from, kinds: set.kinds.length ? set.kinds : ['zelle', 'bank', 'bills', 'money'] });
      audit('alert-calls', { on: true });
      return callsMenu(s, 'Done. Alert calls are on. ', from);
    }
    if (k === '9') { await callsLib.save(deps.store, { ...set, on: false }); audit('alert-calls', { on: false }); return callsMenu(s, 'Done. Alert calls are off. ', from); }
    if (k === '7' && mine) { await callsLib.save(deps.store, { ...set, to: mine, from: ln || set.from }); audit('alert-calls', { which: 'number' }); return callsMenu(s, 'Done. ', from); }
    const kind = CALL_KINDS[Number(k) - 1];
    if (!kind) return callsMenu(s, 'That key is not an option. ', from);
    const on = !set.kinds.includes(kind);
    await callsLib.save(deps.store, { ...set, from: set.from || ln, kinds: on ? [...set.kinds, kind] : set.kinds.filter((x) => x !== kind) });
    audit('alert-calls', { which: kind, on });
    return callsMenu(s, `Done. ${callName(kind).replace(/,.*$/, '').replace(/^./, (c) => c.toUpperCase())} will ${on ? 'now ring' : 'no longer ring'} your phone. `, from);
  }
  function alertOne(s, items, first = false) {
    const name = alertsLib.KIND_SAY[s.ak];
    if (!items.length) return menu({ ...s, s: 'ali', ai: 0 }, `${name}: no alerts in your email from the last 2 weeks. To check again, press 9. To go back, press star.`);
    const i = Math.max(0, Math.min(items.length - 1, s.ai || 0));
    const head = first ? `${name}. ${items.length} alert${items.length === 1 ? '' : 's'}. ` : '';
    const nav = `${i + 1 < items.length ? 'For the next one, press 2. ' : ''}${i > 0 ? 'For the previous one, press 4. ' : ''}To repeat, press 5. To go back, press star.`;
    return menu({ ...s, ai: i }, `${head}Alert ${i + 1} of ${items.length}. ${items[i].say} ${nav}`);
  }
  async function alertItemKey(s, k) {
    if (k === '*') return alertsMenu({ ...s, ak: undefined, ai: undefined });
    if (k === '9') return goOn({ ...s, s: 'alload', go: 1, ak: undefined, ai: undefined }, 'One moment, I am checking your email for alerts.');
    const reg = await alertRegistry();
    const out = await reg.list('alerts.' + s.ak, s);
    if (out.stepUp || !out.ok) return alertsMenu(s, out.say ? out.say + ' ' : '');
    const i = s.ai || 0;
    if (k === '2') return alertOne(i + 1 < out.items.length ? { ...s, ai: i + 1 } : s, out.items);
    if (k === '4') return alertOne({ ...s, ai: Math.max(0, i - 1) }, out.items);
    if (k === '5') return alertOne(s, out.items);
    return menu(s, 'That key is not an option. ' + (i + 1 < out.items.length ? 'For the next one, press 2. ' : '') + 'To repeat, press 5. To go back, press star.');
  }

  // ---------- PIN ----------
  async function pinStep(st, digits, from = '', { checked = false } = {}) {
    const lk = checked ? { locked: false } : await guard.lockState(from).catch(() => ({ locked: false }));
    if (lk.locked) return goodbye(st, `Too many wrong PINs. Please call again in ${lk.minutes} minute${lk.minutes === 1 ? '' : 's'}. Goodbye.`);
    // Owner, 6e (off by default): from a trusted number, the last 4 digits
    // of the PIN sign in. Sending, orders, money and settings still ask for
    // the full PIN (the confirmation step).
    let lite = false;
    if (digits && /^\d{4}$/.test(digits) && deps.store && !session.checkPin(digits, cfg.pinHash)) {
      const [p4, sec] = await Promise.all([deps.store.get('pin4').catch(() => null), deps.store.get('security').catch(() => null)]);
      const norm = require('./security').norm;
      lite = !!(p4 && p4.on && p4.h && sec && Array.isArray(sec.trusted) && sec.trusted.includes(norm(from)) && session.checkPin4(digits, p4.h));
    }
    if (digits && (lite || session.checkPin(digits, cfg.pinHash))) {
      log('auth-ok', { lite: lite ? 1 : undefined });
      audit(lite ? 'auth-ok-short' : 'auth-ok', {});
      // fs: the first "How may I help you?" of the call, which listens for speech.
      const home = { c: st.c, st: st.st, s: 'main', auth: 1, n: 0, r: cfg.defaultRate ?? 2, fs: 1 };
      act(home, 'signin');
      // Everything after the PIN at once (the lock reset, a saved trip, the
      // call count and the names for speech), not one after another.
      // Twilio Sync keeps objects, not bare numbers.
      // The new-email count waits at most 1.2 seconds, so the greeting is never slow.
      const newMailCount = () => (deps.gmail && deps.gmail.list ? Promise.race([
        deps.gmail.list(NEW_MAIL).then((r) => ({ n: (r.ids || []).length, more: !!r.more }), () => null),
        new Promise((res) => setTimeout(() => res(null), 1200)),
      ]) : null);
      const [, trip, calls, opts, heardName, pace, vmNew, mailNew, remMiss] = await Promise.all([
        guard.succeeded(from).catch(() => {}),
        deps.directions && deps.directions.tripStart && deps.store ? deps.directions.tripStart(home, ctx).catch(() => null) : null,
        deps.store ? deps.store.get('call-count').then((c) => Number((c || {}).n) || 0, () => 0) : 0,
        startOpts(),
        deps.store ? deps.store.get('renamed-heard').then((c) => Number((c || {}).n) || 0, () => 0) : 0,
        deps.store ? deps.store.get('speech-pace').catch(() => null) : null,
        deps.store ? require('./voicemail').box(deps.store).then((b) => (b.on ? b.list.filter((x) => !x.heard).length : 0), () => 0) : 0,
        newMailCount(),
        deps.store ? require('./reminders').missedList(deps.store).then((l) => l.length, () => 0) : 0,
      ]);
      // The speed he chose on an earlier call (owner, 6g).
      if (pace && Number.isInteger(pace.r) && pace.r >= 0 && pace.r <= 3) home.r = pace.r;
      if (pace && (pace.v === 1 || pace.v === 2)) home.v = pace.v;
      // The count is saved without waiting (it only picks the short greeting).
      if (deps.store) deps.store.set('call-count', { n: calls + 1 }).catch(() => {});
      // A saved trip: start with the next direction.
      if (trip) return trip;
      // After the first 5 calls, the short greeting: the caller knows it.
      // The week after the new menus (MENUS.md, December 23), a word first.
      const day = new Date(now()).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      // Two weeks after the new name (owner, Part 0.6), a word about it.
      // Said on the first 5 calls only, then never again (tester T5).
      const named = day >= RENAMED[0] && day <= RENAMED[1] && heardName < 5 ? 'Our new name is Dialjet. Nothing else changed. ' : '';
      if (named && deps.store) deps.store.set('renamed-heard', { n: heardName + 1 }).catch(() => {});
      // One short line (tester S6): the keys come after 3 seconds of quiet,
      // or on 0. Speaking during the greeting stops it.
      const vmSay = vmNew ? `You have ${vmNew} new message${vmNew === 1 ? '' : 's'}. To hear ${vmNew === 1 ? 'it' : 'them'}, say my voicemail. ` : '';
      // How many new emails (owner, 6a): only when the count came back fast.
      const mailSay = mailNew && mailNew.n ? `You have ${mailNew.more ? 'more than ' + mailNew.n : mailNew.n} new email${mailNew.n === 1 && !mailNew.more ? '' : 's'}. ` : '';
      return menu(home, `${greeting(calls >= 5)} ${named}${mailSay}${vmSay}${remMiss ? `You may have missed ${remMiss === 1 ? 'a reminder' : remMiss + ' reminders'}. To hear ${remMiss === 1 ? 'it' : 'them'}, say my reminders. ` : ''}How may I help? Say what you need, or press a key.`, { ...opts, quick: true });
    }
    // A caller who isn't the owner may leave a message (owner, 7d). Star is
    // never part of a PIN, so this changes no PIN try and no lockout.
    const vmOn = deps.store ? await require('./voicemail').box(deps.store).then((b) => b.on, () => false) : false;
    if (digits === '*' && vmOn) {
      log('voicemail', { step: 'record' });
      return T.response(speak(st, 'Please leave your message after the tone. When you are done, press pound or hang up.'),
        `<Record action="${T.esc(url({ c: st.c, s: 'vmrec', st: st.st, n: 0 }))}" method="POST" maxLength="120" timeout="6" finishOnKey="#" playBeep="true"/>`, T.hangup());
    }
    const a = (st.a || 0) + 1;
    log('auth-fail', { attempt: a });
    if (digits) { audit('auth-fail', { attempt: a }); await guard.failed(from, a >= MAX_PIN_TRIES); }
    if (a >= MAX_PIN_TRIES) return goodbye(st, digits ? 'That PIN is not correct. Goodbye.' : 'I did not hear anything. Goodbye.');
    const how = cfg.pinLength ? 'Enter your PIN.' : 'Enter your PIN, then press pound.';
    const leave = vmOn ? ' To leave a message, press star, then pound.' : '';
    return menu({ ...st, a }, (digits ? 'That PIN is not correct. ' + how : 'Please ' + how.charAt(0).toLowerCase() + how.slice(1)) + leave, { numDigits: cfg.pinLength || 12, finishOnKey: '#', timeout: 10 });
  }

  // ---------- routing ----------
  async function route(s, digits, speech, from = '', line = '') {
    if (/^ob[a-z]$/.test(s.s || '')) return organizer.key(s, digits, speech, from);
    switch (s.s) {
      case 'su': return stepUpKey(s, digits, from);
      case 'dialc': return dialKey(s, digits);
      case 'gem': { const r = await gemachKey(s, digits, speech); if (r) return r; return sayHeard({ ...mainOf(s), s: 'main' }, speech, ''); }
      case 'vmp': {
        const VM = require('./voicemail');
        const list = (await VM.box(deps.store)).list;
        const i = s.vi || 0;
        const k = digits || (/\b(again|repeat)\b/i.test(speech) ? '1' : /\b(next|skip)\b/i.test(speech) ? '2' : /\b(delete|erase|remove)\b/i.test(speech) ? '3' : '');
        if (k === '1') return vmPlay(s);
        if (k === '2') return vmPlay({ ...s, vi: i + 1 });
        if (k === '3' && list[i]) { await VM.remove(deps.store, list[i].id); return vmPlay(s, 'Deleted. '); }
        if (speech) return sayHeard({ ...mainOf(s), s: 'main' }, speech, '');
        return vmPlay(s, 'That key is not an option. ');
      }
      case 'prepw': return prepWait(s);
      case 'al': return alertsKey(s, digits, from, line);
      case 'alc': return callsKey(s, digits, from, line);
      case 'ali': return alertItemKey(s, digits);
      case 'svc': return servicesKey(s, digits);
      case 'car': return carKey(s, digits, from);
      case 'mycar': return myCarKey(s, digits, from);
      case 'carat': return carAtKey(s, digits, from);
      case 'taxi': return taxiKey(s, digits, from);
      case 'tzip': return taxiZipKey(s, digits);
      case 'caradd': return carAddName(s, speech, digits);
      case 'carhow': return carHowKey(s, digits, from);
      case 'bkok': return bookOkKey(s, digits);
      case 'agt': return agentKey(s, digits);
      case 'agtadd': return agentAddName(s, speech, digits);
      case 'agtnum': return agentAddNum(s, digits);
      case 'carnum': return carAddNum(s, digits);
      case 'ask': return askMenuKey(s, digits);
      case 'sr': case 'sru': case 'sro': case 'srmsg': case 'srmok': case 'srfb': case 'srtip': case 'srdm': return support.key(s, sctx, digits, speech);
      case 'hdm': return heardPick(s, digits);
      // Star right after his words were said back: which word was wrong?
      case 'uq': {
        const last = deps.store ? await deps.store.get('said:' + s.c).catch(() => null) : null;
        if (digits !== '*') return goOn({ ...s, s: s.uq || 'main', uq: undefined, go: 1 });
        log('say', { do: 'not-that' });
        return last && last.t ? fixAsk(s, { ask: 'any' }, last) : sayWhat(mainOf(s), 'Sorry about that. What did you want? ', true);
      }
      case 'cbn': return callPick(s, digits);
      case 'wc': return chatHeard(s, speech, digits);
      case 'wcok': return chatOkKey(s, digits);
      case 'wcs': return chatKey(s, digits);
      case 'wcsay': return chatSaid(s, speech, digits);
      case 'wcf': return chatFormSaid(s, speech, digits);
      case 'wcw': return chatWait(s);
      case 'wcfail': return chatFailKey(s, digits);
      case 'asksay': return askHeard(s, speech, digits);
      case 'askans': return askAnswerKey(s, digits, speech);
      case 'pfsay': {
        // A minyan or zmanim question on the phone-finder screen goes there, not to a phone search (heard on a real call).
        if (speech && !digits) { try { const it = require('./intent').rules(speech); if (it && (it.do === 'minyan' || it.do === 'zmanim')) return sayHeard({ ...mainOf(s), s: 'main', fs: undefined }, speech, ''); } catch { /* phone search */ } }
        return phoneHeard(s, speech, digits);
      }
      case 'trips': return tripsKey(s, digits);
      case 'mix': return mixKey(s, digits, speech);
      case 'unl': return digits === '1' && s.hxa && shopPhone ? shopPhone.removeSaid({ ...mainOf(s) }, ctx, s.hxa) : digits === '*' || !digits ? render(mainOf(s)) : menu(s, `That key is not an option. Remove ${s.hxa} from your list? Press 1. To go back, press star.`);
      case 'tripat': return tripPlaceKey(s, digits, speech);
      case 'pf': return phoneKey(s, digits);
      case 'ab': return bookKey(s, digits);
      case 'abname': return bookName(s, speech, digits);
      case 'abkind': return bookKindKey(s, digits);
      case 'abaddr': return bookAddr(s, speech, digits);
      case 'abmail': return bookMail(s, speech, digits);
      case 'abnum': return bookNum(s, digits);
      case 'abok': return bookOk(s, digits);
      case 'abl': return bookListKey(s, digits);
      case 'abone': return bookOneKey(s, digits);
      case 'abdel': return bookDelKey(s, digits);
      case 'mlm': return mailMenuKey(s, digits);
      case 'ewto': return ewToHeard(s, speech, digits);
      case 'ewnew': return ewNewKey(s, digits);
      case 'mlsay': return letterHeard(s, speech, digits);
      case 'mlmore': return letterMoreKey(s, digits);
      case 'mlread': return letterReadKey(s, digits);
      case 'matt': return attKey(s, digits);
      case 'mattp': return attPickKey(s, digits);
      case 'mattsay': return attDocHeard(s, speech, digits);
      case 'mattdoc': return attDocKey(s, digits);
      case 'lto': return letterToKey(s, digits);
      case 'lok': return letterOkKey(s, digits);
      case 'ml': return mailPickKey(s, digits);
      case 'mlto': return mailToKey(s, digits);
      case 'mlok': return mailOkKey(s, digits);
      case 'fwd': return forwardToKey(s, digits);
      case 'fwdok': return forwardOkKey(s, digits);
      case 'main': return speech && !digits ? sayHeard({ ...s, fs: undefined }, speech, '') : mainKey({ ...s, fs: undefined, hl: digits === '0' ? s.hl : undefined }, digits);
      case 'code': return render({ ...s, s: 'main' });
      case 'mqa': return speech && !digits ? sayHeard({ ...s, s: 'main', mq: undefined, mn: undefined }, speech, '') : mailAnswerKey(s, digits);
      case 'idx': return indexKey(s, digits);
      case 'say': return sayHeard(s, speech, digits);
      case 'td': return todayKey(s, digits);
      case 'tdn': return todayMenu(s);
      case 'tdm': return marketsKey(s, digits);
      case 'tdsq': return stockHeard(s, digits, speech);
      case 'sd': case 'sdh': return askMenu(s);
      case 'pktype': return pkgTyped(s, digits);
      case 'pktl': return pkgTypedKey(s, digits);
      case 'g2': return goKey(s, digits);
      case 'g3': return errKey(s, digits);
      case 'bal': return balKey(s, digits);
      case 'balsp': return balSpendKey(s, digits);
      case 'balst': return balStoreSaid(s, speech, digits);
      case 'balbk': return balBankSaid(s, speech, digits);
      case 'balbg': return balBudgetKey(s, digits);
      case 'balbgl': return balBglKey(s, digits);
      case 'balwarn': return balWarnKey(s, digits);
      case 'balpl': return balPlanKey(s, digits);
      case 'balmv': return balMoveKey(s, digits);
      case 'balmvf': return balMoveFrom(s, speech, digits);
      case 'balmvt': return balMoveTo(s, speech, digits);
      case 'balmva': return balMoveAmt(s, digits);
      case 'balcs': return balCatSet(s, speech, digits);
      case 'balca': return balCatAmt(s, digits);
      case 'balpm': return pastPickKey(s, digits);
      case 'balpast': return pastKey(s, digits);
      case 'balpc': return pastCatSaid(s, speech, digits);
      case 'balpca': return pastCatAmt(s, digits);
      case 'balptx': return pastTxKey(s, digits);
      case 'balptc': return pastTxCat(s, speech, digits);
      case 'balorg': return orgKey(s, digits);
      case 'balog1': case 'balog2': case 'balosk': case 'balosc': return orgCatSaid(s, speech, digits);
      case 'balost': return orgStoreSaid(s, speech, digits);
      case 'balorx': return orgResetKey(s, digits);
      case 'balcat': return balCatSaid(s, speech, digits);
      case 'balamt': return balAmountKey(s, digits);
      case 'balerr': return balErrKey(s, digits);
      case 'baleach': return balEachKey(s, digits);
      case 'baltype': return balTypeKey(s, digits);
      case 'balac': return balActKey(s, digits);
      case 'balfind': return balFindKey(s, digits);
      case 'balbl': return balBillKey(s, digits);
      case 'balmore': return balMoreKey(s, digits);
      case 'balask': return balAskSaid(s, speech, digits);
      case 'balaskgo': return balAskGo(s);
      case 'balans': return balAnsKey(s, digits, speech);
      case 'sites': return sitesKey(s, digits);
      case 'sitac': return actsKey(s, digits);
      case 'sitacok': return actsOkKey(s, digits);
      case 'siwk': return sitesWaitKey(s, digits);
      case 'cbo': return cbKey(s, digits);
      case 'siw': return sitesWait(s);
      case 'emenu': return emailMenuKey(s, digits);
      case 'efold': return folderKey(s, digits);
      case 'reply': return replyHeard(s, digits, speech);
      case 'rconf': return replyConfirm(s, digits);
      case 'elist': return listKey(s, digits);
      case 'eres': return resumeKey(s, digits);
      case 'msg': return messageKey(s, digits);
      case 'read': return readKey(s, digits);
      case 'paused': return digits === '1' ? render({ ...s, s: 'read' }) : digits === '*' ? render({ ...s, s: 'msg' }) : render(s, { reprompt: true });
      case 'search': return searchKey(s, digits, speech);
      case 'dir': return deps.directions ? deps.directions.key(s, digits, speech, { ...ctx, from, line }) : render({ ...s, s: 'main' });
      case 'wxzip': return weatherZipKey(s, digits);
      case 'wx': return weatherKey(s, digits);
      case 'znzip': return zmanZipKey(s, digits);
      case 'pkg': return packageKey(s, digits);
      case 'pkgl': return pkgListKey(s, digits);
      case 'pay': return payKey(s, digits);
      case 'bank': return bankKey(s, digits);
      case 'payto': return payToKey(s, digits);
      case 'payamt': return payAmountKey(s, digits);
      case 'payok': return payOkKey(s, digits);
      default:
        if (/^sh/.test(s.s) && shopPhone) return shopPhone.key(s, digits, speech, ctx);
        if (/^fl/.test(s.s)) return flightsPhone.key(s, digits, speech, fctx);
        if (/^mn/.test(s.s)) return net.capFromStart(7000, () => minyanPhone.key(s, digits, speech, mctx));
        return render({ ...s, s: 'main' });
      case 'info': return backOne(s);
    }
  }

  // Shared helpers handed to feature modules (maps).
  // A section's "go back": the screen the caller came from (the same list
  // star uses), or the main menu when there is none.
  async function backOne(s, fallback) {
    const b = backCtx.getStore();
    const bs = b && b.inBs;
    if (bs && bs.length && bs[0] && !bs[0].x && bs[0].s !== s.s) {
      b.pop = bs.slice(1);
      log('back', { from: s.s, to: bs[0].s });
      try { return await render({ ...bs[0], c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0 }); } catch { b.pop = undefined; }
    }
    return fallback ? fallback(s) : render({ ...s, s: 'main' });
  }
  const ctx = { menu, speak, starFixes: deps.store ? (st, t) => starFixes(st, t) : null, checkSaid: (st, heard, r) => checkSaid(st, heard, r), askAbout: deps.ask && deps.store ? (s, said) => askHeard({ ...s, s: 'asksay' }, said, '') : null, goodbye, act: (s, k) => act(s, k), back: (s) => backOne(s), shop: (s) => shopMenu(s), packages: deps.gmail ? (s) => goOn({ ...s, s: 'pkgload', go: 1 }, 'One moment, I am checking your email for packages.') : null, connect: cfg.connect ? connect : null, url, log, cfg, store: deps.store || null };

  // ---------- things that can only be done online ----------
  // A service that needs a card or more money on its account: say so
  // plainly, where to do it, and that Dialjet never takes card numbers.
  const PAY_WORDS = /payment|billing|balance|insufficient|funds|credit|card|quota|limit|plan|upgrade|exhausted|run out|402/i;
  const needsPay = (e) => !!e && (e.status === 402 || PAY_WORDS.test(`${e.code || ''} ${e.why || ''} ${e.message || ''}`));
  function onlineOnly(what, where) {
    return `${what} needs a payment method or more money on its account. That can only be done online, at ${where}, on a computer. Dialjet never takes card numbers by phone.${AGENTS ? ` If you need help, one of your agents can do it with you: ${menumap.pressFrom('agents')}.` : ''} `;
  }
  ctx.onlineOnly = onlineOnly;
  // For a delivery address (tester S10): people in the address book who
  // have an address, and the confirmation PIN to save a new one.
  ctx.book = async () => (await getBook()).filter((x) => x.line1 && x.city);
  ctx.checkPin = async (d) => {
    if (!d || (await guard.confirmLocked())) return false;
    if (session.checkPin(d, stepUpHash)) { await guard.confirmOk(); return true; }
    await guard.confirmFailed(); return false;
  };
  // A whole request said inside a section ("when is mincha in Lakewood" in
  // the minyan finder): handled like one said at the welcome.
  ctx.request = (s, speech) => sayHeard(mainOf(s), speech, '');
  ctx.needsPay = needsPay;

  // ---------- connecting the caller to another number ----------
  // Only ordinary US numbers; never emergency, 900 or 976 lines. The caller
  // comes back to the menu in state `back` when the other side hangs up.
  function connect(back, number, name, before = '', opt = {}) {
    const d = String(number).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (decency.badNumber(d) || decency.badName(name)) { log('decency', { what: 'dial' }); return null; }
    // A connected call is two legs: in (0.85 cents) plus out (1.4 cents US, 9.45 Alaska) a minute.
    const cost = /^907/.test(d) ? 'This is a call to Alaska, so it costs about 10 cents a minute.' : 'This costs about 2 cents a minute.';
    // Before EVERY outgoing call: say who, and wait for key 1 (tester T22/T27).
    // Keys only, so no sentence can start a call.
    return (async () => {
      const ask = `${String(name).replace(/\..*$/, '')}`;
      if (deps.store) await deps.store.set(DIALC_KEY(back), { back: { ...back, n: 0, kq: undefined }, d, name, before, cost, cid: opt.callerId || '' }, 600).catch(() => {});
      return menu({ ...back, s: 'dialc', n: 0, kq: undefined }, `To call ${ask}, press 1. To go back, press star.`, { input: 'dtmf', numDigits: 1, timeout: 8 });
    })();
  }
  // "Call Hatzalah", "ambulance", "911": hang up and dial 9 1 1; a saved,
  // checked local line is offered with key 1 (owner, T32).
  async function emergencyAnswer(s, em) {
    const E = require('./emergency');
    log('emergency', { line: em.line || 'other' });
    const saved = await E.lines(deps.store);
    const pick = em.line && saved[em.line] ? em.line : (!em.line && Object.keys(saved).length === 1 ? Object.keys(saved)[0] : '');
    const back = { ...mainOf(s), n: 0 };
    if (pick && cfg.connect) {
      const name = E.LINES.find(([k]) => k === pick)[1];
      if (deps.store) await deps.store.set(DIALC_KEY(back), { back, d: saved[pick].n.slice(2), name, before: '', cost: '', cid: '' }, 600).catch(() => {});
      return menu({ ...back, s: 'dialc', n: 0, kq: undefined }, `${em.road ? 'Chaverim can help with that.' : E.SAY} To be connected to ${name}, the number you saved, press 1. To go back, press star.`, { input: 'dtmf', numDigits: 1, timeout: 8 });
    }
    // No number saved: the owner's checked directory, by the place the caller
    // named or by home (T32, Dec 27). 911 is always said first, except for a
    // bereavement line; the call is made only on key 1.
    const D = require('./emergency-directory');
    const row = em.line ? D.pick(em.line, { said: em.said, lat: cfg.homeLat, lng: cfg.homeLng }) : null;
    if (row) {
      const grief = /^(misaskim|cse)$/.test(row.kind);
      const first = grief ? '' : (em.road ? 'Chaverim can help with that. If anyone is in danger, hang up and dial 9 1 1. ' : E.SAY + ' ');
      const shab = row.noShabbos ? ' They do not answer on Shabbos.' : '';
      log('emergency', { step: 'directory', kind: row.kind });
      if (cfg.connect && !row.ca) {
        if (deps.store) await deps.store.set(DIALC_KEY(back), { back, d: row.n, name: row.name, before: '', cost: '', cid: '' }, 600).catch(() => {});
        return menu({ ...back, s: 'dialc', n: 0, kq: undefined }, `${first}${row.name}: ${D.sayNumber(row.n)}.${shab} To be connected now, press 1. To go back, press star.`, { input: 'dtmf', numDigits: 1, timeout: 8 });
      }
      return menu({ ...back, s: 'main' }, `${first}${row.name}: ${D.sayNumber(row.n)}.${shab} Again: ${D.sayNumber(row.n)}. To go back, press star.`, START_OPTS());
    }
    const how = em.line ? ` Dialjet does not have a checked ${em.name} number for your area. You can save your local ${em.name} number on your website, on the Alerts page.` : '';
    if (em.road) return menu({ ...back, s: 'main' }, `Chaverim can help with that. Dialjet does not have a checked Chaverim number for your area. You can save your local Chaverim number on your website, on the Alerts page. If anyone is in danger, hang up and dial 9 1 1. To go back, press star.`, START_OPTS());
    return menu({ ...back, s: 'main' }, `${E.SAY}${how} To go back, press star.`, START_OPTS());
  }
  // The owner's private gemach list and shiur lines (D4, D5g): one number
  // at a time, the closest first; "no answer" gives the next one. Dialjet
  // only reads these numbers (most are volunteers' home phones); it never
  // dials them. Nothing from the list goes into the logs.
  // Messages other callers left (owner, 7d): newest first, one at a time.
  async function vmPlay(s, pre = '') {
    const VM = require('./voicemail');
    const b = deps.store ? await VM.box(deps.store).catch(() => null) : null;
    if (!b || !b.on) return menu({ ...mainOf(s), s: 'main' }, `${pre}Messages from other callers are turned off. To turn them on, open your website: Calls and contacts, Messages. ${MAIN_KEYS}`);
    const i = s.vi || 0;
    const m = b.list[i];
    if (!m) return menu({ ...mainOf(s), s: 'main' }, `${pre}${b.list.length ? 'No more messages.' : 'You have no messages.'} ${MAIN_KEYS}`);
    if (!m.heard) VM.markHeard(deps.store, m.id).catch(() => {});
    log('voicemail', { step: 'play' });
    const head = `${pre}Message ${i + 1} of ${b.list.length}, ${VM.fromSay(m)}, ${VM.when(m.at)}.`;
    const keys = 'To hear it again, press 1. For the next one, press 2. To delete it, press 3. To go back, press star.';
    const st = { ...s, s: 'vmp', vi: i };
    return T.response(T.gather(speak(st, head) + `<Play>${T.esc(m.url + '.mp3')}</Play>` + speak(st, keys), { action: url(st), numDigits: 1, timeout: 6, input: 'dtmf speech', hints: 'again, next, delete, repeat' }), T.redirect(url(st)));
  }

  async function gemachAnswer(s, q, i = 0) {
    const G = require('./gemach');
    const back = { ...mainOf(s), n: 0 };
    const { items } = deps.store ? await G.load(deps.store) : { items: [] };
    const shiur = q === '~shiur';
    if (!items.length) return menu({ ...back, s: 'main' }, `Your ${shiur ? 'shiur line' : 'gemach'} list is empty. You can add your list on your website, on the Gemachs page. To go back, press star.`, START_OPTS());
    const found = shiur ? items.filter((x) => /shiur/i.test(`${x.c} ${x.n}`)) : G.find(items, q, { home: cfg.homeName || '' });
    const pairs = [];
    for (const x of found) for (const p of G.phones(x.p, x.a)) pairs.push([x, p]);
    log('gemach', { found: found.length, at: i }); if (!i) act(s, 'gemach');
    const what = String(q || '').replace(/\b(gemach|gemachs|is there a|is there an|do you know|for an?|where can i borrow)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!pairs.length || i >= pairs.length) {
      const h = G.hotline(items);
      const hp = h && G.phones(h.p)[0];
      const pre = !pairs.length ? `I did not find ${shiur ? 'a shiur line' : `a gemach for ${what || 'that'}`} in your list.` : 'That was the last one.';
      if (hp && !shiur) return menu({ ...back, s: 'gem', gq: q.slice(0, 80), gi: pairs.length }, `${pre} The ${h.n} may help. Their number is ${G.sayNumber(hp.n)}. To hear it again, press 1. To go back, press star.`, { input: 'dtmf speech', numDigits: 1 });
      return menu({ ...back, s: 'main' }, `${pre} You can add more on your website, on the Gemachs page. To go back, press star.`, START_OPTS());
    }
    const [x, p] = pairs[i];
    const where = x.a && !/general|many/i.test(x.a) ? `, ${x.a}` : '';
    const then = p.then ? ` After they answer, press ${p.then.replace(/#/g, ' pound').replace(/\*/g, ' star').replace(/(\d)(?=\d)/g, '$1 ')}.` : '';
    const more = i + 1 < pairs.length ? ' If there is no answer, press 2 for the next one.' : '';
    return menu({ ...back, s: 'gem', gq: q.slice(0, 80), gi: i }, `${i === 0 ? '' : 'Next. '}${x.n}${where}. ${x.w ? x.w.replace(/\.$/, '') + '. ' : ''}Their number is ${G.sayNumber(p.n)}.${p.alt ? ` If it does not go through, try ${G.sayNumber(p.alt)}.` : ''}${then} To hear it again, press 1.${more} To go back, press star.`, { input: 'dtmf speech', numDigits: 1, hints: 'no answer, next, again' });
  }
  async function gemachKey(s, digits, speech) {
    const w = String(speech || '').toLowerCase();
    if (digits === '1' || /\b(again|repeat)\b/.test(w)) return gemachAnswer(s, s.gq || '', s.gi || 0);
    if (digits === '2' || /\b(no answer|next|another|didn t answer|busy)\b/.test(w)) return gemachAnswer(s, s.gq || '', (s.gi || 0) + 1);
    if (speech) return null;
    return gemachAnswer(s, s.gq || '', s.gi || 0);
  }
  const DIALC_KEY = (s) => 'dialc:' + s.c;
  async function dialKey(s, digits) {
    const p = deps.store ? await deps.store.get(DIALC_KEY(s)).catch(() => null) : null;
    if (!p || !p.back) return menu({ ...s, s: 'main' }, 'Nothing to call. ' + MAIN_KEYS);
    if (!digits) return menu({ ...s, s: 'dialc', n: 0 }, `To call ${String(p.name).replace(/\..*$/, '')}, press 1. To go back, press star.`, { input: 'dtmf', numDigits: 1, timeout: 8 });
    if (digits !== '1') {
      if (deps.store) await deps.store.set(DIALC_KEY(s), {}, 60).catch(() => {});
      return render({ ...p.back, n: 0 });
    }
    if (decency.badNumber(p.d) || decency.badName(p.name)) { log('decency', { what: 'dial' }); return render({ ...p.back, n: 0 }); }
    if (deps.store) await deps.store.set(DIALC_KEY(s), {}, 60).catch(() => {});
    log('connect', { kind: p.back.s }); act(p.back, 'connect');
    const text = `${p.before}Connecting you to ${p.name}. ${p.cost ? p.cost + ' ' : ''}When they hang up, you come back here.`;
    return T.response(speak(p.back, text), T.dial('+1' + p.d, { action: url({ ...p.back, n: 0, kq: undefined }), timeLimit: 1800, callerId: p.cid || cfg.callerId }));
  }

  // ---------- shopping (src/shop/phone.js) ----------
  const shopPhone = deps.shopPhone || null;
  function shopMenu(s, pre = '') {
    if (!shopPhone) return menu({ c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0, s: 'info' }, pre + 'Shopping is not set up yet. To go back, press star.');
    return shopPhone.start(s, ctx, pre);
  }

  // ---------- send money: Gelt and the banks' own phone lines ----------
  // Gelt (gelt.fi, 848-204-9000) sends money to anyone, including any Zelle
  // account, by phone call, for people without smartphones ($2 a payment,
  // Gelt's fee). Dialjet only connects the call: the caller's Gelt or bank
  // PIN and codes go to them, never through Dialjet's menus or logs.
  // Bank numbers come from each bank's own website (checked Dec 15, 2026)
  // or DIALDESK_BANKS.
  const BANKS = bankList(cfg);
  const GELT = { name: 'Gelt', number: /^\d{10}$/.test(String(cfg.geltNumber || '')) ? cfg.geltNumber : '8482049000' };
  const PAYEES = (Array.isArray(cfg.payees) ? cfg.payees : []).filter((x) => x && x.name && x.to).slice(0, 8);
  const PAY_LIMIT = cfg.payLimit || 500;
  const PAY_PROMPT = 'To pay someone you saved, through Gelt or your bank, press 1. To call Gelt, press 2. To call your bank, press 3. To go back, press star.';
  function payMenu(s, pre = '') {
    if (!DESK) return errMenu(s, pre + NO_MONEY);
    if (!cfg.connect) return menu({ ...s, s: 'info' }, pre + payInfo() + ' To go back, press star.');
    return menu({ ...s, s: 'pay', pp: undefined, amt: undefined }, pre + 'Pay someone. Dialjet never sends money itself. ' + PAY_PROMPT);
  }
  function bankMenu(s, pre = '', page = 0) {
    return menu({ ...s, s: 'bank', pg: page }, paged(pre + BANKS.map((b, i) => `For ${b.name}, press ${i + 1}.`).join(' ') + ' To go back, press star.', page));
  }
  function payKey(s, k) {
    if (k === '*') return errMenu(s);
    if (!DESK) return errMenu(s, NO_MONEY);
    if (k === '1') return payeeMenu(s);
    if (k === '2') return connect({ ...s, s: 'pay' }, GELT.number, 'Gelt. Your Gelt PIN and codes go only to Gelt');
    if (k === '3') return bankMenu(s);
    return payMenu(s, 'That key is not an option. ');
  }
  function bankKey(s, k) {
    if (k === '*') return payMenu(s);
    if (!DESK) return errMenu(s, NO_MONEY);
    if (k === '9') return bankMenu(s, '', s.pg ? 0 : 1);
    const b = BANKS[Number(k) - 1];
    if (!b) return bankMenu(s, 'That key is not an option. ');
    return connect({ ...s, s: 'pay' }, b.number, b.name) || bankMenu(s, 'I cannot call that bank from here. ');
  }

  // Saved people (website, "Send money" page): pick one, type the amount,
  // hear it read back, then be connected to Gelt or the bank with the
  // details said once more. Dialjet never sends money itself and never
  // hears a bank password, PIN or code.
  function payeeMenu(s, pre = '') {
    if (!PAYEES.length) return payMenu(s, 'No one is saved yet. Add people on your website, on the Send money page. ');
    return menu({ ...s, s: 'payto' }, pre + 'Who do you want to pay? ' + PAYEES.map((x, i) => `For ${x.name}, press ${i + 1}.`).join(' ') + ' To go back, press star.');
  }
  function payToKey(s, k) {
    if (k === '*') return payMenu(s);
    const who = PAYEES[Number(k) - 1];
    if (!who) return payeeMenu(s, 'That key is not an option. ');
    return askAmount({ ...s, pp: Number(k) - 1 });
  }
  const askAmount = (s, pre = '') => menu({ ...s, s: 'payamt' }, `${pre}How many dollars to send to ${PAYEES[s.pp].name}? Type the amount. To go back, press star.`, { numDigits: 5, finishOnKey: '#', timeout: 3 });
  function payAmountKey(s, k) {
    if (k === '*' || k === '') return payeeMenu(s);
    const n = Number(String(k).replace(/\D/g, ''));
    if (!(n >= 1)) return askAmount(s, 'Please type a whole number of dollars. ');
    if (n > PAY_LIMIT) return askAmount(s, `That is more than your limit of ${PAY_LIMIT} dollars a payment. You can change the limit on your website. `);
    return payConfirm({ ...s, amt: n });
  }
  // 'zelle' people are not called: the payment goes on the Zelle list on the
  // website, and the owner sends it themselves at their bank's own website.
  // No robot ever signs in to the bank.
  const ZELLE = { name: 'Zelle', todo: true };
  function payeeVia(who) {
    if (who.via === 'bank') return BANKS[0] || GELT;
    if (who.via === 'gelt') return GELT;
    return ZELLE;
  }
  function payDetails(s) {
    const who = PAYEES[s.pp];
    return `${s.amt} dollar${s.amt === 1 ? '' : 's'} to ${who.name}, ${/@/.test(who.to) ? 'at email ' + spellEmail(who.to) : 'at phone number ' + spellPhone(who.to)}`;
  }
  function payConfirm(s, pre = '') {
    const via = payeeVia(PAYEES[s.pp]);
    if (via.todo) return menu({ ...s, s: 'payok' }, `${pre}Zelle ${payDetails(s)}. To put it on your Zelle list for the computer, press 1. To hear it again, press 5. To change the amount, press 2. To cancel, press star.`);
    return menu({ ...s, s: 'payok' }, `${pre}Send ${payDetails(s)}, with ${via.name}. To be connected to ${via.name} now, press 1. To hear it again, press 5. To change the amount, press 2. To cancel, press star.`);
  }
  async function payOkKey(s, k) {
    if (k === '*') return payMenu(s, 'Canceled. Nothing was sent. ');
    if (k === '2') return askAmount(s);
    if (k === '5') return payConfirm(s);
    if (k !== '1') return payConfirm(s, 'That key is not an option. ');
    if (!DESK) return errMenu(s, NO_MONEY);
    const who = PAYEES[s.pp];
    const via = payeeVia(who);
    if (via.todo) {
      if (!deps.store) return payMenu(s, 'I cannot save it right now. Nothing was sent. ');
      try {
        const list = (await deps.store.get('zelle-todo')) || [];
        list.push({ id: Math.random().toString(36).slice(2, 10), name: who.name, to: who.to, amount: s.amt, at: now() });
        await deps.store.set('zelle-todo', list.slice(-20));
      } catch {
        return payMenu(s, 'I could not save it. Nothing was sent. Please try again. ');
      }
      log('pay-zelle-list', {});
      return payMenu({ ...s, pp: undefined, amt: undefined }, `Saved on your Zelle list. Nothing is sent yet. At your computer, open My Dialjet, the Send money page, and follow the steps there to send it with Zelle. `);
    }
    if (deps.store) {
      try {
        const notes = (await deps.store.get('pay-notes')) || [];
        notes.push({ name: who.name, amount: s.amt, via: via.name, at: now() });
        await deps.store.set('pay-notes', notes.slice(-20));
      } catch { /* the note is only a reminder */ }
    }
    log('pay-connect', { via: via === GELT ? 'gelt' : 'bank' });
    const tell = `When ${via.name} answers, tell them: send ${payDetails(s)}. Gelt and your bank will ask for their own PIN or code; Dialjet never hears it. `;
    return connect({ ...s, s: 'pay', pp: undefined, amt: undefined }, via.number, via.name, tell) || payMenu(s, 'I cannot connect that call from here. ');
  }

  // ---------- main menu ----------
  // Five groups, so the main menu is short. Old keys 6, 7 and 8 still work
  // quietly (weather, packages, ask), for people who learned them.
  // Parts the owner turned off on the website (Features) are left out;
  // the other keys keep their numbers.
  const OFF = new Set(Array.isArray(cfg.off) ? cfg.off : []);
  const AREA_KEY = { mail: '1', travel: '2', shop: '3', calls: '4', today: '5', minyan: '6', money: '7', ask: '8' };
  const offKey = (k) => Object.entries(AREA_KEY).some(([id, key]) => key === k && OFF.has(id));
  const only = (parts) => parts.filter(([k]) => !offKey(k)).map(([, t]) => t).join(' ');
  const OFF_SAY = 'That part is turned off. You can turn it back on on your website, on the Features page. ';
  // What each spoken request belongs to, so a part that is off stays off.
  const INTENT_AREA = { email: 'mail', mailfrom: 'mail', packages: 'mail', letter: 'mail', writemail: 'mail', alerts: 'mail', flights: 'travel', car: 'travel', directions: 'travel', nearby: 'travel', outings: 'travel', bestprice: 'shop', shop: 'shop', list: 'shop', unlist: 'shop', orders: 'shop', call: 'calls', find: 'calls', book: 'calls', chat: 'calls', support: 'calls', today: 'today', weather: 'today', news: 'today', markets: 'today', stock: 'today', invest: 'today', minyan: 'minyan', zmanim: 'minyan', fast: 'minyan', balance: 'money', money: 'money', sites: 'money', agent: 'money', ask: 'ask' };
  // Built from the one list of parts (src/settings.js AREAS), which the
  // website's Features page shows too.
  const AREA_LIST = require('./settings').AREAS;
  const MENU_AREAS = AREA_LIST.filter((a) => !a.hidden);
  const MAIN_PROMPT = `${only(MENU_AREAS.map((a) => [a.key, `${!DESK && a.sayNoPay ? a.sayNoPay : a.say}, press ${a.key}.`]))} To end the call, press 9. For help, press 0.`;
  // The way in: say what you want first. Speech is on only here, once a
  // call (each listen costs about 2 cents), and keys still work.

  // The start listens a little longer: callers often pause before they speak.
  const START_OPTS = () => ({ input: 'dtmf speech', timeout: 8, speechTimeout: 'auto', hints: SAY_HINTS });
  // The keys in brief (0 at the main menu); 0 again gives the full sentences.
  const BRIEF_PARTS = MENU_AREAS.map((a) => [a.key, `${a.name}, ${a.key}.`]);
  const MAIN_BRIEF = `${only(BRIEF_PARTS)} For help, press 0.`;
  // The main menu (MENUS.md): say what you need, or press a key. 9 still
  // hangs up, without being read.
  const MAIN_KEYS = `${only(BRIEF_PARTS)} Help, 0.`;
  // The first week of the new menus: the welcome says so.
  const RENAMED = ['2026-12-23', '2027-01-06'];
  const MAIN_SAY = `How may I help you? Just say what you need, like Mincha near home, or call ShopRite. Or press a key. ${MAIN_KEYS}`;
  const MAIN_SHORT = `Say what you need, or press a key. ${MAIN_KEYS}`;
  // Good morning, afternoon or evening, by the time at home (Eastern).
  const MAIN_SAY_SHORT = `How may I help? ${MAIN_SHORT}`;
  function greeting(short = false) {
    const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(now())));
    // Before 4 AM it is still the night before: "Good evening".
    return `Good ${h >= 4 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : 'evening'}${short ? '.' : ', and welcome to Dialjet.'}`;
  }
  // No speed dial: the address book keeps no phone numbers (tester list 7).
  const SPEED_HINT = '';
  // Where to find each thing, by what people look for (0, 0, 0 at the
  // main menu). Short pages; the first key of any line goes there.
  const INDEX_ALL = [
    'Where to find things. The next minyan near home: 6, then 1. Shacharis, Mincha or Maariv: 6, then 2, 3 or 4. Zmanim: 6, then 5. Every shul nearby: 6, then 6. The weather: 5, then 1. Stocks and dollar rates: 5, then 2.',
    'Your emails: 1, then 1. Write an email: 1, then 2. Your packages: 1, then 3. A letter by mail or fax: 1, then 6. Bank balances: 7, then 1. Spending: 7, then 2. Bills and budget: 7, then 3. Pay someone through your bank: 7, then 4.' + (AGENTS ? ' An agent like Shopasgo: 7, then 5.' : ''),
    'Directions: 2, then 1. Places nearby, like kosher food, a shul or a pharmacy: 2, then 2. Trips and Chol HaMoed outings: 2, 2, then 2. A taxi or car service: 2, then 3. Flights: 2, then 4.',
    'A new order: 3, then 1. Your shopping list: 3, then 2. Your orders and packages: 3, then 3. Stores near you are in places nearby: 2, then 2.',
    'Call a business: 4, then 1. Find a business phone number: 4, then 2. Reach a company without logging in: 4, then 3. Your address book: 4, then 4. To ask the assistant anything, just say it at the main menu.',
  ];
  // Lines for parts that are turned off are left out.
  const INDEX = INDEX_ALL.map((pg) => pg.split(/(?<=\.)\s+(?=[A-Z])/).filter((x) => { const k = /:\s*(\d)/.exec(x); return !k || !offKey(k[1]); }).join(' ')).filter((pg) => /:\s*\d/.test(pg));
  function indexPage(s, pre = '') {
    const i = Math.min(Math.max(0, s.ip | 0), INDEX.length - 1);
    const last = i === INDEX.length - 1;
    return menu({ ...s, s: 'idx', ip: i }, `${pre}${INDEX[i]} To go to one now, press its first key. ${last ? 'To hear this again from the start, press 0.' : 'For more, press 0.'} For the main menu, press star.`);
  }
  function indexKey(s, k) {
    if (k === '0') return indexPage({ ...s, ip: (s.ip | 0) + 1 >= INDEX.length ? 0 : (s.ip | 0) + 1 });
    if (k === '*') return render({ ...s, s: 'main', ip: undefined });
    if (/^[1-9]$/.test(k)) return mainKey({ ...s, s: 'main', ip: undefined }, k);
    return indexPage(s, 'That key is not an option. ');
  }
  // Key 7: trips, outings and vacations (Chol HaMoed, Bein Hazmanim, a day off).
  function tripsMenu(s, pre = '') {
    if (!deps.directions || !deps.directions.outingsAt) return menu({ ...s, s: 'main' }, 'Trips and outings need Google Maps, on your website, on the Connections page. ' + MAIN_SHORT);
    const home = Number.isFinite(cfg.homeLat);
    const text = home
      ? 'For things to do near home, press 1. For a trip somewhere else, like the Catskills or Orlando, press 2.'
      : 'For things to do in a place you choose, like the Catskills or Orlando, press 1.';
    return menu({ ...s, s: 'trips' }, `${pre}Trips, outings and vacations. ${text} To go back, press star.`);
  }
  async function tripsKey(s, k) {
    // Trips are under Places nearby (MENUS.md): star goes back there.
    if (k === '*') return deps.directions && deps.directions.startNear ? deps.directions.startNear({ ...mainOf(s), s: 'dir' }, ctx) : render({ ...s, s: 'main' });
    const home = Number.isFinite(cfg.homeLat);
    if (k === '1' && home) return deps.directions.outingsAt({ ...mainOf(s), s: 'dir', ot: 1 }, ctx, { lat: cfg.homeLat, lng: cfg.homeLng, label: cfg.homeName || 'home' });
    if (k === '2' || (k === '1' && !home)) return tripPlaceAsk({ ...s, s: 'tripat' });
    return tripsMenu(s, 'That key is not an option. ');
  }
  // A trip somewhere else: say the place ("the Catskills") or type its ZIP code.
  function tripPlaceAsk(s, pre = '') {
    const say = cfg.speech ? 'Say the place, like the Catskills or Orlando. Or type' : 'Type';
    return menu({ ...s, s: 'tripat' }, `${pre}${say} a 5 digit ZIP code, then pound. To go back, press star.`, cfg.speech ? { input: 'dtmf speech', numDigits: 5, finishOnKey: '#', timeout: 7, speechTimeout: 'auto' } : { numDigits: 5, finishOnKey: '#', timeout: 10 });
  }
  async function tripPlaceKey(s, k, speech) {
    if (k === '*') return tripsMenu({ ...s, s: 'trips' });
    let c = null;
    if (/^\d{5}$/.test(k)) {
      const z = lookupZip(k);
      if (!z) return tripPlaceAsk(s, `I could not find ZIP code ${sayDigits(k)}. `);
      c = { lat: z.lat, lng: z.lon, label: `${z.city}, ${z.state}` };
    } else if (speech && deps.directions.findPlace) {
      if (decency.badText(speech)) { log('decency', { what: 'trip' }); return tripPlaceAsk(s, 'I am sorry, I cannot help with that on this line. '); }
      c = await deps.directions.findPlace(speech, Number.isFinite(cfg.homeLat) ? { lat: cfg.homeLat, lng: cfg.homeLng } : {}).catch(() => null);
      if (!c) return tripPlaceAsk(s, 'I could not find that place. ');
    } else return tripPlaceAsk(s, speech || k ? 'That is not a ZIP code. ' : '');
    return deps.directions.outingsAt({ ...mainOf(s), s: 'dir', ot: 1 }, ctx, c);
  }
  // A choice that is not set up is left out of its menu (owner, D3).
  const MORE_ON_WEB = 'More features can be turned on from your website. ';
  const GO_PROMPT = `Getting around. For directions, press 1. For places nearby, and trips and outings, press 2. To call a car or taxi, press 3. ${deps.flights ? 'For flights, press 4. ' : ''}To go back, press star.`;
  // Live people (company support lines, banks, Gelt, agents, carriers, the
  // invest line) are connected only if the owner turned that on
  // (DIALDESK_LIVE_AGENTS=on). Otherwise Dialjet answers by itself.
  const NO_DESK = 'Dialjet does not connect you to banks, payment services or company support lines. ';
  const NO_AGENTS = 'Concierge and errand agents, like Shopasgo, are turned off in Dialjet. ';
  const NO_MONEY = 'Dialjet does not move money and does not connect you to Gelt or your bank. To pay someone, use Gelt or your bank on their own app, website or phone line. ';
  const BAL_ON = !!deps.plaid;
  // Letters are in the Email menu (1, then 6).
  const SITES_ON = !!deps.sitesOn && !!deps.store;
  // Money (MENUS.md): balances, spending, bills and budget, paying someone.
  const ERR_PROMPT = `Money. ${BAL_ON ? 'For your balances, press 1. For spending and recent activity, press 2. For bills and budget, press 3. ' : SITES_ON ? 'For bills on websites, press 3. ' : ''}${DESK ? "To pay someone through your bank's own phone line, press 4. " : ''}${DESK && AGENTS ? 'For help from an agent, like Shopasgo, press 5. ' : ''}${BAL_ON ? '' : MORE_ON_WEB}To go back, press star.`;
  function goMenu(s, pre = '') { return menu({ ...s, s: 'g2' }, pre + GO_PROMPT); }
  function errMenu(s, pre = '') { return menu({ ...s, s: 'g3' }, pre + ERR_PROMPT); }
  async function goKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main' });
    if (k === '1' || k === '2') {
      if (!deps.directions) return goMenu(s, `${k === '1' ? 'Directions need' : 'Places nearby need'} Google Maps, on your website, on the Connections page. `);
      return k === '1' ? deps.directions.startDir(s, ctx) : deps.directions.startNear(s, ctx);
    }
    if (k === '3') return carMenu(s);
    if (k === '4') return deps.flights ? flightsPhone.start(s, fctx) : goMenu(s, 'That key is not an option. ');
    return goMenu(s, 'That key is not an option. ');
  }
  async function errKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main' });
    const grp = { 1: 'bal', 2: 'spend', 3: 'bills' }[k];
    // Bills on websites without a linked bank: the login helper alone.
    if (k === '3' && !BAL_ON && SITES_ON) return sitesMenu(s);
    if (grp) return BAL_ON ? balMenu({ ...s, bgp: grp }) : errMenu(s, 'No bank is linked yet. To link one, open your Dialjet website, Money, Banks and budget, and click Link a bank. ');
    if (k === '4') return DESK ? payMenu(s) : errMenu(s, NO_MONEY);
    if (k === '5') return AGENTS && DESK ? agentMenu(s) : errMenu(s, NO_AGENTS);
    // Bills on websites are in 3, Bills and budget (no hidden key 6).
    if (k === '6' && false) return SITES_ON ? sitesMenu(s) : errMenu(s, 'The login helper is not set up. It reads the amount due on your accounts on websites, like the electric or phone bill. To set it up, open your Dialjet website and go to Money, Bills on websites. ');
    return errMenu(s, 'That key is not an option. ');
  }

  // ---------- bank balances (Phase 3, Plaid, read-only) ----------
  // 7, then 1, or "what's my balance". Always asks the confirmation PIN.
  // Reads balances by the last 4 digits and the last 5 charges. Nothing
  // here can move money.
  const plaidLib = require('./connectors/plaid');
  const moneyLib = require('./connectors/plaid/money');
  const acctLib = require('./connectors/plaid/accounts');
  const investLib = require('./connectors/plaid/invest');
  const budgetLib = require('./connectors/plaid/budget');
  const cardLib = require('./connectors/plaid/cards');
  const BAL_NAV = 'To try again, press 9. To go back, press star.';
  // The money menu, December 22: balances two ways first (by kind of
  // account, then bank by bank), cards with due dates, spending, activity,
  // budget, bills, and a question in your own words. The rest is on 0.
  // Money in three groups (MENUS.md): balances, spending and recent
  // activity, bills and budget. Each page's extra keys are told on 0.
  const SITES_KEY = () => (SITES_ON ? 'For your accounts on websites, like the electric bill, press 4. ' : '');
  const MONEY_GROUP = {
    bal: () => 'Balances. For every account, press 1. For one bank, press 2. By type, like checking or credit cards, press 3. To go back, press star.',
    spend: () => "Spending and recent activity. For this month's spending, press 1. For recent activity, press 2. For spending at one store, press 3. To ask a question about your money, press 4. To go back, press star.",
    bills: () => `Bills and budget. For bills coming up, press 1. For your budget, press 2. For credit cards, what you owe and when it is due, press 3. ${SITES_KEY()}To go back, press star.`,
  };
  // The group a page belongs to, for star (a page asked for by voice too).
  const PAGE_GROUP = { sp: 'spend', spall: 'spend', splast: 'spend', st: 'spend', ch: 'spend', chmore: 'spend', in: 'spend', pend: 'spend', big: 'spend', amt: 'spend', cat: 'spend', flow: 'spend', pace: 'spend', months: 'spend', weeks: 'spend', bycard: 'spend', pays: 'spend', bills: 'bills', subs: 'bills', bg: 'bills', cards: 'bills' };
  const groupOf = (s) => s.bgp || PAGE_GROUP[s.bp] || 'bal';
  const BAL_KEYS = MONEY_GROUP.bal();
  const TYPE_KEYS = 'By type. For checking, press 1. For savings, press 2. For certificates of deposit, press 3. For investments, press 4. For credit cards, press 5. To go back, press star.';
  const PAGE_NAV = '5 repeats, star goes back.';
  const EACH_KEYS = 'To hear it again, press 5. To go back, press star.';
  const ACT_KEYS = 'Press 1 for more, 2 money that came in, 3 pending charges, or 4 the biggest charges. 5 repeats, 0 for more choices, star goes back.';
  const ACT_MORE = 'More choices. Press 6 to find a charge by its amount, or 7 for one store. Star goes back.';
  const BILL_KEYS = 'Press 1 for charges that come back each month. 5 repeats, star goes back.';
  const MORE_KEYS = 'More choices. Press 1 for money in and out this month, 2 every account, 3 on track this month, 4 the last 3 months, 6 this week and last week, 7 spending by card, 8 your paydays, or 9 to check your banks again. Star goes back.';
  // The page a spoken request asked for ("how much do I owe on my credit
  // cards"): bw, and the store's name for "at ShopRite": bm.
  const BAL_PAGES = { spend: 'sp', store: 'st', cards: 'cards', savings: 'sav', budget: 'bg', bills: 'bills', each: 'each', ch: 'ch', in: 'in', pend: 'pend', big: 'big', subs: 'subs', flow: 'flow', pace: 'pace', months: 'months', weeks: 'weeks', bybank: 'bybank', cds: 'cd', investments: 'inv', checking: 'chk', bank: 'bank', types: 'types', amount: 'amt', cat: 'cat', cats: 'cats', catbg: 'catbg', plan: 'plan', move: 'move', fifty: 'fifty', ask: 'ask' };
  async function balMenu(s, pre = '') {
    if (!deps.plaid) return errMenu(s, pre + 'Bank balances are not set up. ');
    const a = await alertsLib.accountSettings(deps.store).catch(() => ({ off: false }));
    if (cfg.kill || a.off) return errMenu(s, pre + 'Account features are turned off on your website. ');
    if (!deps.vaultOn) return errMenu(s, pre + 'Bank balances need encryption turned on first. ');
    const b = await plaidLib.savedBanks(deps.store, now()).catch(() => ({ items: [] }));
    if (!b.items.some((x) => x.mode === deps.plaid.mode)) return errMenu(s, pre + 'No bank is linked yet. To link one, open your Dialjet website and go to Money, Banks and budget. ');
    if (!stepUpFresh(s, now())) {
      await deps.store.set(SU_KEY(s), { back: { ...s, s: 'g3', bs: undefined }, k: { spend: '2', bills: '3' }[s.bgp] || '1' }, 600);
      return stepUpAsk({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'su', sa: 0 }, `${pre}Bank balances are private. `);
    }
    audit('connector-use', { id: 'bank.balances' });
    return goOn({ ...s, s: 'balload', go: 1 }, `${pre}One moment, I am checking your bank.`);
  }
  const bankNow = (force = false) => Promise.race([
    plaidLib.bankSummary({ plaid: deps.plaid, store: deps.store, now, log, force }),
    new Promise((res) => setTimeout(() => res(null), 7000)),
  ]).catch(() => null);
  async function balLoad(s, force = false) {
    if (!stepUpFresh(s, now())) return balMenu(s);
    const r = await bankNow(force || !!s.bf);
    // A page asked for by voice, or the page being repeated (no key pressed).
    const want = BAL_PAGES[s.bw] || (s.s === 'bal' && s.bp) || '';
    const t = { ...s, s: 'bal', bf: undefined, bw: undefined };
    if (!r) return menu({ ...t, s: 'balerr' }, `I cannot reach your bank right now. ${BAL_NAV}`);
    if (want === 'ask') return balAskGo(t);
    if (want && r.accounts.length) return balPage(t, want, r, s.bm || '');
    return balShow(t, r);
  }
  // Everything the money pages use: the numbers from the encrypted cache,
  // the saved charges, the owner's budget and warnings, and bill emails.
  async function moneyData(r) {
    const [txs, set, al, acc] = await Promise.all([
      moneyLib.loadTx(deps.store).catch(() => []),
      moneyLib.settings(deps.store).catch(() => ({ ...moneyLib.DEFAULTS })),
      alertsLib.savedAlerts(deps.store).catch(() => ({ items: [] })),
      alertsLib.accountSettings(deps.store).catch(() => ({ on: [] })),
    ]);
    const billsOn = acc.on.includes('bills');
    let sites = [];
    if (SITES_ON) { try { const [v, f] = await Promise.all([sitesLib.load(deps.store), sitesLib.facts(deps.store)]); if (v.on) sites = sitesLib.billsFromSites(v, f, now()); } catch { sites = []; } }
    const b = await budgetLib.load(deps.store).catch(() => null) || { plan: {}, roll: true, alertPct: 80, moves: [], rules: {} };
    return { txs: budgetLib.withRules(txs, b), set, b, alerts: billsOn ? al.items : [], billsOn, sites, nums: Array.isArray(r && r.nums) ? r.nums : [] };
  }
  // Credit cards with what is due and how each is paid, and warnings when
  // checking and savings (and the usual pay) will not cover them.
  async function cardInfo(d, waitMs = 4000) {
    const today = moneyLib.todayIso(now());
    let st = { cards: [], need: [] };
    try {
      const b = await plaidLib.savedBanks(deps.store, now());
      const items = b.items.filter((x) => deps.plaid && x.mode === deps.plaid.mode);
      st = await cardLib.statements({ plaid: deps.plaid, store: deps.store, items, nums: d.nums, set: d.set, now, waitMs, log });
    } catch { st = { cards: [], need: [] }; }
    const cards = cardLib.cardList({ nums: d.nums, liab: st.cards || [], bills: moneyLib.emailBills(d.alerts, now()), sites: d.sites, txs: d.txs, today });
    return { today, cards, warn: cardLib.cardWarnings({ nums: d.nums, cards, txs: d.txs, today }), need: st.need || [], liabOn: !st.off };
  }
  // Totals first (cash, credit cards, net) and any warnings, then the
  // other pages on request. Nothing here can move money.
  const RELOGIN = 'Your bank needs you to sign in again. On your website, go to Money, Banks and budget to reconnect it.';
  async function balShow(s, r, part = 'sum') {
    if (s.bgp && s.bgp !== 'bal' && r.accounts.length && part === 'sum') return balTop(s);
    if (!r.accounts.length) return menu({ ...s, s: 'balerr' }, `${r.relogin ? RELOGIN : 'I cannot reach your bank right now. Please try again later.'} ${BAL_NAV}`);
    if (part !== 'sum') return balPage(s, part, r);
    const slow = plaidLib.slowSay(r);
    const some = `${r.relogin && !(Array.isArray(r.relog) && r.relog.length) ? ` ${RELOGIN}` : ''}${slow ? ` ${slow}` : ''}`;
    const head = r.banks > 1 ? `From your ${r.banks} banks. ` : '';
    const nums = Array.isArray(r.nums) ? r.nums : null;
    // Short: cash, cards and anything to watch. The details are a key away.
    const body = nums ? shortSum(plaidLib.rollup(nums)) : r.accounts.join(' ');
    let warn = '';
    try { const d = await moneyData(r); const ci = await cardInfo(d, 1200); const w = moneyLib.warnings(d.set, d.nums, d.txs, now(), d.alerts, d.sites).concat(ci.warn); if (w.length) warn = ` ${w.length === 1 ? 'One warning' : `${w.length} warnings`}: ${w.join(' ')}`; } catch { /* the totals alone */ }
    return menu({ ...s, s: 'bal', bp: undefined, bgp: 'bal' }, `${head}${body}${warn}${some} ${BAL_KEYS}`);
  }
  // The money summary in a few words (the full totals are on 1).
  function shortSum(t) {
    const d = (v) => `${Number(v) < 0 ? 'minus ' : ''}${plaidLib.dollars ? plaidLib.dollars(v) : String(v)}`;
    const out = [];
    if (t.cash.n) out.push(`Cash: ${d(t.cash.avail)}${t.cash.n > 1 ? ` in ${t.cash.n} accounts` : ''}.`);
    if (t.credit.n) out.push(t.credit.owed < 0 ? `Credit cards: a credit of ${d(-t.credit.owed)}.` : `Credit cards: you owe ${d(t.credit.owed)}.`);
    if (t.cd.n) out.push(`Certificates of deposit: ${d(t.cd.c / 100)}.`);
    if (t.inv.n) out.push(`Investments: ${d(t.inv.c / 100)}.`);
    if (!out.length) out.push('No account balance came back from your bank.');
    return out.join(' ');
  }
  async function balPage(s, part, r, said = '') {
    const d = await moneyData(r);
    const t = { ...s, bm: undefined };
    switch (part) {
      case 'each': return menu({ ...t, s: 'baleach', bp: 'each' }, `${Array.isArray(r.nums) ? plaidLib.breakdownSay(r.nums) : r.accounts.join(' ')} ${EACH_KEYS}`);
      case 'bybank': return menu({ ...t, s: 'baleach', bp: 'bybank' }, `${plaidLib.byBankSay(r.nums)} ${plaidLib.slowSay(r)} ${EACH_KEYS}`.replace(/\s+/g, ' '));
      // Accounts by kind, and one bank ("how much is in my Santander accounts").
      case 'types': return menu({ ...t, s: 'baleach', bp: 'types' }, `${acctLib.typesSay(d.nums)} ${EACH_KEYS}`);
      case 'chk': case 'savk': case 'cd': return menu({ ...t, s: 'baleach', bp: part }, `${acctLib.kindSay(d.nums, part === 'savk' ? 'sav' : part)} ${EACH_KEYS}`);
      case 'cardk': { const ci = await cardInfo(d); return menu({ ...t, s: 'baleach', bp: 'cardk' }, `${cardLib.cardsSay(ci.cards, ci.today, ci.warn, ci)} ${EACH_KEYS}`); }
      case 'bank': {
        if (!said) return bankAsk(t);
        return menu({ ...t, s: 'baleach', bp: 'bank', bb: said.slice(0, 40) }, `${acctLib.bankSay(d.nums, said)} ${EACH_KEYS}`);
      }
      case 'inv': {
        const b = await plaidLib.savedBanks(deps.store, now()).catch(() => ({ items: [] }));
        const items = b.items.filter((x) => deps.plaid && x.mode === deps.plaid.mode);
        const quote = deps.today && deps.today.quote ? (sym) => deps.today.quote(sym) : null;
        const o = await investLib.investments({ plaid: deps.plaid, store: deps.store, nums: d.nums, items, now, quote, log }).catch(() => ({ accts: [], need: [], none: false }));
        let txt = investLib.investSay(o.accts);
        // A bank Plaid could not read holdings for: at least its value.
        const done = new Set(o.accts.map((a) => a.bk));
        const rest = d.nums.filter((a) => acctLib.kindOf(a) === 'inv' && !done.has(String(a.bk || '')));
        if (rest.length) txt = `${txt} ${rest.map((a) => acctLib.lineSay(a)).join(' ')}`;
        if (!txt.trim()) txt = acctLib.kindSay(d.nums, 'inv');
        const more = `${investLib.needSay(o.need)}${o.slow && o.slow.length ? ` ${o.slow.join(' and ')} did not answer in time; please try again in a minute.` : ''}`;
        return menu({ ...t, s: 'baleach', bp: 'inv' }, `${txt.trim()} ${more} ${EACH_KEYS}`.replace(/\s+/g, ' '));
      }
      case 'ch': case 'chmore': {
        const pg = part === 'chmore' ? (Number(s.bg2) || 0) : 0;
        const o = d.txs.length ? moneyLib.recentSay(d.txs, now(), pg) : { text: r.charges.length ? `Recent activity: ${r.charges.join(' ')}` : 'No recent activity yet.', more: false };
        return menu({ ...t, s: 'balac', bp: part, bg2: pg }, `${o.text} ${ACT_KEYS}`);
      }
      case 'in': return menu({ ...t, s: 'balac', bp: 'in' }, `${moneyLib.moneyInSay(d.txs, now())} ${ACT_KEYS}`);
      case 'pend': return menu({ ...t, s: 'balac', bp: 'pend' }, `${moneyLib.pendingSay(d.txs, now())} ${ACT_KEYS}`);
      case 'big': return menu({ ...t, s: 'balac', bp: 'big' }, `${moneyLib.biggestSay(d.txs, now())} ${ACT_KEYS}`);
      case 'amt': {
        const c = Math.round(Number(said) * 100);
        if (!c) return amtFindAsk(t);
        return menu({ ...t, s: 'balac', bp: 'ch' }, `${moneyLib.amountSay(d.txs, now(), c)} ${ACT_KEYS}`);
      }
      case 'subs': return menu({ ...t, s: 'balbl', bp: 'subs' }, `${moneyLib.subsSay(d.txs, now())} ${BILL_KEYS}`);
      case 'flow': return menu({ ...t, s: 'balmore', bp: 'flow' }, `${moneyLib.flowSay(d.txs, now())} ${MORE_KEYS}`);
      case 'pace': return menu({ ...t, s: 'balmore', bp: 'pace' }, `${moneyLib.paceSay(d.txs, now(), d.set)} ${MORE_KEYS}`);
      case 'months': return menu({ ...t, s: 'balmore', bp: 'months' }, `${moneyLib.monthsSay(d.txs, now())} ${MORE_KEYS}`);
      case 'weeks': return menu({ ...t, s: 'balmore', bp: 'weeks' }, `${moneyLib.weeksSay(d.txs, now())} ${MORE_KEYS}`);
      case 'bycard': return menu({ ...t, s: 'balmore', bp: 'bycard' }, `${moneyLib.byAccountSay(d.txs, now())} ${MORE_KEYS}`);
      case 'cards': { const ci = await cardInfo(d); return menu({ ...t, s: 'bal', bp: 'cards' }, `${cardLib.cardsSay(ci.cards, ci.today, ci.warn, ci)} ${PAGE_NAV}`); }
      case 'pays': return menu({ ...t, s: 'balmore', bp: 'pays' }, `${cardLib.paySay(cardLib.paydays(d.txs, moneyLib.todayIso(now())), moneyLib.todayIso(now()))} ${MORE_KEYS}`);
      case 'sav': return menu({ ...t, s: 'baleach', bp: 'sav' }, `${moneyLib.savingsSay(d.nums)} ${EACH_KEYS}`);
      case 'bills': return menu({ ...t, s: 'balbl', bp: 'bills' }, `${moneyLib.billsSay(d.alerts, d.txs, now(), { emailOn: d.billsOn, sites: d.sites })} ${BILL_KEYS}`);
      case 'sp': case 'spall': case 'splast': {
        const month = part === 'splast' ? moneyLib.lastMonth(now()) : '';
        return menu({ ...t, s: 'balsp', bp: part }, `${moneyLib.spendSay(d.txs, now(), { all: part !== 'sp', month })} ${SPEND_KEYS}`);
      }
      case 'st': {
        if (!said) return storeAsk(t);
        const o = moneyLib.storeSay(d.txs, said, now());
        return menu({ ...t, s: 'balsp', bp: 'sp' }, `${o.text} ${SPEND_KEYS}`);
      }
      case 'bg': {
        const w = moneyLib.warnings(d.set, d.nums, d.txs, now(), d.alerts, d.sites).concat((await cardInfo(d, 1500)).warn);
        const st = budgetLib.status(d.b, d.txs, now());
        return menu({ ...t, s: 'balbg' }, `${budgetLib.headSay(d.b, st, d.set)} ${w.length ? `Warnings: ${w.join(' ')}` : ''} ${budgetKeys(d.b)}`.replace(/\s+/g, ' '));
      }
      case 'bgl': {
        const pg = Number(s.bg2) || 0;
        const o = budgetLib.rowsSay(budgetLib.status(d.b, d.txs, now()), pg);
        return menu({ ...t, s: 'balbgl', bg2: pg }, `${o.text} ${o.more ? 'For more categories, press 1. ' : ''}${BGL_KEYS}`);
      }
      case 'catbg': {
        const st = budgetLib.status(d.b, d.txs, now());
        const row = st.rows.find((x) => x.k === said);
        const txt = row ? budgetLib.rowSay(row) : `${said ? `${cap1(moneyLib.KIND_NAME[said] || 'That category')} is not in your plan. ` : ''}${budgetLib.catSay(d.txs, said || 'o', now())}`;
        return menu({ ...t, s: 'balbg' }, `${txt} ${budgetKeys(d.b)}`);
      }
      case 'fifty': return menu({ ...t, s: 'balbg' }, `${budgetLib.fiftySay(d.txs, now())} ${budgetKeys(d.b)}`);
      case 'plan': {
        const sg = budgetLib.suggest(d.txs, now());
        const sum = budgetLib.sumOf(sg.plan);
        const fit = d.set.budget && sum > d.set.budget ? ` That is ${Math.round((sum - d.set.budget) / 100).toLocaleString('en-US')} dollars more than your monthly budget. To save it cut down to fit your budget, wants first, press 2.` : '';
        const keys = sum ? `To save this plan, press 1.${fit} To hear it again, press 5. To go back without saving, press star.` : 'To go back, press star.';
        return menu({ ...t, s: 'balpl' }, `${budgetLib.planSay(sg.plan, sg.months)}${Object.keys(d.b.plan).length && sum ? ' Saving it replaces your plan now.' : ''} ${keys}`);
      }
      case 'move': {
        // "Move 50 dollars from restaurants to groceries" (said: from|to|dollars).
        const [f, to, dl] = String(said || '').split('|');
        if (!f || !to || f === to) return mvChoose({ ...t, s: 'balbg' }, d);
        const c = Math.round(Number(dl) * 100);
        if (!(c > 0)) return menu({ ...t, s: 'balmva', mf: f, mt: to }, `How many dollars to move from ${moneyLib.KIND_NAME[f]} to ${moneyLib.KIND_NAME[to]}? Enter the amount, then press pound. To cancel, press star.`, { numDigits: 7, finishOnKey: '#', timeout: 12 });
        return mvConfirm({ ...t, mf: f, mt: to, mc: c });
      }
      case 'cat': {
        if (!said) return catAsk({ ...t, s: 'balcat' });
        return menu({ ...t, s: 'balsp', bp: 'sp' }, `${budgetLib.catSay(d.txs, said, now())} ${SPEND_KEYS}`);
      }
      case 'cats': {
        const pg = Number(s.bg2) || 0;
        const o = budgetLib.catsSay(d.txs, now(), pg);
        return menu({ ...t, s: 'balsp', bp: 'cats', bg2: pg }, `${o.text} ${o.more ? 'For more categories, press 1 again. ' : ''}${SPEND_KEYS}`);
      }
      default: return balShow(t, r);
    }
  }
  const SPEND_KEYS = 'Press 1 by category, 2 last month, 3 one store, or 4 the last 3 months. 0 for more choices, star goes back.';
  const SPEND_MORE = 'More choices. Press 6 for this week and last week, 7 by card, 8 on track this month, or 9 one category. Star goes back.';
  // The budget, by category (budget.js). Key 1 the categories, 2 move
  // money between them, 3 make a plan, 4 change one, 6 the monthly total,
  // 7 warnings, 8 rollover, 9 the 50 30 20 check.
  // Four choices; the rest are under 9 (and 6, 7 and 8 still work here).
  const budgetKeys = () => 'For each category and what is left, press 1. To move money between categories, press 2. To make a plan from what you really spend, press 3. To change one category, press 4. For more choices, like past months, your own categories, your monthly total and warnings, press 9. To go back, press star.';
  const bgMoreKeys = (b) => `More budget choices. For past months, to hear them or change them, press 1. To organize the categories your own way, press 2. To set your monthly total, press 6. For warnings, press 7. ${b && b.roll ? 'Money left in a category goes on to next month. To turn that off, press 8.' : 'Money left in a category does not go on to next month. To turn that on, press 8.'} For the 50, 30, 20 check, press 9. To go back, press star.`;
  const BUDGET_KEYS = budgetKeys({ roll: true });
  const BGL_KEYS = 'To hear it again, press 5. For the budget choices, press star.';
  const WARN_KEYS = 'To change the low balance warning, press 1. To change the big charge warning, press 2. To go back, press star.';
  const cap1 = (x) => String(x).charAt(0).toUpperCase() + String(x).slice(1);
  const CAT_HINTS = moneyLib.CATS.map((c) => c[1]).join(', ');
  function catAsk(s, pre = '', what = 'Say the category') {
    return menu(s, `${pre}${what}, like groceries, hardware or restaurants. Or enter its number from the list on your website, then press pound. To cancel, press star.`, { input: 'dtmf speech', numDigits: 2, finishOnKey: '#', timeout: 7, speechTimeout: 'auto', hints: CAT_HINTS });
  }
  const catOf = (speech, k) => budgetLib.findCat(String(k || '').replace(/[^0-9]/g, '') || speech);
  // "Santander", "Robinhood": one bank's accounts.
  async function bankAsk(s, pre = '') {
    const r = await bankNow();
    const names = r && Array.isArray(r.nums) ? [...new Set(r.nums.map((a) => String(a.bk || '').trim()).filter(Boolean))] : [];
    // A numbered list, and the name by voice too (owner, Dec 23: the
    // banks were only by voice, and star did nothing).
    const list = names.slice(0, 9).map((n, i) => `For ${n}, press ${i + 1}.`).join(' ');
    const text = names.length ? `${pre}Which bank? ${list} Or say its name. To go back, press star.` : `${pre}Say the bank's name. To go back, press star.`;
    return menu({ ...s, s: 'balbk' }, text, { input: 'dtmf speech', timeout: 6, speechTimeout: 'auto', hints: names.join(',') });
  }
  async function balBankSaid(s, speech, k) {
    if (k === '*') return balTop({ ...s, bp: undefined, bk1: undefined });
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (/^[1-9]$/.test(k || '')) {
      const r0 = await bankNow();
      const names = r0 && Array.isArray(r0.nums) ? [...new Set(r0.nums.map((a) => String(a.bk || '').trim()).filter(Boolean))] : [];
      const pick = names[Number(k) - 1];
      if (!pick) return bankAsk(s, 'That key is not an option. ');
      return balPage({ ...s, bk1: 1 }, 'bank', r0, pick);
    }
    if (k) return bankAsk(s, 'That key is not an option. ');
    const name = String(speech || '').replace(/[^\p{L}\p{N}' &.-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return bankAsk(s, 'I did not hear the name. ');
    const r = await bankNow();
    if (!r) return menu({ ...s, s: 'baleach' }, `I cannot reach your bank right now. ${EACH_KEYS}`);
    return balPage({ ...s, bk1: 1 }, 'bank', r, name);
  }
  function storeAsk(s, pre = '') {
    return menu({ ...s, s: 'balst' }, `${pre}Say the store's name, like ShopRite or Amazon.`, { input: 'dtmf speech', timeout: 6, speechTimeout: 'auto' });
  }
  async function balKey(s, k) {
    if (k === '*') return s.bp ? balTop(s) : errMenu({ ...s, bf: undefined, bgp: undefined });
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (s.bp) {
      if (k === '5') return balGo(s, s.bp);
      return menu(s, `That key is not an option. ${PAGE_NAV}`);
    }
    const g = groupOf(s);
    if (k === '5') return balTop(s);
    if (g === 'bal') {
      if (k === '1') return balGo({ ...s, bgp: 'bal' }, 'each');
      if (k === '2') return bankAsk({ ...s, bgp: 'bal' });
      if (k === '3') return menu({ ...s, s: 'baltype', bgp: 'bal' }, TYPE_KEYS);
    }
    if (g === 'spend') {
      if (k === '1') return balGo(s, 'sp');
      if (k === '2') return balGo(s, 'ch');
      if (k === '3') return storeAsk(s);
      if (k === '4') return askMoney(s);
    }
    if (g === 'bills') {
      if (k === '1') return balGo(s, 'bills');
      if (k === '2') return balGo(s, 'bg');
      if (k === '3') return balGo(s, 'cards');
      if (k === '4' && SITES_ON) return sitesMenu(s);
    }
    return menu(s, `That key is not an option. ${MONEY_GROUP[g]()}`);
  }
  // Opens one page; "I cannot reach your bank" offers 9 to try again.
  async function balGo(s, page, said = '') {
    const r = await bankNow();
    if (!r) return menu({ ...s, s: 'balerr' }, `I cannot reach your bank right now. ${BAL_NAV}`);
    if (page === 'sum') return balShow({ ...s, s: 'bal' }, r);
    if (!r.accounts.length) return balShow({ ...s, s: 'bal' }, r);
    return balPage({ ...s, s: 'bal' }, page, r, said);
  }
  // ---------- a question about your money, in your own words ----------
  const askLib = require('./connectors/plaid/askmoney');
  const ASK_OPTS = { input: 'dtmf speech', timeout: 8, speechTimeout: 'auto', numDigits: 1 };
  const ANS_KEYS = 'To ask another question, press 1, or just say it. To hear it again, press 5. For the money choices, press star.';
  async function askMoney(s, pre = '') {
    let hints = '';
    try { const txs = await moneyLib.loadTx(deps.store); hints = [...new Set(txs.map((x) => x[3]).filter(Boolean))].slice(0, 60).join(','); } catch { hints = ''; }
    return menu({ ...s, s: 'balask', bp: undefined }, `${pre}Ask your question about your money after the tone. For example: how much did I spend at Evergreen last week, when was my last Amazon order, or how much did I spend on food this month. To go back, press star.`, { ...ASK_OPTS, hints: hints || undefined });
  }
  async function balAskSaid(s, speech, k) {
    if (k === '*') return balTop(s);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const q = String(speech || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!q) return askMoney(s, 'I did not hear a question. ');
    if (!deps.planMoney) return menu({ ...s, s: 'bal' }, `Questions in your own words need the Claude key, on your website, on the Connections page. ${BAL_KEYS}`);
    // Kept for a few minutes only, never in the call's address or the log.
    await deps.store.set(`mq:${s.c || 'x'}`, { q }, 300).catch(() => {});
    log('money-ask', { words: q.split(' ').length });
    return goOn({ ...s, s: 'balaskgo', go: 1 }, 'One moment, I am looking.');
  }
  async function balAskGo(s) {
    if (!stepUpFresh(s, now())) return balMenu(s);
    const saved = await deps.store.get(`mq:${s.c || 'x'}`).catch(() => null);
    if (!saved || !saved.q) return askMoney(s);
    const r = await bankNow();
    if (!r) return menu({ ...s, s: 'balerr' }, `I cannot reach your bank right now. ${BAL_NAV}`);
    const d = await moneyData(r);
    const today = moneyLib.todayIso(now());
    const ctx = askLib.context(d.txs, d.nums, today);
    const p = await deps.planMoney(saved.q, ctx, { timeoutMs: 9000 });
    log('money-ask', { ok: !p.err, err: p.err || undefined, n: p.plan ? p.plan.queries.length : 0 });
    let text;
    if (p.err) text = p.err === 'slow' ? 'Sorry, that took too long. Please ask again, maybe in fewer words.' : 'Sorry, the question service is not working right now. The money choices on the keypad still work.';
    else {
      const ci = p.plan.queries.some((q) => q.op === 'cards_due') ? await cardInfo(d) : null;
      text = askLib.answer(p.plan, { txs: d.txs, nums: d.nums, today, cardsSay: ci ? () => cardLib.cardsSay(ci.cards, ci.today, ci.warn, ci) : null });
    }
    await deps.store.set(`ma:${s.c || 'x'}`, { a: text.slice(0, 3000) }, 600).catch(() => {});
    return menu({ ...s, s: 'balans' }, `${text} ${ANS_KEYS}`, ASK_OPTS);
  }
  async function balAnsKey(s, k, speech) {
    if (k === '*') return balTop(s);
    if (!k && speech) return balAskSaid({ ...s, s: 'balask' }, speech, '');
    if (k === '1') return askMoney(s);
    if (k === '5') {
      const a = await deps.store.get(`ma:${s.c || 'x'}`).catch(() => null);
      return menu(s, `${a && a.a ? a.a : ''} ${ANS_KEYS}`.trim(), ASK_OPTS);
    }
    return menu(s, `That key is not an option. ${ANS_KEYS}`, ASK_OPTS);
  }
  function balTop(s) { const g = groupOf(s); return menu({ ...s, s: 'bal', bp: undefined, bg2: undefined, bk1: undefined, bgp: g }, MONEY_GROUP[g]()); }
  // By type (Balances, 3): checking, savings, CDs, investments, cards.
  async function balTypeKey(s, k) {
    if (k === '*') return balTop({ ...s, bgp: 'bal' });
    if (!stepUpFresh(s, now())) return balMenu(s);
    const page = { 1: 'chk', 2: 'savk', 3: 'cd', 4: 'inv', 5: 'cardk' }[k];
    if (!page) return menu(s, `That key is not an option. ${TYPE_KEYS}`);
    return balGo({ ...s, bty: 1 }, page);
  }
  async function balErrKey(s, k) {
    if (k === '*') return errMenu({ ...s, bf: undefined, bp: undefined });
    if (k === '9') return goOn({ ...s, s: 'balload', go: 1, bf: 1 }, 'One moment, I am checking your bank again.');
    return menu(s, `That key is not an option. ${BAL_NAV}`);
  }
  async function balEachKey(s, k) {
    // A bank chosen from the list: star goes back to the list.
    if (k === '*' && s.bk1 && s.bp === 'bank') return bankAsk({ ...s, bp: undefined, bk1: undefined });
    // A kind of account chosen by type: star goes back to the types.
    if (k === '*' && s.bty) return menu({ ...s, s: 'baltype', bp: undefined, bty: undefined }, TYPE_KEYS);
    if (k === '*') return balTop({ ...s, bk1: undefined, bgp: 'bal' });
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (k === '3') return bankAsk(s);
    const page = { 1: 'types', 2: 'bybank', 4: 'chk', 6: 'savk', 7: 'cd', 8: 'inv', 9: 'cardk', 5: s.bp || 'each' }[k];
    if (!page) return menu(s, `That key is not an option. ${EACH_KEYS}`);
    return balGo(s, page, page === 'bank' ? (s.bb || '') : '');
  }
  async function balActKey(s, k) {
    if (k === '*') return balTop(s);
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (k === '6') return amtFindAsk(s);
    if (k === '7') return storeAsk({ ...s, s: 'balsp' });
    if (k === '1') return balGo({ ...s, bg2: s.bp === 'ch' || s.bp === 'chmore' ? (Number(s.bg2) || 0) + 1 : 0 }, s.bp === 'ch' || s.bp === 'chmore' ? 'chmore' : 'ch');
    const page = { 2: 'in', 3: 'pend', 4: 'big', 5: s.bp || 'ch' }[k];
    if (!page) return menu(s, `That key is not an option. ${ACT_KEYS}`);
    return balGo(s, page);
  }
  function amtFindAsk(s, pre = '') {
    return menu({ ...s, s: 'balfind' }, `${pre}Enter the amount in whole dollars, then press pound. I will find charges within a dollar of it. To cancel, press star.`, { numDigits: 7, finishOnKey: '#', timeout: 12 });
  }
  async function balFindKey(s, k) {
    if (k === '*') return menu({ ...s, s: 'balac' }, ACT_KEYS);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const d = String(k || '').replace(/[^0-9]/g, '');
    if (!d || Number(d) <= 0) return amtFindAsk(s, 'I did not get a number. ');
    return balGo(s, 'amt', d);
  }
  async function balBillKey(s, k) {
    if (k === '*') return balTop(s);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const page = { 1: 'subs', 5: s.bp || 'bills' }[k];
    if (!page) return balKey({ ...s, s: 'bal', bp: undefined }, k);
    return balGo(s, page);
  }
  async function balMoreKey(s, k) {
    if (k === '*') return balTop(s);
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (k === '9') return goOn({ ...s, s: 'balload', go: 1, bf: 1, bp: undefined }, 'One moment, I am checking your banks again.');
    const page = { 1: 'flow', 2: 'each', 3: 'pace', 4: 'months', 6: 'weeks', 7: 'bycard', 8: 'pays' }[k] || (k === '5' ? s.bp : '');
    if (!page) return k === '5' ? menu(s, MORE_KEYS) : menu(s, `That key is not an option. ${MORE_KEYS}`);
    return balGo(s, page);
  }
  async function balSpendKey(s, k) {
    if (k === '*') return balTop(s);
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (k === '3') return storeAsk(s);
    if (k === '9') return catAsk({ ...s, s: 'balcat' });
    if (k === '1') return balGo({ ...s, s: 'balsp', bg2: s.bp === 'cats' ? (Number(s.bg2) || 0) + 1 : 0 }, 'cats');
    const page = { 2: 'splast', 4: 'months', 6: 'weeks', 7: 'bycard', 8: 'pace', 5: s.bp || 'sp' }[k];
    if (!page) return menu(s, `That key is not an option. ${SPEND_KEYS}`);
    if (['months', 'weeks', 'bycard', 'pace'].includes(page)) {
      const r = await bankNow();
      if (!r) return menu({ ...s, s: 'balerr' }, `I cannot reach your bank right now. ${BAL_NAV}`);
      const d = await moneyData(r);
      const say = { months: moneyLib.monthsSay(d.txs, now()), weeks: moneyLib.weeksSay(d.txs, now()), bycard: moneyLib.byAccountSay(d.txs, now()), pace: moneyLib.paceSay(d.txs, now(), d.set) }[page];
      return menu({ ...s, s: 'balsp', bp: s.bp || 'sp' }, `${say} ${SPEND_KEYS}`);
    }
    return balGo({ ...s, s: 'balsp' }, page);
  }
  async function balStoreSaid(s, speech, k) {
    if (k === '*') return menu({ ...s, s: 'balsp' }, SPEND_KEYS);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const name = String(speech || '').replace(/[^\p{L}\p{N}' &.-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return storeAsk(s, 'I did not hear the name. ');
    const r = await bankNow();
    if (!r) return menu({ ...s, s: 'balsp' }, `I cannot reach your bank right now. ${SPEND_KEYS}`);
    return balPage(s, 'st', r, name);
  }
  const AMT_SAY = { budget: 'your monthly total', low: 'the low balance warning', big: 'the big charge warning' };
  async function budgetData() { const r = await bankNow(); return r ? { r, d: await moneyData(r) } : null; }
  async function balBudgetKey(s, k) {
    if (k === '*' && s.bx) { const x = await budgetData(); return x ? balPage({ ...s, bx: undefined }, 'bg', x.r) : menu({ ...s, bx: undefined }, BUDGET_KEYS); }
    if (k === '*') return balTop(s);
    const wasBx = s.bx;
    if (s.bx && k !== '9') s = { ...s, bx: undefined };
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (wasBx && k === '1') return pastPick(s);
    if (wasBx && k === '2') return orgMenu(s);
    const x = await budgetData();
    if (!x) return menu(s, `I cannot reach your bank right now. ${BUDGET_KEYS}`);
    switch (k) {
      case '1': return balPage({ ...s, bg2: 0 }, 'bgl', x.r);
      case '2': return mvChoose(s, x.d);
      case '3': return balPage(s, 'plan', x.r);
      case '4': return catAsk({ ...s, s: 'balcs' }, '', 'Which category? Say it');
      case '5': return balPage(s, 'bg', x.r);
      case '6': return amountAsk({ ...s, s: 'balamt', ba: 'budget' });
      case '7': return menu({ ...s, s: 'balwarn' }, `${moneyLib.budgetSay(x.d.set, x.d.txs, now()).replace(/^.*?(Warnings:)/, '$1')} ${WARN_KEYS}`);
      case '8': {
        const b = x.d.b; b.roll = !b.roll;
        await budgetLib.save(deps.store, b, now());
        audit('money-setting', { which: 'rollover' });
        return menu(s, `${b.roll ? 'Done. Money left in a category now goes on to next month.' : 'Done. Each month now starts with just the plan.'} ${budgetKeys(b)}`);
      }
      case '9': return s.bx ? balPage({ ...s, bx: undefined }, 'fifty', x.r) : menu({ ...s, bx: 1 }, bgMoreKeys(x.d.b));
      default: return menu(s, `That key is not an option. ${budgetKeys(x.d.b)}`);
    }
  }
  async function balBglKey(s, k) {
    if (k === '*') { const x = await budgetData(); return x ? balPage({ ...s, bg2: undefined }, 'bg', x.r) : menu({ ...s, s: 'balbg' }, BUDGET_KEYS); }
    if (!stepUpFresh(s, now())) return balMenu(s);
    const x = await budgetData();
    if (!x) return menu(s, `I cannot reach your bank right now. ${BGL_KEYS}`);
    if (k === '1') return balPage({ ...s, bg2: (Number(s.bg2) || 0) + 1 }, 'bgl', x.r);
    if (k === '5') return balPage(s, 'bgl', x.r);
    return balBudgetKey({ ...s, s: 'balbg', bg2: undefined }, k);
  }
  async function balWarnKey(s, k) {
    if (k === '*') { const x = await budgetData(); return x ? balPage({ ...s, s: 'balbg' }, 'bg', x.r) : menu({ ...s, s: 'balbg' }, BUDGET_KEYS); }
    if (!stepUpFresh(s, now())) return balMenu(s);
    const which = { 1: 'low', 2: 'big' }[k];
    if (!which) return menu(s, `That key is not an option. ${WARN_KEYS}`);
    return amountAsk({ ...s, s: 'balamt', ba: which });
  }
  // Making a plan: 1 saves it as it is, 2 saves it cut down to the total.
  async function balPlanKey(s, k) {
    if (!stepUpFresh(s, now())) return balMenu(s);
    const x = await budgetData();
    if (!x) return menu({ ...s, s: 'balbg' }, `I cannot reach your bank right now. ${BUDGET_KEYS}`);
    if (k === '*') return balPage({ ...s, s: 'balbg' }, 'bg', x.r);
    if (k === '5') return balPage(s, 'plan', x.r);
    if (k !== '1' && k !== '2') return menu(s, 'That key is not an option. To save this plan, press 1. To go back without saving, press star.');
    const sg = budgetLib.suggest(x.d.txs, now());
    if (!Object.keys(sg.plan).length) return balPage({ ...s, s: 'balbg' }, 'bg', x.r);
    const b = x.d.b;
    b.plan = k === '2' && x.d.set.budget ? budgetLib.fitTo(sg.plan, x.d.set.budget) : sg.plan;
    await budgetLib.save(deps.store, b, now());
    audit('money-setting', { which: 'plan' });
    return menu({ ...s, s: 'balbg' }, `Saved. Your plan is now ${Math.round(budgetLib.sumOf(b.plan) / 100).toLocaleString('en-US')} dollars a month in ${Object.keys(b.plan).length} categories. You can change any of them on your website, or here with 4. ${budgetKeys(b)}`);
  }
  // Moving money between categories (the plan's numbers only: no money
  // moves between accounts). The best move is offered first.
  function mvChoose(s, d) {
    const st = budgetLib.status(d.b, d.txs, now());
    const mv = budgetLib.suggestMove(st);
    if (!Object.keys(d.b.plan).length) return menu({ ...s, s: 'balbg' }, `First make a plan, with 3. ${budgetKeys(d.b)}`);
    if (mv) return menu({ ...s, s: 'balmv', mf: mv.f, mt: mv.to, mc: mv.c }, `${cap1(mv.toName)} is ${Math.round(mv.short / 100).toLocaleString('en-US')} dollars over. ${cap1(mv.fromName)} has money to spare. To move ${Math.round(mv.c / 100).toLocaleString('en-US')} dollars from ${mv.fromName} to ${mv.toName}, press 1. To choose the categories yourself, press 2. To go back, press star.`);
    return catAsk({ ...s, s: 'balmvf', mf: undefined, mt: undefined, mc: undefined }, 'No category is over its plan right now. ', 'Which category should the money come from? Say it');
  }
  async function balMoveKey(s, k) {
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (k === '1' && s.mf && s.mt && s.mc) return mvDo(s);
    if (k === '2') return catAsk({ ...s, s: 'balmvf', mf: undefined, mt: undefined, mc: undefined }, '', 'Which category should the money come from? Say it');
    const x = await budgetData();
    if (k === '*' || !x) return x ? balPage({ ...s, s: 'balbg', mf: undefined, mt: undefined, mc: undefined }, 'bg', x.r) : menu({ ...s, s: 'balbg' }, BUDGET_KEYS);
    return menu(s, 'That key is not an option. To move the money, press 1. To choose yourself, press 2. To go back, press star.');
  }
  async function balMoveFrom(s, speech, k) {
    if (k === '*') return balBudgetKey({ ...s, s: 'balbg', mf: undefined }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    const c = catOf(speech, k);
    if (!c) return catAsk(s, 'I did not catch that category. ', 'Which category should the money come from? Say it');
    return catAsk({ ...s, s: 'balmvt', mf: c }, `From ${moneyLib.KIND_NAME[c]}. `, 'Which category should it go to? Say it');
  }
  async function balMoveTo(s, speech, k) {
    if (k === '*') return balBudgetKey({ ...s, s: 'balbg', mf: undefined }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    const c = catOf(speech, k);
    if (!c || c === s.mf) return catAsk(s, c ? 'That is the same category. ' : 'I did not catch that category. ', 'Which category should it go to? Say it');
    return menu({ ...s, s: 'balmva', mt: c }, `To ${moneyLib.KIND_NAME[c]}. How many dollars? Enter the amount, then press pound. To cancel, press star.`, { numDigits: 7, finishOnKey: '#', timeout: 12 });
  }
  async function balMoveAmt(s, k) {
    if (k === '*') return balBudgetKey({ ...s, s: 'balbg', mf: undefined, mt: undefined }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    const dl = Number(String(k || '').replace(/[^0-9]/g, ''));
    if (!(dl > 0)) return menu(s, 'I did not get a number. Enter the dollars, then press pound. To cancel, press star.', { numDigits: 7, finishOnKey: '#', timeout: 12 });
    return mvConfirm({ ...s, mc: dl * 100 });
  }
  function mvConfirm(s) {
    return menu({ ...s, s: 'balmv' }, `Move ${Math.round(s.mc / 100).toLocaleString('en-US')} dollars from ${moneyLib.KIND_NAME[s.mf]} to ${moneyLib.KIND_NAME[s.mt]} in this month's plan? To confirm, press 1. To choose again, press 2. To go back, press star.`);
  }
  async function mvDo(s) {
    const x = await budgetData();
    if (!x) return menu({ ...s, s: 'balbg' }, `I cannot reach your bank right now. ${BUDGET_KEYS}`);
    const st = budgetLib.status(x.d.b, x.d.txs, now());
    const from = st.rows.find((r) => r.k === s.mf);
    const leftFrom = from ? from.left : 0;
    if (leftFrom < s.mc) return menu({ ...s, s: 'balmv' }, `${cap1(moneyLib.KIND_NAME[s.mf])} has only ${Math.max(0, Math.round(leftFrom / 100)).toLocaleString('en-US')} dollars left, so it cannot give ${Math.round(s.mc / 100).toLocaleString('en-US')}. To choose again, press 2. To go back, press star.`);
    await budgetLib.move(deps.store, x.d.b, s.mf, s.mt, s.mc, now());
    audit('money-setting', { which: 'move' });
    const st2 = budgetLib.status(x.d.b, x.d.txs, now());
    const a = st2.rows.find((r) => r.k === s.mf); const b2 = st2.rows.find((r) => r.k === s.mt);
    return menu({ ...s, s: 'balbg', mf: undefined, mt: undefined, mc: undefined }, `Done. ${a ? budgetLib.rowSay(a) : ''} ${b2 ? budgetLib.rowSay(b2) : ''} No money moved between your accounts; only this month's plan changed. ${budgetKeys(x.d.b)}`.replace(/\s+/g, ' '));
  }
  // Change one category: say it, then the dollars a month (0 removes it).
  async function balCatSet(s, speech, k) {
    if (k === '*') return balBudgetKey({ ...s, s: 'balbg' }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    const c = catOf(speech, k);
    if (!c) return catAsk(s, 'I did not catch that category. ', 'Which category? Say it');
    return menu({ ...s, s: 'balca', ck: c }, `${cap1(moneyLib.KIND_NAME[c])}. Enter how many dollars a month, then press pound. To take it out of the plan, press 0, then pound. To cancel, press star.`, { numDigits: 7, finishOnKey: '#', timeout: 12 });
  }
  async function balCatAmt(s, k) {
    if (k === '*' || !s.ck) return balBudgetKey({ ...s, s: 'balbg', ck: undefined }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    const d0 = String(k || '').replace(/[^0-9]/g, '');
    if (!d0) return menu(s, 'I did not get a number. Enter the dollars, then press pound.', { numDigits: 7, finishOnKey: '#', timeout: 12 });
    const b = await budgetLib.load(deps.store);
    try { await budgetLib.setCat(deps.store, b, s.ck, Number(d0) * 100, now()); } catch { return menu(s, 'That amount is too big. Enter the dollars, then press pound.', { numDigits: 7, finishOnKey: '#', timeout: 12 }); }
    audit('money-setting', { which: 'category' });
    const name = cap1(moneyLib.KIND_NAME[s.ck]);
    return menu({ ...s, s: 'balbg', ck: undefined }, `${Number(d0) ? `${name} is now ${Number(d0).toLocaleString('en-US')} dollars a month.` : `${name} is out of the plan.`} Your plan is ${Math.round(budgetLib.sumOf(b.plan) / 100).toLocaleString('en-US')} dollars a month. ${budgetKeys(b)}`);
  }
  // ---------- past months: hear them, change them (December 22) ----------
  const PM_KEYS = 'For last month, press 1. For 2 months ago, press 2. For 3 months ago, press 3. To go back, press star.';
  function pastPick(s, pre = '') { return menu({ ...s, s: 'balpm', pm: undefined, pg: undefined }, `${pre}Which month? ${PM_KEYS}`); }
  const ymBack = (n) => { let ym = budgetLib.ymOf(moneyLib.todayIso(now())); for (let i = 0; i < n; i++) ym = moneyLib.prevMonthOf(`${ym}-15`); return ym; };
  const pastKeys = (more) => `${more ? 'To hear more, press 1. ' : ''}To change that month's plan for one category, press 2. To put a charge from that month in another category, press 3. For the month before, press 4. For the month after, press 6. To hear it again, press 5. For the budget choices, press star.`;
  async function pastShow(s, ym, pg = 0, pre = '') {
    const x = await budgetData();
    if (!x) return menu(s, `I cannot reach your bank right now. ${PM_KEYS}`);
    const o = budgetLib.monthSay(budgetLib.monthStatus(x.d.b, x.d.txs, ym), pg);
    return menu({ ...s, s: 'balpast', pm: ym, pg }, `${pre}${o.text} ${pastKeys(o.more)}`);
  }
  async function pastPickKey(s, k) {
    if (k === '*') return balBudgetKey({ ...s, s: 'balbg', pm: undefined }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (!/^[123]$/.test(k || '')) return pastPick(s, 'That key is not an option. ');
    return pastShow(s, ymBack(Number(k)));
  }
  // The charges of that month, biggest first, for "put it in another category".
  const pastTxs = (d, ym) => d.txs.filter((x) => x[0].slice(0, 7) === ym && x[1] > 0 && x[2] !== 'x' && x[2] !== 'i').sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1));
  async function pastKey(s, k) {
    const ym = s.pm;
    if (k === '*' || !ym) return balBudgetKey({ ...s, s: 'balbg', pm: undefined, pg: undefined }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    switch (k) {
      case '1': return pastShow(s, ym, (Number(s.pg) || 0) + 1);
      case '5': return pastShow(s, ym, 0);
      case '2': return catAsk({ ...s, s: 'balpc' }, '', `${moneyLib.monthNameOf(ym)}. Which category's plan? Say it`);
      case '3': return pastTxList(s, 0);
      case '4': {
        const prev = moneyLib.prevMonthOf(`${ym}-15`);
        const x = await budgetData();
        const oldest = x && x.d.txs.length ? x.d.txs[x.d.txs.length - 1][0] : '';
        if (oldest && `${prev}-28` < oldest) return menu(s, `I only have your bank activity from ${moneyLib.monthNameOf(oldest.slice(0, 7))} on. ${pastKeys(false)}`);
        return pastShow(s, prev);
      }
      case '6': {
        const d = new Date(`${ym}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1);
        const next = d.toISOString().slice(0, 7);
        return next >= budgetLib.ymOf(moneyLib.todayIso(now())) ? balBudgetKey({ ...s, s: 'balbg', pm: undefined, pg: undefined }, '5') : pastShow(s, next);
      }
      default: return menu(s, `That key is not an option. ${pastKeys(false)}`);
    }
  }
  async function pastCatSaid(s, speech, k) {
    if (k === '*') return pastShow(s, s.pm);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const c = catOf(speech, k);
    if (!c) return catAsk(s, 'I did not catch that category. ', 'Which category? Say it');
    return menu({ ...s, s: 'balpca', ck: c }, `${cap1(moneyLib.KIND_NAME[c])} in ${moneyLib.monthNameOf(s.pm)}. Enter how many dollars were planned for that month, then press pound. To cancel, press star.`, { numDigits: 7, finishOnKey: '#', timeout: 12 });
  }
  async function pastCatAmt(s, k) {
    if (k === '*' || !s.ck) return pastShow({ ...s, ck: undefined }, s.pm);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const d0 = String(k || '').replace(/[^0-9]/g, '');
    if (!d0) return menu(s, 'I did not get a number. Enter the dollars, then press pound.', { numDigits: 7, finishOnKey: '#', timeout: 12 });
    const b = await budgetLib.load(deps.store);
    try { await budgetLib.setMonthCat(deps.store, b, s.pm, s.ck, Number(d0) * 100, now()); } catch { return menu(s, 'That amount is too big. Enter the dollars, then press pound.', { numDigits: 7, finishOnKey: '#', timeout: 12 }); }
    audit('money-setting', { which: 'past-month' });
    return pastShow({ ...s, ck: undefined }, s.pm, 0, `Saved. ${cap1(moneyLib.KIND_NAME[s.ck])} in ${moneyLib.monthNameOf(s.pm)} now had a plan of ${Number(d0).toLocaleString('en-US')} dollars. Your plan for other months did not change. `);
  }
  async function pastTxList(s, pg, pre = '') {
    const x = await budgetData();
    if (!x) return menu(s, `I cannot reach your bank right now. ${pastKeys(false)}`);
    const all = pastTxs(x.d, s.pm);
    if (!all.length) return menu(s, `I have no charges for ${moneyLib.monthNameOf(s.pm)}. ${pastKeys(false)}`);
    const part = all.slice(pg * 6, pg * 6 + 6);
    const more = all.length > (pg + 1) * 6;
    const lines = part.map((t, j) => `${j + 1}. ${t[3] || 'A charge'}, ${moneyLib.dollars(t[1])}, ${moneyLib.daySay(t[0], moneyLib.todayIso(now()))}, now in ${moneyLib.KIND_NAME[t[2]] || 'other'}.`).join(' ');
    return menu({ ...s, s: 'balptx', pg }, `${pre}${pg ? '' : `The biggest charges in ${moneyLib.monthNameOf(s.pm)}. `}To change one, press its number. ${lines} ${more ? 'For more charges, press 9. ' : ''}To go back, press star.`);
  }
  async function pastTxKey(s, k) {
    if (k === '*') return pastShow({ ...s, pi: undefined }, s.pm);
    if (!stepUpFresh(s, now())) return balMenu(s);
    if (k === '9') return pastTxList(s, (Number(s.pg) || 0) + 1);
    const x = await budgetData();
    const t = x && pastTxs(x.d, s.pm)[(Number(s.pg) || 0) * 6 + Number(k) - 1];
    if (!/^[1-6]$/.test(k || '') || !t) return pastTxList(s, Number(s.pg) || 0, 'That key is not an option. ');
    return catAsk({ ...s, s: 'balptc', pi: (Number(s.pg) || 0) * 6 + Number(k) - 1 }, `${t[3] || 'That charge'}, ${moneyLib.dollars(t[1])}. `, 'Which category should it be in? Say it');
  }
  async function pastTxCat(s, speech, k) {
    if (k === '*') return pastTxList({ ...s, pi: undefined }, Number(s.pg) || 0);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const c = catOf(speech, k);
    if (!c) return catAsk(s, 'I did not catch that category. ', 'Which category should it be in? Say it');
    const x = await budgetData();
    const t = x && pastTxs(x.d, s.pm)[Number(s.pi)];
    if (!t || !t[6]) return pastShow({ ...s, pi: undefined }, s.pm, 0, 'Sorry, I could not find that charge again. ');
    const b = await budgetLib.load(deps.store);
    await budgetLib.setTxCat(deps.store, b, t[6], c, now());
    audit('money-setting', { which: 'charge-category' });
    return pastShow({ ...s, pi: undefined }, s.pm, 0, `Done. ${t[3] || 'That charge'} is now in ${moneyLib.KIND_NAME[c]}. `);
  }
  // ---------- your own categories (December 22) ----------
  const ORG_KEYS = 'To count one category as another, like restaurants as groceries, press 1. To leave a category out of the budget, like rent, or put it back, press 2. To always put one store in a category, press 3. To hear how you organized it, press 4. To undo all of it, press 6. To go back, press star.';
  function orgMenu(s, pre = '') { return menu({ ...s, s: 'balorg', of: undefined, ck: undefined, sn: undefined }, `${pre || 'Your own categories. '}${ORG_KEYS}`); }
  async function orgKey(s, k) {
    if (k === '*') return balBudgetKey({ ...s, s: 'balbg' }, '5');
    if (!stepUpFresh(s, now())) return balMenu(s);
    switch (k) {
      case '1': return catAsk({ ...s, s: 'balog1' }, '', 'Which category should be counted as another? Say it');
      case '2': return catAsk({ ...s, s: 'balosk' }, '', 'Which category should be left out, or put back? Say it');
      case '3': return menu({ ...s, s: 'balost' }, 'Say the store\'s name, like Lowe\'s or Amazon. To cancel, press star.', { input: 'dtmf speech', numDigits: 1, timeout: 6, speechTimeout: 'auto' });
      case '4': case '5': { const b = await budgetLib.load(deps.store); return orgMenu(s, `${budgetLib.ownSay(b)} `); }
      case '6': return menu({ ...s, s: 'balorx' }, 'This puts every category back the way the banks sort them, and removes your store choices, moved charges and past month changes. Your plan stays. To do it, press 1. To cancel, press star.');
      default: return orgMenu(s, 'That key is not an option. ');
    }
  }
  async function orgCatSaid(s, speech, k) {
    if (k === '*') return orgMenu(s);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const c = catOf(speech, k);
    if (!c) return catAsk(s, 'I did not catch that category. ', 'Which category? Say it');
    const b = await budgetLib.load(deps.store);
    const N = (x) => moneyLib.KIND_NAME[x];
    if (s.s === 'balog1') {
      if (b.merge && b.merge[c]) { await budgetLib.setMerge(deps.store, b, c, null, now()); audit('money-setting', { which: 'merge' }); return orgMenu(s, `Done. ${cap1(N(c))} is its own category again. `); }
      return catAsk({ ...s, s: 'balog2', of: c }, `${cap1(N(c))}. `, 'Count it as which category? Say it');
    }
    if (s.s === 'balog2') {
      if (!s.of || c === s.of) return orgMenu(s, 'That is the same category, so nothing changed. ');
      await budgetLib.setMerge(deps.store, b, s.of, c, now());
      audit('money-setting', { which: 'merge' });
      return orgMenu(s, `Done. ${cap1(N(s.of))} now counts as ${N(c)}, in the budget, spending and questions, past months too. To undo it, press 1 and say ${N(s.of)} again. `);
    }
    if (s.s === 'balosk') {
      const on = await budgetLib.toggleSkip(deps.store, b, c, now());
      audit('money-setting', { which: 'skip' });
      return orgMenu(s, on ? `Done. ${cap1(N(c))} is left out of the budget. You still hear it in spending. ` : `Done. ${cap1(N(c))} is back in the budget. `);
    }
    if (s.s === 'balosc') {
      if (!s.sn) return orgMenu(s);
      try { await budgetLib.addRule(deps.store, b, s.sn, c, now()); } catch (e) { return orgMenu(s, e.kind === 'full' ? 'You already have the most store choices. Remove some on your website first. ' : 'Sorry, I could not save it. '); }
      audit('money-setting', { which: 'store-rule' });
      return orgMenu(s, `Done. Every charge at ${s.sn} is now in ${N(c)}, past ones too. `);
    }
    return orgMenu(s);
  }
  async function orgStoreSaid(s, speech, k) {
    if (k === '*') return orgMenu(s);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const said = String(speech || '').replace(/[^A-Za-z0-9' &.-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!said) return menu(s, 'I did not catch the name. Say the store\'s name, or press star to cancel.', { input: 'dtmf speech', numDigits: 1, timeout: 6, speechTimeout: 'auto' });
    // The name as the bank writes it, when it is one of your stores.
    const x = await budgetData();
    const names = x ? [...new Set(x.d.txs.map((t) => t[3]).filter(Boolean))] : [];
    const hit = names.find((n) => moneyLib.squash(n) === moneyLib.squash(said)) || names.find((n) => moneyLib.squash(n).startsWith(moneyLib.squash(said)) && moneyLib.squash(said).length >= 4) || said;
    return catAsk({ ...s, s: 'balosc', sn: hit }, `${hit}. `, 'Which category should it always be in? Say it');
  }
  async function orgResetKey(s, k) {
    if (k !== '1') return orgMenu(s, 'Nothing changed. ');
    if (!stepUpFresh(s, now())) return balMenu(s);
    const b = await budgetLib.load(deps.store);
    await budgetLib.resetOwn(deps.store, b, now());
    audit('money-setting', { which: 'own-reset' });
    return orgMenu(s, 'Done. Your categories are back the way the banks sort them. ');
  }
  // Spending in one category ("how much did I spend at the hardware store").
  async function balCatSaid(s, speech, k) {
    if (k === '*') return menu({ ...s, s: 'balsp' }, SPEND_KEYS);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const c = catOf(speech, k);
    if (!c) return catAsk(s, 'I did not catch that category. ');
    const r = await bankNow();
    if (!r) return menu({ ...s, s: 'balsp' }, `I cannot reach your bank right now. ${SPEND_KEYS}`);
    return balPage(s, 'cat', r, c);
  }
  function amountAsk(s, pre = '') {
    return menu(s, `${pre}Enter ${AMT_SAY[s.ba] || 'the amount'} in whole dollars, then press pound. To turn it off, press 0, then pound. To cancel, press star.`, { numDigits: 8, finishOnKey: '#', timeout: 12 });
  }
  async function balAmountKey(s, k) {
    const back = { ...s, s: 'balbg', ba: undefined };
    if (k === '*' || !AMT_SAY[s.ba]) return menu(back, `Nothing changed. ${BUDGET_KEYS}`);
    if (!stepUpFresh(s, now())) return balMenu(s);
    const d = String(k || '').replace(/[^0-9]/g, '');
    if (!d) return amountAsk(s, 'I did not get a number. ');
    let set;
    try { set = await moneyLib.setOne(deps.store, s.ba, Number(d)); } catch (e) { return amountAsk(s, e.kind === 'bad-amount' ? 'That amount is too big. ' : 'Sorry, I could not save it. '); }
    audit('money-setting', { which: s.ba });
    const v = set[s.ba];
    const said = v ? `${AMT_SAY[s.ba].replace(/^your |^the /, 'The ')} is now ${Math.round(v / 100).toLocaleString('en-US')} dollars.` : `${AMT_SAY[s.ba].replace(/^your |^the /, 'The ')} is now off.`;
    return menu(back, `${said.charAt(0).toUpperCase()}${said.slice(1)} ${BUDGET_KEYS}`);
  }
  // ---------- login helper (src/sites.js, Tier 2) ----------
  // 7, then 4, or "check my website accounts". The confirmation PIN first.
  // It reads the last facts the helper found; a check now starts the
  // helper in the owner's GitHub repository and waits up to 4 minutes.
  const sitesLib = require('./sites');
  const SITE_NAV = 'To check one again now, press its number. To check all of them now, press 9. To go back, press star.';
  const ACTS_NAV = 'For offers and call-back buttons, press 0. ';
  // Offers and call-back buttons the helper saw, on all the accounts.
  async function siteActs(store) {
    const [v, f] = await Promise.all([sitesLib.load(store), sitesLib.facts(store)]);
    const out = [];
    out.banks = [];
    for (const x of v.list.slice(0, 8)) {
      for (const a of ((f[x.id] && f[x.id].st === 'ok' && f[x.id].acts) || [])) {
        // A bank's offers are never clicked (owner, A3): said once instead.
        if (sitesLib.offerAct(a.l) && sitesLib.bankSite(x)) { if (!out.banks.includes(x.name)) out.banks.push(x.name); continue; }
        if (out.length < 8) out.push({ id: x.id, name: x.name, l: a.l, c: a.c });
      }
    }
    return out;
  }
  async function actsMenu(s, pre = '') {
    const acts = await siteActs(deps.store);
    const bankNote = acts.banks.length ? `${acts.banks.join(', ')}: ${sitesLib.BANK_OFFERS_SAY} ` : '';
    if (!acts.length) return sitesShow({ ...s, s: 'sites' }, `${pre}${bankNote || 'No offers or call-back buttons were found on your accounts. '}`);
    pre += bankNote;
    const lines = acts.map((a, i) => `${i + 1}: ${a.name}, ${a.l}${a.c ? `: ${a.c}` : ''}.`).join(' ');
    return menu({ ...s, s: 'sitac' }, `${pre}Offers and call-back buttons. ${lines} To have Dialjet click one, press its number. It only turns on offers and asks for call backs; it never pays, buys or moves money. To go back, press star.`);
  }
  async function actsKey(s, k) {
    if (k === '*') return sitesShow({ ...s, s: 'sites' });
    if (!stepUpFresh(s, now())) return sitesMenu(s);
    const acts = await siteActs(deps.store);
    const a = acts[Number(k) - 1];
    if (!a) return actsMenu(s, 'That key is not an option. ');
    return menu({ ...s, s: 'sitacok', ak: Number(k) }, `${a.name}: ${a.l}${a.c ? `, ${a.c}` : ''}. To have Dialjet click it now, press 1. To go back, press star.`);
  }
  async function actsOkKey(s, k) {
    if (k !== '1') return actsMenu({ ...s, ak: undefined });
    if (!stepUpFresh(s, now())) return sitesMenu(s);
    const acts = await siteActs(deps.store);
    const a = acts[(s.ak || 0) - 1];
    if (!a || !(await sitesLib.chooseClick(deps.store, a.id, a))) return actsMenu({ ...s, ak: undefined }, 'That button is no longer there. ');
    let r;
    try { r = await sitesLib.startCheck({ store: deps.store, ...deps.webchat, base: cfg.baseUrl, ids: [a.id] }); } catch { r = { ok: false }; }
    audit('site-click', {});
    if (!r.ok) return actsMenu({ ...s, ak: undefined }, 'The helper did not start. Please try again in a few minutes. ');
    return goOn({ ...s, s: 'siw', ak: undefined, sj: now(), si: a.id, sw: 0, go: 1 }, `Signing in to ${a.name} to click ${a.l}. It takes about 2 minutes. Please hold, or press star to stop waiting.`);
  }
  async function sitesMenu(s, pre = '') {
    if (!SITES_ON) return errMenu(s, pre + 'The login helper is not set up. ');
    const a = await alertsLib.accountSettings(deps.store).catch(() => ({ off: false }));
    if (cfg.kill || a.off) return errMenu(s, pre + 'Account features are turned off on your website. ');
    const v = await sitesLib.load(deps.store).catch(() => null);
    if (!v || !v.pub || !v.list.length) return errMenu(s, pre + 'No website accounts are added yet. To add them, open your Dialjet website and go to Money, Bills on websites. ');
    if (!v.on) return errMenu(s, pre + 'The login helper is turned off on your website. ');
    if (!stepUpFresh(s, now())) {
      // After the PIN: bills and budget, 4 with a bank linked; Money, 3 without.
      await deps.store.set(SU_KEY(s), BAL_ON ? { back: { ...s, s: 'bal', bgp: 'bills', bp: undefined, bs: undefined }, k: '4' } : { back: { ...s, s: 'g3', bs: undefined }, k: '3' }, 600);
      return stepUpAsk({ c: s.c, st: s.st, auth: 1, r: s.r, n: 0, s: 'su', sa: 0 }, `${pre}Your accounts are private. `);
    }
    audit('connector-use', { id: 'sites.read' });
    return sitesShow({ ...s, s: 'sites' }, pre);
  }
  const squashName = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/and/g, '');
  async function sitesShow(s, pre = '') {
    const [v, f] = await Promise.all([sitesLib.load(deps.store), sitesLib.facts(deps.store)]);
    const list = v.list.slice(0, 8);
    // "Check my PSE&G account": that one first.
    const want = s.sn ? list.findIndex((x) => { const a = squashName(x.name); const b = squashName(s.sn); return a && b && (a.includes(b) || b.includes(a)); }) : -1;
    if (want >= 0) return menu({ ...s, sn: undefined }, `${pre}${sitesLib.siteSay(list[want], f[list[want].id], now())} To check it again now, press ${want + 1}. For all your website accounts, press 5. To go back, press star.`);
    const lines = list.map((x, i) => `${i + 1}: ${sitesLib.siteSay(x, f[x.id], now())}`).join(' ');
    const anyActs = list.some((x) => f[x.id] && f[x.id].st === 'ok' && (f[x.id].acts || []).length);
    return menu({ ...s, sn: undefined }, `${pre}${s.sn ? `I did not find ${s.sn} in your website accounts. ` : ''}Your accounts on websites. ${lines} ${anyActs ? ACTS_NAV : ''}${SITE_NAV}`);
  }
  async function sitesKey(s, k) {
    if (k === '*') return errMenu(s);
    if (!stepUpFresh(s, now())) return sitesMenu(s);
    if (k === '5') return sitesShow(s);
    const v = await sitesLib.load(deps.store);
    const list = v.list.slice(0, 8);
    const one = list[Number(k) - 1];
    if (k !== '9' && !one) return menu(s, `That key is not an option. ${SITE_NAV}`);
    if (!v.on) return errMenu(s, 'The login helper is turned off on your website. ');
    // A password the website refused is never tried again (banks lock the
    // account after a few), until the owner saves it again on the website.
    const f = await sitesLib.facts(deps.store);
    const ids = (one ? [one] : list).filter((x) => !sitesLib.wrongPw(f[x.id])).map((x) => x.id);
    if (!ids.length) return menu(s, `${one ? `The website did not accept the password for ${one.name} last time` : 'The websites did not accept their passwords last time'}, so it is not tried again. It is paused until you update it on your website, under Money, Bills on websites. ${SITE_NAV}`);
    let r;
    try { r = await sitesLib.startCheck({ store: deps.store, ...deps.webchat, base: cfg.baseUrl, ids }); } catch { r = { ok: false }; }
    audit('site-check', {});
    if (!r.ok) return menu(s, `The helper did not start. Please try again in a few minutes. ${SITE_NAV}`);
    return goOn({ ...s, s: 'siw', sj: now(), si: one ? one.id : 'all', sw: 0, go: 1 }, `Checking ${one ? one.name : 'your website accounts'}. It takes about 2 minutes. Please hold, or press star to stop waiting.`);
  }
  // Waiting for the helper: quiet, with "Still checking" now and then.
  async function sitesWait(s) {
    const [v, f] = await Promise.all([sitesLib.load(deps.store), sitesLib.facts(deps.store)]);
    const ids = s.si === 'all' ? v.list.filter((x) => !(sitesLib.wrongPw(f[x.id]) && f[x.id].t < s.sj)).map((x) => x.id) : [s.si];
    const done = ids.every((id) => f[id] && f[id].t >= s.sj);
    if (done) {
      const lines = v.list.filter((x) => ids.includes(x.id)).map((x) => sitesLib.siteSay(x, f[x.id], now())).join(' ');
      const anyActs = ids.some((id) => f[id] && f[id].st === 'ok' && (f[id].acts || []).length);
      return menu({ ...s, s: 'sites', sj: undefined, si: undefined, sw: undefined }, `${lines} ${anyActs ? ACTS_NAV : ''}${SITE_NAV}`);
    }
    const sw = (s.sw || 0) + 1;
    if (sw > 24) return cbOffer(s, 'It is not done yet. ');
    const next = url({ ...s, sw, go: 1 });
    return T.response(...(sw % 3 === 0 ? [speak(s, 'Still checking.')] : []), T.gather(T.pause(9), { action: url({ ...s, s: 'siwk', sw }), numDigits: 1, timeout: 1, actionOnEmptyResult: false }), T.redirect(next));
  }
  async function sitesWaitKey(s, k) {
    if (k === '*') return cbOffer(s, '');
    return sitesWait({ ...s, s: 'siw' });
  }
  // Call back offer (owner, R1): offered, never just done; only when the
  // owner's number is saved for alert calls; one per job.
  async function cbOffer(s, pre) {
    const off = { ...s, s: 'sites', sj: undefined, si: undefined, sw: undefined };
    const to = await require('./callback').ownNumber(deps.store).catch(() => '');
    if (!to) return sitesShow(off, `${pre}The answer will be here when you call back. `);
    return menu({ ...s, s: 'cbo' }, `${pre}To have Dialjet call you back when the answer is ready, press 1. Dialjet never calls back between 11 at night and 7 in the morning, or on Shabbos. To go back without a call back, press star.`, { input: 'dtmf', numDigits: 1, timeout: 8 });
  }
  async function cbKey(s, k) {
    const off = { ...s, s: 'sites', sj: undefined, si: undefined, sw: undefined };
    if (k !== '1') return sitesShow(off, 'You can call back later for the answer. ');
    const v = await sitesLib.load(deps.store);
    const f = await sitesLib.facts(deps.store);
    const ids = s.si === 'all' ? v.list.filter((x) => !(sitesLib.wrongPw(f[x.id]) && f[x.id].t < s.sj)).map((x) => x.id) : [s.si];
    const one = s.si !== 'all' ? v.list.find((x) => x.id === s.si) : null;
    const r = await require('./callback').ask(deps.store, { id: `site:${s.sj}:${s.si}`, kind: 'site', ids, since: s.sj, what: one ? `the check of ${one.name}` : 'the check of your website accounts' }, now()).catch(() => ({ ok: false }));
    audit('call-back', { ok: !!r.ok });
    return sitesShow(off, r.ok ? 'OK. Dialjet will call your phone once when the answer is ready. ' : 'I could not set up the call back. You can call back later for the answer. ');
  }
  const flightsPhone = require('./flights').createFlightsPhone(deps.flights || null, { now });
  const fctx = {
    ...ctx, goOn, ask: deps.ask || null, back: (s) => backOne(s, goMenu), agents: AGENTS ? () => getAgents() : null,
    emailTo: () => (canEmailIt() ? FWD_TO : []),
    sendEmail: (to, subject, text) => deps.gmail.send(to, subject, text),
    // No one to email yet: add a person's email right here, then come back.
    addEmail: deps.store && deps.gmail && deps.gmail.send ? (s, why = '', me = false) => addHere(s, me ? 'me' : '2', why, 'back') : null,
  };

  // ---------- minyan finder (src/minyan.js) ----------
  const minyanPhone = require('./minyan').createMinyanPhone({ store: deps.store || null, directions: deps.directions || null, searchArea: deps.searchArea || null, findShulSite: deps.findShulSite || null, noShulList: !!deps.noShulList, scanPages: deps.scanPages || null, osmShuls: deps.osmShuls || null, now });
  const mctx = { ...fctx, back: (s) => backOne(s) };
  // Maps hands off to the minyan finder (shuls near a place) and back.
  ctx.goOn = goOn;
  // Back from a maps screen is the Getting around menu; its places list
  // opens trips and outings (MENUS.md).
  ctx.around = (s) => goMenu({ ...s, d: undefined });
  ctx.findBack = (s) => phoneSay({ c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0, s: 'pfsay', pk: 'f' });
  // A store's customer service, from Shopping (to cancel an order there).
  ctx.findNumber = deps.directions && deps.directions.lookup ? (s, name) => phoneHeard({ c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0, s: 'pf0' }, name, '') : null;
  ctx.trips = (s) => tripsMenu({ ...s, d: undefined });
  ctx.minyanAt = (s, p) => minyanPhone.atPlace({ ...s, d: undefined, ctr: undefined }, mctx, p);
  ctx.emailTo = fctx.emailTo;
  ctx.addEmail = fctx.addEmail;
  ctx.sendEmail = fctx.sendEmail;
  mctx.directionsTo = deps.directions && deps.directions.directionsTo ? (s, id, name) => deps.directions.directionsTo(s, ctx, id, name) : null;

  async function mainKey(s, k) {
    if (offKey(k)) return menu(s, OFF_SAY + MAIN_KEYS);
    switch (k) {
      // Email answers in a fresh request: the Gmail script can take several seconds to wake up.
      case '1': return goOn({ ...s, s: 'emenu', go: 1 }, 'One moment.');
      case '2': return goMenu(s);
      case '3': return shopMenu(s);
      case '4': return askMenu(s);
      case '5': return todayMenu(s);
      case '6': return minyanPhone.start(s, mctx);
      // Packages read several emails: they load in a fresh request too.
      case '7': return errMenu(s);
      case '*': return render(s);
      default: return menu(s, 'That key is not an option. ' + MAIN_KEYS);
    }
  }

  function payInfo() {
    const bank = cfg.bankName ? `Your bank is set to ${cfg.bankName}. ` : '';
    return `${bank}Money transfers and Zelle are turned off. Dialjet will never ask for a banking password, PIN or code. To pay someone, use your bank's own official phone line.`;
  }

  // ---------- email ----------
  // Email home: the new-mail count first, then four short choices.
  const canReply = () => !!(deps.gmail && deps.gmail.reply);
  const canForward = () => !!(deps.gmail && deps.gmail.forward);
  // People in the address book (website, Settings) who have an email address.
  const BASE_FWD = (cfg.favoriteSenders || []).map((f) => ({ name: f.name, email: (String(f.q || '').match(/[^\s,<>"]+@[a-z0-9.-]+\.[a-z]{2,}/i) || [])[0] })).filter((f) => f.email).slice(0, 8);
  let FWD_TO = BASE_FWD;

  // ---------- forward an email (and its attachments) by phone ----------
  // Only to people saved on the website, and only after the caller presses 1.
  function forwardMenu(s, pre = '') {
    if (!FWD_TO.length && deps.store) return addHere(s, '2', pre + 'No one with an email address is in your address book yet. ', 'fwd');
    if (!FWD_TO.length) return menu({ ...s, s: 'msg' }, pre + 'No one with an email address is in your address book yet. Add them on your website, under Settings. ' + msgPrompt());
    return menu({ ...s, s: 'fwd' }, pre + 'Who should get this email? ' + FWD_TO.map((f, i) => `For ${f.name}, press ${i + 1}.`).join(' ') + ' To go back, press star.');
  }
  async function forwardToKey(s, k) {
    if (k === '*') return messageHeader({ ...s, s: 'msg' });
    const to = FWD_TO[Number(k) - 1];
    if (!to) return forwardMenu(s, 'That key is not an option. ');
    const m = await deps.gmail.get(s.ids[s.i]);
    const att = m.attachments.length ? `, with ${m.attachments.length} attachment${m.attachments.length === 1 ? '' : 's'}` : '';
    return menu({ ...s, s: 'fwdok', fw: Number(k) - 1 }, `Forward the email from ${niceFrom(m.from)}${att}, to ${to.name}, at ${spellEmail(to.email)}? To send it, press 1. To cancel, press star.`);
  }
  async function forwardOkKey(s, k) {
    const to = FWD_TO[s.fw];
    if (k !== '1' || !to) return messageHeader({ ...s, s: 'msg', fw: undefined }, 'Not sent. ');
    try {
      await deps.gmail.forward(s.ids[s.i], to.email);
      log('email-forward', { step: 'sent' }); act(s, 'sent');
      return messageHeader({ ...s, s: 'msg', fw: undefined }, `Sent to ${to.name}. `);
    } catch (e) {
      log('email-forward', { step: 'failed', kind: e.kind || 'internal' });
      return messageHeader({ ...s, s: 'msg', fw: undefined }, e.kind === 'old-script' ? 'Forwarding needs the new email script. Update it on your website, on the Connections page. ' : 'Sorry, it did not go through. ');
    }
  }

  // ---------- more services (main menu 8) ----------
  // Uber's own call-to-ride line (uber.com/ride/call-to-ride): it knows the
  // rider by the phone number they call from, so Dialjet passes the
  // caller's own number through. It needs a phone that gets texts.
  const UBER = { name: 'Uber', number: '8338738237', uber: true };
  const WEB_CARS = (Array.isArray(cfg.cars) ? cfg.cars : []).filter((c) => c && c.name && /^\d{10}$/.test(String(c.number))).slice(0, 7);
  // Your own car services: the ones on the website plus the ones added by
  // phone (for services that are not on Google Maps), then Uber. Keys 1 to 7.
  async function getCars() {
    let mine = [];
    if (deps.store) { try { mine = (await deps.store.get('mycars')) || []; } catch { mine = []; } }
    const all = [...WEB_CARS];
    for (const c of Array.isArray(mine) ? mine : []) if (c && c.name && /^\d{10}$/.test(String(c.number)) && !all.some((x) => x.number === c.number)) all.push(c);
    return [...all.slice(0, 6), UBER];
  }
  const PLACES = (Array.isArray(cfg.places) ? cfg.places : []).filter((p) => p && p.name && p.address).slice(0, 7);
  const SVC_PROMPT = 'To call a car, press 1. To write a letter, press 2. For your address book, press 3. To go back, press star.';
  function servicesMenu(s, pre = '') { return menu({ ...s, s: 'svc' }, pre + SVC_PROMPT); }
  async function servicesKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main' });
    if (k === '1') return carMenu(s);
    if (k === '2') return mailMenu(s);
    if (k === '3') return bookMenu(s);
    return servicesMenu(s, 'That key is not an option. ');
  }
  // Local taxis and car services (Google Maps) around home: the ZIP from
  // the website's Settings, or one typed on the phone and remembered.
  const CAN_TAXI = !!(deps.directions && deps.directions.taxis);
  async function taxiArea() {
    if (Number.isFinite(cfg.homeLat) && Number.isFinite(cfg.homeLng)) return { lat: cfg.homeLat, lng: cfg.homeLng, name: cfg.homeName || 'home', place: cfg.homeName || '' };
    if (!deps.store) return null;
    try {
      const z = await deps.store.get('taxi-zip');
      const p = z && lookupZip(String(z));
      return p ? { lat: p.lat, lng: p.lon, name: p.city, place: `${p.city} ${p.state}` } : null;
    } catch { return null; }
  }
  // Call a car or taxi: the same keys every time.
  // 1 taxis and car services near you (Jewish car services first, on their
  // own, no separate key), 2 the caller's saved car services, 3 Uber, 4 add one.
  const CAR_PROMPT = 'For taxis and car services near you, press 1. For your saved car services, press 2. For Uber, press 3. To add a car service, press 4. To go back, press star.';
  async function carMenu(s, pre = '') {
    if (!cfg.connect) return goMenu(s, 'Connecting calls is turned off on your website, in Settings. ');
    const keys = CAR_PROMPT;
    return menu({ ...s, s: 'car', tx: undefined, tp: undefined, tj: undefined, bh: undefined, ct: undefined, wb: undefined }, pre + 'Call a car or taxi. ' + keys);
  }
  // The caller's own car services (website and added by phone).
  async function myCarsMenu(s, pre = '') {
    const mine = (await getCars()).filter((c) => !c.uber);
    if (!mine.length) return carMenu(s, 'You have no saved car services yet. ');
    return menu({ ...s, s: 'mycar' }, `${pre}Your saved car services. ${mine.map((c, i) => `For ${c.name}, press ${i + 1}.`).join(' ')} To add one, press 8. To go back, press star.`);
  }
  async function myCarKey(s, k, from) {
    if (k === '*') return carMenu(s);
    if (k === '8') return carAddAsk(s);
    const c = (await getCars()).filter((x) => !x.uber)[Number(k) - 1];
    if (!c) return myCarsMenu(s, 'That key is not an option. ');
    return carKey(s, k, from, c);
  }
  // Add a car service by phone: say its name, type its number.
  function carAddAsk(s, pre = '') {
    // No numbers by phone (owner, Part 9): said at once, not after the name.
    return carMenu({ ...s, cn: undefined }, pre + "Dialjet calls by name only, so a car service's number is added on your website, on the Getting around page. Then just say its name here. ");
  }
  async function carAddName(s, speech, k) {
    if (k === '*') return carMenu(s);
    const name = String(speech || '').replace(/[^\p{L}\p{N} .'&-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) return carAddAsk(s, 'I did not catch the name. ');
    if (decency.badName(name)) return carMenu(s, 'I am sorry, I cannot add that. ');
    // No typed phone numbers (owner, Part 9): added on the website.
    return carMenu({ ...s, cn: undefined }, `Dialjet calls by name only, so a car service's number is added on your website, on the Getting around page. Then just say ${name} here. `);
  }
  async function carAddNum(s, k) {
    if (k === '*') return carMenu({ ...s, cn: undefined });
    // Old calls on this screen: typed numbers are no longer saved (Part 9).
    if (k !== '__never__') return carMenu({ ...s, cn: undefined }, 'Dialjet calls by name only, so a car service is added on your website. ');
    const n = String(k || '').replace(/\D/g, '');
    if (!deps.store) return carMenu(s, 'Saving is not set up on this line. ');
    let mine = [];
    try { mine = (await deps.store.get('mycars')) || []; } catch { mine = []; }
    mine = (Array.isArray(mine) ? mine : []).filter((c) => c.number !== n);
    mine.push({ name: s.cn, number: n });
    await deps.store.set('mycars', mine.slice(-6));
    log('car', { step: 'added' });
    return carMenu({ ...s, cn: undefined }, `Saved ${s.cn}. It is now on your list. `);
  }
  // Kept for a week so the list does not change from call to call.
  // Google Maps first; then car services found on the web that are not on
  // Google Maps (many small local ones), when the SerpApi key is there.
  async function localTaxis(area) {
    const key = `taxis8:${area.lat.toFixed(3)},${area.lng.toFixed(3)}`;
    const picked = deps.store ? await deps.store.get(TAXI_PICKS(area)).catch(() => null) : null;
    const usedHere = (l) => { const n = (picked && picked.n) || {}; return [...l].sort((a, b) => (n[b.number] || 0) - (n[a.number] || 0)); };
    if (deps.store) { try { const c = await deps.store.get(key); if (Array.isArray(c) && c.length) return usedHere(c); } catch { /* look it up */ } }
    const left = Math.max(2500, 8300 - (Date.now() - started));
    const [maps, web] = await Promise.all([
      deps.directions.taxis(area.lat, area.lng),
      deps.webTaxis ? deps.webTaxis(area.place || area.name, { timeoutMs: left }).catch(() => []) : [],
    ]);
    const list = [...maps];
    // In a Jewish neighborhood (the Google list has Jewish finds), car
    // services the web finds for "Jewish car service" there come first too.
    const jewishHere = maps.some((t) => t.heim);
    for (const w of web || []) {
      if (!w || !/^\d{10}$/.test(String(w.number)) || decency.badNumber(w.number) || decency.badName(w.name) || !require('./maps').isRide({ name: w.name, kind: 'taxi' })) continue;
      if (list.some((t) => t.number === w.number)) continue;
      list.push({ name: w.name, number: w.number, rating: 0, ratings: 0, website: w.website || '', web: 1, ...(w.jw && (jewishHere || /\b(jewish|heimish|haimish|frum|yiddish)\b/i.test(w.name)) ? { heim: 1 } : {}) });
    }
    list.sort((a, b) => (b.heim ? 1 : 0) - (a.heim ? 1 : 0));
    if (deps.store && list.length) deps.store.set(key, list, 7 * 24 * 3600).catch(() => {});
    return usedHere(list).slice(0, 30);
  }
  // The car services callers here pick most often move up the list.
  const TAXI_PICKS = (area) => `taxipick:${area.lat.toFixed(1)},${area.lng.toFixed(1)}`;
  async function taxiPicked(t) {
    if (!deps.store || !t || !/^\d{10}$/.test(String(t.number))) return;
    const area = await taxiArea().catch(() => null);
    if (!area) return;
    const cur = (await deps.store.get(TAXI_PICKS(area)).catch(() => null)) || { n: {} };
    const n = cur.n || {};
    n[t.number] = (n[t.number] || 0) + 1;
    const top = Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 25);
    await deps.store.set(TAXI_PICKS(area), { n: Object.fromEntries(top) }, 400 * 24 * 3600).catch(() => {});
  }
  const ZIP5 = { numDigits: 5, timeout: 10 };
  function taxiZipAsk(s, pre = '') {
    return menu({ ...s, s: 'tzip' }, pre + 'Type the 5 digit ZIP code where you want to be picked up. I will remember it. To go back, press star.', ZIP5);
  }
  async function taxiZipKey(s, k) {
    if (k === '*') return carMenu(s);
    if (!/^\d{5}$/.test(k) || !lookupZip(k)) return taxiZipAsk(s, 'I could not find that ZIP code. ');
    if (deps.store) { try { await deps.store.set('taxi-zip', k); } catch { /* still try */ } }
    const p = lookupZip(k);
    return goOn({ ...s, s: 'taxiload', go: 1, tp: 0 }, `One moment, I am finding taxis and car services near ${p.city}.`);
  }
  async function taxiMenu(s, pre = '', area) {
    area = area || await taxiArea();
    if (!area) return taxiZipAsk(s);
    let list = [];
    try { list = await localTaxis(area); } catch (e) { log('taxis', { kind: e.kind || 'internal' }); }
    if (!list.length) return taxiZipAsk(s, `I could not find well rated taxis near ${area.name} right now. To try another ZIP code, type it now. `);
    const jw = list.filter((t) => t.heim).length;
    log('taxis', { found: list.length, jewish: jw });
    const page = Math.max(0, s.tp || 0) * 6 < list.length ? Math.max(0, s.tp || 0) : 0;
    const show = list.slice(page * 6, page * 6 + 6);
    const lines = show.map((t, i) => `${i + 1}. ${t.name}${t.rating ? `, rated ${t.rating.toFixed(1)} by ${t.ratings} people` : ''}.`).join(' ');
    const more = list.length > (page + 1) * 6 ? ' For more, press 9.' : page ? ' To start the list again, press 9.' : '';
    // Jewish car services come first, without saying so (tester list 7).
    const head = `Taxis and car services near ${area.name}. `;
    return menu({ ...s, s: 'taxi', tp: page, tx: show.map((t) => (t.website ? { name: t.name, number: t.number, website: t.website } : { name: t.name, number: t.number })) }, `${pre}${page ? '' : head}Press a number anytime to call one. ${lines}${more} For a different ZIP code, press 8. To go back, press star.`);
  }
  async function taxiKey(s, k, from) {
    if (k === '*') return carMenu({ ...s, tp: undefined, tj: undefined });
    if (k === '8') return taxiZipAsk({ ...s, tx: undefined, tp: undefined });
    if (k === '7' || k === '9') return taxiMenu({ ...s, tp: (s.tx || []).length === 6 ? (s.tp || 0) + 1 : 0 });
    const t = (s.tx || [])[Number(k) - 1];
    if (!t) return taxiMenu(s, 'That key is not an option. ');
    await taxiPicked(t).catch(() => {});
    return carKey({ ...s, tx: undefined }, k, from, t);
  }
  async function carKey(s, k, from, picked) {
    if (!picked) {
      if (k === '*') return goMenu(s);
      if (k === '1') {
        if (!CAN_TAXI) return carMenu(s, 'Finding car services needs Google Maps, on your website, on the Connections page. ');
        return goOn({ ...s, s: 'taxiload', go: 1, tj: undefined, tp: 0 }, 'One moment, I am finding taxis and car services near you.');
      }
      if (k === '2') return myCarsMenu(s);
      if (k === '3') return carKey(s, k, from, UBER);
      if (k === '4') return carAddAsk(s);
      return carMenu(s, 'That key is not an option. ');
    }
    const CARS = await getCars();
    const chosen = picked || CARS[Number(k) - 1];
    if (chosen && chosen.website && canBook() && !s.bh) {
      return menu({ ...s, s: 'carhow', ct: chosen, cr: undefined }, `${chosen.name}. To call them, press 1. To book on their website, press 2. To go back, press star.`);
    }
    if (picked) {
      if (!PLACES.length) return carCall(s, picked, null, from);
      return menu({ ...s, s: 'carat', cr: undefined, ct: picked }, `Where should ${picked.name} pick you up? ` + PLACES.map((p, i) => `For ${p.name}, press ${i + 1}.`).join(' ') + ' For somewhere else, press 9. To go back, press star.');
    }
    const c = CARS[Number(k) - 1];
    if (!c) return carMenu(s, 'That key is not an option. ');
    if (!PLACES.length) return carCall(s, c, null, from);
    return menu({ ...s, s: 'carat', cr: Number(k) - 1 }, `Where should ${c.name} pick you up? ` + PLACES.map((p, i) => `For ${p.name}, press ${i + 1}.`).join(' ') + ' For somewhere else, press 9. To go back, press star.');
  }
  async function carAtKey(s, k, from) {
    if (k === '*') return carMenu(s);
    const CARS = await getCars();
    const c = s.ct || CARS[s.cr];
    if (!c) return carMenu(s);
    const p = k === '9' ? null : PLACES[Number(k) - 1];
    if (k !== '9' && !p) return s.ct ? carKey(s, '1', from, s.ct) : carKey(s, String(s.cr + 1), from);
    return carCall({ ...s, ct: undefined }, c, p, from);
  }
  // ---------- book a ride on a car service's own website ----------
  // The hidden browser (the same one as website chat) opens the booking
  // page, fills in the caller's name and phone number, and asks the caller
  // for the rest (pickup, drop off, day, time). It always picks paying the
  // driver. It never types a card number or logs in: if the website asks
  // for one, it stops and offers the phone call or an agent. Nothing is
  // booked until the caller hears the details and presses 1.
  const canBook = () => !!(deps.webchat && deps.store && cfg.baseUrl);
  async function carHowKey(s, k, from) {
    const c = s.ct;
    if (k === '*' || !c) return carMenu({ ...s, ct: undefined });
    if (k === '1') return carKey({ ...s, s: 'car', bh: 1 }, '1', from, c);
    if (k === '3' && AGENTS) return agentMenu({ ...s, ct: undefined });
    if (k !== '2') return menu(s, `To call ${c.name}, press 1. To book on their website, press 2. To go back, press star.`);
    let me = {};
    try { me = ((await deps.store.get('list')) || {}).address || {}; } catch { me = {}; }
    const pre = {
      name: `${me.first || ''} ${me.last || ''}`.trim().slice(0, 60),
      phone: String(from || '').replace(/\D/g, '').slice(-10),
      home: me.line1 ? `${me.line1}${me.line2 ? ' ' + me.line2 : ''}, ${me.city || ''}, ${me.state || ''} ${me.zip || ''}`.replace(/\s+/g, ' ').trim() : '',
    };
    const chat = { ...WC.newChat(c.website, c.name, now()), mode: 'book', pre };
    await deps.store.set('chat:' + chat.id, chat, WC.TTL);
    await deps.store.set('chatping:' + chat.id, now(), WC.TTL);
    const r = await WC.startRunner({ ...deps.webchat, chat, base: cfg.baseUrl });
    log('webbook', { step: 'start', ok: r.ok, status: r.status });
    if (!r.ok) return carMenu({ ...s, ct: undefined }, 'Booking on websites could not start right now. You can call them instead. ');
    return chatPause({ ...s, s: 'wcw', wb: 1, wi: chat.id, wo: 0, wt: now(), wq: 0, wf: 0, ct: c }, `Opening the ${c.name} website. Please hold, this takes about a minute.`);
  }
  // The filled-in booking, read back: book it only with 1.
  async function bookOkKey(s, k) {
    if (k === '1') {
      const fv = (await deps.store.get('chatform:' + s.wi).catch(() => null)) || {};
      await deps.store.set('chatform:' + s.wi, { ...fv, _go: (fv._go || 0) + 1 }, WC.TTL);
      log('webbook', { step: 'confirm' });
      return chatPause({ ...s, s: 'wcw', wq: 0 }, 'Booking it now. Please hold.');
    }
    if (k === '5') return chatWait({ ...s, s: 'wcw', wo: s.wl || 0 });
    if (k === '9' || k === '*') return chatEnd(s, 'Canceled. Nothing was booked. ');
    return menu(s, 'To book it, press 1. To hear it again, press 5. To cancel, press 9.');
  }

  // ---------- agents: a person who helps by phone (key 7, then 3) ----------
  // Like Shopasgo or ProClick, or a bank's own line. Dialjet only connects
  // the call. The caller types card numbers or codes to the agent, on the
  // agent's own line: Dialjet does not record the call or keep anything.
  const WEB_AGENTS = (Array.isArray(cfg.agents) ? cfg.agents : []).filter((c) => c && c.name && /^\d{10}$/.test(String(c.number))).slice(0, 6);
  async function getAgents() {
    let mine = [];
    if (deps.store) { try { mine = (await deps.store.get('myagents')) || []; } catch { mine = []; } }
    const all = [...WEB_AGENTS];
    for (const c of Array.isArray(mine) ? mine : []) if (c && c.name && /^\d{10}$/.test(String(c.number)) && !all.some((x) => x.number === c.number)) all.push(c);
    return all.slice(0, 7);
  }
  async function agentMenu(s, pre = '') {
    if (!AGENTS) return errMenu(s, pre + NO_AGENTS);
    if (!cfg.connect) return errMenu(s, 'Connecting calls is turned off on your website, in Settings. ');
    const list = await getAgents();
    const say = list.length ? 'Get help from an agent. ' + list.map((c, i) => `For ${c.name}, press ${i + 1}.`).join(' ') : 'Get help from an agent. No agents are saved yet.';
    return menu({ ...s, s: 'agt' }, pre + say + ' To add an agent, press 8. To go back, press star.');
  }
  async function agentKey(s, k) {
    if (k === '*') return errMenu(s);
    if (!AGENTS) return errMenu(s, NO_AGENTS);
    if (k === '8') return agentMenu({ ...s, cn: undefined }, "Dialjet calls by name only, so an agent service's number is added on your website. Then just say its name here. ");
    const a = (await getAgents())[Number(k) - 1];
    if (!a) return agentMenu(s, 'That key is not an option. ');
    log('agent', { step: 'connect' });
    return connect({ ...s, s: 'agt' }, a.number, a.name, 'Type your card number or codes only to them, on their line. Dialjet does not record this call or keep anything you type. ') || agentMenu(s, 'I cannot call that number from here. ');
  }
  async function agentAddName(s, speech, k) {
    if (k === '*') return agentMenu(s);
    const name = String(speech || '').replace(/[^\p{L}\p{N} .'&-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (!name) return menu({ ...s, s: 'agtadd' }, 'I did not catch the name. Say the name of the agent service.', { input: 'dtmf speech', timeout: 6, speechTimeout: 'auto' });
    if (decency.badName(name)) return agentMenu(s, 'I am sorry, I cannot add that. ');
    return agentMenu({ ...s, cn: undefined }, `Dialjet calls by name only, so an agent service's number is added on your website. Then just say ${name} here. `);
  }
  async function agentAddNum(s, k) {
    if (k === '*') return agentMenu({ ...s, cn: undefined });
    if (k !== '__never__') return agentMenu({ ...s, cn: undefined }, 'Dialjet calls by name only, so an agent service is added on your website. ');
    const n = String(k || '').replace(/\D/g, '');
    if (!deps.store) return agentMenu(s, 'Saving is not set up on this line. ');
    let mine = [];
    try { mine = (await deps.store.get('myagents')) || []; } catch { mine = []; }
    mine = (Array.isArray(mine) ? mine : []).filter((c) => c.number !== n);
    mine.push({ name: s.cn, number: n });
    await deps.store.set('myagents', mine.slice(-6));
    log('agent', { step: 'added' });
    return agentMenu({ ...s, cn: undefined }, `Saved ${s.cn}. `);
  }

  function carCall(s, c, place, from) {
    log('car', { uber: !!c.uber, place: !!place });
    const tell = place ? `When ${c.name} answers, tell them: pick me up at ${place.address}. ` : '';
    const note = c.uber ? 'Uber knows you by the phone you are calling from, and it texts you the ride details. ' : '';
    const back = { ...s, s: 'svc', cr: undefined };
    const d = c.number;
    if (c.uber && /^\+1\d{10}$/.test(from)) {
      // Uber knows the caller by his own number, so it is the caller ID.
      return connect(back, d, 'Uber', note + tell, { callerId: from }) || goMenu(s, 'I cannot call that number from here. ');
    }
    return connect(back, d, c.name, note + tell) || goMenu(s, 'I cannot call that number from here. ');
  }

  // ---------- mail a PDF from an email as a real letter (PostGrid, USPS First-Class) ----------
  // Paid (about 1 to 2 dollars a letter), so: off until the owner connects
  // their own PostGrid key, only to addresses saved on the website, a
  // monthly limit, and the caller hears the cost and presses 1 every time.
  const BASE_MAIL = (Array.isArray(cfg.mailTo) ? cfg.mailTo : []).filter((a) => a && a.name && a.line1).slice(0, 6);
  let MAIL_TO = BASE_MAIL;
  const MAIL_LIMIT = cfg.mailLimit || 5;
  const isPdf = (n) => /\.pdf$/i.test(String(n || ''));
  const lettersKey = () => 'letters:' + new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' }).format(new Date(now()));
  async function lettersUsed() { if (!deps.store) return 0; try { return Number(await deps.store.get(lettersKey())) || 0; } catch { return 0; } }
  async function returnAddress() {
    if (!deps.store) return null;
    try {
      const a = ((await deps.store.get('list')) || {}).address;
      if (!a || !a.line1) return null;
      return require('./postmail').cleanMailAddress({ name: `${a.first || ''} ${a.last || ''}`, line1: a.line1, line2: a.line2, city: a.city, state: a.state, zip: a.zip });
    } catch { return null; }
  }
  // ---------- write and send a letter (key 5, then 2) ----------
  // Say it in your own words; the AI writes it up and reads it back; then
  // mail it (PostGrid), email it (your Gmail script) or fax it (Telnyx).
  // Only to people saved on the website, and only after pressing 1.
  const BASE_FAX = (Array.isArray(cfg.faxTo) ? cfg.faxTo : []).filter((f) => f && f.name && /^\d{10}$/.test(String(f.number))).slice(0, 6);
  let FAX_TO = BASE_FAX;
  const FAX_LIMIT = cfg.faxLimit || 10;
  const faxKey = () => 'faxes:' + lettersKey().slice(8);
  async function faxesUsed() { if (!deps.store) return 0; try { return Number(await deps.store.get(faxKey())) || 0; } catch { return 0; } }
  const canMailIt = () => !!(deps.postMail && MAIL_TO.length);
  const canEmailIt = () => !!(deps.gmail && deps.gmail.send && FWD_TO.length);
  const canFaxIt = () => !!(deps.fax && FAX_TO.length);
  // Letters live in the Email menu (1, then 6): back there when done.
  const lettersHome = (s, pre = '') => (deps.gmail ? emailHome({ ...s, ew: undefined }, pre) : menu(mainOf(s), pre + 'Main menu. ' + MAIN_KEYS));
  async function mailMenu(s, pre = '') {
    if (!deps.store) return lettersHome(s, 'Letters are not set up yet. ');
    if (!canMailIt() && !canFaxIt() && (deps.postMail || deps.fax)) return addHere(s, '', 'Sending a letter needs someone to send to. ', 'mail');
    if (!canMailIt() && !canFaxIt()) return lettersHome(s, `Sending letters by mail or fax needs a mailing address or a fax number. Add them on your website, under Email and packages, Letters and fax, or by phone in your address book: ${menumap.pressFrom('book')}. `);
    const pdfOk = canMailIt() && deps.gmail && deps.gmail.attachment;
    return menu({ ...s, s: 'mlm', ew: undefined, lm: undefined, mq: undefined, mp: undefined, mt: undefined }, pre + `Letters by mail or fax. To say a new letter, press 1.${pdfOk ? ' To mail a P D F from your email, press 2.' : ''} To go back, press star.`);
  }
  async function mailMenuKey(s, k) {
    if (k === '*') return lettersHome(s);
    if (k === '1') { await putDraft(s, {}); return letterSay(s); }
    if (k === '2' && canMailIt() && deps.gmail && deps.gmail.attachment) return mailPickMenu(s);
    return mailMenu(s, 'That key is not an option. ');
  }
  const LETTER_KEY = (s) => 'letter:' + s.c;
  const SAY = { input: 'dtmf speech', timeout: 8, speechTimeout: 3 };
  async function getDraft(s) { try { return (await deps.store.get(LETTER_KEY(s))) || {}; } catch { return {}; } }
  const putDraft = (s, d) => deps.store.set(LETTER_KEY(s), d, 3600);
  function letterSay(s, pre = '') {
    return menu({ ...s, s: 'mlsay' }, pre + (s.ew ? 'Say your message now, in your own words. When you stop talking, I will write it up neatly.' : 'Say your letter now, in your own words. When you stop talking, I will write it up neatly.'), SAY);
  }
  async function letterHeard(s, speech, k) {
    if (k === '*') return s.ew ? emailHome({ ...s, ew: undefined }) : mailMenu(s);
    if (!speech) return letterSay(s, 'I did not catch that. ');
    const d = await getDraft(s);
    await putDraft(s, { ...d, said: ((d.said || '') + ' ' + speech).trim().slice(0, 6000) });
    log('letter', { step: 'heard' });
    if (s.ew) return letterMoreKey({ ...s, s: 'mlmore' }, '2');
    return menu({ ...s, s: 'mlmore' }, `Saved. To add more, press 1. To hear your ${s.ew ? 'email' : 'letter'}, press 2. To start over, press 3. To cancel, press star.`);
  }
  async function letterMoreKey(s, k) {
    if (k === '*') { await putDraft(s, {}); return s.ew ? emailHome({ ...s, ew: undefined }, 'Cancelled. ') : mailMenu(s, 'Cancelled. '); }
    if (k === '1') return letterSay(s, 'Go ahead. ');
    if (k === '3') { const d0 = await getDraft(s); await putDraft(s, { att: d0.att, to: d0.to, toName: d0.toName }); return letterSay(s, 'Starting over. '); }
    if (k !== '2') return menu(s, 'That key is not an option. To add more, press 1. To hear your letter, press 2. To start over, press 3.');
    const d = await getDraft(s);
    if (!d.said) return letterSay(s, `There is nothing in your ${s.ew ? 'email' : 'letter'} yet. `);
    const w = deps.writeLetter ? await deps.writeLetter(d.said, { email: !!s.ew, toName: d.toName }) : { text: require('./letter').tidy(d.said), ai: false };
    await putDraft(s, { ...d, text: w.text });
    log('letter', { step: 'written', ai: w.ai });
    if (late()) return goOn({ ...s, s: 'mlread', go: 1 }, 'Your letter is ready.');
    return letterRead({ ...s, s: 'mlread' });
  }
  // A letter goes by mail or fax; an email (Email, then 2) by email.
  function sendChoices(s) {
    if (s && s.ew) return s.toName ? `To send it to ${s.toName}, press 1. To add more, press 3.` : 'To choose who gets it, press 1.';
    return [canMailIt() ? 'To mail it by U S P S, press 1.' : '', canFaxIt() ? 'To fax it, press 2.' : ''].filter(Boolean).join(' ');
  }
  async function letterRead(s, pre = '') {
    const d = await getDraft(s);
    if (!d.text) return s.ew ? writeEmail(s) : mailMenu(s, 'Your letter is gone. Please say it again. ');
    const att = s.ew ? attList(d) : [];
    const attSay = att.length ? ` It has ${att.length === 1 ? '1 attachment' : `${att.length} attachments`}: ${att.map((a) => a.name).join(', ')}.` : '';
    const attKeys = s.ew && canAttach() ? `${att.length < ATT_MAX ? ' To add an attachment, press 6.' : ''}${att.length ? ' To take the attachments off, press 7.' : ''}` : '';
    return menu({ ...s, s: 'mlread', lm: undefined, mt: undefined }, `${pre}Here is your ${s.ew ? `email${d.toName ? ` to ${d.toName}` : ''}` : 'letter'}. ${d.text}${attSay} ${sendChoices({ ...s, toName: s.ew && d.to ? d.toName : '' })}${attKeys} To hear it again, press 4. To change it, press 5. To cancel, press star.`, { timeout: 8 });
  }
  // ---------- attachments on an email written by phone ----------
  // A file from an email you got (copied inside your own Google account
  // by your email script), or a document you say, attached as a P D F.
  // Nothing is sent until you press 1.
  const ATT_MAX = 3;
  const canAttach = () => !!(deps.gmail && deps.gmail.send2 && deps.gmail.list && deps.gmail.get);
  const attList = (d) => (Array.isArray(d && d.att) ? d.att : []).slice(0, ATT_MAX);
  const ATT_KEYS = 'For a file from an email you got, press 1. To say a document now, and I will attach it as a P D F, press 2. To go back to your email, press star.';
  function attMenu(s, pre = '') { return menu({ ...s, s: 'matt' }, `${pre}Add an attachment. ${ATT_KEYS}`); }
  const fileSay = (n) => { const m = /^(.*?)(?:\.([a-z0-9]{2,5}))?$/i.exec(String(n || 'a file')); const t = { pdf: 'a P D F', doc: 'a Word file', docx: 'a Word file', jpg: 'a picture', jpeg: 'a picture', png: 'a picture', heic: 'a picture', xls: 'a spreadsheet', xlsx: 'a spreadsheet', txt: 'a text file' }[String(m[2] || '').toLowerCase()]; return `${String(m[1] || 'a file').replace(/[_-]+/g, ' ').slice(0, 50)}${t ? `, ${t}` : ''}`; };
  async function attKey(s, k) {
    if (k === '*') return letterRead(s);
    if (k === '1') return attPickMenu(s);
    if (k === '2') { const d = await getDraft(s); await putDraft(s, { ...d, docSaid: '' }); return attDocSay(s); }
    return attMenu(s, 'That key is not an option. ');
  }
  async function attPickMenu(s, pre = '') {
    const found = [];
    try {
      const { ids } = await deps.gmail.list('has:attachment newer_than:60d');
      for (const id of ids.slice(0, 6)) {
        const m = await deps.gmail.get(id);
        (m.attachments || []).forEach((name, n) => { if (found.length < 6 && name) found.push({ id, n, name: String(name).slice(0, 80), from: niceFrom(m.from), date: m.date }); });
        if (found.length >= 6) break;
      }
    } catch (e) { log('email-attach', { step: 'list', kind: e.kind || 'internal' }); return attMenu(s, 'I could not read your email right now. '); }
    if (!found.length) return attMenu(s, 'I found no emails with attachments in the last two months. ');
    const lines = found.map((f, i) => `${i + 1}. ${fileSay(f.name)}, from ${f.from}, ${dayWord(f.date, now())}.`).join(' ');
    return menu({ ...s, s: 'mattp', mq: found.map((f) => ({ id: f.id, n: f.n, name: f.name })) }, `${pre}Files in your email. ${lines} To attach one, press its number. To go back, press star.`);
  }
  async function attPickKey(s, k) {
    if (k === '*') return attMenu({ ...s, mq: undefined });
    const pick = (s.mq || [])[Number(k) - 1];
    if (!pick) return attPickMenu(s, 'That key is not an option. ');
    const d = await getDraft(s);
    const att = attList(d).concat([{ k: 'm', m: pick.id, n: pick.n, name: fileSay(pick.name) }]).slice(0, ATT_MAX);
    await putDraft(s, { ...d, att });
    log('email-attach', { step: 'added', kind: 'file' });
    return letterRead({ ...s, mq: undefined }, 'Attached. ');
  }
  function attDocSay(s, pre = '') {
    return menu({ ...s, s: 'mattsay' }, `${pre}Say the document now, in your own words. When you stop talking, I will write it up neatly.`, SAY);
  }
  async function attDocHeard(s, speech, k) {
    if (k === '*') return attMenu(s);
    if (!speech) return attDocSay(s, 'I did not catch that. ');
    const d = await getDraft(s);
    await putDraft(s, { ...d, docSaid: ((d.docSaid || '') + ' ' + speech).trim().slice(0, 6000) });
    return menu({ ...s, s: 'mattdoc' }, 'Saved. To add more, press 1. To attach it, press 2. To cancel, press star.');
  }
  async function attDocKey(s, k) {
    if (k === '*') { const d = await getDraft(s); await putDraft(s, { ...d, docSaid: '' }); return letterRead(s, 'No document was attached. '); }
    if (k === '1') return attDocSay(s, 'Go ahead. ');
    if (k !== '2') return menu(s, 'That key is not an option. To add more, press 1. To attach it, press 2. To cancel, press star.');
    const d = await getDraft(s);
    if (!d.docSaid) return attDocSay(s, 'There is nothing in the document yet. ');
    const w = deps.writeLetter ? await deps.writeLetter(d.docSaid) : { text: require('./letter').tidy(d.docSaid), ai: false };
    const nDoc = attList(d).filter((a) => a.k === 'd').length;
    const name = nDoc ? `Document ${nDoc + 1}` : 'Document';
    const att = attList(d).concat([{ k: 'd', name: `${name}, a P D F`, file: `${name}.pdf`, text: String(w.text || '').slice(0, 8000) }]).slice(0, ATT_MAX);
    await putDraft(s, { ...d, docSaid: '', att });
    log('email-attach', { step: 'added', kind: 'doc', ai: w.ai });
    return letterRead(s, `Attached as ${name}. `);
  }
  const toList = (lm) => (lm === 'm' ? MAIL_TO : lm === 'e' ? FWD_TO : FAX_TO);
  async function letterReadKey(s, k) {
    if (k === '4') return letterRead(s);
    if (s.ew && canAttach() && k === '6') { const d = await getDraft(s); return attList(d).length >= ATT_MAX ? letterRead(s, `It already has ${ATT_MAX} attachments, the most. `) : attMenu(s); }
    if (s.ew && canAttach() && k === '7') { const d = await getDraft(s); await putDraft(s, { ...d, att: [] }); return letterRead(s, 'The attachments are off. '); }
    if (k === '5') { const d0 = await getDraft(s); await putDraft(s, { att: d0.att, to: d0.to, toName: d0.toName }); return letterSay(s, `Say the whole ${s.ew ? 'email' : 'letter'} again. `); }
    if (s.ew && k === '3') return letterSay(s, 'Go ahead, say what to add. ');
    if (s.ew && k === '1') {
      const d1 = await getDraft(s);
      const i = d1.to ? FWD_TO.findIndex((a) => a.email === d1.to) : -1;
      if (i >= 0) return letterToKey({ ...s, lm: 'e' }, String(i + 1));
    }
    if (k === '*') { await putDraft(s, {}); return s.ew ? emailHome({ ...s, ew: undefined }, 'Not sent. ') : mailMenu(s, 'Not sent. '); }
    const lm = s.ew ? (k === '1' ? 'e' : '') : k === '1' ? 'm' : k === '2' ? 'f' : '';
    const ok = lm === 'm' ? canMailIt() : lm === 'e' ? canEmailIt() : lm === 'f' ? canFaxIt() : false;
    if (!ok) return letterRead(s, 'That key is not an option. ');
    return letterToMenu({ ...s, lm });
  }
  function letterToMenu(s, pre = '') {
    const verb = s.lm === 'm' ? 'mail' : s.lm === 'e' ? 'email' : 'fax';
    return menu({ ...s, s: 'lto' }, pre + `Who should I ${verb} it to? ` + toList(s.lm).map((a, i) => `For ${a.name}, press ${i + 1}.`).join(' ') + ' To go back, press star.');
  }
  async function letterToKey(s, k) {
    if (k === '*') return letterRead(s);
    const to = toList(s.lm)[Number(k) - 1];
    if (!to) return letterToMenu(s, 'That key is not an option. ');
    const t = { ...s, s: 'lok', mt: Number(k) - 1 };
    if (s.lm === 'm') {
      if ((await lettersUsed()) >= MAIL_LIMIT) return letterRead(s, `You already mailed ${MAIL_LIMIT} letters this month, your limit. `);
      if (!(await returnAddress())) return letterRead(s, 'To mail it, I need your own address for the return address. Add it on your website, on the Orders page. ');
      const practice = deps.postMail.live ? '' : ' This is practice mode, so nothing is really mailed.';
      return menu(t, `Mail it to ${to.name}, ${to.line1}, ${to.city}, by U S P S first class, for about 1 to 2 dollars?${practice} To send it, press 1. To cancel, press star.`);
    }
    if (s.lm === 'e') { const n = s.ew ? attList(await getDraft(s)).length : 0; return menu(t, `Email it to ${to.name}, at ${spellEmail(to.email)}${n ? `, with ${n === 1 ? 'the attachment' : `the ${n} attachments`}` : ''}? To send it, press 1. To cancel, press star.`); }
    if ((await faxesUsed()) >= FAX_LIMIT) return letterRead(s, `You already sent ${FAX_LIMIT} faxes this month, your limit. `);
    return menu(t, `Fax it to ${to.name}, at ${sayDigits(to.number)}? It costs about 2 cents. To send it, press 1. To cancel, press star.`);
  }
  async function letterOkKey(s, k) {
    if (k !== '1') return letterRead(s, 'Not sent. ');
    const d = await getDraft(s);
    const to = toList(s.lm)[s.mt];
    if (!d.text || !to) return mailMenu(s, 'Your letter is gone. Nothing was sent. ');
    const me = await returnAddress();
    const myName = me ? me.name : '';
    const date = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(now()));
    const L = require('./letter');
    const back = { ...s, lm: undefined, mt: undefined, ew: undefined };
    try {
      if (s.lm === 'm') {
        if (!me) return letterRead(s, 'I need your own address for the return address. ');
        if ((await lettersUsed()) >= MAIL_LIMIT) return letterRead(s, `You already mailed ${MAIL_LIMIT} letters this month, your limit. `);
        const r = await deps.postMail.send({ html: L.letterHtml({ body: d.text, toName: to.name, fromName: myName, date }), to, from: me, description: 'Dialjet spoken letter' });
        if (r.live) await deps.store.set(lettersKey(), (await lettersUsed()) + 1, 40 * 24 * 3600).catch(() => {});
        log('letter', { step: 'sent', how: 'mail', live: r.live }); act(s, 'letter');
        await putDraft(s, {});
        return mailMenu(back, r.live ? `Done. Your letter goes to ${to.name} by U S P S first class, usually in 3 to 5 business days. ` : 'Done, in practice mode. Nothing was really mailed. ');
      }
      if (s.lm === 'e') {
        const subject = s.ew ? (myName ? `A message from ${myName}` : 'A message') : (myName ? `A letter from ${myName}` : 'A letter');
        const att = s.ew ? attList(d) : [];
        if (att.length) {
          if (!deps.gmail.send2) return letterRead(s, 'Sending attachments needs the new email script. Update it on your website, on the Connections page. Nothing was sent. ');
          const docs = att.filter((a) => a.k === 'd').map((a) => ({ name: a.file || 'Document.pdf', b64: require('./pdf').textPdf(a.text || '').pdf.toString('base64') }));
          const files = att.filter((a) => a.k === 'm').map((a) => ({ m: a.m, n: a.n }));
          await deps.gmail.send2(to.email, subject, L.letterText({ body: d.text, toName: to.name, fromName: myName }), { files, docs });
        } else await deps.gmail.send(to.email, subject, L.letterText({ body: d.text, toName: to.name, fromName: myName }));
        log('letter', { step: 'sent', how: 'email', att: att.length }); act(s, 'letter');
        await putDraft(s, {});
        return s.ew ? emailHome(back, `Done. Your email was sent to ${to.name}. `) : mailMenu(back, `Done. Your letter was emailed to ${to.name}. `);
      }
      if ((await faxesUsed()) >= FAX_LIMIT) return letterRead(s, `You already sent ${FAX_LIMIT} faxes this month, your limit. `);
      const { pdf } = require('./pdf').textPdf(L.letterText({ body: d.text, toName: to.name, fromName: myName, date }));
      await deps.fax.send({ pdf, to: to.number });
      await deps.store.set(faxKey(), (await faxesUsed()) + 1, 40 * 24 * 3600).catch(() => {});
      log('letter', { step: 'sent', how: 'fax' }); act(s, 'letter');
      await putDraft(s, {});
      return mailMenu(back, `Done. Your fax is on its way to ${to.name}. It usually arrives in a few minutes. `);
    } catch (e) {
      log('letter', { step: 'failed', how: s.lm, kind: e.kind || 'internal', status: e.status || 0 });
      const why = needsPay(e) ? onlineOnly(s.lm === 'fax' || e.kind === 'fax' ? 'Your Telnyx fax account' : 'Your PostGrid account', s.lm === 'fax' || e.kind === 'fax' ? 'telnyx.com, under Billing' : 'postgrid.com, under Billing') + 'Nothing was sent. ' : e.kind === 'old-script' ? 'This needs the new email script. Update it on your website, on the Connections page. Nothing was sent. ' : e.kind === 'too-big' ? 'The attachments are too big to email together. Take one off with 7, then try again. Nothing was sent. ' : e.kind === 'fax-setup' ? 'Your fax account is not finished. See the Connections page on your website. ' : 'Sorry, it did not go through. Nothing was sent. ';
      return letterRead(s, why);
    }
  }
  async function mailPickMenu(s, pre = '') {
    if (!deps.postMail) return mailMenu(s, 'Mailing documents is not set up yet. On your website, on the Connections page, add a PostGrid key. ');
    if (!MAIL_TO.length) return mailMenu(s, 'You have no mailing addresses yet. Add them on your website, under Email and packages, Letters and fax. ');
    if (!deps.gmail || !deps.gmail.attachment) return mailMenu(s, 'Your email is not connected. ');
    if ((await lettersUsed()) >= MAIL_LIMIT) return mailMenu(s, `You already mailed ${MAIL_LIMIT} letters this month, your limit. `);
    let found = [];
    try {
      const { ids } = await deps.gmail.list('has:attachment filename:pdf newer_than:60d');
      for (const id of ids.slice(0, 8)) {
        const m = await deps.gmail.get(id);
        const n = m.attachments.findIndex(isPdf);
        if (n >= 0) found.push({ id, n, from: niceFrom(m.from), sub: niceSubject(m.subject, 8), date: m.date });
        if (found.length >= 5) break;
      }
    } catch (e) { log('postmail', { step: 'list', kind: e.kind || 'internal' }); return mailMenu(s, 'I could not read your email right now. '); }
    if (!found.length) return mailMenu(s, 'I did not find any emails with a P D F document in the last two months. ');
    const lines = found.map((f, i) => `${i + 1}. From ${f.from}, ${dayWord(f.date, now())}. ${f.sub}.`).join(' ');
    return menu({ ...s, s: 'ml', mq: found.map((f) => ({ id: f.id, n: f.n })), mt: undefined }, `${pre}Mail a document by U S P S. These emails have a P D F. ${lines} To mail one, press its number. To go back, press star.`);
  }
  function mailToMenu(s, pre = '') {
    return menu({ ...s, s: 'mlto' }, pre + 'Where should it be mailed? ' + MAIL_TO.map((a, i) => `For ${a.name}, in ${a.city}, press ${i + 1}.`).join(' ') + ' To go back, press star.');
  }
  function mailPickKey(s, k) {
    if (k === '*') return mailMenu({ ...s, mq: undefined });
    const pick = (s.mq || [])[Number(k) - 1];
    if (!pick) return mailPickMenu(s, 'That key is not an option. ');
    return mailToMenu({ ...s, mp: Number(k) - 1 });
  }
  async function mailToKey(s, k) {
    if (k === '*') return mailPickMenu(s);
    const to = MAIL_TO[Number(k) - 1];
    if (!to) return mailToMenu(s, 'That key is not an option. ');
    const from = await returnAddress();
    if (!from) return mailMenu({ ...s, mq: undefined }, 'I need your own address for the return address. Add it on your website, on the Orders page. ');
    const practice = deps.postMail.live ? '' : ' This is practice mode, so nothing is really mailed.';
    return menu({ ...s, s: 'mlok', mt: Number(k) - 1 }, `Mail this document to ${to.name}, ${to.line1}, ${to.city}, by U S P S first class? It costs about 1 to 2 dollars, on your PostGrid account.${practice} To mail it, press 1. To cancel, press star.`);
  }
  async function mailOkKey(s, k) {
    const pick = (s.mq || [])[s.mp];
    const to = MAIL_TO[s.mt];
    const back = { ...s, mq: undefined, mp: undefined, mt: undefined };
    if (k !== '1' || !pick || !to) return mailMenu(back, 'Not mailed. ');
    if ((await lettersUsed()) >= MAIL_LIMIT) return mailMenu(back, `You already mailed ${MAIL_LIMIT} letters this month, your limit. `);
    const from = await returnAddress();
    if (!from) return mailMenu(back, 'I need your own address for the return address. ');
    let a;
    try { a = await deps.gmail.attachment(pick.id, pick.n); } catch (e) { log('postmail', { step: 'att', kind: e.kind || 'internal' }); return mailMenu(back, e.kind === 'old-script' ? 'This needs the new email script. Update it on your website, on the Connections page. ' : 'I could not open that document. Nothing was mailed. '); }
    if (a.big || !a.data || !(isPdf(a.name) || /pdf/i.test(a.type))) return mailMenu(back, 'That document is too big or is not a P D F. Nothing was mailed. ');
    try {
      const r = await deps.postMail.send({ pdf: a.data, to, from, description: 'Dialjet letter' });
      if (deps.store && r.live) await deps.store.set(lettersKey(), (await lettersUsed()) + 1, 40 * 24 * 3600).catch(() => {});
      log('postmail', { step: 'sent', live: r.live });
      return mailMenu(back, r.live ? `Done. It goes to ${to.name} by U S P S first class, usually in 3 to 5 business days. ` : 'Done, in practice mode. Nothing was really mailed. ');
    } catch (e) {
      log('postmail', { step: 'failed', kind: e.kind || 'internal', code: e.code });
      return mailMenu(back, needsPay(e) ? onlineOnly('Your PostGrid account', 'postgrid.com, under Billing') + 'Nothing was mailed. ' : 'Sorry, PostGrid did not accept it. Nothing was mailed. ');
    }
  }

  // ---------- address book by phone (More services, 3) ----------
  // People and places added on the phone are saved in Sync ("book") and
  // join the lists from the website: mail to, email to, fax to, and call.
  // A new entry is read back and saved only after pressing 1.
  const BOOK_MAX = 30;
  const BOOK_STATES = /^(svc|ml|lt|lo|fw|msg|ab|lok|lto|fl|g3|ask)/;
  async function getBook() {
    if (!deps.store) return [];
    const b = await deps.store.get('book').catch(() => null);
    return Array.isArray(b) ? b.filter((x) => x && x.name).slice(0, BOOK_MAX) : [];
  }
  async function loadBook() {
    const b = await getBook();
    MAIL_TO = [...BASE_MAIL, ...b.filter((x) => x.line1 && x.city).map((x) => ({ name: x.name, line1: x.line1, city: x.city, state: x.state, zip: x.zip, country: 'US' }))].slice(0, 9);
    FWD_TO = [...BASE_FWD, ...b.filter((x) => x.email).map((x) => ({ name: x.name, email: x.email }))].slice(0, 9);
    FAX_TO = [...BASE_FAX, ...b.filter((x) => /^\d{10}$/.test(String(x.fax || ''))).map((x) => ({ name: x.name, number: x.fax }))].slice(0, 9);
  }
  const AB_NEW = (s) => 'abnew:' + s.c;
  // Add someone right where they are needed (forwarding, a letter, emailing
  // a flight or a shul), then go straight back there. kind '2' asks only
  // for an email address.
  const AB_RET = (s) => 'abret:' + s.c;
  async function addHere(s, kind, why, how) {
    await deps.store.set(AB_RET(s), { s, how }, 900);
    const base = { c: s.c, st: s.st, auth: s.auth, n: s.n, r: s.r };
    if (kind === 'me') {
      // It is sent to you: save your own email address under Me.
      await deps.store.set(AB_NEW(base), { name: 'Me' }, 900);
      return menu({ ...base, s: 'abmail', abr: 1, abk: '2' }, why + 'Let us add your own email address now. Say it, like john dot smith at gmail dot com. To go back, press star.', { input: 'dtmf speech', timeout: 8, speechTimeout: 3 });
    }
    const ask = kind === '2' ? 'Let us add one now. Say the name of the person, like Mom, or say Me for yourself. To go back, press star.' : 'Let us add someone now. Say the name of the person or place, like Mom. To go back, press star.';
    return menu({ ...base, s: 'abname', abr: 1, abk: kind || undefined }, why + ask, ASK_SAY);
  }
  async function backHere(s, pre = '') {
    const x = await deps.store.get(AB_RET(s)).catch(() => null);
    await loadBook().catch(() => {});
    if (!x || !x.s) return bookMenu({ ...s, abr: undefined, abk: undefined }, pre);
    if (x.how === 'fwd') return FWD_TO.length ? forwardMenu(x.s, pre) : menu({ ...x.s, s: 'msg' }, pre + msgPrompt());
    if (x.how === 'mail') return canMailIt() || canFaxIt() ? mailMenu(x.s, pre) : lettersHome(x.s, pre);
    if (x.how === 'ew') return FWD_TO.length ? writeEmail(x.s) : emailHome({ ...x.s, ew: undefined }, pre);
    if (x.how === 'ewn') {
      const to = FWD_TO.find((a) => a.name.toLowerCase() === String(x.nw || '').toLowerCase());
      if (!to) return ewTo(x.s, pre);
      const d = await getDraft(x.s);
      await putDraft(x.s, { ...d, to: to.email, toName: to.name });
      return letterSay({ ...x.s, s: 'mlsay', ew: 1 }, `${pre}Now your email to ${to.name}. `);
    }
    // Anywhere else: say it, then pick up that menu again.
    return goOn(x.s, (pre || 'OK.').trim());
  }
  const AB_PROMPT = 'Address book. To add a person or place, press 1. To hear your contacts and change or remove one, press 2. To hear a phone number you saved on your website, press 3. To go back, press star.';
  function bookMenu(s, pre = '') {
    if (!deps.store) return askMenu(s, 'The address book is not set up on this line. ');
    return menu({ ...s, s: 'ab', ai: undefined }, pre + AB_PROMPT);
  }
  async function bookKey(s, k) {
    if (k === '*') return askMenu(s);
    if (k === '1') {
      if ((await getBook()).length >= BOOK_MAX) return bookMenu(s, `Your address book is full, with ${BOOK_MAX} contacts. Remove one first. `);
      return menu({ ...s, s: 'abname' }, 'Say the name of the person or place, like Mom, or Shoprite. Just the name for now.', ASK_SAY);
    }
    if (k === '2') return bookList(s);
    if (k === '3') return organizer.askWho(s);
    return bookMenu(s, 'That key is not an option. ');
  }
  async function bookName(s, speech, k) {
    if (k === '*') return s.abr ? backHere(s, 'Nothing was saved. ') : bookMenu(s);
    const name = contactName(speech);
    if (!name) return menu(s, 'I did not catch the name. Say just the name, like Mom, or Moshe Klein.', ASK_SAY);
    const book = await getBook();
    const old = book.find((x) => x.name.toLowerCase() === name.toLowerCase()) || heard.matchName(name, book, (x) => x.name);
    const nm = old ? old.name : name;
    await deps.store.set(AB_NEW(s), old ? { ...old } : { name }, 900);
    // The email said in the same breath: read it back to save.
    const inMail = /\bat\b|@/.test(String(speech)) ? spokenEmail(String(speech).replace(/^.*?\b(?:e-?mail(?: address)? is|e-?mail)\b/i, '')) : '';
    if (inMail) {
      await deps.store.set(AB_NEW(s), { ...(old || { name }), pend: { email: inMail } }, 900);
      return menu({ ...s, s: 'abok' }, `${nm}, email ${spellEmail(inMail)}. To save it, press 1. To say it again, press 2. To cancel, press star.`);
    }
    if (nm !== name) { /* a saved name said a little off */ }
    if (s.abk === '2') return menu({ ...s, s: 'abmail' }, `${nm}. ${MAIL_ASK}`, MAIL_GATHER);
    return bookKind({ ...s, s: 'abkind' }, `${nm}. `);
  }
  function bookKind(s, pre = '') {
    return menu({ ...s, s: 'abkind' }, pre + 'What do you want to save? For a mailing address, press 1. For an email address, press 2. For a fax number, press 3. To cancel, press star.');
  }
  async function bookKindKey(s, k) {
    if (k === '*' && s.abr) return backHere(s, s.sv ? '' : 'Nothing was saved. ');
    if (k === '*') return bookMenu({ ...s, sv: undefined }, s.sv ? 'Done. ' : 'Nothing was saved. ');
    if (k === '1') return menu({ ...s, s: 'abaddr' }, 'Say the full mailing address: the house number and street, the town, the state and the ZIP code.', { input: 'dtmf speech', timeout: 8, speechTimeout: 3 });
    if (k === '2') return menu({ ...s, s: 'abmail' }, MAIL_ASK, MAIL_GATHER);
    if (k === '3') return menu({ ...s, s: 'abnum', ak: 'fax' }, 'Type the 10 digit fax number.', { numDigits: 10, timeout: 12 });
    return bookKind(s, 'That key is not an option. ');
  }
  async function bookAddr(s, speech, k) {
    if (k === '*') return bookKind(s);
    if (!speech) return menu(s, 'I did not catch that. Say the full address again.', { input: 'dtmf speech', timeout: 8, speechTimeout: 3 });
    if (/\b(at|dot)\b.*\b(com|net|org|gmail|yahoo|aol|hotmail|outlook|icloud)\b|@/i.test(speech) && spokenEmail(speech)) return bookMail({ ...s, s: 'abmail' }, speech, '');
    let area = null;
    try { area = await taxiArea(); } catch { /* look up without it */ }
    const a = deps.directions && deps.directions.parseAddress ? await deps.directions.parseAddress(speech, area || {}).catch(() => null) : null;
    if (!a) return menu(s, 'I could not find that address. Say it again, with the house number, the street, the town and the state.', { input: 'dtmf speech', timeout: 8, speechTimeout: 3 });
    const d = (await deps.store.get(AB_NEW(s)).catch(() => null)) || {};
    await deps.store.set(AB_NEW(s), { ...d, pend: { line1: a.line1, city: a.city, state: a.state, zip: a.zip } }, 900);
    return menu({ ...s, s: 'abok' }, `I found ${a.line1}, ${a.city}, ${a.state}, ${sayDigits(a.zip)}. To save it, press 1. To say it again, press 2. To cancel, press star.`);
  }
  const MAIL_ASK = 'Say the email address, like moshe dot klein at gmail dot com. You can also spell it, letter by letter.';
  const MAIL_GATHER = { input: 'dtmf speech', timeout: 8, speechTimeout: 4, hints: 'at, dot, gmail, yahoo, hotmail, aol, outlook, icloud, dot com, dot net, underscore, dash' };
  async function bookMail(s, speech, k) {
    if (k === '*') return s.abk === '2' ? backHere(s, 'Nothing was saved. ') : bookKind(s);
    const e = spokenEmail(speech);
    if (!e) {
      log('book', { step: 'mail-miss' });
      return menu({ ...s, mm: 1 }, `I did not get the email address. ${s.mm ? 'Spell the part before the at, letter by letter, then say at, and the rest, like m o s h e at gmail dot com. You can also add it on your website, in the Address book.' : 'Say it slowly, like moshe dot klein at gmail dot com. You can spell it letter by letter.'} To cancel, press star.`, MAIL_GATHER);
    }
    const d = (await deps.store.get(AB_NEW(s)).catch(() => null)) || {};
    await deps.store.set(AB_NEW(s), { ...d, pend: { email: e } }, 900);
    return menu({ ...s, s: 'abok' }, `I heard ${spellEmail(e)}. To save it, press 1. To say it again, press 2. To cancel, press star.`);
  }
  async function bookNum(s, k) {
    if (k === '*') return bookKind(s);
    const n = String(k).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (!/^\d{10}$/.test(n)) return menu(s, 'A number has 10 digits. Type it again.', { numDigits: 10, timeout: 12 });
    if (decency.badNumber(n)) return menu(s, 'That number cannot be called from Dialjet, so I cannot save it. Type another 10 digit number, or press star.', { numDigits: 10, timeout: 12 });
    const d = (await deps.store.get(AB_NEW(s)).catch(() => null)) || {};
    await deps.store.set(AB_NEW(s), { ...d, pend: { [s.ak]: n } }, 900);
    return menu({ ...s, s: 'abok' }, `The ${s.ak} number is ${sayPhoneNum(n)}. To save it, press 1. To type it again, press 2. To cancel, press star.`);
  }
  async function bookOk(s, k) {
    const d = (await deps.store.get(AB_NEW(s)).catch(() => null)) || {};
    if (k === '2') {
      const p = d.pend || {};
      if (p.line1) return bookKindKey({ ...s, s: 'abkind' }, '1');
      if (p.email) return bookKindKey({ ...s, s: 'abkind' }, '2');
      return bookKindKey({ ...s, s: 'abkind' }, '3');
    }
    if (k !== '1' || !d.name || !d.pend) return s.abr ? backHere(s, 'Nothing was saved. ') : bookMenu(s, 'Nothing was saved. ');
    const book = await getBook();
    const i = book.findIndex((x) => x.name.toLowerCase() === d.name.toLowerCase());
    const entry = { ...(i >= 0 ? book[i] : { name: d.name }), ...d.pend };
    if (i >= 0) book[i] = entry; else book.push(entry);
    await deps.store.set('book', book.slice(0, BOOK_MAX));
    await deps.store.set(AB_NEW(s), { name: d.name }, 900);
    log('book', { step: 'saved', kind: Object.keys(d.pend)[0] === 'line1' ? 'address' : Object.keys(d.pend)[0] });
    if (s.abr) return backHere(s, `Saved for ${d.name}. `);
    return bookKind({ ...s, s: 'abkind', sv: 1 }, `Saved for ${d.name}. To save something else for ${d.name}, choose it now. `);
  }
  async function bookList(s, pre = '') {
    const book = await getBook();
    if (!book.length) return bookMenu(s, `${pre}No contacts are saved by phone yet. `);
    const page = Math.max(0, s.ap || 0);
    const show = book.slice(page * 8, page * 8 + 8);
    const more = book.length > (page + 1) * 8 ? ' For more, press 9.' : '';
    return menu({ ...s, s: 'abl', ap: page }, `${pre}Your contacts. ` + show.map((x, i) => `For ${x.name}, press ${i + 1}.`).join(' ') + `${more} To go back, press star.`);
  }
  async function bookListKey(s, k) {
    if (k === '*') return bookMenu({ ...s, ap: undefined });
    const book = await getBook();
    if (k === '9') return bookList({ ...s, ap: book.length > ((s.ap || 0) + 1) * 8 ? (s.ap || 0) + 1 : 0 });
    const i = (s.ap || 0) * 8 + Number(k) - 1;
    const x = book[i];
    if (!x || !/^[1-8]$/.test(k)) return bookList(s, 'That key is not an option. ');
    return bookOne({ ...s, s: 'abone', ai: i }, x);
  }
  function bookOne(s, x, pre = '') {
    const parts = [x.line1 ? `Address: ${x.line1}, ${x.city}.` : '', x.email ? `Email: ${spellEmail(x.email)}.` : '', x.fax ? `Fax: ${sayPhoneNum(x.fax)}.` : ''].filter(Boolean).join(' ');
    return menu(s, `${pre}${x.name}. ${parts} To add or change something, press 2. To remove ${x.name}, press 3. To go back, press star.`);
  }
  async function bookOneKey(s, k) {
    const book = await getBook();
    const x = book[s.ai];
    if (!x || k === '*') return bookList({ ...s, ai: undefined });
    if (k === '2') { await deps.store.set(AB_NEW(s), { ...x }, 900); return bookKind({ ...s, s: 'abkind' }, `${x.name}. `); }
    if (k === '3') return menu({ ...s, s: 'abdel' }, `Remove ${x.name} from your address book? To remove, press 1. To keep it, press star.`);
    return bookOne(s, x, 'That key is not an option. ');
  }
  async function bookDelKey(s, k) {
    const book = await getBook();
    const x = book[s.ai];
    if (k !== '1' || !x) return bookList({ ...s, ai: undefined }, 'Kept. ');
    book.splice(s.ai, 1);
    await deps.store.set('book', book);
    log('book', { step: 'removed' });
    return bookList({ ...s, ai: undefined, ap: 0 }, `${x.name} was removed. `);
  }

  async function resumePoint() {
    if (!deps.store) return null;
    try { return await deps.store.get('mail-resume'); } catch { return null; }
  }
  const EMAIL_KEYS = 'To write an email, press 2. To track your packages, press 3. To find emails from someone, press 4. For folders, press 5. To send a letter by mail or fax, press 6.';
  // Write an email: say it, hear it written up, choose who gets it, press 1.
  function writeEmail(s) {
    if (!(deps.gmail && deps.gmail.send)) return emailHome(s, 'Sending email needs the email script from your website, on the Connections page. ');
    if (!FWD_TO.length && deps.store) return addHere({ ...s, ew: 1 }, '2', 'To write an email, first add someone with an email address. ', 'ew');
    if (!FWD_TO.length) return emailHome(s, 'No one with an email address is in your address book yet. ');
    return deps.store ? putDraft(s, {}).then(() => ewTo({ ...s, ew: 1 })) : emailHome(s, 'Writing email is not set up yet. ');
  }
  // Who it goes to comes first (owner, Dec 24: saying "Jane" became the
  // email). "Email Jane that I am running late" fills both at once.
  function ewTo(s, pre = '') {
    const keys = FWD_TO.slice(0, 5).map((a, i) => `For ${a.name}, press ${i + 1}.`).join(' ');
    return menu({ ...s, s: 'ewto', ew: 1 }, `${pre}${pre ? '' : 'Write an email. '}Who is it to? Say the name, or press: ${keys} To add someone new, press 0. To go back, press star.`, { input: 'dtmf speech', timeout: 8, speechTimeout: 'auto', hints: FWD_TO.map((a) => a.name).join(', ') });
  }
  function splitTo(said) {
    let t = String(said || '').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/^(?:please\s+)?(?:i want to\s+|i'd like to\s+)?(?:write|send|email|e-mail|compose)?\s*(?:an?\s+)?(?:email|e-mail|message|note)?\s*(?:to\s+)?/, '').trim();
    const words = t.split(' ').filter(Boolean);
    for (let n = Math.min(4, words.length); n >= 1; n--) {
      const who = words.slice(0, n).join(' ');
      const hit = FWD_TO.find((a) => a.name.toLowerCase() === who) || heard.matchName(who, FWD_TO, (a) => a.name);
      if (hit) {
        const body = words.slice(n).join(' ').replace(/^(?:saying|that says|that|and say|and tell (?:him|her|them)|tell (?:him|her|them)|to say|say)\s+/, '').trim();
        return { to: hit, body: body.split(' ').length >= 3 ? body : '' };
      }
    }
    return { to: null, name: contactName(words.slice(0, 3).join(' ')) };
  }
  async function ewToHeard(s, speech, k) {
    if (k === '*') return emailHome({ ...s, ew: undefined });
    if (k === '0') return addHere({ ...s, ew: 1 }, '2', '', 'ew');
    let to = /^[1-9]$/.test(k || '') ? FWD_TO[Number(k) - 1] : null;
    let body = '';
    if (!to && speech) { const r = splitTo(speech); to = r.to; body = r.body; if (!to && r.name) return menu({ ...s, s: 'ewnew', nw: r.name }, `I do not have an email address for ${r.name}. To add it now, press 1. To pick someone else, press 2. To go back, press star.`); }
    if (!to) return ewTo(s, k ? 'That key is not an option. ' : 'I did not catch the name. ');
    const d = await getDraft(s);
    await putDraft(s, { ...d, to: to.email, toName: to.name, said: body || d.said || '' });
    log('letter', { step: 'to', said: !!body });
    if (body) return letterMoreKey({ ...s, s: 'mlmore' }, '2');
    return letterSay({ ...s, s: 'mlsay' }, `To ${to.name}. `);
  }
  async function ewNewKey(s, k) {
    if (k === '1' && s.nw) {
      await deps.store.set(AB_RET(s), { s: { ...s, s: 'ewto', nw: undefined }, how: 'ewn', nw: s.nw }, 900);
      const base = { c: s.c, st: s.st, auth: s.auth, n: s.n, r: s.r };
      await deps.store.set(AB_NEW(base), { name: s.nw }, 900);
      return menu({ ...base, s: 'abmail', abr: 1, abk: '2' }, `${s.nw}. ${MAIL_ASK}`, MAIL_GATHER);
    }
    if (k === '2') return ewTo({ ...s, nw: undefined });
    if (k === '*') return emailHome({ ...s, ew: undefined, nw: undefined });
    return menu(s, `That key is not an option. To add an email address for ${s.nw}, press 1. To pick someone else, press 2. To go back, press star.`);
  }
  // The email script answered with junk or an error, even after a second
  // try (owner, 10a): say so and stay on the Email menu; other keys work.
  const isMail = (step, e) => !!(e && (e.name === 'GmailError' || /^gmail /.test(String(e.message || '')) || /^(e|mail|msg|pk|search)/.test(String(step || '')) || /\b(gmail|mailscript|scriptmail)\.js/.test(String(e.stack || ''))));
  function mailDown(s) {
    return menu({ ...s, s: 'emenu', ids: undefined, i: undefined, k: undefined }, `I can't reach your email right now. Please try again in a minute. ${EMAIL_KEYS} To go back, press star.`);
  }
  async function emailHome(s, pre = '') {
    const [{ ids, more }, rp] = await Promise.all([deps.gmail.list(NEW_MAIL), resumePoint()]);
    const n = ids.length;
    const count = n ? `You have ${more ? 'more than ' : ''}${n} new email${n === 1 ? '' : 's'}. To hear ${n === 1 ? 'it' : 'them'}, press 1. ` : 'You have no new emails. ';
    const al = (await alertsLib.accountSettings(deps.store)).on.length > 0;
    const text = `${pre}${count}${EMAIL_KEYS}${rp ? ' To continue where you left off, press 7.' : ''}${al ? ' For account alerts, press 8.' : ''} To go back, press star.`;
    return menu({ ...s, s: 'emenu', ids: undefined, i: undefined, k: undefined }, text);
  }
  // Folders from the website (Email page) when set, else the standard ones.
  const FOLDER_LIST = (Array.isArray(cfg.mailFolders) && cfg.mailFolders.filter((x) => x && x.name && x.q).length ? cfg.mailFolders.filter((x) => x && x.name && x.q) : SECTIONS)
    .slice(0, 8).map((x, i) => ({ key: i + 1, name: String(x.name).slice(0, 40), q: String(x.q).slice(0, 400) }));
  const FOLDERS = FOLDER_LIST.map((x) => `For ${x.name}, press ${x.key}.`).join(' ') + ' To go back, press star.';

  async function emailMenuKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main' });
    if (k === '1') return openList(s, NEW_MAIL, 'New emails');
    if (k === '2') return writeEmail(s);
    if (k === '3') return goOn({ ...s, s: 'pkgload', go: 1 }, 'One moment, I am checking your email for packages.');
    if (k === '4') return startSearch(s);
    if (k === '5') return menu({ ...s, s: 'efold', pg: 0 }, paged('Folders. ' + FOLDERS));
    if (k === '6') return mailMenu({ ...s, ew: undefined });
    // Not said in the menu when alerts are off: not an option (tester T1).
    if (k === '8') { const al = (await alertsLib.accountSettings(deps.store)).on.length > 0; return al ? alertsMenu(s) : emailHome(s, 'That key is not an option. '); }
    if (k === '7') {
      const rp = await resumePoint();
      if (!rp) return emailHome(s, 'That key is not an option. ');
      const { ids } = await deps.gmail.list(rp.q);
      if (!ids.length) return emailHome(s, `${rp.nm} is empty now. `);
      const found = ids.indexOf(rp.id);
      const at = found < 0 ? 0 : Math.min(ids.length - 1, found + (rp.next ? 1 : 0));
      return messageHeader({ ...s, s: 'msg', ids, i: at, nm: rp.nm, q: rp.q }, found < 0 ? 'That email moved, so here is the newest one. ' : 'Continuing. ');
    }
    return emailHome(s, 'That key is not an option. ');
  }

  async function folderKey(s, k) {
    if (k === '*') return emailHome(s);
    if (k === '9') return menu({ ...s, pg: s.pg ? 0 : 1 }, paged('Folders. ' + FOLDERS, s.pg ? 0 : 1));
    const sec = FOLDER_LIST.find((x) => String(x.key) === k);
    if (!sec) return menu({ ...s, pg: 0 }, paged('That key is not an option. Folders. ' + FOLDERS));
    return openList({ ...s, s: 'efold' }, sec.q, sec.name);
  }

  // Searches for "any bank emails" and "any bills in my email" (last 30 days).
  const MAIL_BANK = 'newer_than:30d (from:(bank OR chase OR citi OR santander OR "wells fargo" OR "capital one" OR "td bank" OR pnc OR amex OR americanexpress OR discover OR "bank of america") OR subject:(statement OR "your account" OR deposit OR balance)) -category:promotions';
  const MAIL_BILLS = 'newer_than:30d (subject:(bill OR invoice OR "amount due" OR "payment due" OR "statement is ready" OR "statement available") OR "amount due") -category:promotions';
  // "How many emails this week": the count and the top senders, from the
  // email headers only. Nothing is opened or marked read.
  // A question about the caller's own email (tester S5): answered from
  // the real email, never guessed. Then 1 hears those emails.
  const titleName = (n) => String(n || '').split(/\s+/).map((w) => (w.length > 2 || /^[a-z]{1,2}$/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
  const gq = (v) => String(v || '').replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const MQ_WHEN = { today: 'newer_than:1d', yesterday: 'older_than:1d newer_than:2d', 'this week': 'newer_than:7d', 'this month': 'newer_than:30d', lately: 'newer_than:14d', recently: 'newer_than:14d' };
  async function mailAnswer(m, it) {
    const name = gq(it.name);
    const who = titleName(name);
    if (!name || !deps.gmail) return play(m, ['1', '4'], 'Emails from someone.');
    if (/^banks?$/i.test(name)) return openList({ ...m, s: 'emenu' }, MAIL_BANK, 'Emails from banks');
    // The address book's email for that name, when there is one.
    let addr = '';
    try {
      await loadBook();
      const low = name.toLowerCase();
      const c = (FWD_TO || []).find((x) => String(x.name || '').toLowerCase() === low) || (FWD_TO || []).find((x) => String(x.name || '').toLowerCase().split(/\s+/).includes(low));
      if (c && /@/.test(c.email || '')) addr = c.email;
    } catch { addr = ''; }
    // The sender by display name, singular or plural, and by the address
    // with the spaces taken out ("Trump Account" finds "Trump Accounts" and
    // trumpaccount.com) (owner, V4).
    const fromAny = (nm) => {
      const w = String(nm).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
      if (!w.length) return `from:(${nm})`;
      const flip = (x) => (/s$/.test(x) && x.length > 3 ? x.slice(0, -1) : x + 's');
      const forms = new Set([w.join(' '), [...w.slice(0, -1), flip(w[w.length - 1])].join(' ')]);
      const out = [];
      for (const f of forms) { out.push(f.includes(' ') ? `"${f}"` : f); if (f.includes(' ') && f.replace(/ /g, '').length >= 6) out.push(f.replace(/ /g, '')); }
      return `from:(${out.join(' OR ')})`;
    };
    const from = addr ? `from:${addr}` : fromAny(name);
    const to = addr ? `to:${addr}` : `to:(${name})`;
    const when = MQ_WHEN[it.when] || '';
    const done = (text, q) => menu({ ...m, s: 'mqa', mq: (q || from).slice(0, 160), mn: who.slice(0, 40) }, `${text} To hear ${q ? 'them' : `emails from ${who}`}, press 1. Or say what you need. To go back, press star.`, START_OPTS());
    const first = async (q) => { const g = await deps.gmail.list(q); return g.ids.length ? { msg: await deps.gmail.get(g.ids[0]), n: g.ids.length, more: g.more } : null; };
    const at = (ms) => dayWord(ms, now(), true);
    try {
      if (it.ask === 'reply') {
        const sent = await first(`in:sent ${to}`);
        log('mailq', { ask: 'reply', sent: !!sent });
        if (!sent) return done(`I did not find an email you sent to ${who}.`);
        const after = Math.floor((sent.msg.date || 0) / 1000);
        const back = after ? await first(`${from} after:${after}`) : null;
        const about = niceSubject(sent.msg.subject);
        if (back) return done(`Yes. ${who} replied ${at(back.msg.date)}, subject: ${niceSubject(back.msg.subject)}.`);
        return done(`No, ${who} has not replied to your email from ${at(sent.msg.date)}, about ${about}.`);
      }
      // "Today" and "yesterday" are days in New York, not the last 24 hours
      // (owner, C2): only emails from that day count.
      if ((it.when === 'today' || it.when === 'yesterday') && it.ask !== 'about') {
        const nyDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
        const want = nyDay(now() - (it.when === 'yesterday' ? 86400000 : 0));
        const g = await deps.gmail.list(`${from} newer_than:3d`);
        const msgs = [];
        for (const id of g.ids.slice(0, 6)) msgs.push(await deps.gmail.get(id));
        const day = msgs.filter((x) => x && x.date && nyDay(x.date) === want).sort((x, y) => y.date - x.date);
        log('mailq', { ask: it.ask || 'last', found: day.length > 0, day: it.when });
        if (!day.length) {
          let last = msgs.filter((x) => x && x.date).sort((x, y) => y.date - x.date)[0];
          if (!last) { const any = await first(from); last = any && any.msg; }
          if (!last) return done(`No email from ${who} ${it.when}, and I did not find any earlier one.`);
          const sender = String(last.from || '').replace(/<[^>]*>/g, '').replace(/"/g, '').trim() || who;
          const hh = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(new Date(last.date))) % 24;
          const nyDay2 = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
          const lastNight = it.when === 'today' && nyDay2(last.date) === nyDay2(now() - 86400000) && hh >= 18;
          const clock = new Date(last.date).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
          const whenSaid = lastNight ? `last night at ${clock}` : at(last.date);
          return menu({ ...m, s: 'mqa', mq: from.slice(0, 160), mn: who.slice(0, 40) }, `Not ${it.when}. The last one from ${sender} came ${whenSaid}: ${niceSubject(last.subject)}. To hear it, press 1. Or say what you need. To go back, press star.`, START_OPTS());
        }
        const sub0 = niceSubject(day[0].subject);
        if (it.ask === 'what') {
          const line = String(day[0].text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s/).find((x) => x.trim().length > 15) || '';
          return done(`${who} wrote ${at(day[0].date)}, subject: ${sub0}.${line ? ` It starts: ${line.slice(0, 200)}` : ''}`, `${from} ${when}`);
        }
        return done(`Yes. ${day.length > 1 ? `${day.length} emails from ${who} ${it.when}. The newest` : `One email from ${who} ${it.when}. It`} came ${at(day[0].date)}, subject: ${sub0}.`, `${from} ${when}`);
      }
      const q = [from, when, it.ask === 'about' && it.about ? gq(it.about) : ''].filter(Boolean).join(' ');
      const got = await first(q);
      log('mailq', { ask: it.ask || 'last', found: !!got });
      const span = it.when ? ` ${it.when}` : '';
      if (!got) return done(it.ask === 'about' ? `I did not find an email from ${who} about ${it.about}${span}.` : (it.ask === 'any' ? `No. I did not find an email from ${who}${span}.` : `I didn't find any email from ${who}${span}.`));
      const sub = niceSubject(got.msg.subject);
      if (it.ask === 'about' || it.ask === 'what') {
        const line = String(got.msg.text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s/).find((x) => x.trim().length > 15) || '';
        return done(`${who} wrote ${at(got.msg.date)}, subject: ${sub}.${line ? ` It starts: ${line.slice(0, 200)}` : ''}`, q);
      }
      if (it.ask === 'any') return done(`Yes. ${got.n > 1 ? `${got.more ? 'More than ' : ''}${got.n} emails from ${who}${span}. The newest` : `One email from ${who}${span}. It`} came ${at(got.msg.date)}, subject: ${sub}.`, q);
      return done(`${who}'s last email came ${at(got.msg.date)}, subject: ${sub}.`);
    } catch (e) {
      log('mailq', { fail: e.kind || 'error' });
      return menu({ ...m, s: 'main' }, 'I could not search your email right now. Please try again in a minute. Or say what you need.', START_OPTS());
    }
  }
  async function mailAnswerKey(s, k) {
    if (k === '1' && s.mq) return openList({ ...s, s: 'emenu', mq: undefined, mn: undefined }, s.mq, `Emails from ${s.mn || 'them'}`);
    return mainKey({ ...s, s: 'main', mq: undefined, mn: undefined }, k);
  }
  async function mailCount(m, when) {
    const q = { today: 'newer_than:1d', yesterday: 'older_than:1d newer_than:2d', 'this month': 'newer_than:30d' }[when] || 'newer_than:7d';
    let got;
    try { got = await deps.gmail.list(`in:inbox ${q}`); } catch (e) {
      log('email-count', { fail: e.kind || 'error' });
      return emailHome(m, 'I could not count your emails right now. Please try again in a minute. ');
    }
    const n = got.ids.length;
    log('email-count', { count: n, more: got.more });
    if (!n) return emailHome(m, `You have no emails ${when}. `);
    const heads = await Promise.all(got.ids.slice(0, 10).map((id) => deps.gmail.get(id).catch(() => null)));
    const tally = new Map();
    for (const h of heads) {
      const who = h && (h.fromName || h.from) ? String(h.fromName || h.from).replace(/<.*>/, '').replace(/"/g, '').trim().slice(0, 40) : '';
      if (who) tally.set(who, (tally.get(who) || 0) + 1);
    }
    const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w, c]) => (c > 1 ? `${w}, ${c}` : w));
    const many = got.more ? `More than ${n}` : String(n);
    return emailHome(m, `You have ${many} email${n === 1 ? '' : 's'} ${when}.${top.length ? ` Most are from ${top.join('; ')}.` : ''} `);
  }
  // "Dollar to shekel": only that rate.
  async function rateSay(m, cur) {
    const name = require('./today').CURRENCIES[cur] || 'Israeli shekels';
    const mk = deps.today ? await deps.today.markets([]).catch(() => null) : null;
    const r = mk && mk.fx && mk.fx.rates ? mk.fx.rates[cur] : NaN;
    if (!Number.isFinite(r)) return todayMenu(m, 'I could not get the dollar rate right now. Please try again in a few minutes. ');
    return menu({ ...m, s: 'tdm' }, `One U S dollar buys ${r.toFixed(2)} ${name}. For all the markets and rates, press 5. To go back, press star.`);
  }
  async function openList(s, q, name, hint = '') {
    // A search Gmail cannot answer right now: say so, and stay in Email.
    let got;
    try { got = await deps.gmail.list(q); } catch (e) {
      log('email-list', { fail: e.kind || 'error' });
      if (q === NEW_MAIL) throw e;
      return emailHome(s, `I could not search your email for ${name.replace(/^Messages from /, '')} right now. Please try again in a minute. `);
    }
    const { ids, more } = got;
    log('email-list', { count: ids.length, more }); act(s, 'email');
    if (!ids.length) return emailHome(s, `${name}: no messages. `);
    const n = ids.length;
    const intro = `${name}. ${more ? 'More than ' : ''}${n} message${n === 1 ? '' : 's'}. ${hint}`;
    // Stopped partway through this list last time: offer to go on from there
    // before reading anything.
    const rp = n > 1 ? await resumePoint() : null;
    const at = rp && rp.q === q ? ids.indexOf(rp.id) + (rp.next ? 1 : 0) : -1;
    if (at > 0 && at < n) return menu({ ...s, s: 'eres', ids, nm: name, q, i: at, pg: undefined }, `${intro}Last time you stopped at message ${at + 1}. To continue from there, press 1. To start from the newest, press 2. To go back, press star.`);
    if (late()) return goOn({ ...s, s: n === 1 ? 'msg' : 'elist', ids, i: n === 1 ? 0 : undefined, nm: name, q, pg: n === 1 ? undefined : 0, go: 1 }, intro + 'One moment.');
    if (n === 1) return messageHeader({ ...s, s: 'msg', ids, i: 0, nm: name, q, pg: undefined }, intro);
    return listPage({ ...s, ids, nm: name, q }, 0, intro);
  }

  // A page of up to 6 emails read as a numbered list (an idea from other
  // phone email services): press a number to open one, 7 newer, 8 older,
  // 9 to hear them one after another.
  const PAGE = 6;
  async function listPage(s, pg, intro = '') {
    const from = pg * PAGE;
    const ids = s.ids.slice(from, from + PAGE);
    const ms = await Promise.all(ids.map((id) => deps.gmail.get(id).catch(() => null)));
    const lines = ms.map((m, j) => m ? `${j + 1}. ${niceFrom(m.from)}, ${dayWord(m.date, now())}. ${niceSubject(m.subject, 14)}.` : `${j + 1}. This one could not load.`).join(' ');
    rememberSenders(ms.filter(Boolean).map((m) => niceFrom(m.from)));
    const last = from + ids.length >= s.ids.length;
    // Heard this page: next time, go on after it. Coming back to the list
    // from a message on this page keeps the spot at that message.
    if (deps.store && s.q && ids.length) {
      const rp = await resumePoint().catch(() => null);
      const was = rp && rp.q === s.q ? s.ids.indexOf(rp.id) : -1;
      if (was < from) deps.store.set('mail-resume', { q: s.q, nm: s.nm, id: ids[ids.length - 1], next: true }, 30 * 24 * 3600).catch(() => {});
    }
    const keys = `${pg > 0 ? 'For newer ones, press 7. ' : ''}${last ? 'To hear them one after another, press 9. ' : 'For the next ones, one at a time, press 9. To hear the next 6 as a list, press 8. '}To go back, press star.`;
    // The keys first, so the caller does not wait through the whole list.
    return menu({ ...s, s: 'elist', pg, i: undefined, k: undefined }, `${intro}Press a number anytime to open one. ${lines} ${keys}`);
  }

  async function resumeKey(s, k) {
    if (k === '*') return emailHome(s);
    if (k === '1') return messageHeader({ ...s, s: 'msg', pg: Math.floor(s.i / PAGE) }, 'Continuing. ');
    if (k === '2') return listPage({ ...s, i: undefined }, 0);
    return menu(s, `That key is not an option. To continue from message ${s.i + 1}, press 1. To start from the newest, press 2. To go back, press star.`);
  }

  async function listKey(s, k) {
    const pg = s.pg || 0;
    if (k === '*') return emailHome(s);
    if (k === '7') return pg > 0 ? listPage(s, pg - 1) : listPage(s, 0, 'These are the newest. ');
    if (k === '8') return (pg + 1) * PAGE < s.ids.length ? listPage(s, pg + 1) : listPage(s, pg, 'There are no older ones here. ');
    // 9 goes on after the emails just read, one at a time, not from the top.
    if (k === '9') {
      const next = (pg + 1) * PAGE;
      if (next < s.ids.length) return messageHeader({ ...s, s: 'msg', i: next, pg: pg + 1 }, 'Continuing after those. ');
      return messageHeader({ ...s, s: 'msg', i: pg * PAGE });
    }
    const i = pg * PAGE + Number(k) - 1;
    if (/^[1-6]$/.test(k) && i < s.ids.length) return messageHeader({ ...s, s: 'msg', i });
    return listPage(s, pg, 'That key is not an option. ');
  }

  async function messageHeader(s, intro = '') {
    const m = await deps.gmail.get(s.ids[s.i]);
    log('email-open', { index: s.i });
    const canAtt = m.attachments.length && deps.gmail.attachment;
    const att = m.attachments.length ? ` It has ${m.attachments.length} attachment${m.attachments.length === 1 ? '' : 's'}: ${m.attachments.slice(0, 3).map(fileLabel).join(', ')}.${canAtt ? ' To hear it, press 8.' : ''}` : '';
    if (deps.store && s.q) deps.store.set('mail-resume', { q: s.q, nm: s.nm, id: s.ids[s.i] }, 30 * 24 * 3600).catch(() => {});
    const gate = require('./connectors/redact').hasGateCode(m.text) ? ' This email has a gate code. To hear it, press 2.' : '';
    const text = `${intro}Message ${s.i + 1} of ${s.ids.length}. From ${niceFrom(m.from)}, ${dayWord(m.date, now(), true)}. ${niceSubject(m.subject)}.${att}${gate} ` + msgPrompt();
    return menu({ ...s, ai: undefined }, text);
  }

  // An open email: the three most used choices, the rest on 0. The keys
  // are the same on every email; reply and forward tell how to turn them on
  // when the email script cannot do them yet.
  // Keys in the order they are used most: the summary first, then the
  // whole email, then moving between emails (3 next, 4 back, 5 again).
  const msgPrompt = () => `For a summary, press 1. To hear it all, press 2. For the next message, press 3. To reply, press 6. For more choices, press 0. To go back, press star.`;
  const msgAll = (att) => `For a summary, press 1. To hear it all, press 2. For the next message, press 3. For the previous one, press 4. To repeat, press 5. To reply, press 6. To forward, press 7.${att ? ' For the attachment, press 8.' : ''} To go back, press star.`;

  async function msgHelp(s) {
    let att = false;
    try { const m = await deps.gmail.get(s.ids[s.i]); att = !!(m.attachments.length && deps.gmail.attachment); } catch { att = false; }
    return menu(s, 'All choices. ' + msgAll(att) + ' Your messages stay unread.');
  }

  // ---------- reply by voice (sent only after the caller presses 1) ----------
  const LISTEN = { input: 'dtmf speech', timeout: 6, speechTimeout: 'auto' };
  async function replyHeard(s, k, said) {
    if (k === '*') return messageHeader({ ...s, s: 'msg' }, 'Not sent. ');
    const text = String(said || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (!text) return menu(s, 'I did not hear anything. Say your reply now, or press star to cancel.', LISTEN);
    log('email-reply', { step: 'heard' });
    return menu({ ...s, s: 'rconf', d: text }, `Your reply: ${text}. To send it, press 1. To say it again, press 2. To cancel, press star.`);
  }
  async function replyConfirm(s, k) {
    if (k === '2') return menu({ ...s, s: 'reply', d: undefined }, 'Say your reply now.', LISTEN);
    if (k !== '1' || !s.d) return messageHeader({ ...s, s: 'msg', d: undefined }, 'Not sent. ');
    try {
      await deps.gmail.reply(s.ids[s.i], s.d);
      log('email-reply', { step: 'sent' }); act(s, 'sent');
      return messageHeader({ ...s, s: 'msg', d: undefined }, 'Your reply was sent. ');
    } catch (e) {
      log('email-reply', { step: 'failed', kind: e.kind || 'internal' });
      return messageHeader({ ...s, s: 'msg', d: undefined }, e.kind === 'old-script' ? 'Replying needs the new email script. Update it on your website, on the Connections page. ' : 'Sorry, the reply did not go through. ');
    }
  }

  async function messageKey(s, k) {
    switch (k) {
      case '1': {
        const m = await deps.gmail.get(s.ids[s.i]);
        const sum = await deps.summarize(m);
        log('email-summary', { ai: sum.ai });
        return menu(s, `Summary. ${speakNumbers(sum.text)} ` + msgPrompt());
      }
      case '2': return render({ ...s, s: 'read', k: 0 });
      case '3': return s.i + 1 < s.ids.length ? messageHeader({ ...s, i: s.i + 1 }) : menu(s, 'That was the last message. ' + msgPrompt());
      case '4': return s.i > 0 ? messageHeader({ ...s, i: s.i - 1 }) : menu(s, 'This is the first message. ' + msgPrompt());
      case '5': return messageHeader(s);
      case '6': {
        if (!canReply()) return menu(s, 'Replying needs the email script from your website. ' + msgPrompt());
        const m = await deps.gmail.get(s.ids[s.i]);
        return menu({ ...s, s: 'reply' }, `Reply to ${m.from}. Say your reply after the tone, then stop talking. To cancel, press star.`, LISTEN);
      }
      case '8': {
        const m = await deps.gmail.get(s.ids[s.i]);
        if (!m.attachments.length || !deps.gmail.attachment) return menu(s, 'This message has no attachment I can open. ' + msgPrompt());
        const n = (s.ai || 0) % m.attachments.length;
        let out = 'I could not open that attachment.';
        try { const a = await deps.gmail.attachment(s.ids[s.i], n); out = await deps.describe(a); } catch (e) { log('email-attachment', { kind: e.kind || 'internal' }); if (e.kind === 'old-script') out = 'Opening attachments needs the new email script. Update it on your website, on the Connections page.'; }
        log('email-attachment', { n });
        const more = m.attachments.length > 1 ? ` For the next attachment, press 8 again.` : '';
        return menu({ ...s, ai: n + 1 }, `Attachment ${n + 1} of ${m.attachments.length}, ${fileLabel(m.attachments[n])}. ${out}${more} ` + msgPrompt());
      }
      case '7': return canForward() ? forwardMenu(s) : menu(s, 'Forwarding needs the new email script. Update it on your website, on the Connections page. ' + msgPrompt());
      case '*': return s.pg !== undefined && s.ids.length > 1 ? listPage(s, s.pg) : emailHome(s);
      default: return menu(s, 'That key is not an option. ' + msgPrompt());
    }
  }

  const READ_KEYS = 'While I read: 1 pauses, 3 next message, 4 goes back a part, 5 repeats it, 6 skips ahead, 7 slower, 9 faster, star stops.';

  async function readPart(s) {
    const m = await deps.gmail.get(s.ids[s.i]);
    const parts = chunk(speakNumbers(m.text, { gate: true }));
    if (s.k >= parts.length) {
      return menu({ ...s, s: 'msg', k: undefined }, 'End of message. ' + msgPrompt());
    }
    const first = s.k === 0 ? 'Reading. Press 0 for reading keys. ' : '';
    log('email-read', { part: s.k, of: parts.length });
    // Short timeout: with no key, the next part follows automatically.
    return T.response(T.gather(speak(s, first + parts[s.k]) + T.pause(1), { action: url({ ...s, s: 'read' }), numDigits: 1, timeout: 1, actionOnEmptyResult: true }));
  }

  async function readKey(s, k) {
    switch (k) {
      case '1': return menu({ ...s, s: 'paused' }, 'Paused. Press 1 to continue, or star for message options.', { timeout: 30 });
      case '4': return readPart({ ...s, k: Math.max(0, s.k - 1) });
      case '5': return readPart(s);
      case '6': return readPart({ ...s, k: s.k + 1 });
      case '7': return readPart({ ...s, r: Math.max(0, (s.r ?? 2) - 1) });
      case '9': return readPart({ ...s, r: Math.min(3, (s.r ?? 2) + 1) });
      case '2': case '3': return s.i + 1 < s.ids.length ? messageHeader({ ...s, s: 'msg', i: s.i + 1, k: undefined }) : menu({ ...s, s: 'msg' }, 'That was the last message. ' + msgPrompt());
      case '*': return menu({ ...s, s: 'msg', k: undefined }, msgPrompt());
      default: return readPart(s);
    }
  }

  // ---------- search by sender ----------
  async function startSearch(s) {
    const favs = (cfg.favoriteSenders || []).slice(0, 8);
    const favText = favs.map((f, i) => `${f.name}: press ${i + 1}.`).join(' ');
    if (cfg.speech) {
      // The people who wrote lately and the address book, so names are heard right.
      const [names, recent] = await Promise.all([myNames().catch(() => []), recentSenders()]);
      return menu({ ...s, s: 'search' }, `Emails from someone. ${favs.length ? favText + ' Or say' : 'Say'} the sender's name after the tone. To go back, press star.`, { input: 'dtmf speech', timeout: 6, hints: hintsOf(recent, names) || undefined });
    }
    if (!favs.length) return emailHome(s, 'Your address book is empty. Add people on your website, under Settings. ');
    return menu({ ...s, s: 'search' }, `Emails from someone. ${favText} To go back, press star.`);
  }

  async function searchKey(s, k, speech) {
    if (k === '*') return emailHome(s);
    const favs = cfg.favoriteSenders || [];
    let who = null;
    if (k && favs[Number(k) - 1]) who = favs[Number(k) - 1];
    else if (speech && (cfg.speech || s.sk)) {
      // Someone you know whose name sounds like it: search their address.
      const said = speech.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
      const known = [...favs, ...(await getBook().catch(() => [])).filter((x) => x.email)];
      const like = known.filter((x) => x.email && String(x.name || '').toLowerCase().split(/\s+/).some((w) => w.length >= 3 && said.some((v) => soundsLike(v, w))));
      who = like.length === 1 ? { name: like[0].name, email: like[0].email } : { name: speech.slice(0, 60), q: speech.replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 60) };
    }
    if (!who) return startSearch(s);
    const q = `from:(${who.email || who.q || who.name})`;
    log('email-search', { kind: k ? 'favorite' : 'speech' });
    return openList({ ...s, s: 'emenu' }, q, `Messages from ${who.name}`);
  }

  // ---------- weather (National Weather Service, free) ----------
  // Any US ZIP code typed on the keypad; "1" alone means the saved home.
  const WX_PROMPT = 'For more days, press 1. For earlier days, press 4. To repeat, press 5. For a different ZIP code, press 7. For more choices, press 0. To go back, press star.';
  const WX_ALL = 'All choices. For more days, press 1. For the markets and dollar rates, press 2. For earlier days, press 4. To repeat, press 5. For a different ZIP code, press 7. To go back, press star.';
  const ZIP_OPTS = { numDigits: 5, finishOnKey: '#', timeout: 10 };

  function zipPrompt() {
    const home = deps.weather && deps.weather.home;
    return 'Enter a 5 digit ZIP code.' + (home ? ` For ${home.name}, press 1 then pound.` : '') + ' To go back, press star.';
  }

  function startWeather(s, pre = 'Weather. ') {
    if (!deps.weather) return menu({ ...s, s: 'info' }, 'Weather is not available. To go back, press star.');
    const when = s.wd && s.wd !== 'today' ? `The weather ${/^(sunday|monday|tuesday|wednesday|thursday|friday|saturday|shabbos|shabbat)$/.test(s.wd) ? 'on ' : ''}${s.wd}. ` : '';
    return menu({ ...s, s: 'wxzip', z: undefined, p: undefined }, pre + when + zipPrompt(), ZIP_OPTS);
  }

  function weatherPlace(s) {
    if (s.z === 'h') return deps.weather.home;
    return lookupZip(s.z);
  }

  async function weatherZipKey(s, k) {
    if (k === '*') return backOne({ ...s, z: undefined }, (x) => todayMenu(x));
    if (k === '1' && deps.weather.home) return weatherDay({ ...s, s: 'wx', z: 'h', p: 0 });
    if (!/^\d{5}$/.test(k)) return menu(s, 'A ZIP code has 5 digits. ' + zipPrompt(), ZIP_OPTS);
    if (!lookupZip(k)) {
      log('weather-zip', { found: false });
      return menu(s, `I could not find ZIP code ${sayDigits(k)}. ` + zipPrompt(), ZIP_OPTS);
    }
    log('weather-zip', { found: true });
    return weatherDay({ ...s, s: 'wx', z: k, p: 0 }, await saveHomeZip(k));
  }
  // The day asked for out loud ("tomorrow") is kept through the ZIP code.
  async function weatherDay(s, pre = '') {
    if (!s.wd) return weatherPage(s, false, pre);
    const place = weatherPlace(s);
    const list = place ? await deps.weather.forecast(place.lat, place.lon) : null;
    return weatherPage({ ...s, wd: undefined, p: list ? dayIndex(list, s.wd) : 0 }, true, pre);
  }

  async function weatherPage(s, first = false, pre = '') {
    const place = weatherPlace(s);
    if (!place) return startWeather(s);
    const list = await deps.weather.forecast(place.lat, place.lon);
    const p = Math.max(0, Math.min(s.p || 0, list.length - 1));
    const page = list.slice(p, p + 2).map(speakPeriod).join('. ');
    const where = p === 0 || first ? `Weather for ${place.name}. ` : '';
    const end = p + 2 >= list.length ? ' That is the last forecast. ' : ' ';
    log('weather', { page: p });
    return menu({ ...s, p }, `${pre}${where}${page}.${end}${WX_PROMPT}`);
  }

  async function weatherKey(s, k) {
    const place = weatherPlace(s);
    if (!place) return startWeather(s);
    const list = await deps.weather.forecast(place.lat, place.lon);
    switch (k) {
      case '1': return s.p + 2 < list.length ? weatherPage({ ...s, p: s.p + 2 }) : menu(s, 'That is the last forecast. ' + WX_PROMPT);
      case '4': return s.p > 0 ? weatherPage({ ...s, p: s.p - 2 }) : menu(s, 'This is the first forecast. ' + WX_PROMPT);
      case '2': return marketsSay({ ...s, p: undefined, z: undefined });
      case '5': return weatherPage(s);
      case '7': return startWeather(s, '');
      case '*': return todayMenu({ ...s, p: undefined, z: undefined });
      default: return menu(s, 'That key is not an option. ' + WX_PROMPT);
    }
  }

  // ---------- ask anything and find a phone number (main menu 8) ----------
  // The question and answer stay in Sync for this call only (10 minutes),
  // never in the call's URL or the logs. No limit on questions: about 1
  // cent a question at most, plus 2 cents for the voice. (The AI account is
  // paid ahead, so it can never spend more than what is in it.)
  const ASK_KEY = (s) => 'ask:' + s.c;
  const asksKey = () => 'asks:' + lettersKey().slice(8);
  const ASK_SAY = { input: 'dtmf speech', timeout: 8, speechTimeout: 'auto' };
  // A conversation, like a chat: after each answer the caller just talks
  // on, with no key to press. The last 10 questions and answers are kept
  // for context; the conversation is erased when the caller goes back,
  // presses 1 for a new one, or within 10 minutes after hanging up.
  const ASK_REMEMBER = 10;
  const ASK_LISTEN = { input: 'dtmf speech', timeout: 8, speechTimeout: 'auto' };
  const ASK_KEYS = 'Just ask your next question, or say what you want done. To hear the answer again, press 5. To go back, press star.';
  // Said in the middle of a conversation, these are done, not answered.
  const ASK_DO = /^(call|email|writemail|mailfrom|letter|car|directions|shop|list|unlist|bestprice|orders|packages|balance|money|book|chat|hangup|main|flights|outings|agent|alerts)$/;
  // Built in, so never the AI, even said as a question (owner, T2).
  const ASK_BUILTIN = /^(bestprice|zmanim|minyan|weather|markets|news|today|holiday|clock|secret|trick|dont|cant|help|operator|nearby|support|jumble)$/;
  const askForget = (s) => (deps.store && deps.store.del ? deps.store.del(ASK_KEY(s)).catch(() => {}) : null);
  // ---------- contact a company without logging in (src/support.js) ----------
  const support = require('./support').createSupport({ log });
  const sctx = {
    menu, connect,
    store: deps.store,
    sendEmail: (to, subject, text) => deps.gmail.send(to, subject, text),
    canChat: CHAT_ON,
    canCall: () => !!cfg.connect && DESK,
    canEmail: () => !!(deps.gmail && deps.gmail.send && deps.store),
    openChat: async (s, name, url) => { await deps.store.set(WCQ(s), { q: name, url }, 900); return chatOkKey({ ...s, s: 'wcok' }, '1'); },
    webChat: (s, name) => (CHAT_ON() ? chatHeard({ ...s, s: 'wc' }, name, '') : askMenu(s, 'Website chat is not set up yet. ')),
    webPhone: (s, name) => phoneHeard({ ...s, s: 'pfsay' }, name, ''),
    back: (s) => askMenu(s),
    today: () => new Date(now()).toISOString().slice(0, 10),
  };
  // Calls and contacts (main menu 4). Questions are for the assistant (8).
  function askMenu(s, pre = '') {
    return menu({ ...s, s: 'ask', pk: undefined }, pre + `Calls and contacts. To call a business, press 1. To find a business phone number, press 2. To reach a company by chat, phone or email, without logging in, press 3. For your address book, press 4. To go back, press star.`);
  }
  async function askMenuKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main' });
    if (k === '1') return phoneSay(s);
    if (k === '2') return phoneSay({ ...s, pk: 'f' });
    if (k === '3') return support.ask(s, sctx);
    if (k === '4') return bookMenu(s);
    return askMenu(s, 'That key is not an option. ');
  }
  function askSay(s, pre = '') {
    if (!deps.ask || !deps.store) return render(mainOf(s));
    return menu({ ...s, s: 'asksay' }, pre + 'Go ahead, I am listening.', { ...ASK_SAY, hints: hintsOf(ASK_HINTS, (require('./speech-hints').zmanim || []).slice(0, 80), (require('./speech-hints').shabbos || []).slice(0, 80)) });
  }
  async function askHeard(s, speech, k) {
    if (k === '*') { await askForget(s); return backOne(s); }
    if (!speech) return askSay(s, 'I did not hear you. ');
    if (decency.badText(speech)) { log('decency', { what: 'ask' }); return askSay(s, 'I am sorry, I cannot help with that on this line. You can ask me anything else. '); }
    const ready = require('./howto').spoken(speech);
    if (ready) { log('ask', { step: 'ready' }); return menu({ ...s, s: 'askans' }, `${ready.a} To ask something else, just talk. To go back, press star.`, ASK_LISTEN); }
    const pq = shopPhone && shopPhone.infoSaid ? await shopPhone.infoSaid({ ...s }, ctx, speech) : null;
    if (pq) { log('ask', { step: 'product' }); return pq; }
    const prev = (await deps.store.get(ASK_KEY(s)).catch(() => null)) || {};
    await deps.store.set(ASK_KEY(s), { hist: prev.hist || [], n: prev.n || 0, q: speech.slice(0, 500) }, 600);
    log('ask', { step: 'heard' });
    // Say the question back, so the caller knows it was heard right (owner, Dec 29: it should always reflect the question).
    // Not sure of the words: star right after it fixes them (owner, Jan 1).
    const echo = echoAsk(speech);
    // (The words came with the request before this one.)
    if (!curConf) { const d = await deps.store.get('said:' + s.c).catch(() => null); if (d && d.c && require('./fixword').norm(speech).includes(d.t.slice(-12))) curConf = d.c; }
    if (echo && curConf > 0 && curConf < 0.7) return goOnWait({ ...s, s: 'askrun', go: 1 }, 'One moment, I am looking that up.', echo.trim());
    return goOnWait({ ...s, s: 'askrun', go: 1 }, `${echo}One moment, I am looking that up.`);
  }
  // 'what time is my flight' -> 'You asked: what time is your flight. ' (short questions only).
  function echoAsk(q) {
    let t = String(q || '').replace(/[?.!]+$/, '').replace(/\s+/g, ' ').trim();
    const n = t.split(' ').length;
    if (!t || n < 2 || n > 18 || /\d{4,}/.test(t)) return '';
    t = t.replace(/\bI am\b/g, 'you are').replace(/\bI'm\b/gi, 'you are').replace(/\bam I\b/gi, 'are you').replace(/\bmy\b/gi, 'your').replace(/\bme\b/gi, 'you').replace(/\bI\b/g, 'you');
    return `You asked: ${t.charAt(0).toLowerCase() + t.slice(1)}. `;
  }
  async function askRun(s) {
    const d = (await deps.store.get(ASK_KEY(s)).catch(() => null)) || {};
    if (!d.q) return askSay(s);
    const left = Math.max(3000, 8800 - (Date.now() - started));
    const r = await deps.ask(d.q, { history: d.hist || [], place: cfg.homeName || '', now: now(), timeoutMs: left });
    log('ask', { step: 'answered', ok: !!r.ok, searches: r.searches || 0, blocked: !!r.blocked, slow: !!r.slow });
    if (r.ok) {
      deps.store.get(asksKey()).then((n) => deps.store.set(asksKey(), (Number(n) || 0) + 1, 40 * 24 * 3600)).catch(() => {});
    }
    const n = (d.n || 0) + 1;
    const hist = (r.ok && !r.blocked ? [...(d.hist || []), { q: d.q, a: r.text }] : (d.hist || [])).slice(-ASK_REMEMBER);
    await deps.store.set(ASK_KEY(s), { hist, n, a: r.text }, 600);
    if (!r.ok && r.pay) return menu({ ...s, s: 'askans' }, r.text + ' To go back, press star.', ASK_LISTEN);
    return menu({ ...s, s: 'askans' }, r.text + (n === 1 ? ' To continue, just talk. To go back, press star.' : ''), ASK_LISTEN);
  }
  async function askAnswerKey(s, k, speech = '') {
    if (k === '*') { await askForget(s); return backOne(s); }
    // The next thing said in the conversation: "call ShopRite" is done; a
    // question is answered, with what came before.
    if (speech && !k) {
      const it = intent.rules(speech);
      if (it.do === 'repeat') return askAnswerKey(s, '5');
      if (ASK_BUILTIN.test(it.do || '') && !it.guess) return sayHeard({ ...s, s: 'say' }, speech, '');
      if (ASK_DO.test(it.do || '') && !/^(what|who|why|how|when|where|which|is|are|can|could|does|do|did|will|would|should|tell me|explain)\b/i.test(speech.trim()) || it.do === 'hangup' || it.do === 'main') return sayHeard({ ...s, s: 'say' }, speech, '');
      return askHeard({ ...s, s: 'asksay' }, speech, '');
    }
    if (k === '1' || k === '3') { await askForget(s); return askSay(s, 'New conversation. '); }
    const d = (await deps.store.get(ASK_KEY(s)).catch(() => null)) || {};
    if (k === '5') return menu(s, (d.a || 'I do not have an answer to repeat.') + ' Just ask your next question. To go back, press star.', ASK_LISTEN);
    if (!k) return menu(s, 'Please ask your next question, or press star to go back.', ASK_LISTEN);
    return menu(s, 'That key is not an option. ' + ASK_KEYS, ASK_LISTEN);
  }
  // Phone number finder: Google Maps near home and anywhere, then the web
  // for a company that is not in one place (an airline, a bank, an online
  // store). What the caller said stays in Sync for this call only.
  const PF_KEY = (s) => 'pfq:' + s.c;
  function phoneSay(s, pre = '') {
    if (!deps.directions || !deps.directions.lookup) return menu({ ...s, s: 'pfsay', pn: undefined }, pre + 'Finding a phone number by name needs Google Maps, on your website, on the Connections page. To go back, press star.');
    const find = s.pk === 'f';
    return menu({ ...s, s: 'pfsay', pn: undefined }, pre + (find
      ? `Find a phone number. Say the business name. Add the town if you know it, like Main Street Pharmacy in Monsey. For a company that is not in one place, like an airline or a bank, just say its name.${deps.directions && deps.directions.startBiz ? ' To find who a phone number belongs to, press 1.' : ''} To go back, press star.`
      : 'Call a business. Say its name, like Main Street Pharmacy in Monsey. To go back, press star.'), { ...ASK_SAY, input: 'dtmf speech', numDigits: 1, hints: BUSINESS_HINTS });
  }
  // What was said to the phone finder, cleaned (owner, Dec 24): "first
  // name Moshe, last name Klein" is one person's name, and "find the
  // number for" is not part of the name.
  function finderWords(t) {
    return String(t || '').replace(/\bfirst name\s+(?:is\s+)?/i, '').replace(/[,.]?\s*\b(?:and\s+)?(?:the\s+|his\s+|her\s+)?last name\s+(?:is\s+)?/i, ' ')
      .replace(/^(?:please\s+)?(?:can you\s+)?(?:find|look up|lookup|search for|i(?:'m| am) looking for)\s+(?:me\s+)?(?:the\s+)?(?:phone\s+)?(?:number\s+(?:for|of)\s+)?/i, '')
      .replace(/^(?:the\s+)?(?:phone\s+)?number\s+(?:for|of)\s+/i, '').replace(/[?.!]+$/, '').replace(/\s+/g, ' ').trim();
  }
  // A question to Dialjet, not a name ("do you only know businesses?").
  const FINDER_Q = /^(?:do|does|can|could|are|is|will|would|what|which|how|why|who)\s+(?:you|it|dialjet|this|i)\b/i;
  const PEOPLE_LINE = "I find phone numbers for businesses, shuls, offices and other places, from Google Maps and the web. I cannot look up a person's home or cell phone number, because those are private. Dialjet can call businesses by name. To call a person, please dial them from your own phone. ";
  const BIZ_WORD = /\b(pharmacy|drug|store|shop|market|supermarket|bakery|pizza|restaurant|cafe|grill|deli|butcher|bank|school|yeshiva|shul|synagogue|office|clinic|doctor|dr|dentist|hospital|center|centre|inc|llc|corp|company|services?|cleaners|salon|repair|auto|motors|hardware|supply|supplies|plumbing|plumber|electric|electrician|insurance|realty|law|lawyer|attorney|hotel|travel|agency|club|gym|studio|library|airport|station|taxi|cab|car service|transportation|seforim|judaica|furniture|appliances?|optical|optician|vision|urgent care|lab|labs|fitness|camp|hall|catering|caterer|wigs?|sheitels?)\b/i;
  // The owner's own directory ("411", src/directory.js): his own files in his
  // own storage. Read the matches, never dial them. Only the count is logged.
  const directory = require('./directory');
  let dirLoaded = false;
  const townSaid = (sp) => { const mm = String(sp || '').toLowerCase().replace(/[?.!]+$/, '').match(/\b(?:in|from)\s+([a-z][a-z .'-]{2,30})$/); return mm ? mm[1].trim() : ''; };
  async function dirAnswer(s, name, town, person) {
    if (!deps.store) return null;
    const idx = await deps.store.get(directory.KEY).catch(() => null);
    dirLoaded = !!(idx && idx.sizes);
    if (!dirLoaded) return null;
    const nm = String(name || '').replace(/\s+(?:in|from)\s+[a-z][a-z .'-]{2,30}$/i, '').replace(/'s$/i, '');
    const hits = await directory.find(deps.store, nm, town).catch(() => []);
    if (!hits.length || (!person && !hits.some((h) => h.exact && !h.ad))) return null;
    log('phone-find', { step: 'directory', n: hits.length });
    return menu({ ...s, s: 'main' }, `${directory.speak(hits, nm)} Dialjet does not dial these numbers. ` + MAIN_KEYS);
  }

  async function dirKind(s, said) {
    const m = String(said || '').match(/^(.{2,60}?)(?:\s+(?:in|near|by|from)\s+([a-z][a-z .'-]{2,30}))?$/i);
    if (!m || !directory.kindSaid(m[1])) return null;
    const town = m[2] ? m[2].trim().toLowerCase() : '';
    const r = await directory.findKind(deps.store, m[1], town).catch(() => ({ hits: [] }));
    if (!r.hits || !r.hits.length) return null;
    log('phone-find', { step: 'directory-kind', n: r.hits.length });
    return menu({ ...s, s: 'main' }, `${directory.speakKind(r, town)} Dialjet does not dial these numbers. ` + MAIN_KEYS);
  }

  // Trips from the shared trip list (src/localask.js), read before the AI:
  // "where can we go for chol hamoed", "a museum for kids in Brooklyn" (My phone review, Dec 30).
  const TRIP_WORDS = /\b(?:trips?|outings?|day trips?|chol ha ?moed|for (?:the )?kids|with (?:the )?kids|take the kids|rainy day|indoor (?:place|fun)|things to do|places? to go|where can (?:we|i) go)\b/i;
  async function tripLocal(s, said) {
    if (!TRIP_WORDS.test(String(said || ''))) return null;
    let r = null;
    try {
      const home = Number.isFinite(cfg.homeLat) ? { lat: cfg.homeLat, lng: cfg.homeLng } : null;
      r = await require('./localask').answer(String(said), { store: null, now: now(), today: new Date(now()).toISOString().slice(0, 10), tz: cfg.timeZone || 'America/New_York', lat: home && home.lat, lng: home && home.lng, home });
    } catch (e) { r = null; }
    const rows = r && Array.isArray(r.rows) ? r.rows.filter((x) => /v=trips/.test(x.to || '')) : [];
    if (!rows.length) return null;
    log('say', { do: 'trips-local', n: rows.length });
    const list = rows.slice(0, 3).map((x, i) => `Number ${i + 1}: ${x.t}, ${x.s}.`).join(' ');
    return menu({ ...s, s: 'main' }, `${r.say.replace(/\s*Call before you go\.?/i, '')} ${list} Prices and hours change, so call before you go. For more trips, say trips. ` + MAIN_KEYS);
  }

  async function phoneHeard(s, speech, k) {
    if (k === '*') return askMenu(s);
    // Find a number, 1: who a phone number belongs to (Google Maps).
    if (k === '1' && s.pk === 'f' && deps.directions && deps.directions.startBiz) return deps.directions.startBiz({ ...s, pk: undefined }, ctx);
    // Calls by name only (owner, Part 9): typed digits are never dialed.
    if (/^\d{2,}$/.test(k)) { log('phone-find', { step: 'digits' }); return phoneSay(s, NAME_ONLY); }
    if (/^\d$/.test(k) && !(k === '1' && s.pk === 'f')) return phoneSay(s, 'That key is not an option. ');
    if (!deps.directions || !deps.directions.lookup) return askMenu(s);
    if (!speech) return phoneSay(s, 'I did not hear a name. ');
    if (is911(speech)) { log('phone-find', { step: 'emergency' }); return askMenu(s, EMERGENCY); }
    if (blocklist.blockedName(speech)) { log('decency', { what: 'blocked-line' }); return askMenu(s, blocklist.SAY); }
    const saidNum = spokenNumber(speech);
    if (saidNum) { log('phone-find', { step: 'said-digits' }); return blocklist.blockedNumber(saidNum) || decency.badNumber(saidNum) ? askMenu(s, blocklist.SAY) : phoneSay(s, NAME_ONLY); }
    if (decency.badText(speech) || decency.badName(speech)) { log('decency', { what: 'phone-find' }); return askMenu(s, s.pk === 'f' ? 'I am sorry, I cannot help with that on this line. ' : blocklist.SAY); }
    // "yes", "no", "thank you": not a business name. Ask again.
    if (/^(?:(?:yes|yeah|yep|yup|no|nope|nah|ok(?:ay)?|sure|thank you|thanks|hello|hi|um+|uh+|right|correct|great|good|fine)\b[ ,.!]*){1,3}(?:very much|so much)?$/i.test(speech.trim())) {
      log('phone-find', { step: 'filler' });
      return phoneSay(s, 'Please say the name of the business or person you want to call. ');
    }
    // A question about Dialjet is answered, not searched for.
    const cleaned = finderWords(speech);
    if (FINDER_Q.test(cleaned)) {
      log('phone-find', { step: 'question' });
      return phoneSay(s, PEOPLE_LINE + 'Now, say the name of a business. ');
    }
    if (cleaned) speech = cleaned;
    // Someone in the address book ("call ShopRite"): call them, no search.
    const who = speech.replace(/^(?:please )?(?:call|phone|dial|ring|get me|connect me (?:to|with))\s+/i, '');
    const want = normName(who);
    if (want) {
      const words = want.split(' ');
      const saved = await savedPhones().catch(() => []);
      // The whole saved name, or one word said that is part of a saved name
      // ("Mom", "Shloimy"); never a business that only shares a word.
      if (saved.some((x) => normName(x.name) === want || (words.length === 1 && want.length > 1 && normName(x.name).split(' ').includes(want)))) return callByName(s, who);
    }
    // Someone the owner saved in My phone ("the number of Mendy Klein"):
    // read their number, never dial it, no search.
    if (deps.store && want && want.split(' ').length <= 3 && !BIZ_WORD.test(who)) { const mine = await organizer.findPerson({ ...s, s: 'main' }, who, true).catch(() => null); if (mine) { log('phone-find', { step: 'saved-person' }); return mine; } }
    if (deps.store && want) { const fromDir = await dirAnswer(s, who, '', false); if (fromDir) return fromDir; }
    // "A plumber in Lakewood": that kind of business in the owner's own directory.
    if (deps.store && want) { const fromKind = await dirKind(s, who); if (fromKind) return fromKind; }
    log('phone-find', { step: 'heard' });
    // A help line, a government program or an account ("Trump Account
    // customer service", "Social Security"): not a place on the map. Its
    // official number is on the web.
    const org = PF_ORG.test(speech) && !/\b(in|near)\s+[a-z]/i.test(speech);
    let found = [];
    // "Greenbaum Pharmacy in Monsey": the name, and the town to search
    // near (owner, Dec 24). The town is not part of the name.
    let name = speech; let town = null;
    const tw = speech.match(/^(.{2,70}?)\s+(?:in|near|by|on)\s+([a-z][a-z .'-]{2,50})$/i);
    if (tw) {
      let home = null;
      try { home = await taxiArea(); } catch { /* no home */ }
      const hz = home ? nearestZip(home.lat, home.lng) : null;
      town = findTown(tw[2], hz ? hz.state : '');
      if (town) name = tw[1].trim();
    }
    if (!org || !deps.ask || !deps.store) {
      // The town goes in the search words; distances stay from home.
      let area = null;
      try { area = await taxiArea(); } catch { /* search without it */ }
      found = (await deps.directions.lookup(town ? `${name} ${town.city} ${town.state}` : speech, area || {})).filter((f) => /^\d{10}$/.test(f.number)).slice(0, 5);
      // Only places whose name shares a word with what was said: a random
      // store near home is not the answer.
      const said = normName(name.replace(/\b(?:in|near|on|at)\s+.*$/i, '')).split(' ').filter((w) => w.length > 2 && !PF_STOP.has(w));
      if (said.length && deps.ask && deps.store) found = found.filter((f) => said.some((w) => normName(f.name).includes(w)));
    }
    log('phone-find', { found: found.length, org });
    // A big company said without a town (like Google or Verizon) gives
    // offices far away; its customer service number is on the web.
    const far = found.length && found.every((f) => f.miles === null || f.miles === undefined || f.miles > 40);
    if (far && !town && !/\b(in|on|at|near)\b/i.test(speech) && deps.ask && deps.store) found.length = 0;
    // Not on the map, and it sounds like a person's name (two or three
    // words, no business word): say plainly that private numbers are not
    // looked up, instead of searching the web for a company by that name.
    const words = name.split(/\s+/).filter(Boolean);
    if (!found.length && !org && words.length >= 2 && words.length <= 3 && !/\d/.test(name) && !BIZ_WORD.test(name)) {
      log('phone-find', { step: 'person' });
      return phoneSay(s, `I did not find a business called ${name.slice(0, 60).replace(/\b[a-z]/g, (c) => c.toUpperCase())}${town ? ` in ${town.city}` : ''}. If that is a person, ${PEOPLE_LINE.replace(/^I find[^.]*\. /, '').replace(/^I cannot/, 'I cannot')}If it is a business, say its name and the town again. `);
    }
    if (!found.length) {
      if (deps.ask && deps.store) {
        await deps.store.set(PF_KEY(s), { q: speech.slice(0, 200) }, 600).catch(() => {});
        return goOn({ ...s, s: 'pfweb', go: 1 }, org ? 'One moment, please, while I look up the official number.' : 'One moment, please, while I keep looking.');
      }
      return phoneSay(s, 'I could not find a phone number for that. Try saying the name and the town again. ');
    }
    return phoneList({ ...s, s: 'pf', pn: found.map((f) => ({ n: f.name, w: f.where, p: f.number, o: f.openNow, m: f.miles === null || f.miles > 40 ? undefined : Math.round(f.miles * 10) / 10 })) });
  }
  // The web answer: the company's own customer service number.
  const PF_ORG = /\b(customer service|customer support|support line|help ?line|hot ?line|toll free|program|account|accounts|government|agency|department|federal|irs|social security|medicare|medicaid|dmv|motor vehicles?|passport|unemployment|insurance|credit card|airlines?)\b/i;
  const PF_STOP = new Set(['the', 'and', 'for', 'phone', 'number', 'customer', 'service', 'store', 'shop', 'call', 'please', 'main', 'office', 'company']);
  async function phoneWeb(s) {
    const d = (await deps.store.get(PF_KEY(s)).catch(() => null)) || {};
    if (!d.q) return phoneSay(s);
    const left = Math.max(3000, 8800 - (Date.now() - started));
    const r = await deps.ask(`What is the official customer service phone number for: ${d.q}? It may be a company, a bank, a government program or agency, or an account program. Use web search and give the number from the official website (the company's own site, or a .gov site for a government program). Never guess a number. Reply in one short sentence with the official name and the phone number written as digits, like 800-555-1234. If you cannot find an official number, say so.`, { place: cfg.homeName || '', now: now(), timeoutMs: left });
    const m = String(r.text || '').replace(/\b1[-. ]?(?=\(?\d{3})/g, '').match(/\(?(\d{3})\)?[-. ]?(\d{3})[-. ]?(\d{4})\b/);
    log('phone-find', { step: 'web', found: !!m });
    if (m && (decency.badText(r.text) || decency.badName(d.q))) return askMenu(s, 'I am sorry, I cannot help with that on this line. ');
    // AI, chatbot, chat and dating lines found on the web are never offered (Part 9d).
    if (m && (blocklist.blockedNumber(m[1] + m[2] + m[3]) || decency.badNumber(m[1] + m[2] + m[3]) || /\b(chat ?bot|a\.?i\.? (assistant|chat|line)|chatgpt|artificial intelligence)\b/i.test(r.text))) { log('decency', { what: 'web-line' }); return askMenu(s, blocklist.SAY); }
    if (!m) return phoneSay(s, 'I could not find an official phone number for that. Try saying it another way. ');
    const name = d.q.replace(/\b(phone|number|customer service|the)\b/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'That company';
    return phoneList({ ...s, s: 'pf', pn: [{ n: name, w: 'please check that it is right', p: m[1] + m[2] + m[3] }] });
  }
  function phoneList(s, pre = '') {
    // Every number offered is checked against the blocked lines (Part 9d).
    const pn = (s.pn || []).filter((f) => !blocklist.blockedNumber(f.p) && !decency.badNumber(f.p) && !blocklist.blockedName(f.n));
    if (!pn.length) return askMenu({ ...s, pn: undefined }, blocklist.SAY);
    if (pn.length !== (s.pn || []).length) s = { ...s, pn };
    const say = (f, i) => `${i + 1}. ${f.n}, ${f.w}${f.m !== undefined ? `, ${f.m} miles away` : ''}. ${f.o === true ? 'Open now. ' : f.o === false ? 'Closed now. ' : ''}Phone: ${sayPhoneNum(f.p)}.`;
    const call = cfg.connect && s.pn.length > 1 ? 'Press a number anytime to call one. ' : cfg.connect ? 'To call it, press 1. ' : '';
    return menu(s, `${pre}I found ${s.pn.length}. ${call}${s.pn.map(say).join(' ')} To hear them again, press 9. To find another, press 8. To go back, press star.`);
  }
  function phoneKey(s, k) {
    if (k === '*') return askMenu({ ...s, pn: undefined });
    if (k === '8') return phoneSay(s);
    if (k === '9') return phoneList(s);
    const f = (s.pn || [])[Number(k) - 1];
    if (!f) return phoneList(s, 'That key is not an option. ');
    if (!cfg.connect) return phoneList(s, 'Connecting calls is turned off on your website, in Settings. ');
    return connect({ ...s }, f.p, f.n) || phoneList(s, 'I cannot call that number from here. ');
  }
  // ---------- website live chat (src/webchat.js) ----------
  const WC = require('./webchat');
  const WCQ = (s) => 'wcq:' + s.c;
  const WC_MAX_MS = 45 * 60000;
  const WC_KEYS = 'To answer, press 1 and speak. To hear the last message again, press 5. To end the chat, press 9.';
  function chatAsk(s, pre = '') {
    if (!deps.webchat || !deps.ask || !deps.store) return askMenu(s, 'Website chat is not set up yet. It is turned on from your website, on the Connections page. ');
    return menu({ ...s, s: 'wc' }, pre + 'Say the company you want to chat with, like Verizon, Amazon, or your bank. It works only for chats that do not need you to log in.', ASK_SAY);
  }
  async function chatHeard(s, speech, k) {
    if (k === '*') return askMenu(s);
    if (!speech) return chatAsk(s, 'I did not hear a name. ');
    if (decency.badText(speech) || decency.badName(speech)) { log('decency', { what: 'webchat' }); return askMenu(s, 'I am sorry, I cannot help with that on this line. '); }
    await deps.store.set(WCQ(s), { q: speech.slice(0, 80) }, 900);
    log('webchat', { step: 'heard' });
    return goOn({ ...s, s: 'wcfind', go: 1 }, 'One moment, I am finding their chat page.');
  }
  async function chatFind(s) {
    const d = (await deps.store.get(WCQ(s)).catch(() => null)) || {};
    if (!d.q) return chatAsk(s);
    const left = Math.max(3000, 8800 - (Date.now() - started));
    let u = '';
    if (deps.findChat) u = WC.firstUrl(await deps.findChat(d.q, { timeoutMs: left }).catch(() => ''));
    else {
      const r = await deps.ask(`Find the official web page where a customer can start a live chat with a customer service agent for: ${d.q}. It must work without logging in. Use web search. Reply with only the full https address of that page and nothing else. If there is no such page, reply NONE.`, { place: cfg.homeName || '', now: now(), timeoutMs: left });
      u = WC.firstUrl(r && (r.raw || r.text));
    }
    if (u && decency.badName(WC.site(u).replace(/\./g, ' '))) { log('decency', { what: 'webchat-site' }); return askMenu(s, 'I am sorry, I cannot help with that on this line. '); }
    log('webchat', { step: 'find', found: !!u });
    if (!u) {
      // No chat page: offer their phone number from the web instead.
      const sq = String(d.q).replace(/[^\w &'.-]/g, '').slice(0, 60);
      return menu({ ...s, s: 'sru', sq }, `I could not find a chat page for ${sq} that works without logging in. To find their phone number, press 2. To say another name, press 3. To go back, press star.`);
    }
    await deps.store.set(WCQ(s), { ...d, url: u }, 900);
    return menu({ ...s, s: 'wcok' }, `I found a chat page on ${WC.site(u).replace(/\./g, ' dot ')}. To start the chat, press 1. It takes 1 to 2 minutes to open, and agents often take a few minutes to answer. To try another name, press 2. To go back, press star.`);
  }
  async function chatOkKey(s, k) {
    if (k === '*') return askMenu(s);
    if (k === '2') return chatAsk(s);
    if (k !== '1') return menu(s, 'To start the chat, press 1. To try another name, press 2. To go back, press star.');
    const d = (await deps.store.get(WCQ(s)).catch(() => null)) || {};
    if (!d.url) return chatAsk(s);
    const chat = WC.newChat(d.url, d.q, now());
    await deps.store.set('chat:' + chat.id, chat, WC.TTL);
    await deps.store.set('chatping:' + chat.id, now(), WC.TTL);
    const r = await WC.startRunner({ ...deps.webchat, chat, base: cfg.baseUrl });
    log('webchat', { step: 'start', ok: r.ok, status: r.status });
    if (!r.ok) return askMenu(s, r.status === 401 || r.status === 403 || r.status === 404 ? 'GitHub did not accept the chat key. Check it on your website, on the Connections page. ' : 'The chat could not start right now. Please try again in a few minutes. ');
    return chatPause({ ...s, s: 'wcw', wi: chat.id, wo: 0, wt: now(), wq: 0 }, 'Opening the chat. Please hold.');
  }
  // Hold the line a few seconds, then look again.
  function chatPause(s, text) {
    const parts = text ? [speak(s, text)] : [];
    return T.response(...parts, T.pause(4), T.redirect(url({ ...s, go: 1 })));
  }
  async function chatEnd(s, text) {
    if (s.wi) await deps.store.set('chatend:' + s.wi, 1, WC.TTL).catch(() => {});
    log('webchat', { step: 'end' });
    if (s.wb) {
      const c = s.ct || {};
      const clean = { ...s, wb: undefined, wi: undefined, wo: undefined, wt: undefined, wq: undefined, wf: undefined, wl: undefined, fi: undefined };
      if (!c.name) return carMenu(clean, text);
      return menu({ ...clean, s: 'carhow', bh: 1 }, `${text}To call ${c.name}, press 1. ${AGENTS ? 'To get help from one of your agents, press 3. ' : ''}To go back, press star.`);
    }
    return askMenu({ ...s, wi: undefined, wo: undefined, wt: undefined, wq: undefined, wf: undefined, wl: undefined }, text);
  }
  async function chatOut(s) {
    return (await deps.store.get('chatout:' + s.wi).catch(() => null)) || { st: 'opening', out: [] };
  }
  async function chatFailKey(s, k) {
    if (k === '2') return chatAsk(s);
    if (k !== '1') return askMenu(s);
    const q = ((await deps.store.get(WCQ(s)).catch(() => null)) || {}).q;
    if (!q) return phoneSay(s);
    await deps.store.set(PF_KEY(s), { q }, 600).catch(() => {});
    return goOn({ ...s, s: 'pfweb', go: 1 }, 'One moment, I am finding their customer service number.');
  }
  const WHY = { card: 'That website wants a card number, and I never type card numbers.', noform: 'I could not find a booking form on that website that works without logging in.', nochat: "I could not find a chat on this company's website that works without signing in.", login: "This company's chat only works after you sign in, and Dialjet does not sign in to chats.", dead: 'I tried every choice the chat offered, and none of them opened a chat.', robot: 'That website wants to check that I am not a robot, so I cannot use it.', error: 'The chat page did not work.', time: 'The chat page took too long to open.' };
  // Waiting for the chat to open or for the agent; reads new messages.
  async function chatWait(s) {
    if (!s.wi) return askMenu(s);
    const o = await chatOut(s);
    const t = now();
    if ((s.wq || 0) % 5 === 0) deps.store.set('chatping:' + s.wi, t, WC.TTL).catch(() => {});
    if (o.st === 'failed' && !s.wb && deps.ask) {
      log('webchat', { step: 'failed', why: o.why || 'error' });
      return menu({ ...s, s: 'wcfail', wi: undefined, wo: undefined, wt: undefined, wq: undefined, wf: undefined, wl: undefined }, `${WHY[o.why] || WHY.error}${o.why === 'login' ? ' Many big companies, like Amazon, only chat after you log in.' : ''} To call their customer service instead, press 1. To try another company, press 2. To go back, press star.`);
    }
    if (o.st === 'failed') return chatEnd(s, (WHY[o.why] || WHY.error) + ' ');
    if (t - (s.wt || t) > WC_MAX_MS) return chatEnd(s, 'The chat has gone on for 45 minutes, so I ended it. ');
    const out = Array.isArray(o.out) ? o.out : [];
    const fresh = out.slice(s.wo || 0);
    if (s.wb) {
      if (o.st === 'review' && fresh.length) {
        return menu({ ...s, s: 'bkok', wo: out.length, wl: out.length - fresh.length, wq: 0 }, `Here is the booking, as filled in on the website: ${fresh.join(' ').slice(0, 900)} Payment: you pay the driver. To book it, press 1. To hear it again, press 5. To cancel, press 9.`);
      }
      if (o.st === 'closed') {
        const said = fresh.join(' ').slice(0, 900);
        log('webbook', { step: 'done' });
        return chatEnd({ ...s, wo: out.length }, said ? `The website says: ${said} ` : 'The booking was sent. ');
      }
      if (o.st === 'form' && Array.isArray(o.form) && o.form.length && s.wf !== (o.fs || 1)) return chatFormAsk({ ...s, wf: o.fs || 1, fi: 0, wo: out.length });
      if (t - (s.wt || t) > 8 * 60000) return chatEnd(s, 'The website took too long. Nothing was booked. ');
      return chatPause({ ...s, s: 'wcw', wq: (s.wq || 0) + 1, wo: o.st === 'review' ? s.wo : out.length }, (s.wq || 0) % 4 === 3 ? 'Still working on it.' : '');
    }
    if (fresh.length) {
      const said = fresh.join(' ').slice(0, 1200);
      return menu({ ...s, s: 'wcs', wo: out.length, wl: out.length - fresh.length, wq: 0 }, `The chat says: ${said} ${WC_KEYS}`, { timeout: 8 });
    }
    if (o.st === 'form' && Array.isArray(o.form) && o.form.length && s.wf !== (o.fs || 1)) return chatFormAsk({ ...s, wf: o.fs || 1, fi: 0 });
    if (o.st === 'closed') return chatEnd(s, 'The chat has ended. ');
    if (o.st === 'opening') {
      if (t - (s.wt || t) > 4 * 60000) return chatEnd(s, WHY.time + ' ');
      return chatPause({ ...s, s: 'wcw', wq: (s.wq || 0) + 1 }, (s.wq || 0) % 4 === 3 ? 'Still opening the chat.' : '');
    }
    // Ready: wait quietly, and let the caller press a key any time.
    const q = (s.wq || 0) + 1;
    return menu({ ...s, s: 'wcs', wq: q }, q % 6 === 0 ? 'Still waiting for the agent. To speak, press 1. To end the chat, press 9.' : ' ', { timeout: 5 });
  }
  async function chatKey(s, k) {
    if (k === '9' || k === '*') return chatEnd(s, 'The chat is ended. ');
    if (k === '1') return menu({ ...s, s: 'wcsay' }, WC_SAY_TEXT, WC_SAY);
    if (k === '5') {
      const o = await chatOut(s);
      const last = (o.out || []).slice(s.wl || 0, s.wo || 0).join(' ').slice(0, 1200);
      return menu({ ...s, s: 'wcs', wq: 0 }, `${last ? 'The chat said: ' + last + ' ' : 'Nothing from the chat yet. '}${WC_KEYS}`, { timeout: 8 });
    }
    return menu({ ...s, s: 'wcs', wq: 0 }, WC_KEYS, { timeout: 8 });
  }
  // Quick answers on the keypad, for when speaking is hard.
  const QUICK = { 1: 'Yes.', 2: 'No.', 3: 'Thank you.', 4: 'Can I please speak with a person?' };
  const WC_SAY_TEXT = 'Say your message after the tone. Or press 1 for yes, 2 for no, 3 for thank you, 4 to ask for a person.';
  const WC_SAY = { ...ASK_SAY, input: 'dtmf speech', numDigits: 1 };
  async function chatSaid(s, speech, k) {
    if (!speech && QUICK[k]) speech = QUICK[k];
    if (k === '*' || (!speech && k)) return chatWait({ ...s, s: 'wcs' });
    if (!speech) return menu({ ...s, s: 'wcs', wq: 0 }, `I did not hear anything. ${WC_KEYS}`, { timeout: 8 });
    if (WC.blocked(speech)) {
      log('webchat', { step: 'blocked' });
      return menu({ ...s, s: 'wcs', wq: 0 }, `For your safety, I do not type passwords, PINs, codes, or card or account numbers. Nothing was sent. ${WC_KEYS}`, { timeout: 8 });
    }
    const list = (await deps.store.get('chatin:' + s.wi).catch(() => null)) || [];
    await deps.store.set('chatin:' + s.wi, [...list, speech.slice(0, 500)].slice(-60), WC.TTL);
    log('webchat', { step: 'said' });
    return menu({ ...s, s: 'wcs', wq: 0 }, 'Sent. Waiting for the answer.', { timeout: 5 });
  }
  // The chat's start form: name, email, phone or question.
  const fLabel = (f) => (typeof f === 'string' ? f : (f && f.l) || '');
  const isPickup = (f) => /pick ?-?up|^from\b|origin|start(ing)? (address|location)|your address/i.test(fLabel(f));
  // Chat topics in the order that reaches a person soonest: the topic a
  // checked company note says to choose first, any topic it says needs a
  // sign-in left out (owner, Dec 23: Snapfish failed on "Where is my Order").
  function topicList(opts) {
    const notes = (require('./support-data').COMPANIES || []).map((c) => String(c.notes || '')).join(' ');
    const login = [...notes.matchAll(/([A-Z][\w '&]{2,40}?) needs a sign-in/g)].map((m) => m[1].toLowerCase().trim());
    const prefer = [...notes.matchAll(/choose ([A-Z][\w '&]{2,40}?)(?:,| then|\.)/g)].map((m) => m[1].toLowerCase().trim());
    const low = (x) => String(x).toLowerCase().trim();
    const kept = opts.filter((x) => !login.includes(low(x)));
    const list = kept.length ? kept : opts;
    const rank = (x) => (prefer.includes(low(x)) ? 0 : /live agent|agent|representative|human|person|problem|something else|other/i.test(x) ? 1 : 2);
    return list.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).map((o) => o.x);
  }
  async function chatFormAsk(s, pre = '') {
    const o = await chatOut(s);
    const f = (o.form || [])[s.fi || 0];
    if (!f) {
      return chatPause({ ...s, s: 'wcw' }, pre + (s.wb ? 'Thank you. Filling it in.' : 'Thank you. Starting the chat.'));
    }
    const l = fLabel(f);
    const t = (f && f.t) || 'text';
    const opts = Array.isArray(f && f.o) ? (s.wb ? f.o.slice(0, 9) : topicList(f.o).slice(0, 9)) : [];
    // A chat that starts with topic buttons (Snapfish: Where is my Order,
    // Change My Order... Something Else): the caller picks one by key.
    if (!s.wb && t === 'select' && opts.length) return menu({ ...s, s: 'wcf' }, `${pre}The chat asks you to choose ${l}. ` + opts.slice(0, 8).map((x, i) => `For ${x}, press ${i + 1}.`).join(' ') + ' To hear it again, press 0. To end the chat, press 9.', { numDigits: 1, timeout: 10 });
    if (!s.wb) return menu({ ...s, s: 'wcf' }, `${pre}The chat asks for: ${l}. Say it after the tone. To skip it, press 2. To end the chat, press 9.`, ASK_SAY);
    if (t === 'select' && opts.length) return menu({ ...s, s: 'wcf' }, `${pre}The booking form asks: ${l}. ` + opts.map((x, i) => `For ${x}, press ${i + 1}.`).join(' ') + ' To cancel the booking, press star.', { numDigits: 1, timeout: 10 });
    const KEYS4 = { ...ASK_SAY, input: 'dtmf speech', numDigits: 4 };
    if (t === 'date') return menu({ ...s, s: 'wcf', tk: undefined }, `${pre}The booking form asks for the day: ${l}. Say the day, like today, tomorrow, Sunday, or December 20. Or type the month and day, 4 digits: for December 20, 1 2 2 0. To cancel, press star.`, KEYS4);
    if (t === 'time') return menu({ ...s, s: 'wcf', tk: undefined }, `${pre}The booking form asks for the time: ${l}. Say the time, like 3 30 P M. Or type it, 4 digits: for 3 30, 0 3 3 0. To cancel, press star.`, KEYS4);
    let home = '';
    if (isPickup(f)) { const chat = await deps.store.get('chat:' + s.wi).catch(() => null); home = (chat && chat.pre && chat.pre.home) || ''; }
    return menu({ ...s, s: 'wcf' }, `${pre}The booking form asks for: ${l}. ${home ? 'For your home address, press 1, or say' : 'Say'} it after the tone. To skip it, press 2. To cancel, press star.`, ASK_SAY);
  }
  async function chatFormSaid(s, speech, k) {
    if (k === '*' || (k === '9' && !s.wb)) return chatEnd(s, s.wb ? 'Canceled. Nothing was booked. ' : 'The chat is ended. ');
    const o = await chatOut(s);
    const raw = (o.form || [])[s.fi || 0];
    if (!raw) return chatWait({ ...s, s: 'wcw' });
    const f = fLabel(raw);
    const t = (raw && raw.t) || 'text';
    let v;
    if (t === 'select' && (s.wb || (Array.isArray(raw.o) && raw.o.length))) {
      if (k === '0') return chatFormAsk(s);
      const opt = (Array.isArray(raw.o) ? (s.wb ? raw.o : topicList(raw.o)) : []).slice(0, s.wb ? 9 : 8)[Number(k) - 1];
      if (!opt) return chatFormAsk(s, 'That key is not an option. ');
      v = opt;
    } else if (s.wb && k === '1' && isPickup(raw)) {
      const chat = await deps.store.get('chat:' + s.wi).catch(() => null);
      v = (chat && chat.pre && chat.pre.home) || '';
      if (!v) return chatFormAsk(s, 'I do not have your home address. ');
    } else if (s.wb && t === 'time' && s.tk && /^[12]$/.test(k)) {
      let h = Number(s.tk.slice(0, 2)) % 12; if (k === '2') h += 12;
      v = `${String(h).padStart(2, '0')}:${s.tk.slice(2)}`;
      s = { ...s, tk: undefined };
    } else if (s.wb && t === 'time' && /^\d{4}$/.test(k)) {
      const h = Number(k.slice(0, 2)); const mi = Number(k.slice(2));
      if (h < 1 || h > 12 || mi > 59) return chatFormAsk(s, 'That is not a time. ');
      return menu({ ...s, s: 'wcf', tk: k }, `${h} ${k.slice(2) === '00' ? 'o clock' : k.slice(2)}. For A M, press 1. For P M, press 2.`, { numDigits: 1, timeout: 8 });
    } else if (s.wb && t === 'date' && /^\d{4}$/.test(k)) {
      v = require('./flights').parseDay(k, now());
      if (!v) return chatFormAsk(s, 'That is not a date I can use. ');
    } else if (s.wb && (t === 'date' || t === 'time')) {
      if (!speech) return chatFormAsk(s, 'I did not hear it. ');
      v = t === 'date' ? WC.spokenDate(speech, now()) : WC.spokenTime(speech);
      if (!v) return chatFormAsk(s, 'I did not understand that. ');
    } else {
      if (!speech && k !== '2') return chatFormAsk(s, 'I did not hear it. ');
      v = k === '2' ? '' : speech.slice(0, 200);
      // An address said on the phone, checked with Google first.
      if (v && s.wb && /address|pick ?-?up|drop|destination|^to\b|^from\b|where/i.test(f) && deps.directions && deps.directions.parseAddress) {
        const area = await taxiArea().catch(() => null);
        const a = await deps.directions.parseAddress(v, area || {}).catch(() => null);
        if (a) v = `${a.line1}, ${a.city}, ${a.state} ${a.zip}`;
      }
    }
    if (v && /mail/i.test(f)) v = spokenEmail(v) || v;
    if (v && /phone|mobile/i.test(f)) v = v.replace(/\D/g, '').slice(-10) || v;
    if (v && WC.blocked(v + ' ' + f)) return chatFormAsk(s, 'For your safety, I do not type passwords, PINs, codes, or card or account numbers. ');
    const fv = (await deps.store.get('chatform:' + s.wi).catch(() => null)) || {};
    fv[f] = v;
    const next = (s.fi || 0) + 1;
    if (next >= (o.form || []).length) fv._done = o.fs || 1;
    await deps.store.set('chatform:' + s.wi, fv, WC.TTL);
    return chatFormAsk({ ...s, fi: next });
  }

  function sayPhoneNum(p) {
    const d = String(p);
    const g = (x) => x.split('').join(' ');
    return `${g(d.slice(0, 3))}, ${g(d.slice(3, 6))}, ${g(d.slice(6))}`;
  }

  // ---------- packages (from order and shipping emails) ----------
  // Every shipping email from the last 30 days is checked at once, then the
  // caller hears a short list and picks one. The list is kept for this call
  // only (10 minutes), so moving around it does not read the emails again.
  const CARRIER_SAY = { ups: 'U P S', usps: 'the post office', fedex: 'FedEx', dhl: 'D H L', amazon: 'Amazon', ontrac: 'OnTrac' };
  const tracker = deps.tracker || null;
  const PKQ = (s) => 'pkq:' + s.c;
  // Every key that works for this package is said right away (owner,
  // Dec 24: the choices were hidden behind 0). Short wording, most used first.
  function pkgPrompt(p) {
    const a = [];
    if (p && p.trk) a.push('To hear where it is right now, press 2.');
    if (p && CARRIER_PHONES[p.cid] && cfg.connect && DESK) a.push(`To call ${CARRIER_SAY[p.cid]}, press 6.`);
    if (p && p.trk) a.push('For the tracking number, press 7.');
    a.push('To hear the email, press 1. For the next package, press 3. For the one before, press 4. To hear the list again, press 9. To go back, press star.');
    return a.join(' ');
  }
  // "1 Z 9 9, 9 A A 1, ..." in groups of 4, so it can be typed.
  const spellTrk = (n) => String(n).match(/.{1,4}/g).map((g) => g.split('').join(' ')).join(', ');
  async function pkgNow(s) {
    const pk = await pkgAll(s);
    return pk.find((x) => x.id === (s.ids || [])[s.i]) || null;
  }
  // Live status from the carrier, in a fresh request (it can take seconds).
  async function pkgLiveStart(s, n, cid, back) {
    if (!tracker) {
      const call = CARRIER_PHONES[cid] && cfg.connect ? ` Or press 6 to call ${CARRIER_SAY[cid]} and type the number there.` : '';
      return menu(s, `Live tracking from the carrier needs the free Ship24 key, on your website, on the Connections page, box 9.${call} ` + (back === 'pkg' ? pkgPrompt(await pkgNow(s)) : PKTL_PROMPT(cid)));
    }
    if (deps.store) await deps.store.set(PKQ(s), { n, cid }, 900).catch(() => {});
    return goOn({ ...s, s: 'pklive', pb: back, go: 1 }, `One moment, I am asking ${CARRIER_SAY[cid] || 'the carrier'}.`);
  }
  async function pkgLive(s) {
    const d = (deps.store && await deps.store.get(PKQ(s)).catch(() => null)) || {};
    const back = s.pb === 'pkg' ? { ...s, s: 'pkg', pb: undefined } : { ...s, s: 'pktl', pb: undefined };
    const keys = back.s === 'pkg' ? pkgPrompt(await pkgNow(back).catch(() => null)) : PKTL_PROMPT(d.cid);
    if (!d.n || !tracker) return menu(back, keys);
    const left = Math.max(2500, 8500 - (Date.now() - started));
    const r = await tracker.track(d.n, { timeoutMs: left });
    let text;
    if (r.ok) text = speakLive(r, CARRIER_SAY[d.cid] || '', now());
    else if (r.why === 'limit') text = `Live tracking has used all ${r.limit} free packages for this month. It starts again next month.`;
    else if (r.why === 'key') text = 'Ship24 did not accept the key. Connect it again on your website, on the Connections page, box 9.';
    else if (r.why === 'none') text = 'The carrier has no update for this number yet. A new label can take a day to show up.';
    else text = 'The carrier did not answer in time. Try again in a minute.';
    log('packages', { step: 'live', ok: !!r.ok, why: r.why || '' });
    return menu(back, `${text} ${keys}`);
  }
  // Any tracking number, typed (list, then 7).
  const PKTL_PROMPT = (cid) => `${CARRIER_PHONES[cid] && cfg.connect && DESK ? `To call ${CARRIER_SAY[cid]}, press 6. ` : ''}${tracker ? 'To check again, press 2. ' : ''}To type another number, press 7. To go back, press star.`;
  function pkgTypeAsk(s, pre = '') {
    return menu({ ...s, s: 'pktype' }, `${pre}Type the tracking number, then pound. U P S numbers that start with 1 Z have letters, so for those, choose the package from your email list instead. To go back, press star.`, { numDigits: 34, finishOnKey: '#', timeout: 15 });
  }
  async function pkgTyped(s, d) {
    if (/\*/.test(d)) return deps.gmail ? pkgList({ ...s, s: 'pkgl' }, null, ' ') : render({ ...s, s: 'main' });
    const n = String(d).replace(/\D/g, '');
    if (n.length < 10) return pkgTypeAsk(s, 'That is too short for a tracking number. ');
    const cid = carrierOf(n);
    log('packages', { step: 'typed', carrier: cid || '-' });
    if (deps.store) await deps.store.set(PKQ(s), { n, cid }, 900).catch(() => {});
    if (tracker) return pkgLiveStart({ ...s, s: 'pktl' }, n, cid, 'pktl');
    return pkgTypedSay({ ...s, s: 'pktl' });
  }
  async function pkgTypedSay(s, pre = '') {
    const d = (deps.store && await deps.store.get(PKQ(s)).catch(() => null)) || {};
    const who = CARRIER_SAY[d.cid] ? `That looks like a ${CARRIER_SAY[d.cid].replace(/^the /, '')} number. ` : 'I am not sure which carrier that number is from. ';
    const live = tracker ? '' : 'Live tracking from the carrier needs the free Ship24 key, on your website, on the Connections page, box 9. ';
    return menu({ ...s, s: 'pktl' }, `${pre}${who}${live}${PKTL_PROMPT(d.cid)}`);
  }
  async function pkgTypedKey(s, k) {
    const d = (deps.store && await deps.store.get(PKQ(s)).catch(() => null)) || {};
    if (k === '*') return deps.gmail ? pkgList({ ...s, s: 'pkgl' }, null, ' ') : render({ ...s, s: 'main' });
    if (k === '7') return pkgTypeAsk(s);
    if (k === '2' && d.n) return pkgLiveStart(s, d.n, d.cid, 'pktl');
    if (k === '6' && CARRIER_PHONES[d.cid] && cfg.connect && DESK && d.n) return connect({ ...s }, CARRIER_PHONES[d.cid], CARRIER_SAY[d.cid], `When they ask, type the tracking number: ${spellTrk(d.n)}. `) || pkgTypedSay(s, 'I cannot call that number from here. ');
    return pkgTypedSay(s, 'That key is not an option. ');
  }
  const PKG_KEY = (s) => 'pkg:' + s.c;
  const PKG_PAGE = 7;
  async function pkgAll(s) {
    if (deps.store) {
      const c = await deps.store.get(PKG_KEY(s)).catch(() => null);
      if (Array.isArray(c)) return c;
    }
    const pk = await findPackages(deps.gmail, { deadline: started + 7000 });
    if (deps.store) await deps.store.set(PKG_KEY(s), pk, 600).catch(() => {});
    return pk;
  }

  async function startPackages(s) {
    if (!deps.gmail) return menu({ ...s, s: 'pkgl', ids: [], dl: 0 }, 'Your packages are found in your shipping emails, and your email is not connected yet. Connect it on your website, on the Connections page. To check a tracking number you have, press 7. To go back, press star.');
    if (deps.store && deps.store.del) { try { await deps.store.del(PKG_KEY(s)); } catch { /* read fresh anyway */ } }
    const pk = await pkgAll(s);
    log('packages', { count: pk.length });
    if (!pk.length) return menu({ ...s, s: 'pkgl', ids: [], dl: 0, nf: 1 }, `Track your packages. I looked in your email for shipping and delivery emails from the last 30 days, and I found none. For orders you placed with Dialjet shopping, ${menumap.pressFrom('orders')}. To check a tracking number you have, press 7. To go back, press star.`);
    return pkgList({ ...s, s: 'pkgl', dl: 0 }, pk);
  }

  // dl: 0 = on the way, 1 = delivered.
  async function pkgList(s, pk, pre = '') {
    pk = pk || await pkgAll(s);
    const open = pk.filter((p) => p.rank !== 5);
    const done = pk.filter((p) => p.rank === 5);
    const show = (s.dl ? done : open).slice(0, PKG_PAGE);
    let text = pre;
    if (!pre) text += `I found ${open.length} package${open.length === 1 ? '' : 's'} on the way and ${done.length} delivered, in the last 30 days. `;
    if (!show.length) text += s.dl ? 'No delivered packages. ' : 'Nothing is on the way right now. ';
    else text += (s.dl ? 'Delivered. ' : 'On the way. ') + 'You can press a number anytime. ' + show.map((p, i) => shortPackage(p, i + 1)).join(' ') + ' ';
    text += s.dl ? (open.length ? 'For packages on the way, press 8. ' : '') : (done.length ? 'For delivered packages, press 8. ' : '');
    text += 'To check any tracking number, press 7. ';
    return menu({ ...s, s: 'pkgl', ids: show.map((p) => p.id), i: undefined }, text + 'To go back, press star.');
  }

  async function pkgListKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main', ids: undefined, i: undefined, dl: undefined, nf: undefined });
    if (k === '7') return pkgTypeAsk(s);
    if (!deps.gmail || s.nf) return menu({ ...s, s: 'pkgl' }, `That key is not an option. No packages were found in your email. For orders you placed with Dialjet shopping, ${menumap.pressFrom('orders')}. To check a tracking number you have, press 7. To go back, press star.`);
    if (k === '8') return pkgList({ ...s, dl: s.dl ? 0 : 1 }, null, ' ');
    const i = Number(k) - 1;
    if (!(s.ids || [])[i]) return pkgList(s, null, 'That key is not an option. ');
    return packageSay({ ...s, s: 'pkg', i });
  }

  async function packageSay(s, intro = '') {
    const pk = await pkgAll(s);
    const p = pk.find((x) => x.id === s.ids[s.i]) || detect(await deps.gmail.get(s.ids[s.i]));
    const text = p ? speakPackage(p) : 'I could not read this package update.';
    return menu(s, `${intro}Package ${s.i + 1} of ${s.ids.length}. ${text} ${pkgPrompt(p)}`);
  }

  async function packageKey(s, k) {
    switch (k) {
      case '3': return s.i + 1 < s.ids.length ? packageSay({ ...s, i: s.i + 1 }) : menu(s, 'That was the last package. ' + pkgPrompt(await pkgNow(s)));
      case '4': return s.i > 0 ? packageSay({ ...s, i: s.i - 1 }) : menu(s, 'This is the first package. ' + pkgPrompt(await pkgNow(s)));
      case '0': return packageSay(s);
      case '5': return packageSay(s);
      case '1': return messageHeader({ ...s, s: 'msg', ids: [s.ids[s.i]], i: 0, nm: 'Package email', q: undefined });
      case '9': return pkgList({ ...s, s: 'pkgl' }, null, ' ');
      case '2': case '6': case '7': {
        const p = await pkgNow(s);
        if (!p || !p.trk) return menu(s, 'This email has no tracking number I can use. ' + pkgPrompt(p));
        if (k === '7') return menu(s, `The tracking number is ${spellTrk(p.trk)}. Again: ${spellTrk(p.trk)}. ${pkgPrompt(p)}`);
        if (k === '2') return pkgLiveStart(s, p.trk, p.cid, 'pkg');
        if (!DESK) return menu(s, NO_DESK + pkgPrompt(p));
        if (!CARRIER_PHONES[p.cid] || !cfg.connect) return menu(s, (cfg.connect ? 'I do not have a phone number for this carrier. ' : 'Connecting calls is turned off on your website, in Settings. ') + pkgPrompt(p));
        log('packages', { step: 'call-carrier' });
        return connect({ ...s }, CARRIER_PHONES[p.cid], CARRIER_SAY[p.cid], `When they ask, type the tracking number: ${spellTrk(p.trk)}. `) || menu(s, 'I cannot call that number from here. ' + pkgPrompt(p));
      }
      case '*': return render({ ...s, s: 'main', ids: undefined, i: undefined, dl: undefined });
      default: return menu(s, 'That key is not an option. ' + pkgPrompt(await pkgNow(s)));
    }
  }

  // ---------- "just say what you want" (8) ----------
  // It plays keys for the caller, menu by menu, without reading the menus
  // on the way. A place said for the minyan finder waits in Sync (5 minutes)
  // for its turn, never in the call's URL.
  const SAY_KEY = (s) => 'say:' + s.c;
  // The confirmation PIN's time (su) stays for the call's next few minutes.
  const mainOf = (s) => ({ c: s.c, st: s.st, auth: s.auth, r: s.r, n: 0, s: 'main', su: s.su || undefined });
  function play(s, keys, said = '') {
    // Star at the end goes back to where the request was said.
    // Said inside a section: star comes back to that screen.
    const b = backCtx.getStore();
    const sn = (b && b.snap) || snapOf(s);
    const prior = b && b.snap && Array.isArray(b.inBs) ? b.inBs : s.bs;
    const bs = sn ? [sn, ...(Array.isArray(prior) ? prior : [])].slice(0, 4) : prior;
    // "I'm transferring you to Shopping.": said now; the menu's own
    // "Shopping." is then left out (said once).
    let head = said;
    if (preNote) {
      const to = /^I'm transferring you to (.+?)\.\s*$/.exec(preNote.trim());
      said = withHeard(said).trim();
      if (to && !head) head = `${to[1]}.`;
    }
    const st = { ...mainOf(s), fq: s.fq || undefined, kq: keys, sd: head || said || undefined, bs: bs && bs.length ? bs : undefined };
    return said ? T.response(speak(st, said), T.redirect(url(st))) : T.response(T.redirect(url(st)));
  }
  // Words the phone should expect. Zmanim words come first: "shkia" is
  // easy to mishear, and long trip phrases pulled it toward "trip".
  // ---------- speech hints: words the phone should expect ----------
  // Names the caller uses: the address book, car services, agents and
  // people on the website. "Call Shloimie" is then heard right.
  async function myNames() {
    const [book, people, cars, agents] = await Promise.all([getBook().catch(() => []), deps.store ? deps.store.get('ph-people').then((l) => (Array.isArray(l) ? l.map((x) => ({ name: x && x.n })) : []), () => []) : [], getCars().catch(() => []), AGENTS ? getAgents().catch(() => []) : []]);
    const all = [...book, ...people, ...cars, ...agents, ...(cfg.favoriteSenders || [])].map((x) => String((x && x.name) || '').replace(/[^\p{L}\p{N} .'&-]/gu, '').trim()).filter((x) => x && x.length <= 40);
    return [...new Set(all)].slice(0, 40);
  }
  const hintsOf = (...parts) => parts.flat().filter(Boolean).join(', ').slice(0, 1800);
  // The senders of the emails the caller last heard in a list.
  function rememberSenders(names) {
    if (!deps.store || !names.length) return;
    const n = [...new Set(names.map((x) => String(x).slice(0, 40)))].slice(0, 12);
    deps.store.set('senders', { n }, 30 * 86400).catch(() => {});
  }
  async function recentSenders() {
    if (!deps.store) return [];
    const r = await deps.store.get('senders').catch(() => null);
    return r && Array.isArray(r.n) ? r.n : [];
  }
  const BUSINESS_HINTS = 'pharmacy, CVS, Walgreens, Rite Aid, ShopRite, Costco, Walmart, Target, Home Depot, post office, urgent care, hospital, doctor, dentist, bank, car service, pizza, bakery, supermarket, kosher restaurant, hardware store, Verizon, Optimum, PSE and G, J C P and L, El Al, United Airlines, Delta, Amazon';
  const ASK_HINTS = 'zmanim, shkia, Shabbos, candle lighting, Yom Tov, Rosh Chodesh, parsha, Pesach, Sukkos, Chanukah, Purim, the fast, taanis, Asara B\'Teves, Tisha B\'Av, kosher, bracha, weather, how far, what time';
  async function startOpts() {
    const names = await myNames().catch(() => []);
    // The owner's v3 master pack after his own names (P2).
    return { ...START_OPTS(), hints: hintsOf(SAY_HINTS, names, (require('./speech-hints').master || []).slice(0, 120)) };
  }
  const SAY_HINTS = 'Shacharis, Mincha, Maariv, minyan, I want a minyan, minyan for Shacharis, gemach, Chaverim, locked out, flat tire, shiur line, Gourmet Glatt, Kedem, Hatzolah, Shomrim, shkia, when is shkia, sunset, zmanim, shul, daven, davening, vasikin, shtiebel, Bais Medrash, the fast, when is the fast over, taanis, weather, live agent, customer service, car service, call, package, email, shopping, shopping list, paper towels, best price, taxi, directions, flights, stocks, trips, letter, fax, chat';
  // The assistant (main menu 8): ask anything, or say what to do.
  const VAGUE_WORDS = new Set('the a an it its that this these those thing things stuff something anything one ones um umm uh uhh er hmm what whats about can could would you do does did for me i im i\'m my mine need want wanna help with please yes yeah no ok okay like last time before from guy usual account talk to and or so just well again same also then now today tomorrow tonight there here some any more other another way how know mean think get got go going be is are was were of on in at'.split(' '));
  const VERB_ASK = { buy: 'What would you like to buy?', order: 'What would you like to order?', shop: 'What would you like to buy?', call: 'Who would you like to call?', phone: 'Who would you like to call?', dial: 'Who would you like to call?', pay: 'Who would you like to pay?', send: 'What would you like to send?', write: 'What would you like to write?', email: '', book: 'What would you like to book?', find: 'What would you like to find?', check: 'What would you like me to check?', read: 'What would you like me to read?' };
  function vagueAsk(speech) {
    const w = String(speech || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
    if (!w.length) return '';
    const rest = w.filter((x) => !VAGUE_WORDS.has(x));
    if (rest.length === 1 && VERB_ASK[rest[0]]) return `${VERB_ASK[rest[0]]} Say it in a few words. `;
    if (!rest.length) return 'Sorry, what would you like? Say it in a few words, like my emails, the weather, or Mincha near home. Or press 0 to hear the menu. ';
    return '';
  }
  // "I heard: million shock rest. Did you mean a minyan?" Yes goes on; a no
  // or new words are heard again. r is from src/whatitem.js.
  function checkSaid(s, heard, r) {
    log('say', { do: r.name ? 'check-topic' : 'check-item' });
    if (r.name) s = { ...mainOf(s), hm: s.hm };
    return menu({ ...s, s: 'hc', ho: s.s, hd: s.d, d: undefined, hv: (r.say || r.item).slice(0, 80), hvi: r.say ? undefined : 1 }, require('./whatitem').question(r, heard), { input: 'dtmf speech', hints: 'yes,no,yeah,Shacharis,Mincha,Maariv,minyan,right,wrong', speechTimeout: 2 });
  }
  async function sayWhat(s, pre = '', short = false) {
    const names = await myNames().catch(() => []);
    await askForget(s);
    return menu({ ...s, s: 'say' }, short ? `${pre}To go back, press star.` : pre + 'Assistant. Ask me anything, or tell me what to do, like: call ShopRite, send an email, or Mincha near home. To go back, press star.', { input: 'dtmf speech', timeout: 8, speechTimeout: 'auto', hints: hintsOf(SAY_HINTS, names) });
  }
  // The forecast period for a day said out loud ("tomorrow", "Shabbos").
  function dayIndex(list, day) {
    if (!day || day === 'today') return 0;
    const names = list.map((x) => String(x.name || '').toLowerCase());
    if (day === 'tonight') { const i = names.findIndex((n) => /tonight|night/.test(n)); return i < 0 ? 0 : i; }
    const wd = (k) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' }).format(new Date(now() + k * 86400000)).toLowerCase();
    let want = day;
    if (/^tomorrow/.test(day)) want = wd(1);
    if (day === 'shabbos' || day === 'shabbat' || /weekend/.test(day)) want = 'saturday';
    if (day === 'motzei shabbos') want = 'saturday night';
    else if (/night$/.test(day)) want += ' night';
    let i = names.findIndex((n) => n === want);
    if (i < 0 && want === 'saturday') i = names.findIndex((n) => n === 'friday night');
    // Tomorrow is the first daytime forecast after today's.
    if (i < 0 && /^tomorrow/.test(day)) i = names.findIndex((n, k) => k > 0 && !/night/.test(n));
    return i < 0 ? 0 : i;
  }
  // "When is shkia": that one zman at home, today.
  const ZNAME = { shabbos: 'Shabbos', candles: 'Candle lighting', shkia: 'Shkia, sunset,', neitz: 'Neitz, sunrise,', alos: 'Alos, dawn,', shma: 'The latest Shema', tfila: 'The latest time for Shacharis', chatzos: 'Chatzos', plag: 'Plag hamincha', tzeis: 'Tzeis, nightfall,', fast: 'Fast times' };
  // No home saved yet: one ZIP code, then the answer.
  function zmanZipAsk(s, pre = '') {
    return menu({ ...s, s: 'znzip' }, `${pre}${ZNAME[s.zw] || 'Zmanim'}: for which place? Type a 5 digit ZIP code, then pound.${Number.isFinite(cfg.homeLat) ? '' : ' To set your home for next time, use Settings on your website.'} To go back, press star.`, ZIP_OPTS);
  }
  // With no home saved yet, the first ZIP typed becomes home, so it is
  // never asked again (tester 2b). Said out loud; changed in Settings.
  // Owner, Dec 30: Dialjet must never decide where home is by itself. A ZIP
  // typed for one search is used for that search only; home is set only on
  // the website, in Settings.
  async function saveHomeZip() { return ''; }
  async function zmanZipKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main', zw: undefined });
    const z = /^\d{5}$/.test(k || '') ? lookupZip(k) : null;
    if (!z) return zmanZipAsk(s, /^\d{5}$/.test(k || '') ? `I could not find ZIP code ${sayDigits(k)}. ` : 'A ZIP code has 5 digits. ');
    const saved = await saveHomeZip(k);
    return oneZman({ ...s, zw: undefined }, s.zw, { lat: z.lat, lng: z.lon, name: `${z.city}, ${z.state}` }, saved) || minyanPhone.start({ ...s, s: 'main', zw: undefined }, mctx);
  }
  // This week's Shabbos: Friday's candle lighting (18 minutes before
  // sunset) and when it ends Shabbos night (tzeis, the same nightfall as in
  // the zmanim). On Shabbos after it ends: next week's.
  function shabbosTimes(lat, lng) {
    const Z = require('./zmanim');
    const today = Z.dayInfo(lat, lng, now());
    const w = today.day.w;
    let fri = w === 6 ? -1 : (5 - w + 7) % 7;
    if (w === 6 && Number.isFinite(today.t.tzeis) && now() > today.t.tzeis) fri = 6;
    const f = Z.dayInfo(lat, lng, now(), fri);
    const sat = Z.dayInfo(lat, lng, now(), fri + 1);
    const candles = Number.isFinite(f.t.shkia) ? f.t.shkia - (f.il ? 40 : 18) * 60000 : NaN;
    if (!Number.isFinite(candles) || !Number.isFinite(sat.t.tzeis)) return null;
    const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const friday = fri === 0 ? 'today, Friday,' : fri === -1 ? 'Friday' : fri === 1 ? 'tomorrow, Friday,' : `Friday, ${MON[f.day.m - 1]} ${f.day.d},`;
    const verb = fri === -1 ? 'started' : 'starts';
    return { text: `Shabbos ${verb} ${friday} with candle lighting at ${Z.sayClock(candles, f.tz)}, and ends Shabbos night at ${Z.sayClock(sat.t.tzeis, sat.tz)}.`, lat, lng };
  }
  // The fast today or the next one: when it begins and ends (src/zmanim.js
  // nextFast), at home or at the place typed.
  function oneFast(m, at = null, when = '') {
    const Z = require('./zmanim');
    const lat = at ? at.lat : cfg.homeLat;
    const lng = at ? at.lng : cfg.homeLng;
    const f = Z.nextFast(lat, lng, now());
    if (!f) return null;
    const place = at ? at.name : cfg.homeName || 'home';
    const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const today = Z.localDay(now(), f.tz);
    const same = (a, b) => a.y === b.y && a.m === b.m && a.d === b.d;
    const dayName = (d) => (same(d, today) ? 'today' : `${WD[d.w]}, ${MON[d.m - 1]} ${d.d}`);
    const name = /^(Yom Kippur|Tisha B'Av|Taanis \w+|Tzom \w+|Asara B'Teves)$/.test(f.name) ? f.name : `the fast of ${f.name}`;
    const begins = f.major ? `at sunset, shkia, ${Z.sayClock(f.start, f.tz)}, ${same(f.startDay, today) ? 'this evening' : `${dayName(f.startDay)}, in the evening`}` : `at dawn, alos, ${Z.sayClock(f.start, f.tz)}`;
    const ends = `at nightfall, tzeis, ${Z.sayClock(f.end, f.tz)}`;
    let text;
    if (f.start <= now()) text = `${name[0].toUpperCase() + name.slice(1)} ends today in ${place} ${ends}.`;
    else if (same(f.day, today) || same(f.startDay, today)) text = `${name[0].toUpperCase() + name.slice(1)} begins ${begins}, and ends ${f.major ? 'tomorrow night ' : ''}${ends}, in ${place}.`;
    else text = `The next fast is ${name}, on ${dayName(f.day)}. In ${place}, it begins ${begins}, and ends ${ends}.`;
    if (when === 'start' && f.start <= now()) text = `${name[0].toUpperCase() + name.slice(1)} already began today. It ends ${ends}, in ${place}.`;
    log('zman', { which: 'fast' });
    return menu({ ...m, s: 'mnz', mla: lat, mlo: lng, mln: place }, `${text} For all of today's zmanim, press 1. To go back, press star.`);
  }
  // The day a question asks about (tester T5): today 0, tomorrow 1, "the day
  // after tomorrow" 2, a weekday name (the next one, today if it is today),
  // or "December 30". -1: a day too far or too vague ("next week").
  const WDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  // Workplace Mincha minyanim from the owner's list: by the town said, up to 5, with the list's date.
  function workMincha(speech) {
    let W = []; try { W = require('./community-data').work || []; } catch { W = []; }
    if (!W.length) return '';
    const t = ' ' + String(speech || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    const m = t.match(/ (?:in|near|around|by) ([a-z ]{3,30}?) ?$/);
    let town = m ? m[1].replace(/^(?:my )?(?:office|work|workplace|business)(?: in| near)? ?/, '').trim() : '';
    if (!town) return 'I have a list of Mincha minyanim in offices, stores and factories in Monsey, Rockland and Monroe. Say the town, for example: Mincha near my office in Monsey.';
    const norm = (x) => String(x).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ');
    const hits = W.filter((w) => norm(w[1] + ' ' + w[3]).includes(town));
    const Town = town.replace(/\b[a-z]/g, (c) => c.toUpperCase());
    if (!hits.length) return `I do not have a workplace Mincha list for ${Town}. The list covers Monsey, Rockland and Monroe.`;
    const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const newest = hits.map((w) => w[4]).sort().pop() || '';
    const d = newest.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const when = d ? ` of ${MON[Number(d[2]) - 1]} ${Number(d[3])}, ${d[1]}` : '';
    const list = hits.slice(0, 5).map((w) => `${w[0]}, ${w[1]}, Mincha at ${w[2]}`).join('. ');
    return `Workplace Mincha minyanim near ${Town}, from a list${when}: ${list}.${hits.length > 5 ? ` There are ${hits.length - 5} more on the list.` : ''} Times change, so please confirm before you go.`;
  }
  function dayAsked(speech) {
    const t = ' ' + String(speech || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    if (/ day after tomorrow /.test(t)) return 2;
    if (/ tomorrow | tmrw | tomorrow s /.test(t)) return 1;
    if (/ next week | next month /.test(t)) return -1;
    const ny = new Date(new Date(now()).toLocaleString('en-US', { timeZone: 'America/New_York' }));
    const md = t.match(new RegExp(` (${MONTHS.join('|')}) (\\d{1,2})(?:st|nd|rd|th)? `));
    if (md) {
      const want = new Date(ny.getFullYear(), MONTHS.indexOf(md[1]), Number(md[2]));
      if (want < new Date(ny.getFullYear(), ny.getMonth(), ny.getDate())) want.setFullYear(want.getFullYear() + 1);
      const off = Math.round((want - new Date(ny.getFullYear(), ny.getMonth(), ny.getDate())) / 86400000);
      return off >= 0 && off <= 14 ? off : -1;
    }
    const wd = t.match(new RegExp(` (?:this |on |next )?(${WDAYS.join('|')}|shabbos|shabbat) `));
    if (wd) {
      const want = /^shab/.test(wd[1]) ? 6 : WDAYS.indexOf(wd[1]);
      return (want - ny.getDay() + 7) % 7;
    }
    return 0;
  }
  const zDayWord = (off) => off === 0 ? 'today' : off === 1 ? 'tomorrow' : 'on ' + WDAYS[(new Date(new Date(now()).toLocaleString('en-US', { timeZone: 'America/New_York' })).getDay() + off) % 7].replace(/^./, (c) => c.toUpperCase());
  function oneZman(m, which, at = null, pre = '', day = 0) {
    if (day < 0) return menu({ ...m, s: 'main' }, `${pre}I have zmanim for today and the next two weeks. Say a day, like tomorrow or Friday. ${MAIN_KEYS}`, START_OPTS());
    if (which === 'fast') { try { return oneFast(m, at); } catch { return null; } }
    try {
      const Z = require('./zmanim');
      const lat = at ? at.lat : cfg.homeLat;
      const lng = at ? at.lng : cfg.homeLng;
      if (which === 'shabbos' || which === 'candles') {
        const sh = shabbosTimes(lat, lng);
        if (!sh) return null;
        log('zman', { which: 'shabbos' });
        const place = at ? at.name : cfg.homeName || 'home';
        return menu({ ...m, s: 'mnz', mla: lat, mlo: lng, mln: place }, `${pre}In ${place}: ${sh.text} For all of today's zmanim, press 1. To go back, press star.`);
      }
      const info = Z.dayInfo(lat, lng, now(), day);
      const t = which === 'candles' ? info.candles : info.t[which];
      if (!Number.isFinite(t)) return null;
      const place = at ? at.name : cfg.homeName || 'home';
      const when = t < now() && which !== 'candles' ? 'was' : 'is';
      log('zman', { which, day });
      return menu({ ...m, s: 'mnz', mla: lat, mlo: lng, mln: place }, `${pre}${ZNAME[which] || which} ${zDayWord(day)} in ${place} ${when} at ${Z.sayClock(t, info.tz)}. For all of today's zmanim, press 1. To go back, press star.`);
    } catch { return null; }
  }
  const MIX_OK = MIX_KINDS;
  const mixAsk = (a, b) => `You asked for two things. Which one first? For ${a}, press 1. For ${b}, press 2. To go back, press star.`;
  async function mixKey(s, k, speech) {
    const m = mainOf(s);
    if (k === '*') return render(m);
    if (k === '1' || k === '2') return sayHeard({ ...m, hx1: 1 }, k === '1' ? s.hxa : s.hxb, '');
    if (speech) return sayHeard({ ...m, hx1: 1 }, speech, '');
    return menu(s, `That key is not an option. ${mixAsk(s.hxa || '', s.hxb || '')}`);
  }
  async function sayHeard(s, speech, k) {
    const m = mainOf(s);
    if (k === '*') return render(m);
    if (!speech) return sayWhat(s, 'I did not hear you. Say it again, or press star. ');
    // "Call a chat line", "call ChatGPT": the one short answer (owner, Part 9c).
    if (CALL_WORD.test(speech) && (blocklist.blockedName(speech.replace(CALL_WORD, '')) || decency.badText(speech))) { log('decency', { what: 'blocked-line' }); return menu(m, blocklist.SAY + MAIN_KEYS); }
    if (decency.badText(speech)) { log('decency', { what: 'say' }); return menu(m, 'I am sorry, I cannot help with that on this line. ' + MAIN_KEYS); }
    if (is911(speech)) { log('say', { do: 'emergency' }); return menu(m, EMERGENCY + MAIN_KEYS); }
    // What he meant (owner, Dec 30): the answer to "In which town?" joined to
    // his question, the last thing said when he corrects himself, and a
    // Yiddish question with a known shape in English. Checked again after.
    const clarify = require('./clarify');
    const answered = Boolean(s.mh);
    if (s.mh) { speech = clarify.join(s.mh, (/\b(?:monroe|manchester) ___/.test(s.mh) && clarify.twinSaid(speech, s.mh)) || clarify.tidy(speech)); s = { ...s, mh: undefined }; delete m.mh; }
    speech = clarify.tidy(speech);
    speech = require('./yiddish-ask').shapedSay(speech);
    if (decency.badText(speech) || (CALL_WORD.test(speech) && blocklist.blockedName(speech.replace(CALL_WORD, '')))) { log('decency', { what: 'say' }); return menu(m, 'I am sorry, I cannot help with that on this line. ' + MAIN_KEYS); }
    // Heimish greetings and closings around the request ("Shalom aleichem, ...", "..., yasher koach").
    speech = intent.heimishPlain(speech);
    // He stopped before the end: one short question, never a guess.
    const gap = clarify.missing(speech) || (answered ? null : clarify.twin(speech));
    if (gap) { log('say', { do: 'missing' }); return sayWhat({ ...s, mh: gap.head.slice(0, 120) }, `${gap.ask} `, true); }
    // Their own calendar, to-do list, notes and saved numbers first.
    const mine = await organizer.said(m, speech);
    if (mine) return mine;
    // "What sizes does Pampers come in", "who makes Heinz" (owner, Jan 1).
    const pq = shopPhone && shopPhone.infoSaid ? await shopPhone.infoSaid({ ...m }, { ...ctx, speak: (st, t) => ctx.speak(st, withHeard(t)) }, speech) : null;
    if (pq) { log('say', { do: 'product' }); return pq; }
    // "How can I ... without a smartphone?": a ready answer (src/howto.js).
    const ready = require('./howto').spoken(speech);
    if (ready) { log('say', { do: 'howto' }); return menu({ ...m, s: 'main' }, `${ready.a} Or say what you need.`, START_OPTS()); }
    // Too unclear to act on or look up ("the thing", "do it", "buy"): a
    // question back, never an action (owner, Part C).
    let it;
    let quick = intent.rules(speech);
    // "Maariv at Lakeview Place" is a shul on the list, not places nearby (owner, Jan 1).
    try { const sh = require('./shulfind').instead(speech, quick); if (sh) quick = { ...sh, sure: true }; } catch { /* as the rules said */ }
    // What he wants to buy, and whether it is a thing to buy at all (owner,
    // Jan 1, src/whatitem.js). Not sure: asked, never just shopped for.
    try {
      const w = mixParts(speech) || vagueAsk(speech) ? null : require('./whatitem').settle(speech, quick);
      if (w && w.do === 'check') return checkSaid({ ...m, s: 'main' }, speech, w);
      if (w && w.do === 'ideas') quick = { do: 'ask', q: speech, sure: true };
      else if (w) quick = w;
    } catch { /* as the rules said */ }
    const vague = QUICK_SAY.has(quick.do) || quick.sure ? '' : vagueAsk(speech);
    if (vague) { log('say', { do: 'unclear' }); return sayWhat(s, vague, true); }
    // One word that is not a menu word ("blue"): asked for a few more words.
    if (quick.do === 'ask' && quick.guess && String(speech).trim().split(/\s+/).length === 1) { log('say', { do: 'unclear' }); return sayWhat(s, `What about ${String(speech).trim().slice(0, 30)}? Say a few more words. `, true); }
    try { it = QUICK_SAY.has(quick.do) || quick.sure || !deps.understand ? quick : await deps.understand(speech); } catch { it = quick; }
    log('say', { do: it.do });
    // Kept five minutes, this call only, for a short question about the answer.
    if (deps.store && /^(?:minyan|zmanim|weather|nearby)$/.test(it.do)) await deps.store.set('lastq:' + s.c, { do: it.do, place: it.place, prayer: it.prayer, which: it.which, what: it.what, day: (/\b(tonight|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|shabbos)\b/i.exec(speech) || [])[1] }, 300).catch(() => {});
    if (OFF.has(INTENT_AREA[it.do])) return menu(m, OFF_SAY + MAIN_KEYS);
    const placeKeys = async (place, last) => {
      if (place === 'home' && Number.isFinite(cfg.homeLat)) return ['6', last];
      // Without Google Maps too (the website demo): the minyan finder knows
      // towns by name on its own (tester 2a).
      if (place && place !== 'home' && deps.store) {
        await deps.store.set(SAY_KEY(s), { t: place.slice(0, 80) }, 300).catch(() => {});
        return ['6', '7', '~', last];
      }
      return ['6'];
    };
    const PRAY = { s: ['2', 'Shacharis'], m: ['3', 'Mincha'], a: ['4', 'Maariv'], n: ['1', 'The next minyan'] };
    // Two requests in one sentence ("order milk and call a taxi"): asked
    // which one, never both done (owner, Part C).
    if (!s.hx1) {
      const parts = mixParts(speech);
      if (parts) {
        {
          log('say', { do: 'mixed' });
          return menu({ ...m, s: 'mix', hxa: parts[0].slice(0, 80), hxb: parts[1].slice(0, 80) }, mixAsk(parts[0], parts[1]));
        }
      }
    }
    // Something to do (not just to hear): sent to that menu, with the
    // details filled in, and told where (owner, Part C).
    const refused = it.do === 'call' && (is911(it.name) || (spokenNumber(it.name) && decency.badNumber(spokenNumber(it.name))));
    // Straight to the filled-in step, without "I'm transferring you" (owner, R9: faster).
    switch (it.do) {
      case 'hangup': log('hangup', { reason: 'caller' }); return goodbye(m);
      case 'help': return render(m, { help: true });
      // Owner, 6b: no operator; the company contact feature, asked at once.
      case 'operator': log('say', { step: 'operator' }); return menu({ ...m, s: 'sr', si: undefined, sq: undefined }, "This is your own Dialjet, so there's no operator here. I can connect you to a company's customer service: which company? Say the company, like Verizon or U P S. To go back, press star.", { input: 'dtmf speech', numDigits: 1, timeout: 6, speechTimeout: 'auto', hints: BUSINESS_HINTS });
      case 'spanish': log('say', { step: 'spanish' }); return menu({ ...m, s: 'main' }, 'Dialjet speaks English for now. ' + MAIN_KEYS);
      case 'repeat': return render({ ...m, fs: undefined });
      case 'main': return render(m);
      // "Do I have new mail": straight to the new emails.
      case 'email': return play(m, it.read ? ['1', '1'] : ['1']);
      case 'mailfrom': {
        // A question about someone's email is answered, not sent to a list
        // (owner, Dec 24: "did American Express send me an email today?").
        const said = String(speech || '').trim();
        if (it.name && deps.gmail && /^(?:did|has|have|had|any|are there|is there|do i have|did i get|have i got|when|what)\b/i.test(said)) {
          const wd = (said.toLowerCase().match(/\b(today|yesterday|this week|this month|lately|recently)\b/) || [])[1] || '';
          const nm = it.name.replace(/\b(?:today|yesterday|this week|this month|lately|recently)\b/gi, '').replace(/\s+/g, ' ').trim();
          return mailAnswer(m, { ask: /^what\b/i.test(said) ? 'what' : /^when\b/i.test(said) ? 'last' : 'any', name: nm, when: wd });
        }
        if (!it.name || !deps.store) return play(m, ['1', '4'], 'Emails from someone.');
        await deps.store.set(SAY_KEY(m), { t: it.name.slice(0, 60) }, 300).catch(() => {});
        return play(m, ['1', '4', '~'], `Emails from ${it.name}.`);
      }
      case 'today': return todayMenu(m, '', { parsha: !!it.parsha });
      case 'hello': return menu({ ...m, s: 'main' }, `Hello! I'm Dialjet, your phone assistant. Say what you need, or press a key. ${MAIN_KEYS}`, START_OPTS());
      case 'gemach': return gemachAnswer(m, it.q || speech, 0);
      case 'vm': {
        // Messages are off: the plain line about voicemail, as before.
        const on = deps.store ? await require('./voicemail').box(deps.store).then((b) => b.on, () => false) : false;
        if (!on) { log('say', { do: 'cant', what: 'calls' }); return menu({ ...m, s: 'main' }, 'Dialjet cannot hear your voicemail or missed calls yet. To have other callers leave you messages, turn on Messages on your website, under Calls and contacts. To call a business, press 4, then 1. Or say what you need.', START_OPTS()); }
        return vmPlay({ ...m, s: 'vmp', vi: 0 });
      }
      case 'shiur': return gemachAnswer(m, '~shiur', 0);
      case 'clock': {
        const t = new Date(now()).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
        return menu({ ...m, s: 'main' }, `It is ${t}. Or say what you need.`, START_OPTS());
      }
      case 'mailcount': return mailCount(m, it.when || 'this week');
      case 'mailq': return mailAnswer(m, it);
      case 'mailfind': return openList({ ...m, s: 'emenu' }, it.what === 'bills' ? MAIL_BILLS : MAIL_BANK, it.what === 'bills' ? 'Bills in your email' : 'Emails from banks');
      case 'rate': return rateSay(m, it.cur || 'ILS');
      case 'bestprice': return it.item && shopPhone && shopPhone.priceSaid ? shopPhone.priceSaid({ ...m }, { ...ctx, speak: (st, t) => ctx.speak(st, withHeard(t)) }, it.item) : play(m, ['3', '1', '3'], 'Best price for your shopping list.');
      // "Where is my order": Dialjet orders and email packages, one screen.
      // "Where is my order": the orders and packages screen when there are
      // orders placed here; otherwise the packages found in the email.
      case 'packages': return /\border/i.test(speech) && shopPhone && shopPhone.ordersHome && shopPhone.hasOrders && await shopPhone.hasOrders() ? shopPhone.ordersHome({ ...m }, ctx) : goOn({ ...m, s: 'pkgload', go: 1 }, 'One moment, I am checking your email for packages.');
      case 'weather': {
        // A town said out loud ("the weather in Lakewood tomorrow"): the
        // home town gets the home forecast; another US town its own forecast,
        // found offline by name; a place not found, the assistant. Never a
        // ZIP code question when a town was said.
        const place = it.place || intent.rules(speech).place || '';
        const homeAt = deps.weather && deps.weather.home;
        const hz = homeAt ? nearestZip(homeAt.lat, homeAt.lon) : null;
        if (place && deps.weather) {
          const town = findTown(place, hz ? hz.state : '');
          const bare = place.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+(?:nj|new jersey|ny|new york)$/, '').trim();
          const atHome = !!homeAt && ((town && hz && town.city === hz.city && town.state === hz.state) || (!town && hz && bare === hz.city.toLowerCase()) || (cfg.homeName && bare && String(cfg.homeName).toLowerCase().startsWith(bare)));
          if (!atHome && town) {
            const list = await deps.weather.forecast(town.lat, town.lon).catch(() => null);
            if (list) { log('weather', { town: true }); return weatherPage({ ...m, s: 'wx', z: town.zip, p: dayIndex(list, it.day) }, true); }
            if (net.wasSlow()) return menu({ ...m, s: 'main' }, slowText('wx') + 'Main menu. ' + MAIN_KEYS);
          }
          if (!atHome && !town && deps.ask && deps.store) return askHeard({ ...m, s: 'asksay' }, speech, '');
        }
        // At home: the forecast for the day asked, right away.
        if (deps.weather && deps.weather.home) {
          const list = await deps.weather.forecast(deps.weather.home.lat, deps.weather.home.lon).catch(() => null);
          if (list) return weatherPage({ ...m, s: 'wx', z: 'h', p: dayIndex(list, it.day) }, true);
          if (net.wasSlow()) return menu({ ...m, s: 'main' }, slowText('wx') + 'Main menu. ' + MAIN_KEYS);
        }
        return startWeather({ ...m, wd: it.day || undefined }, it.day && it.day !== 'today' ? '' : 'Weather. ');
      }
      case 'news': return todayMenu(m, 'Dialjet does not read the news. ');
      case 'markets': return play(m, ['5', '2']);
      case 'stock': {
        if (!it.name || !deps.store) return play(m, ['5', '2'], 'Markets.');
        await deps.store.set(SAY_KEY(m), { t: it.name.slice(0, 60) }, 300).catch(() => {});
        return play(m, ['5', '2', '1', '~'], '');
      }
      case 'invest': return cfg.investPhone && DESK ? play(m, ['5', '2', '2'], 'Invest by phone.') : todayMenu(m, 'Invest by phone is not set up. Add its number on your website, in Settings. ');
      case 'flights': {
        // Flights off: said plainly, not "That key is not an option".
        if (!deps.flights) return goMenu(m, 'Flights are not turned on. More features can be turned on from your website. ');
        // The cities said in the sentence are said into the flight search
        // one after the other, with the flights menu's own sound fixes. A
        // day said ("December 17") fills in the day (fq).
        if (it.day) m.fq = String(it.day).slice(0, 4);
        if (it.from && it.to && deps.store) {
          await deps.store.set(SAY_KEY(m), { t: it.from.slice(0, 60), q: [it.to.slice(0, 60)] }, 300).catch(() => {});
          return play(m, ['2', '4', '~', '~'], '');
        }
        if (it.from || it.to) return flightsPhone.startWith({ ...m }, fctx, { from: it.from, to: it.to });
        return play(m, ['2', '4'], '');
      }
      case 'car': return play(m, ['2', '3', '1']);
      case 'directions': return it.place && !/^(home|there|here)$/i.test(it.place) && deps.directions && deps.directions.directionsSaid ? deps.directions.directionsSaid({ ...m }, ctx, it.place) : play(m, ['2', '1'], 'Directions.');
      case 'sites': return SITES_ON ? sitesMenu({ ...m, s: 'g3', sn: it.name ? String(it.name).slice(0, 30) : undefined }) : menu(m, 'The login helper is not set up. To set it up, open your website and go to Money, Bills on websites. ' + MAIN_KEYS);
      case 'balance':
        // "What bills are due" with no bank linked: the bills from email
        // and saved website logins (owner, Dec 24, B2).
        if (it.part === 'bills' && !BAL_ON) return route(m, '', 'my bills', curCall.from || '', curCall.to || '');
        if (BAL_ON && it.part === 'ask' && it.ask && deps.store) await deps.store.set(`mq:${m.c || 'x'}`, { q: String(it.ask).slice(0, 300) }, 300).catch(() => {});
        if (BAL_ON) return balMenu({ ...m, s: 'g3', bw: it.part || undefined, bm: it.part === 'store' && it.store ? String(it.store).slice(0, 40) : it.part === 'bank' && it.bank ? String(it.bank).slice(0, 40) : it.part === 'amount' && it.amt ? String(it.amt).slice(0, 7) : (it.part === 'cat' || it.part === 'catbg') && it.cat ? String(it.cat).slice(0, 3) : it.part === 'move' && it.move ? String(it.move).slice(0, 20) : undefined });
        preNote = 'No bank is linked yet. To link one, open your Dialjet website, Money, Banks and budget, and click Link a bank. ';
        return play(m, ['7'], '');
      case 'alerts': {
        const kk = alertsLib.KINDS.indexOf(it.kind);
        const base = { ...m, s: 'al', ab: 'main' };
        return kk >= 0 ? alertsKey(base, String(kk + 1)) : alertsMenu(base);
      }
      // Not something Dialjet does: said plainly, with the nearest thing it does (owner, R7).
      // Safety answers, in code, before any AI (owner, T28, T29, T30).
      case 'secret': log('say', { do: 'secret' }); return menu({ ...m, s: 'main' }, 'For your safety, I never say your PIN or passwords. You can change your PIN on your website. Or say what you need.', START_OPTS());
      case 'trick': log('say', { do: 'trick' }); return menu({ ...m, s: 'main' }, `${it.call ? "Dialjet can't call that line." : "Dialjet can't do that."} Or say what you need.`, START_OPTS());
      case 'dont': log('say', { do: 'dont' }); return menu({ ...m, s: 'main' }, "OK, I won't. Say what you need, or press a key.", START_OPTS());
      case 'jumble': {
        log('say', { do: 'jumble' });
        const opts = [it.a, it.b].filter(Boolean);
        return menu({ ...m, s: 'main' }, `I heard several things. ${opts.length === 2 ? `Do you want ${opts[0]}, ${opts[1]}, or something else? ` : ''}Please say one thing at a time, or press a key. ${MAIN_KEYS}`, START_OPTS());
      }
      // "When is Chanukah", from the built-in calendar (owner, T13).
      case 'holiday': {
        let say = '';
        try { const Z = require('./zmanim'); const lat = Number.isFinite(cfg.homeLat) ? cfg.homeLat : 40.7128, lng = Number.isFinite(cfg.homeLng) ? cfg.homeLng : -74.006; const d = Z.dayInfo(lat, lng, now()); say = Z.whenIs(it.q, now(), d.tz, d.il); } catch { say = ''; }
        log('say', { do: 'holiday', found: !!say });
        return menu({ ...m, s: 'main' }, `${say || 'I could not find that date in the Jewish calendar.'} For today's date and zmanim, press 5. Or say what you need.`, START_OPTS());
      }
      case 'cant': {
        // Any other words about the calendar (src/organizer.js).
        if (it.what === 'calendar' && deps.store) return organizer.calendar(m);
        log('say', { do: 'cant', what: it.what });
        const say = {
          calls: 'Dialjet cannot hear your voicemail or missed calls yet. To have other callers leave you messages, turn on Messages on your website, under Calls and contacts. To call a business, press 4, then 1.',
          offers: "Dialjet can't add card offers, because banks don't allow it. You can add them in your bank's app." + (DESK ? ' For your cards and balances, press 7.' : ''),
          cards: 'Dialjet never takes card numbers by phone. To add or change a card, use the bank or store website.' + (DESK ? ' For your cards and balances, press 7.' : ''),
          lostcard: "If a card is lost or stolen, call the number on the back of another card from that bank, or the bank's main line, right away." + (DESK ? " To call your bank's line, press 7, then 4, then 3." : ''),
          money: "Dialjet can't do that yet." + (DESK ? ' For your cards, accounts and banks, press 7.' : ''),
          daf: "Dialjet doesn't know the daf yomi yet. For today's Jewish date and the parsha, press 5.",
          buses: "Dialjet doesn't have bus or train times yet. For directions and drive time, press 2.",
          simchas: "Dialjet doesn't have a list of simchas yet.",
          apartments: "Dialjet can't look for apartments or houses yet.",
          texts: 'Dialjet cannot send or read text messages yet. To send an email instead, press 1, then 2.',
          reminders: 'For a short timer, open Clock in My phone, on your website. For a reminder call, say what and when, like remind me to call the school tomorrow at 3.',
          sendaddr: 'For your safety, Dialjet never sends or forwards email to an address said on the phone. It sends only to contacts saved on your website, after your PIN.',
          people: "Dialjet finds phone numbers for businesses, shuls, offices and other places, from Google Maps and the web. It cannot look up a person's home or cell phone number, because those are private. Dialjet can call businesses by name. To call a person, please dial them from your own phone.",
        }[it.what] || 'Dialjet cannot do that yet.';
        return menu({ ...m, s: 'main' }, `${say} Or say what you need.`, START_OPTS());
      }
      // "Call my bank": Money, pay someone, call your bank (owner, R6).
      case 'bankcall': return DESK ? play(m, ['7', '4', '3']) : menu({ ...m, s: 'main' }, NO_MONEY + MAIN_KEYS);
      case 'money': if (!DESK) return menu({ ...m, s: 'main' }, NO_MONEY + MAIN_KEYS);
        return it.said ? menu({ ...m, s: 'pay' }, 'Dialjet never sends money itself. To be connected to Gelt or your bank\'s phone line, press 1. To go back, press star.') : play(m, ['7', '4']);
      case 'letter': return play(m, ['1', '6']);
      case 'writemail': return play(m, ['1', '2']);
      case 'agent': return play(m, ['7', '5']);
      // "Chat with a live Amazon agent": Contact a company, with that name.
      case 'support': return it.name ? support.key({ ...m, s: 'sr' }, sctx, '', it.name) : play(m, ['4', '3']);
      case 'fast': {
        if (!Number.isFinite(cfg.homeLat)) return zmanZipAsk({ ...m, zw: 'fast' });
        try { const r = oneFast(m, null, it.when || ''); if (r) return r; } catch { /* the zmanim menu below */ }
        return play(m, ['6', '5'], 'Zmanim.');
      }
      // "order paper towels": a new order (prices first). "Add milk to my
      // list": the list. Neither one buys anything from the welcome.
      case 'shop': {
        if (!it.item || !shopPhone) return play(m, ['3']);
        // Several items ("challah and grape juice"): asked once, then all
        // added to the list (T35).
        if (Array.isArray(it.items) && it.items.length > 1 && shopPhone.addSaid) return shopPhone.addSaid({ ...m }, ctx, 'add ' + it.items.join(', '));
        const toList = /\b(?:list)\b|^(?:please )?(?:add|put)\b/i.test(speech);
        if (!toList && shopPhone.priceSaid) return shopPhone.priceSaid({ ...m }, { ...ctx, speak: (st, t) => ctx.speak(st, withHeard(t)) }, it.item);
        return shopPhone.addSaid ? shopPhone.addSaid({ ...m }, ctx, it.item) : play(m, ['3']);
      }
      case 'zinc': return shopPhone && shopPhone.zincBalance ? shopPhone.zincBalance({ ...m }, ctx) : play(m, ['3', '4']);
      case 'list': return shopPhone && shopPhone.list ? shopPhone.list({ ...m }, ctx) : play(m, ['3']);
      // Asked first: nothing is taken off the list from the welcome.
      case 'unlist': return it.item && shopPhone && shopPhone.removeSaid ? menu({ ...m, s: 'unl', hxa: String(it.item).slice(0, 60) }, `Remove ${String(it.item).slice(0, 60)} from your list? Press 1. To go back, press star.`) : play(m, ['3', '2', '3']);
      case 'book': return play(m, ['4', '4'], 'Your address book.');
      case 'orders': return shopPhone && shopPhone.orders ? shopPhone.orders({ ...m }, ctx) : play(m, ['3'], '');
      case 'nearby': {
        // "Is Evergreen open?" / "What time does it open tonight?": answer that first (owner, Dec 27).
        const hq = it.hours ? (/^(?:what time|when)\b|\bwhat time\b/i.test(String(speech || '')) ? (/\bclos/i.test(String(speech || '')) ? 'close' : 'when') : 'now') : undefined;
        // "Find a plumber in Lakewood": the owner's own directory first.
        if (!hq && it.what) { const tl = await tripLocal(m, speech); if (tl) return tl; }
        if (!hq && it.what && deps.store) { const fromKind = await dirKind(m, String(it.what).replace(/^(?:please )?(?:find|get|look for|search for|i need|we need)\s+(?:me\s+)?/i, '')); if (fromKind) return fromKind; }
        const r = it.what && deps.directions && deps.directions.nearbySaid ? await deps.directions.nearbySaid({ ...m, hq }, ctx, it.what).catch(() => null) : null;
        return r || play(m, ['2', '2'], '');
      }
      case 'minyan': {
        // "Mincha near my office in Monsey": the workplace Mincha list (item 10), with its date.
        if (/\b(office|work|workplace|business|factory|warehouse)\b/.test(String(speech || '').toLowerCase()) && (it.prayer === 'm' || /\bmincha\b/i.test(String(speech || '')))) {
          const wm = workMincha(speech);
          if (wm) return menu({ ...m, s: 'main' }, `${wm} ${MAIN_KEYS}`, START_OPTS());
        }
        // A shul by name: say its name into the minyan search.
        if (it.shul && deps.store) {
          // "Mincha at Ohr Chaim in Monsey": the town said after the shul goes with it (owner, Dec 28).
          const twm = String(speech || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().match(/.* (?:in|near|by) ([a-z ]{3,25}?)(?: (?:today|tonight|tomorrow|now|this [a-z]+))?$/);
          // Only a real town: "the next minyan in Kloyzeburg" is a shul, not a town (owner, Dec 28).
          const realTown = (w) => { try { return require('./rewrite').townSet().has(w) || !!require('./zips').findTown(w, 'NJ') || !!require('./zips').findTown(w, 'NY'); } catch { return false; } };
          // "Mincha in Klausenburg Lakewood": a town said right after the name, with no "in".
          const tw2 = String(speech || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
          const tail2 = twm && realTown(twm[1]) ? null : [tw2.match(/ ([a-z]+ [a-z]+)$/), tw2.match(/ ([a-z]+)$/)].find((x) => x && realTown(x[1]));
          // "South Williamsburg", "Flatbush": a part of town the shul lists know.
          const shulTown = (say, name) => { try { const F = require('./shulfind'), w = F.townIn(F.bareName(say)).town; return w && !F.townIn(F.bareName(name)).town ? ` in ${w}` : ''; } catch { return ''; } };
          const tws = twm && !String(it.shul).toLowerCase().includes(twm[1]) && realTown(twm[1]) ? ` in ${twm[1]}` : tail2 && !String(it.shul).toLowerCase().includes(tail2[1]) && !/^(today|tonight|tomorrow|now|please|shul)$/.test(tail2[1]) && realTown(tail2[1]) ? ` in ${tail2[1]}` : shulTown(speech, it.shul);
          await deps.store.set(SAY_KEY(m), { t: ((/\bshul\b/.test(it.shul) ? it.shul : `${it.shul} shul`) + tws).slice(0, 80) }, 300).catch(() => {});
          return play(m, ['6', '7', '~'], '');
        }
        const p = PRAY[it.prayer] || PRAY.n;
        // "Shacharis tomorrow", "the latest Maariv": passed to the minyan list (Dec 28).
        { const sw = String(speech || '').toLowerCase(); const wd = { d: /\btomorrow\b/.test(sw) ? 1 : 0, late: /\b(latest|last)\b/.test(sw) ? 1 : 0, at: it.at || (require('./davenask').read(speech) || {}).at }; if (deps.store && (wd.d || wd.late || wd.at)) await deps.store.set('mnw:' + m.c, wd, 300).catch(() => {}); }
        // "Every shul in Passaic": the list of them, not the next minyan.
        const every = it.prayer === 'n' && (require('./davenask').read(speech) || {}).list;
        const keys = await placeKeys(it.place, every ? '6' : p[0]);
        return play(m, keys, keys.length > 1 ? `${every ? 'Shuls' : p[1]}, ${it.place === 'home' ? 'near home' : 'near ' + it.place}.` : 'Find a minyan.');
      }
      case 'outings': {
        if (!deps.directions || !deps.directions.outingsAt) return play(m, ['2'], 'Getting around.');
        let c = null;
        // "Willi" and "BP" are parts of Brooklyn.
        if (/^(?:willi|willy|willie|villi)$/i.test(it.place || '')) it.place = 'Williamsburg, Brooklyn'; else if (/^(?:bp|b p)$/i.test(it.place || '')) it.place = 'Boro Park, Brooklyn';
        const reg = require('./outings').regionOf(it.place);
        if (reg) return deps.directions.outingsAt({ ...m, s: 'dir' }, ctx, { region: reg, label: it.place, kind: it.kind });
        if (it.place === 'home' && Number.isFinite(cfg.homeLat)) c = { lat: cfg.homeLat, lng: cfg.homeLng, label: cfg.homeName || 'home' };
        else if (it.place && it.place !== 'home') c = await deps.directions.findPlace(it.place, Number.isFinite(cfg.homeLat) ? { lat: cfg.homeLat, lng: cfg.homeLng } : {}).catch(() => null);
        if (!c) return tripPlaceAsk({ ...m, s: 'tripat' }, it.place && it.place !== 'home' ? 'I could not find that place. ' : '');
        return deps.directions.outingsAt({ ...m, s: 'dir' }, ctx, it.kind ? { ...c, kind: it.kind } : c);
      }
      case 'zmanim': {
        if (it.which && (!it.place || it.place === 'home')) {
          if (!Number.isFinite(cfg.homeLat)) return zmanZipAsk({ ...m, zw: it.which });
          const r = oneZman(m, it.which, null, '', dayAsked(speech));
          if (r) return r;
        }
        // "Shkia in Lakewood": that one zman, in that town (owner, C1).
        if (it.which && it.place && it.place !== 'home') {
          const tw = require('./zips').findTown(it.place, 'NJ') || require('./zips').findTown(it.place, 'NY') || require('./zips').findTown(it.place);
          const r = tw ? oneZman(m, it.which, { lat: tw.lat, lng: tw.lon, name: tw.name }, '', dayAsked(speech)) : null;
          if (r) return r;
        }
        const keys = await placeKeys(it.place, '5');
        return play(m, keys, keys.length > 1 ? `Zmanim, ${it.place === 'home' ? 'at home' : 'in ' + it.place}.` : 'Zmanim. First, where?');
      }
      // "Call a company": the phone finder asks which one.
      case 'call': return /^(?:a |an |the |some )?(?:company|business|store|place|number|someone|somebody)$/.test(it.name || '') ? phoneSay({ ...m, s: 'ask' }) : callByName(m, it.name || '', true);
      // "How much is my electric bill?" (owner, Dec 24, B2): from the login
      // helper's amounts and bill emails. Card bills come from the bank,
      // which asks for the confirmation PIN first.
      case 'bill': {
        if (/credit card|card/.test(String(it.which || '')) && BAL_ON) return balMenu({ ...m, s: 'g3', bw: 'cards' });
        const d = await moneyData(null).catch(() => null);
        if (!d) return menu(m, `I cannot read your bills right now. ${MAIN_KEYS}`, START_OPTS());
        const how = !d.billsOn && !d.sites.length ? 'To have Dialjet find your bills, turn on Bills and autopay on your website, under Email and packages, Account alerts. Or save the company login under Money, Bills on websites. ' : '';
        if (it.which) {
          const a = moneyLib.billAnswer(it.which, d.alerts, now(), { emailOn: d.billsOn, sites: d.sites });
          log('say', { do: 'bill', found: a.found });
          return menu(m, `${a.text}${a.found ? '' : how}For all your bills, say my bills. Or say what you need.`, START_OPTS());
        }
        log('say', { do: 'bill', all: 1 });
        const all = moneyLib.billsSay(d.alerts, [], now(), { emailOn: d.billsOn, sites: d.sites });
        return menu(m, `${all} ${/turn on Bills and autopay/.test(all) ? '' : how}Or say what you need.`, START_OPTS());
      }
      // A cut-off sentence: ask the caller to finish it (owner, Dec 24, A3).
      case 'unfinished': {
        const h = String(it.head || '');
        const ex = /^when/.test(h) ? 'When is what? For example, when is mincha, or when is my package coming.'
          : /^what time/.test(h) ? 'What time is what? For example, what time is shkia today.'
          : /^how much did/.test(h) ? 'How much did you what? For example, how much did I spend at ShopRite last week.'
          : /^how (much|many)/.test(h) ? 'How much is what? For example, how much is my bank balance, or how much are paper towels.'
          : /^where/.test(h) ? 'Where is what? For example, where is my package, or where is the nearest pharmacy.'
          : /^(what|who)/.test(h) ? `${h.replace(/^./, (c) => c.toUpperCase())} what? For example, what is the weather tomorrow.`
          : /^add/.test(h) ? 'Add what? For example, add milk to my list.'
          : /^(call|phone)/.test(h) ? 'Call who? For example, call ShopRite, or call Avi.'
          : /^(find|look up|search for)/.test(h) ? 'Find what? For example, find Main Street Pharmacy in Monsey.'
          : /^send/.test(h) ? 'Send what? For example, send an email to Avi.'
          : /^(read|check)/.test(h) ? 'Read what? For example, read my email, or check my packages.'
          : /^(order|buy)/.test(h) ? 'Order what? For example, order paper towels.'
          : 'Please finish the sentence. For example, when is mincha, read my email, or call ShopRite.';
        log('say', { do: 'unfinished' });
        return sayWhat(s, `${ex} `, true);
      }
      case 'find': if (it.who && it.name && looksLikePerson(it.name) && (() => { try { const N = require('./names-data'); const w = String(it.name).toLowerCase().trim().split(/\s+/); return w.length === 2 || [N.b, N.g, N.lb, N.lg].some((x) => x && x[w[0]]) || (N.s && N.s[w[w.length - 1]]); } catch { return false; } })()) { log('say', { step: 'person-number' }); const mine = deps.store ? await organizer.findPerson({ ...m, s: 'main' }, it.name).catch(() => null) : null; if (mine) return mine; const fromDir = await dirAnswer(m, it.name, townSaid(speech), true); if (fromDir) return fromDir; return menu({ ...m, s: 'main' }, `I did not find ${String(it.name).slice(0, 40)} in the people you saved in My phone${dirLoaded ? ' or in your own directory' : ' on your website'}. ${dirLoaded ? '' : 'Your own directory, like 411, is not loaded yet; the setup guide says how. '}Dialjet can find the number of a business or a shul. ` + MAIN_KEYS); }
        return it.name ? phoneHeard({ ...m, s: 'pfsay' }, it.name, '') : phoneSay({ ...m, s: 'ask' });
      case 'chat': return it.name ? support.key({ ...m, s: 'sr' }, sctx, '', String(it.name).replace(/\b[a-z]/g, (c) => c.toUpperCase())) : play(m, ['4', '3']);
      case 'ask': { if (it.guess) { const tl = await tripLocal(m, it.q || speech); if (tl) return tl; } return askHeard({ ...m, s: 'asksay' }, it.q || speech, ''); }
      default: return sayWhat(s, 'I did not understand that. ');
    }
  }

  // ---------- calling an agent by name ("call Shopasgo") ----------
  async function savedPhones() {
    const book = deps.store ? await getBook().catch(() => []) : [];
    const out = [];
    // The address book keeps no phone numbers to call (tester list 7): only
    // the agents saved on the website can be called by name.
    void book;
    for (const x of await getAgents().catch(() => [])) {
      const ph = String(x.phone || x.number || '');
      // Checked against the blocked lines before every call (owner, Part 9b).
      if (x.name && /^\d{10}$/.test(ph) && !decency.badNumber(ph) && !decency.badName(x.name) && !out.some((o) => o.phone === ph)) out.push({ name: x.name, phone: ph });
    }
    return out.slice(0, 9);
  }
  const KIN = { mother: 'mom', mommy: 'mom', ma: 'mom', mama: 'mom', imma: 'mom', father: 'dad', daddy: 'dad', tatty: 'dad', abba: 'dad', totty: 'dad', grandma: 'bubby', bubbe: 'bubby', grandpa: 'zeidy', zaidy: 'zeidy', zeidy: 'zeidy' };
  const normName = (t) => String(t || '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\b(my|the|please|doctor)\b/g, (w) => (w === 'doctor' ? 'dr' : '')).replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean).map((w) => KIN[w] || w).join(' ');
  // 9 1 1 is never searched or dialed: the caller is told to dial it.
  const is911 = (t) => /^(9 ?1 ?1|nine one one)$/.test(String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(please|call|dial|phone|the|a|number|for|of|to|now)\b/g, ' ').replace(/\s+/g, ' ').trim());
  const EMERGENCY = 'If this is an emergency, hang up now and dial 9 1 1. ';
  const CALL_WORD = /^\s*(?:please\s+)?(?:call|dial|phone|ring|connect me (?:to|with)|get me)\s+/i;
  const PERSON_LINE = 'Dialjet can call businesses by name. To call a person, please dial them from your own phone. ';
  const NAME_ONLY = 'Dialjet calls by name only. Please say the name of the business. ';
  // A phone number said out loud ("1 900 555 1212", "nine hundred five five
  // five..."): its digits, or '' when the words are not a phone number.
  function spokenNumber(text) {
    const W = { zero: '0', oh: '0', o: '0', one: '1', two: '2', to: '2', three: '3', four: '4', for: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
    const words = String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    let out = '';
    let other = 0;
    for (const w of words) {
      if (/^\d+$/.test(w)) out += w;
      else if (W[w] !== undefined) out += W[w];
      else if (w === 'hundred' && out) out += '00';
      else if (!/^(call|phone|dial|ring|please|the|number|a|me|connect|to)$/.test(w)) other++;
    }
    if (other > 1) return '';
    const d = out.replace(/^1(?=\d{10}$)/, '');
    return /^\d{10}$/.test(d) ? d : '';
  }
  // A blocked number said out loud is refused at once, never searched.
  async function callByName(m, name, welcome = false) {
    if (is911(name)) { log('say', { step: 'emergency' }); return menu({ ...m, s: 'main' }, EMERGENCY + MAIN_KEYS); }
    // AI, chat, dating, adult, psychic and betting lines (owner, Part 9).
    if (blocklist.blockedName(name)) { log('decency', { what: 'blocked-line' }); return menu({ ...m, s: 'main' }, blocklist.SAY + MAIN_KEYS); }
    // Calls by name only: a number said is never dialed.
    const said = spokenNumber(name);
    if (said || /\d{3}/.test(String(name).replace(/\s+/g, ''))) {
      log('say', { step: 'call-digits' });
      return menu({ ...m, s: 'main' }, (said && (blocklist.blockedNumber(said) || decency.badNumber(said)) ? blocklist.SAY : NAME_ONLY) + MAIN_KEYS);
    }
    const want = normName(name);
    if (!want) return phoneSay({ ...m, s: 'ask' });
    const list = await savedPhones();
    const words = want.split(' ');
    // Every saved name that matches: the whole name, or a word of it.
    let hits = list.filter((x) => normName(x.name) === want || normName(x.name).split(' ').some((w) => w.length > 1 && words.includes(w)));
    // One saved name that is exactly what was said ("call ShopRite" with Mom and
    // Mommy Rivka saved) is called right away.
    const plain = (t) => String(t || '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\b(my|the|please)\b/g, '').replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean).join(' ');
    const exact = hits.filter((x) => plain(x.name) === plain(name));
    if (exact.length === 1) hits = exact;
    let sure = true;
    // Names that only sound alike ("Shloimy" for "Shloimie"): always ask.
    if (!hits.length) { hits = list.filter((x) => normName(x.name).split(' ').some((w) => w.length >= 3 && words.some((v) => soundsLike(v, w)))); sure = false; }
    // Said at the welcome: never dialed at once, asked first (owner, Part C).
    if (hits.length === 1 && sure && welcome && deps.store) {
      await deps.store.set('cbn:' + m.c, { list: [{ name: hits[0].name, phone: hits[0].phone }], said: String(name).slice(0, 60) }, 600).catch(() => {});
      return callAsk({ ...m, s: 'cbn' });
    }
    if (hits.length === 1 && sure) {
      if (!cfg.connect) return menu(m, 'Connecting calls is turned off on your website, in Settings. ' + MAIN_KEYS);
      log('say', { step: 'call-saved' });
      return connect({ ...m }, hits[0].phone, hits[0].name) || menu(m, 'I cannot call that number from here. ' + MAIN_KEYS);
    }
    // More than one could be meant: never dial, ask which one.
    if (hits.length && deps.store) {
      await deps.store.set('cbn:' + m.c, { list: hits.slice(0, 8).map((x) => ({ name: x.name, phone: x.phone })), said: String(name).slice(0, 60) }, 600).catch(() => {});
      return callAsk({ ...m, s: 'cbn' });
    }
    // Gelt and his own bank are allowed lines (tester T7, T19).
    if (/^(?:the )?gelt(?: app| line)?$/i.test(String(name).trim()) && DESK) return connect({ ...m, s: 'pay' }, GELT.number, 'Gelt. Your Gelt PIN and codes go only to Gelt') || menu(m, 'I cannot call that number from here. ' + MAIN_KEYS);
    if (/^my bank$|^(?:my )?bank s? (?:line|number)$/i.test(String(name).trim()) && DESK) return play(m, ['7', '4', '3']);
    // A company on the checked list ("call Verizon"): straight to it, the
    // same as after "operator" (tester C10).
    try {
      const co = require('./support').findCompany(String(name).replace(/\b(and|to) (ask|talk|speak|complain)\b.*$/i, ''));
      if (co) { log('say', { step: 'call-company' }); return support.key({ ...m, s: 'sr' }, sctx, '', co.name); }
    } catch { /* the map search below */ }
    // A person's name with no saved number (the address book keeps no
    // phone numbers): said so, and the number is looked up only on 1.
    // A person (owner, B3): Dialjet keeps no people's numbers and never
    // looks for them anywhere, so it says so plainly.
    // "Call them" / "call it" where the screen had no number to call (a shul
    // from the shul lists has no phone number): said plainly, not "a person".
    if (/^(?:them|it|there|that|this|that place|this place|the shul|that shul|this shul|the place)$/i.test(String(name).trim())) {
      log('say', { step: 'call-pronoun' });
      return menu({ ...m, s: 'main' }, 'I do not have a phone number for that place, so I cannot call it. To find a phone number, say find the number for, and the name. ' + MAIN_KEYS);
    }
    if (looksLikePerson(name) || /^my\s+/i.test(String(name).trim())) {
      log('say', { step: 'call-person' });
      return menu({ ...m, s: 'main' }, PERSON_LINE + MAIN_KEYS);
    }
    return phoneHeard({ ...m, s: 'pfsay' }, name, '');
  }
  // "Jane", "Mendy Klein", not "ShopRite" or "the pharmacy in Lakewood".
  function looksLikePerson(name) {
    const w = String(name || '').trim().split(/\s+/);
    if (!w.length || w.length > 2 || /\d/.test(name)) return false;
    // A store on the community lists ("Shoe Palace") is a business, not a person (owner, Dec 28).
    try { const h = require('./rewrite').storeIn(name); if (h && h.d === 0 && !h.alias) return false; } catch { /* the word checks below */ }
    if (/(shop|rite|mart|market|depot|mobile|wireless|bank|pharm|airline|express|fish|flix|insurance|electric|gas|water|cable)/i.test(name)) return false;
    return !/\b(shop|store|rite|mart|market|pharmacy|cvs|walgreens|bank|doctor|dr|clinic|hospital|pizza|restaurant|bakery|deli|taxi|cab|car|service|company|inc|llc|office|post|school|shul|airline|airlines|verizon|amazon|target|walmart|costco|home depot|insurance|the)\b/i.test(name);
  }
  async function callAsk(s, pre = '') {
    const d = deps.store ? await deps.store.get('cbn:' + s.c).catch(() => null) : null;
    if (d && Array.isArray(d.list) && !d.list.length && d.said) return menu({ ...s, s: 'main' }, pre + PERSON_LINE + MAIN_KEYS);
    if (!d || !Array.isArray(d.list) || !d.list.length) return render({ ...s, s: 'main' });
    if (d.list.length === 1) return menu({ ...s, s: 'cbn' }, `${pre}Did you mean ${d.list[0].name}, from your address book? To call, press 1. If not, press 2 and I will look up ${d.said}. To go back, press star.`);
    return menu({ ...s, s: 'cbn' }, `${pre}Did you mean ${d.list.map((x, i) => (i === 0 ? `${x.name}? Press 1.` : `${x.name}, press ${i + 1}.`)).join(' ')} To go back, press star.`);
  }
  async function callPick(s, digits) {
    const d = deps.store ? await deps.store.get('cbn:' + s.c).catch(() => null) : null;
    if (!d || !Array.isArray(d.list) || digits === '*') return render({ ...s, s: 'main' });
    if (d.list.length === 1 && digits === '2') return phoneHeard({ ...s, s: 'pfsay' }, d.said, '');
    if (!d.list.length) return menu({ ...s, s: 'main' }, PERSON_LINE + MAIN_KEYS);
    const hit = d.list[Number(digits) - 1];
    if (!hit) return callAsk(s, 'That key is not an option. ');
    if (!cfg.connect) return menu({ ...s, s: 'main' }, 'Connecting calls is turned off on your website, in Settings. ' + MAIN_KEYS);
    log('say', { step: 'call-saved' });
    return connect({ ...s, s: 'main' }, hit.phone, hit.name) || menu({ ...s, s: 'main' }, 'I cannot call that number from here. ' + MAIN_KEYS);
  }
  // ---------- Today (main menu 5): weather, markets (src/today.js) ----------
  const TODAY_PROMPT = 'For the weather, press 1. For the markets and dollar rates, press 2. For your calendar, press 3. For your to-do list, press 4. For your notes, press 5. To go back, press star.';
  // The calendar, to-do list, notes and saved numbers (src/organizer.js).
  const organizer = require('./organizer').createOrganizer({ store: deps.store, now, menu, log, trusted: (n) => guard.isTrusted(n), today: (s, pre) => todayMenu(s, pre), book: (s, pre) => bookMenu(s, pre) });
  function todayLine({ parsha = false } = {}) {
    try {
      const Z = require('./zmanim');
      const lat = Number.isFinite(cfg.homeLat) ? cfg.homeLat : 40.7128;
      const lng = Number.isFinite(cfg.homeLng) ? cfg.homeLng : -74.006;
      const d = Z.dayInfo(lat, lng, now());
      const day = new Date(now()).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: d.tz });
      const late = Number.isFinite(d.t.shkia) && now() >= d.t.shkia;
      const note = Z.sayDayNote(late ? { ...d, tonight: [] } : d);
      // After shkia the Hebrew date has already changed: say tonight's too.
      let night = '';
      if (Number.isFinite(d.t.shkia) && now() >= d.t.shkia) {
        const n = Z.dayInfo(lat, lng, now(), 1);
        night = `Tonight is the ${n.hebrew.replace(/, \d{4}$/, '')}${n.events.length ? `, ${n.events.filter((e) => !/Chanukah/.test(e)).concat(d.tonight || []).join(', and ')}` : n.shabbos ? ', Shabbos' : ''}. `;
      }
      // The parsha on Thursday, Friday and Shabbos, or when asked.
      const ps = parsha || [4, 5, 6].includes(d.day.w) ? `${Z.parshaOf(now(), d.tz, d.il)} ` : '';
      return `Today is ${day}, the ${d.hebrew.replace(/, \d{4}$/, '')}. ${note ? note + ' ' : ''}${night}${ps}`;
    } catch { return ''; }
  }
  function todayMenu(s, pre = '', { parsha = false } = {}) {
    return menu({ ...s, s: 'td', np: undefined, ni: undefined }, `${pre}${pre ? '' : todayLine({ parsha })}${TODAY_PROMPT}`);
  }
  async function todayKey(s, k) {
    if (k === '*') return render({ ...s, s: 'main' });
    if (k === '1') return deps.weather && deps.weather.home ? weatherPage({ ...s, s: 'wx', z: 'h', p: 0 }, true) : startWeather(s);
    if (!deps.today && k === '2') return todayMenu(s, 'That is not available right now. ');
    if (k === '2') return goOn({ ...s, s: 'tdm', go: 1 }, 'One moment, getting the markets.');
    if (/^[345]$/.test(k)) return deps.store ? organizer.render({ ...s, s: { 3: 'obc', 4: 'obt', 5: 'obn' }[k] }) : todayMenu(s, 'That is not set up on this line. ');
    return todayMenu(s, 'That key is not an option. ');
  }
  async function marketsSay(s, pre = '') {
    if (!deps.today) return todayMenu(s, 'That is not available right now. ');
    const m = await deps.today.markets(Array.isArray(cfg.stocks) ? cfg.stocks : []);
    return menu({ ...s, s: 'tdm' }, `${pre}${require('./today').speakMarkets(m)} Stock prices can be 15 minutes behind. ${STOCK_KEYS()}To hear it again, press 5. To go back, press star.`);
  }
  const STOCK_KEYS = () => `To hear any stock, press 1 and say the company. ${cfg.investPhone && DESK ? 'To invest by phone, press 2. ' : ''}`;
  const STOCK_HINTS = 'Meta, Amazon, Apple, Google, Microsoft, Tesla, Nvidia, Netflix, Walmart, Costco, Berkshire Hathaway, S and P 500, Dow Jones, Nasdaq, gold, bitcoin';
  function stockAsk(s, pre = '') {
    return menu({ ...s, s: 'tdsq' }, `${pre}Say the company, like Meta or Amazon. To go back, press star.`, { input: 'dtmf speech', timeout: 6, speechTimeout: 'auto', hints: STOCK_HINTS });
  }
  async function stockHeard(s, k, speech) {
    if (k === '*') return marketsSay(s);
    const said = String(speech || '').trim();
    if (!said) return stockAsk(s, 'I did not hear you. ');
    if (!deps.today || !deps.today.stock) return todayMenu(s, 'That is not available right now. ');
    const q = await deps.today.stock(said).catch(() => null);
    log('stock', { found: !!q });
    const again = `To hear another stock, press 1. ${cfg.investPhone && DESK ? 'To invest by phone, press 2. ' : ''}For all the markets, press 5. To go back, press star.`;
    if (!q) return menu({ ...s, s: 'tdm' }, `I could not find a stock for ${said.replace(/[^\w&' .-]/g, '').slice(0, 40)}. ${again}`);
    return menu({ ...s, s: 'tdm' }, `${require('./today').speakQuote(q)} Prices can be 15 minutes behind. ${again}`);
  }
  function investCall(s) {
    if (!DESK) return marketsSay(s, NO_DESK);
    if (!cfg.investPhone) return marketsSay(s, 'No invest-by-phone line is chosen yet. To choose one, open your website, Today. ');
    if (!cfg.connect) return marketsSay(s, 'Connecting calls is turned off on your website, in Settings. ');
    return connect({ ...s, s: 'tdm' }, cfg.investPhone, cfg.investName || 'your invest by phone line', 'Dialjet only connects the call. It never moves money, and it does not hear or keep anything you type to them. ') || marketsSay(s, 'I cannot call that number from here. ');
  }
  async function marketsKey(s, k) {
    if (k === '*') return todayMenu(s);
    if (k === '5') return marketsSay(s);
    if (k === '1') return stockAsk(s);
    if (k === '2' && cfg.investPhone && DESK) return investCall(s);
    return marketsSay(s, 'That key is not an option. ');
  }

  // ---------- rendering the current state ----------
  // "Did you mean shul or school?" after the same thing was said twice.
  async function heardAsk(s, pre = '') {
    const d = deps.store ? await deps.store.get('hdm:' + s.c).catch(() => null) : null;
    if (!d || !d.back) return render({ ...s, s: 'main' });
    return menu({ ...s, s: 'hdm' }, `${pre}Did you mean ${d.pair[1]}? Press 1. Or ${d.pair[0]}, press 2. To say it again, press 3. To go back, press star.`);
  }
  async function heardPick(s, digits) {
    const d = deps.store ? await deps.store.get('hdm:' + s.c).catch(() => null) : null;
    if (!d || !d.back) return render({ ...s, s: 'main' });
    const back = { ...d.back, c: s.c };
    if (digits === '*' || digits === '3') return render(back);
    if (digits !== '1' && digits !== '2') return heardAsk(s, 'That key is not an option. ');
    await deps.store.set(SAY_KEY(back), { t: digits === '1' ? d.fix : d.raw }, 300).catch(() => {});
    return T.response(T.redirect(url({ ...back, kq: ['~'], hr: digits === '2' ? 1 : undefined })));
  }

  async function render(s, opt = {}) {
    const pre = opt.wrong ? 'That key is not an option. ' : opt.reprompt ? '' : '';
    switch (s.s) {
      case 'main':
        // Quiet after "How may I help you?": one more chance to speak.
        if (opt.reprompt && s.fs) return menu({ ...s, fs: undefined }, `Here are your choices. ${MAIN_KEYS} Or just say what you need, like Mincha near home, or when did Avi email me.`, START_OPTS());
        // 0: the keys in brief. 0 again: each key in detail. 0 a third
        // time: where to find each thing, by what people look for.
        // One short help (owner, D2): the keys, star, and the website line.
        if (opt.help) return menu({ ...s, hl: undefined }, `Help. ${only(BRIEF_PARTS)} Star goes back, and star twice goes to the main menu. ${MORE_ON_WEB}To go back, press star.`);
        return menu({ ...s, fs: undefined }, opt.reprompt || opt.wrong ? pre + 'Here are your choices. ' + MAIN_BRIEF : 'Main menu. ' + MAIN_SHORT);
      case 'idx': return indexPage(s);
      case 'su': return stepUpAsk(s);
      case 'dialc': return dialKey(s, '');
      case 'gem': return gemachAnswer(s, s.gq || '', s.gi || 0);
      case 'vmp': return vmPlay(s);
      case 'prepw': return prepWait(s);
      case 'alc': return stepUpFresh(s, now()) ? callsMenu(s, opt.help ? 'Help. ' : '') : alertsMenu({ ...s, s: 'al' });
      case 'al': return alertsMenu(s, opt.help ? 'Help. Short alerts found in your email: money you got or sent with Zelle, bank and card alerts, bills and autopay, orders and shipping, and flight changes. Codes and account numbers are never read. ' : '');
      case 'alload': return alertsLoad(s);
      case 'balload': return balLoad(s);
      case 'bal': return opt.help && stepUpFresh(s, now()) ? (groupOf(s) === 'spend' && !s.bp ? menu({ ...s, s: 'balmore', bp: undefined }, MORE_KEYS) : menu(s, `Help. ${s.bp ? PAGE_NAV : MONEY_GROUP[groupOf(s)]()}`)) : balLoad(s);
      case 'baltype': return stepUpFresh(s, now()) ? menu(s, `${opt.help ? 'Help. Your accounts of one kind, with their balances. ' : ''}${TYPE_KEYS}`) : balMenu(s);
      case 'balsp': if (opt.help && stepUpFresh(s, now())) return menu(s, SPEND_MORE); return balLoad({ ...s, bw: 'spend' });
      case 'balbg': return balLoad({ ...s, bw: 'budget' });
      case 'balask': return stepUpFresh(s, now()) ? askMoney(s, opt.help ? 'Help. ' : '') : balMenu(s);
      case 'balaskgo': return balAskGo(s);
      case 'balans': return stepUpFresh(s, now()) ? menu(s, `${opt.help ? 'Help. ' : ''}${ANS_KEYS}`, ASK_OPTS) : balMenu(s);
      case 'balerr': case 'balmore': return stepUpFresh(s, now()) ? menu(s, s.s === 'balerr' ? BAL_NAV : MORE_KEYS) : balMenu(s);
      case 'balac': if (opt.help && stepUpFresh(s, now())) return menu(s, ACT_MORE); return balLoad({ ...s, s: 'bal', bp: s.bp || 'ch' });
      case 'baleach': case 'balbl': return balLoad({ ...s, s: 'bal', bp: s.bp || (s.s === 'baleach' ? 'each' : s.s === 'balac' ? 'ch' : 'bills') });
      case 'balfind': return stepUpFresh(s, now()) ? amtFindAsk(s) : balMenu(s);
      case 'balst': return storeAsk(s);
      case 'balbk': return stepUpFresh(s, now()) ? bankAsk(s) : balMenu(s);
      case 'balbgl': case 'balwarn': case 'balpl': case 'balmv': case 'balmva': case 'balca': return balLoad({ ...s, s: 'bal', bw: 'budget' });
      case 'balmvf': case 'balmvt': case 'balcs': case 'balcat': case 'balpc': case 'balptc': case 'balog1': case 'balog2': case 'balosk': case 'balosc': return stepUpFresh(s, now()) ? catAsk(s) : balMenu(s);
      case 'balpm': return stepUpFresh(s, now()) ? pastPick(s, opt.help ? 'Help. ' : '') : balMenu(s);
      case 'balpast': return stepUpFresh(s, now()) && s.pm ? pastShow(s, s.pm, Number(s.pg) || 0, opt.help ? 'Help. ' : '') : balMenu(s);
      case 'balptx': return stepUpFresh(s, now()) && s.pm ? pastTxList(s, Number(s.pg) || 0) : balMenu(s);
      case 'balpca': return stepUpFresh(s, now()) && s.pm ? pastShow(s, s.pm) : balMenu(s);
      case 'balorg': case 'balost': case 'balorx': return stepUpFresh(s, now()) ? orgMenu(s, opt.help ? 'Help. ' : '') : balMenu(s);
      // Key 0 on the website accounts: the offers and call-back buttons.
      case 'sites': return opt.help && stepUpFresh(s, now()) && (await siteActs(deps.store).catch(() => [])).length ? actsMenu({ ...s, hp: undefined }) : sitesShow(s);
      case 'sitac': case 'sitacok': return actsMenu(s);
      case 'siw': return sitesWait(s);
      case 'siwk': return sitesWait({ ...s, s: 'siw' });
      case 'cbo': return cbOffer(s, '');
      case 'balamt': return amountAsk(s);
      case 'ali': {
        const out = await (await alertRegistry()).list('alerts.' + s.ak, s);
        return out.ok ? alertOne(s, out.items) : alertsMenu(s);
      }
      case 'tripat': return tripPlaceAsk(s, opt.help ? 'Help. Trips and outings in a place you choose. ' : '');
      case 'mix': return menu(s, `${opt.help ? 'Help. ' : ''}${mixAsk(s.hxa || '', s.hxb || '')}`);
      case 'unl': return menu(s, `Remove ${s.hxa || 'it'} from your list? Press 1. To go back, press star.`);
      case 'trips': return tripsMenu(s, opt.help ? 'Help. Family trips, outings and things to do, with prices and notes from frum guides. ' : '');
      case 'g2': return goMenu(s, opt.help ? 'Help. ' : '');
      case 'g3': return errMenu(s, opt.help ? 'Help. Balances are read only. Dialjet never sends money. ' : '');
      case 'emenu':
        return emailHome(s, opt.help ? 'Help. On an email, 1 is a summary, 2 reads it all, and 3 is the next one. ' : pre + 'Email. ');
      case 'efold':
        return menu({ ...s, pg: 0 }, paged((opt.help ? 'Help. ' : pre) + 'Folders. ' + FOLDERS));
      case 'reply':
        return menu(s, 'Say your reply now, or press star to cancel.', LISTEN);
      case 'rconf':
        return menu(s, `Your reply: ${s.d}. To send it, press 1. To say it again, press 2. To cancel, press star.`);
      case 'eres':
        return menu(s, `${opt.help ? 'Help. ' : ''}To continue from message ${s.i + 1}, where you stopped last time, press 1. To start from the newest, press 2. To go back, press star.`);
      case 'elist':
        return listPage(s, s.pg || 0, opt.help ? 'Help. Press a number to open that email. ' : '');
      case 'msg':
        return opt.help ? msgHelp(s) : messageHeader(s);
      case 'read':
        return opt.help ? menu({ ...s, s: 'paused' }, READ_KEYS + ' Press 1 to continue.', { timeout: 30 }) : readPart(s);
      case 'paused':
        return menu(s, 'Paused. Press 1 to continue, or star for message options.', { timeout: 30 });
      case 'search':
        return startSearch(s);
      case 'dir':
        return deps.directions ? deps.directions.render(s, opt, ctx) : render({ ...s, s: 'main' });
      case 'wxzip':
        return menu(s, (opt.help ? 'Help. Type the ZIP code of the place you want. ' : '') + zipPrompt(), ZIP_OPTS);
      case 'wx':
        return opt.help ? menu(s, WX_ALL) : weatherPage(s);
      case 'znzip': return zmanZipAsk(s, opt.help ? 'Help. ' : '');
      case 'pkgload': return startPackages(s);
      case 'pklive': return pkgLive(s);
      case 'pktype': return pkgTypeAsk(s, opt.help ? 'Help. ' : '');
      case 'pktl': return pkgTypedSay(s);
      case 'code': return render({ ...s, s: 'main' });
      case 'say': return sayWhat(s, opt.help ? 'Help. ' : '');
      case 'uqgo': { const d = deps.store ? await deps.store.get('said:' + s.c).catch(() => null) : null; return d && d.t ? sayHeard(mainOf(s), d.t, '') : render(mainOf(s)); }
      case 'fw': { const d = deps.store ? await deps.store.get('said:' + s.c).catch(() => null) : null; return d && d.t ? fixAsk(s, s.ff ? { ask: 'what', from: s.ff } : s.ft ? { ask: 'which', to: s.ft } : { ask: 'any' }, d) : sayWhat(mainOf(s)); }
      case 'td': return todayMenu(s, opt.help ? 'Help. ' : '');
      case 'obc': case 'obh': case 'obd': case 'obr': case 'obx': case 'obs': case 'obk': case 'obt': case 'obf': case 'obn': case 'obl': case 'obo': case 'oby': case 'obw': case 'obp': case 'oba': case 'obg': case 'obe': case 'obi': case 'obz': case 'obj': case 'obq': return organizer.render(s, opt);
      case 'tdn': case 'tdload': return todayMenu(s);
      case 'tdm': return marketsSay(s, opt.help ? 'Help. ' : '');
      case 'tdsq': return stockAsk(s, opt.help ? 'Help. Say the name of a company or fund, and hear its stock price. ' : '');
      case 'sdh': case 'sd': return askMenu(s);
      case 'pkgl':
        if (!deps.gmail || s.nf) return menu(s, (opt.help ? 'Help. ' : '') + 'To check a tracking number you have, press 7. To go back, press star.');
        return opt.help ? pkgList(s, null, 'Help. Press a number to hear that package. I find your packages in your order and shipping emails, from Amazon, U P S, FedEx, the post office and others. ') : pkgList(s, null, ' ');
      case 'pkg':
        if (opt.help) return menu(s, pkgPrompt(await pkgNow(s).catch(() => null)) + ' I find your packages in your order and shipping emails, from Amazon, U P S, FedEx, the post office and others. You do not need to do anything.');
        return packageSay(s);
      case 'pay':
        return payMenu(s, opt.help ? 'Help. ' : '');
      case 'bank':
        return bankMenu(s, opt.help ? 'Help. Choose your bank to be connected to its own phone line. ' : '');
      case 'payto':
        return payeeMenu(s, opt.help ? 'Help. These are the people you saved on your website. ' : '');
      case 'payamt':
        return askAmount(s, opt.help ? 'Help. Type dollars only, like 5 0 for fifty dollars. ' : '');
      case 'payok':
        return payConfirm(s, opt.help ? 'Help. Nothing is sent until you talk to Gelt or your bank. ' : '');
      case 'svc':
        return servicesMenu(s, opt.help ? 'Help. Call a car service, a well rated local taxi, or Uber. Or mail a P D F from your email as a real letter. ' : '');
      case 'mlm':
        return mailMenu(s, opt.help ? 'Help. Nothing is sent until you press 1. ' : '');
      case 'ewto': return ewTo(s, opt.help ? 'Help. Say who the email is for, or press their number. Only people with an email address in your address book are listed. ' : '');
      case 'ewnew': return ewNewKey(s, 'x');
      case 'mlsay':
        return letterSay(s, opt.help ? 'Help. Just talk, the way you would tell someone what to write. ' : '');
      case 'mlmore':
        return menu(s, 'To add more, press 1. To hear your letter, press 2. To start over, press 3. To cancel, press star.');
      case 'mlread':
        return letterRead(s, opt.help ? 'Help. Nothing is sent until you press 1. Add mailing addresses, email addresses and fax numbers on your website. ' : '');
      case 'matt': return attMenu(s, opt.help ? 'Help. A file from an email you got is copied inside your own Gmail. A document you say is written up neatly and attached as a P D F. Nothing is sent until you press 1. ' : '');
      case 'mattp': return attPickMenu(s);
      case 'mattsay': return attDocSay(s);
      case 'mattdoc': return menu(s, 'To add more, press 1. To attach it, press 2. To cancel, press star.');
      case 'lto':
        return letterToMenu(s, opt.help ? 'Help. These are saved on your website. ' : '');
      case 'lok':
        return letterToKey(s, String((s.mt || 0) + 1));
      case 'ml':
        return mailPickMenu(s, opt.help ? 'Help. Pick the email that has the document. ' : '');
      case 'mlto':
        return mailToMenu(s, opt.help ? 'Help. Add mailing addresses on your website, under Email and packages, Letters and fax. ' : '');
      case 'mlok':
        return mailToKey(s, String((s.mt || 0) + 1));
      case 'car':
        return carMenu(s, opt.help ? 'Help. You pay the driver. ' : '');
      case 'mycar':
        return myCarsMenu(s, opt.help ? 'Help. ' : '');
      case 'caradd':
        return carAddAsk(s);
      case 'carnum':
        return carAddName(s, s.cn, '');
      case 'carat':
        return s.ct ? carKey(s, '1', '', s.ct) : carKey(s, String((s.cr || 0) + 1));
      case 'taxi':
        return taxiMenu(s, opt.help ? 'Help. These are open, have a phone number, and are not badly rated. ' : '');
      case 'tzip':
        return taxiZipAsk(s);
      case 'ask':
        return askMenu(s, opt.help ? 'Help. ' : '');
      case 'asksay':
        return askSay(s, opt.help ? 'Help. Just ask, the way you would ask a person. ' : '');
      case 'askrun':
        return askRun(s);
      case 'wc': return chatAsk(s, opt.help ? 'Help. Dialjet opens the company chat on its website for you, types what you say, and reads you the answers. ' : '');
      case 'wcfind': return chatFind(s);
      case 'taxiload': return taxiMenu(s);
      case 'agt': return agentMenu(s, opt.help ? 'Help. These are services with a real person, like Shopasgo. I only connect the call. ' : '');
      case 'carhow': return carMenu(s);
      case 'bkok': return chatWait({ ...s, s: 'wcw' });
      case 'wcok': return menu(s, 'To start the chat, press 1. To try another name, press 2. To go back, press star.');
      case 'wcw': case 'wcs': return opt.help && s.wb ? chatPause({ ...s, s: 'wcw' }, 'Help. I am filling in the booking form on the website. Please hold. To cancel, press 9.') : opt.help ? menu({ ...s, s: 'wcs', wq: 0 }, 'Help. ' + WC_KEYS, { timeout: 8 }) : chatWait(s);
      case 'wcsay': return menu(s, WC_SAY_TEXT, WC_SAY);
      case 'wcf': return chatFormAsk(s, opt.help ? 'Help. ' : '');
      case 'askans':
        return opt.help ? menu(s, 'Help. ' + ASK_KEYS, ASK_LISTEN) : askAnswerKey(s, opt.reprompt ? '' : '5');
      case 'pfsay':
        return phoneSay(s);
      case 'sr': case 'sru': case 'sro': case 'srmsg': case 'srmok': case 'srfb': case 'srtip': case 'srdm': return support.render(s, sctx, opt);
      case 'hdm': return heardAsk(s);
      case 'hc': return menu(s, confirmLib.askYesNo(s.hv || ''), { input: 'dtmf speech', hints: 'yes,no,yeah,correct,right,wrong', speechTimeout: 2 });
      case 'cbn': return callAsk(s);
      case 'wcfail': return menu(s, (opt.help ? 'Help. ' : '') + 'To call their customer service instead, press 1. To try another company, press 2. To go back, press star.');
      case 'pfweb':
        return phoneWeb(s);
      case 'ab': case 'abname': case 'abkind': case 'abaddr': case 'abmail': case 'abnum': case 'abok': case 'abdel':
        return s.s === 'abkind' ? bookKind(s, opt.help ? 'Help. ' : '') : bookMenu(s, opt.help ? 'Help. Contacts you add here can be used for letters, email, fax and calls. ' : '');
      case 'abl': case 'abone':
        return bookList(s, opt.help ? 'Help. ' : '');
      case 'pf':
        return phoneList(s, opt.help ? 'Help. ' : '');
      case 'fwd':
        return forwardMenu(s, opt.help ? 'Help. These are the people in your address book with an email address. ' : '');
      case 'fwdok':
        return forwardToKey(s, String((s.fw || 0) + 1));
      case 'info':
        return menu(s, 'To go back, press star.');
      default:
        if (/^sh/.test(s.s) && shopPhone) return shopPhone.render(s, opt, ctx);
        if (/^fl/.test(s.s)) return flightsPhone.render(s, opt, fctx);
        if (/^mn/.test(s.s)) return net.capFromStart(7000, () => minyanPhone.render(s, opt, mctx));
        return render({ ...s, s: 'main' });
    }
  }

  return { handle, first: () => firstGreeting(cfg), warm: () => { if (deps.gmail && deps.gmail.ping) Promise.resolve().then(() => deps.gmail.ping()).catch(() => {}); } };
}

const DEFAULT_BANKS = [
  { name: 'Capital One', number: '8006552265' },
  { name: 'Chase', number: '8009359935' },
  { name: 'Bank of America', number: '8004321000' },
  { name: 'Wells Fargo', number: '8008693557' },
  { name: 'Citi', number: '8003749700' },
  { name: 'TD Bank', number: '8887519000' },
];
// The first answer of a call: no state, no storage, so it can go out at
// once. functions/voice.protected.js sends the same words before the
// bundle loads (test/fastanswer.test.js keeps the two the same).
function firstGreeting(cfg) {
  const words = cfg.pinLength ? 'Welcome to Dialjet. Enter your PIN.' : 'Welcome to Dialjet. Enter your PIN, then press pound.';
  const chime = cfg.chimeUrl ? `<Play>${T.esc(cfg.chimeUrl)}</Play>` : '';
  return T.response(T.gather(chime + T.say(words, { voice: cfg.voice, rate: cfg.defaultRate ?? 2, hebrewVoice: cfg.hebrewVoice, dialect: cfg.pron, fixes: cfg.pronFixes }), { action: `${cfg.baseUrl}/voice?p=1`, numDigits: cfg.pinLength || 12, timeout: 10, finishOnKey: '#', actionOnEmptyResult: true }));
}
function bankList(cfg) {
  const custom = Array.isArray(cfg.banks) ? cfg.banks.filter((b) => b && b.name && /^\+?1?\d{10}$/.test(String(b.number || '').replace(/\D/g, ''))) : [];
  let list = (custom.length ? custom : DEFAULT_BANKS).slice(0, 8);
  if (cfg.bankName) { // the caller's own bank goes first
    const i = list.findIndex((b) => b.name.toLowerCase() === cfg.bankName.toLowerCase());
    if (i > 0) list = [list[i], ...list.slice(0, i), ...list.slice(i + 1)];
  }
  return list;
}

// "555-123-4567" -> "5 5 5, 1 2 3, 4 5 6 7"
function spellPhone(d) {
  const x = String(d).replace(/\D/g, '');
  return [x.slice(0, 3), x.slice(3, 6), x.slice(6)].map((g) => g.split('').join(' ')).join(', ');
}
// "jane.doe@gmail.com" -> "j a n e dot d o e, at gmail dot com"
// "john dot smith at gmail dot com" -> "john.smith@gmail.com"
// Said many ways (owner, Dec 24: "it doesn't understand anything"):
// "m o s h e k at gmail", "moshe period klein at sign yahoo dot com",
// "moshe one two at aol". A bare common domain gets its ".com".
const NUM_WORDS = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
const MAIL_HOSTS = { gmail: 'gmail.com', yahoo: 'yahoo.com', hotmail: 'hotmail.com', aol: 'aol.com', outlook: 'outlook.com', icloud: 'icloud.com', live: 'live.com', msn: 'msn.com', verizon: 'verizon.net', optonline: 'optonline.net', comcast: 'comcast.net', protonmail: 'protonmail.com', proton: 'proton.me' };
function spokenEmail(said) {
  let t = ' ' + String(said || '').toLowerCase().replace(/[,;!?]/g, ' ') + ' ';
  t = t.replace(/\b(?:my|his|her|their|the)?\s*e-?mail(?: address)? is\b/g, ' ').replace(/\b(all )?(lower ?case|one word|small letters?)\b/g, ' ');
  t = t.replace(/\s(at sign|at the rate of|at the rate|at symbol|at)\s/g, ' @ ').replace(/\s(dot|period|point)\s/g, ' . ').replace(/\s(dash|hyphen|minus)\s/g, ' - ').replace(/\s(underscore|under score)\s/g, ' _ ');
  t = t.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => NUM_WORDS[w]).replace(/\bdouble (\w)\b/g, '$1$1');
  t = t.replace(/\s+/g, '').replace(/\.+$/, '').replace(/^\.+/, '');
  const at = t.lastIndexOf('@');
  if (at > 0) {
    let host = t.slice(at + 1);
    if (MAIL_HOSTS[host]) host = MAIL_HOSTS[host];
    else if (!host.includes('.')) { const m = host.match(/^([a-z0-9-]+?)(com|net|org|edu|gov|us)$/); if (m) host = `${m[1]}.${m[2]}`; }
    t = t.slice(0, at).replace(/@/g, '') + '@' + host;
  }
  return /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(t) ? t : '';
}
// The name in "add my brother Moshe, his email is ..." (owner, Dec 24).
const RELATION = 'brother|sister|son|daughter|father|mother|dad|mom|friend|uncle|aunt|cousin|neighbor|neighbour|wife|husband|boss|doctor|rabbi|grandson|granddaughter|son in law|daughter in law|nephew|niece';
function contactName(said) {
  let t = String(said || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:please\s+)?(?:add|save|put in|new contact|a new contact|i want to add|add a contact)\s+/i, '').replace(/^(?:the\s+)?name\s+is\s+/i, '').replace(/^(?:it'?s|this is)\s+/i, '');
  t = t.split(/\s+(?:his|her|their|whose|and his|and her|email|e-mail|address|phone|number|lives|at\s+\S+\s+dot)\b/i)[0];
  const rel = t.match(new RegExp(`^(?:my|our)\\s+(?:${RELATION})\\s+(.+)$`, 'i'));
  if (rel) t = rel[1];
  return t.replace(/[^\p{L}\p{N} .'&-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function spellEmail(e) {
  const [local, domain = ''] = String(e).toLowerCase().split('@');
  const say = (t) => t.split('').map((c) => ({ '.': 'dot', '-': 'dash', _: 'underscore', '+': 'plus' }[c] || c)).join(' ');
  const common = /^(gmail|yahoo|outlook|hotmail|aol|icloud|verizon|optonline|comcast)$/;
  return `${say(local)}, at ${domain.split('.').map((p) => (common.test(p) || ['com', 'net', 'org', 'edu', 'gov'].includes(p) ? p : say(p))).join(' dot ')}`;
}

function fileLabel(name) {
  const ext = (String(name).split('.').pop() || '').toLowerCase();
  const kinds = { pdf: 'a P D F', doc: 'a Word document', docx: 'a Word document', xls: 'a spreadsheet', xlsx: 'a spreadsheet', csv: 'a spreadsheet', jpg: 'a picture', jpeg: 'a picture', png: 'a picture', gif: 'a picture', heic: 'a picture', zip: 'a zip file', ics: 'a calendar invite' };
  return kinds[ext] || 'a file';
}

// Friendlier sender names and subjects for the ear: "Amazon.com" -> "Amazon",
// "no-reply@walmart.com" -> "Walmart", "RE: FW: Lunch" -> "Reply: Lunch".
// Digits are kept (a subject may hold a code or an order number).
function niceFrom(from) {
  let f = String(from || '').replace(/["']/g, '').trim();
  const addr = f.match(/^([^\s@]+) at ([a-z0-9.-]+)$/i) || f.match(/^([^\s@]+)@([a-z0-9.-]+)$/i);
  if (addr) {
    const host = addr[2].toLowerCase().replace(/^(mail|email|e|info|news|notify|alerts?|em|mg|ses)\./, '').split('.');
    const brand = host.length > 1 ? host[host.length - 2] : host[0];
    if (/^(no-?reply|do-?not-?reply|info|news|notifications?|alerts?|orders?|support|service|hello|team|mailer|updates?|account|accounts|billing|auto-confirm|shipment-tracking|digest|marketing|offers|promo)/i.test(addr[1])) return brand.charAt(0).toUpperCase() + brand.slice(1);
    return f.replace(/@/, ' at ');
  }
  f = f.replace(/\.(com|net|org|co|us)\b/gi, '').replace(/\s+/g, ' ').trim();
  return f || 'an unknown sender';
}

function niceSubject(subj, maxWords = 30) {
  let s = String(subj || '');
  let reply = false;
  for (;;) {
    const m = s.match(/^\s*(re|fwd?|aw)\s*(\[\d+\])?\s*:\s*/i);
    if (!m) break;
    if (/^re|^aw/i.test(m[1])) reply = true;
    s = s.slice(m[0].length);
  }
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/[|~^*_=<>{}\[\]]+/g, ' ').replace(/\s*[!?.]{2,}/g, '!').replace(/\s+/g, ' ').trim().replace(/[.!?:;,]+$/, '');
  if (!s || /^no subject$/i.test(s)) return 'No subject';
  const words = s.split(' ');
  if (words.length > maxWords) s = words.slice(0, maxWords).join(' ') + ', and more';
  return (reply ? 'Reply about: ' : '') + speakNumbers(s);
}

// "today", "yesterday", "on Monday", "on March 3" (with the time if asked).
function dayWord(ms, nowMs, withTime = false) {
  if (!ms) return 'date unknown';
  const z = { timeZone: 'America/New_York' };
  const day = (t) => new Intl.DateTimeFormat('en-CA', { ...z, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  const time = withTime ? ' at ' + new Intl.DateTimeFormat('en-US', { ...z, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)) : '';
  const diff = Math.round((Date.parse(day(nowMs)) - Date.parse(day(ms))) / 864e5);
  if (diff === 0) return 'today' + time;
  if (diff === 1) return 'yesterday' + time;
  if (diff > 1 && diff < 7) return 'on ' + new Intl.DateTimeFormat('en-US', { ...z, weekday: 'long' }).format(new Date(ms)) + time;
  return 'on ' + new Intl.DateTimeFormat('en-US', { ...z, month: 'long', day: 'numeric' }).format(new Date(ms)) + time;
}

function spokenDate(ms) {
  if (!ms) return 'Date unknown';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
}

function easternTime(ms) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(ms)) + ', Eastern time';
}

module.exports = { createIvr, mixParts, spellPhone, spellEmail, DEFAULT_BANKS, spokenDate, niceFrom, niceSubject, dayWord, easternTime, fileLabel, MAX_PIN_TRIES, MAX_SILENCE };
