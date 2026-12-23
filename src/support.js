'use strict';
// Contact a company, without logging in (Calls and contacts: 4, then 2).
//
// For a company on our checked list (src/support-data.js) the caller hears
// only what that company really has, from its own support pages:
//   1 a chat that works without logging in (the existing chat agent),
//   2 its human support line, with the menu steps read first, then the call,
//   3 a support email, said out loud and sent from the caller's own Gmail
//     only after they press 1 (the reply comes in under Email, key 1),
//   4 how to ask for a callback,
//   5 the number, email and date checked, slowly.
// Any other company falls back to the web search for a chat page or a
// phone number ("from the web, please check it").
//
// Nothing here logs in, keeps a password or passes on a code. After a call
// the caller can press 1 or 2 (did you reach a person?) or type a better
// number. Typed numbers are only shown on the owner's website as tips to
// check: they are never called on their own.

const { COMPANIES } = require('./support-data');
// A longer checked list, kept out of the public code: used when it is here.
let EXTRA = [];
try { EXTRA = require('./support-extra').EXTRA || []; } catch (e) { EXTRA = []; }

const norm = (t) => ` ${String(t || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|company|customer|service|services|support|please|i|want|to|call|reach|contact|chat|with|my)\b/g, ' ').replace(/\s+/g, ' ').trim()} `;

// The company the caller named, or null.
function findCompany(said) {
  const t = norm(said);
  if (t.trim().length < 2) return null;
  // Our own list first; the longer list only when it does not know the name.
  for (const list of [COMPANIES, EXTRA]) {
    let best = null; let len = 0;
    for (const c of list) {
      for (const n of [c.name, ...(c.aliases || [])]) {
        const k = norm(n);
        if (k.trim().length > 2 && t.includes(k) && k.length > len) { best = c; len = k.length; }
      }
    }
    if (best) return best;
  }
  return null;
}

// A name that was misheard or misspelled ("verison", "con edisen"): the
// closest company name, only when it is close. Asked about before use.
function closeCompany(said) {
  const { distance } = require('./shop/spell');
  // A spelled name keeps its letter I ("A P F I S H").
  const t = norm(require('./heard').joinSpelled(said)).replace(/ /g, '');
  if (t.length < 4) return null;
  let best = null; let bd = Infinity;
  for (const list of [COMPANIES, EXTRA]) {
    for (const c of list) {
      for (const n of [c.name, ...(c.aliases || [])]) {
        const k = norm(n).replace(/ /g, '');
        if (k.length < 4) continue;
        const max = k.length <= 5 ? 1 : k.length <= 9 ? 2 : 3;
        const d = distance(t, k);
        if (d <= max && d < bd) { bd = d; best = c; }
      }
    }
    if (best) return best;
  }
  return null;
}

// "8009220204" -> "8 0 0, 9 2 2, 0 2 0 4"
const slow = (d) => { const x = String(d).replace(/\D/g, ''); return [x.slice(0, 3), x.slice(3, 6), x.slice(6)].map((g) => g.split('').join(' ')).join(', '); };
const spellMail = (e) => String(e).toLowerCase().replace('@', ' at ').replace(/\./g, ' dot ');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const sayDate = (d) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : 'an unknown date'; };
// Passwords, PINs, codes, card or account numbers: never sent anywhere.
const BLOCKED = /\b(password|passcode|pin( number)?|security code|verification code|one time code|otp|social security|ssn|card number|account number|routing number|cvv)\b|\d[\d\s-]{7,}\d/i;

const SAY = { input: 'dtmf speech', numDigits: 1, timeout: 8, speechTimeout: 'auto' };
const MSG = { input: 'dtmf speech', numDigits: 1, timeout: 10, speechTimeout: 'auto' };

function createSupport({ log = () => {} } = {}) {
  const byId = (id) => COMPANIES.find((c) => c.id === id) || EXTRA.find((c) => c.id === id) || null;
  const statKey = (id) => 'srstat:' + id;
  const msgKey = (s) => 'srmsg:' + s.c;

  function ask(s, ctx, pre = '') {
    return ctx.menu({ ...s, s: 'sr', si: undefined, sq: undefined }, pre + 'Contact a company, without logging in. Say the company, like Verizon, P S E and G, Medicare or U P S.', SAY);
  }

  const hasRoute = (c) => !!(c.guest_chat_url || c.direct_phone || c.support_email);

  function choices(c, ctx) {
    const out = [];
    if (c.guest_chat_url && ctx.canChat()) out.push('To chat with them without logging in, press 1.');
    if (c.direct_phone) out.push(ctx.canCall() ? 'To call their support line, press 2.' : 'Their phone number is on key 5.');
    if (c.support_email && ctx.canEmail()) out.push('To email them from your Gmail, press 3.');
    if (c.callback) out.push('To hear how to ask for a callback, press 4.');
    out.push('For their number and email, slowly, press 5. For another company, press 7. To go back, press star.');
    return out.join(' ');
  }

  async function options(s, ctx, pre = '') {
    const c = byId(s.si);
    if (!c) return ask(s, ctx);
    const st = (ctx.store && await ctx.store.get(statKey(c.id)).catch(() => null)) || {};
    const warn = (st.bad || 0) >= 3 && (st.bad || 0) > (st.ok || 0) ? ' Callers say this number may be out of date. ' : ' ';
    return ctx.menu({ ...s, s: 'sro' }, `${pre}${c.name}, ${c.category}.${c.notes ? ' ' + String(c.notes).replace(/[.\s]+$/, '') + '.' : ''}${c.from_search ? ' This number is from a search, not checked on their own website. Please double-check it.' : ` Checked ${sayDate(c.last_verified)} on their own website.`}${warn}${choices(c, ctx)}`, { timeout: 8 });
  }

  async function heard(s, ctx, speech, k) {
    if (k === '*') return ctx.back(s);
    if (!speech) return ask(s, ctx, 'I did not hear a name. ');
    // "yes", "um", "thank you": not a company name, so ask again (same check as Shopping).
    if (require('./shop/phone').isFiller(speech)) return ask(s, ctx, 'I did not catch the name. ');
    const c = findCompany(speech);
    log('support', { step: 'heard', known: !!c });
    if (!c) {
      const near = closeCompany(speech);
      if (near) return ctx.menu({ ...s, s: 'srdm', si: near.id, sq: String(speech).replace(/[^\w &'.-]/g, '').slice(0, 60) }, `Did you mean ${near.name}? If yes, press 1. If no, press 2. To say it again, press 3. To go back, press star.`);
    }
    if (c && hasRoute(c, ctx)) return options({ ...s, si: c.id }, ctx);
    // Known name but nothing checked yet: say any checked note, then search the web.
    const sq = c ? c.name : String(speech).replace(/[^\w &'.-]/g, '').slice(0, 60);
    // Not on the checked list at all: look on the web right away.
    if (!c && sq && ctx.canChat && ctx.canChat()) { log('support', { step: 'web' }); return ctx.webChat({ ...s, sq }, sq); }
    const note = c && c.notes && c.src ? `${c.name}. ${c.notes}. ` : '';
    return ctx.menu({ ...s, s: 'sru', sq }, `${note}I do not have checked routes for ${sq} yet. To look for a chat page that works without logging in, press 1. To find their phone number on the web, press 2. To say another name, press 3. To go back, press star.`);
  }

  async function unknownKey(s, ctx, k) {
    if (k === '*') return ctx.back(s);
    if (k === '1') return ctx.webChat(s, s.sq || '');
    if (k === '2') return ctx.webPhone(s, s.sq || '');
    if (k === '3') return ask(s, ctx);
    return ctx.menu(s, 'That key is not an option. To look for a chat page, press 1. To find their phone number, press 2. To say another name, press 3. To go back, press star.');
  }

  async function optionKey(s, ctx, k) {
    const c = byId(s.si);
    if (!c || k === '*') return ctx.back(s);
    if (k === '7') return ask(s, ctx);
    if (k === '1' && c.guest_chat_url && ctx.canChat()) { log('support', { step: 'chat' }); return ctx.openChat(s, c.name, c.guest_chat_url); }
    if (k === '2' && c.direct_phone && ctx.canCall()) {
      log('support', { step: 'call' });
      const steps = c.phone_menu_steps ? `When they answer: ${c.phone_menu_steps}. I will say it once more: ${c.phone_menu_steps}. ` : '';
      return ctx.connect({ ...s, s: 'srfb' }, c.direct_phone, c.name, steps) || options(s, ctx, 'I cannot call that number from here. ');
    }
    if (k === '3' && c.support_email && ctx.canEmail()) {
      return ctx.menu({ ...s, s: 'srmsg' }, `Your email to ${c.name}. After the tone, say your message: your name, what it is about, and how to reach you. Do not say passwords, PINs, codes or card numbers.`, MSG);
    }
    if (k === '4' && c.callback) return options(s, ctx, `${c.callback}. `);
    if (k === '5') {
      const parts = [c.direct_phone ? `Phone: ${slow(c.direct_phone)}.` : 'I do not have a checked phone number.', c.phone_menu_steps ? `Then: ${c.phone_menu_steps}.` : '', c.support_email ? `Email: ${spellMail(c.support_email)}.` : '', c.from_search ? 'From a search, please double-check.' : `Checked ${sayDate(c.last_verified)}.`];
      return options(s, ctx, parts.filter(Boolean).join(' ') + ' ');
    }
    return options(s, ctx, 'That key is not an option. ');
  }

  async function message(s, ctx, speech, k) {
    if (k === '*') return options(s, ctx, 'Nothing was sent. ');
    if (!speech) return ctx.menu(s, 'I did not hear a message. Say it after the tone, or press star to cancel.', MSG);
    if (BLOCKED.test(speech)) { log('support', { step: 'blocked' }); return ctx.menu(s, 'For your safety, I do not send passwords, PINs, codes, or card or account numbers. Nothing was sent. Please say it again without them, or press star to cancel.', MSG); }
    await ctx.store.set(msgKey(s), { t: String(speech).slice(0, 1500) }, 900);
    return ctx.menu({ ...s, s: 'srmok' }, `Your message to ${byId(s.si).name}: ${String(speech).slice(0, 1500)}. To send it from your Gmail, press 1. To say it again, press 2. To cancel, press star.`, { timeout: 8 });
  }

  async function messageKey(s, ctx, k) {
    const c = byId(s.si);
    if (!c || k === '*') return c ? options(s, ctx, 'Nothing was sent. ') : ctx.back(s);
    if (k === '2') return ctx.menu({ ...s, s: 'srmsg' }, 'Say your message after the tone.', MSG);
    if (k !== '1') return ctx.menu(s, 'To send it, press 1. To say it again, press 2. To cancel, press star.');
    const m = (await ctx.store.get(msgKey(s)).catch(() => null)) || {};
    if (!m.t) return options(s, ctx, 'I lost the message. Nothing was sent. ');
    try {
      await ctx.sendEmail(c.support_email, 'Customer question', `${m.t}\n\nSent from my phone. Please reply to this email.`);
    } catch {
      log('support', { step: 'email', ok: false });
      return options(s, ctx, 'Sorry, the email could not be sent. ');
    }
    await ctx.store.set(msgKey(s), {}, 60).catch(() => {});
    log('support', { step: 'email', ok: true });
    return options(s, ctx, `Sent to ${c.name}. Their answer will come to your email, under key 1 on the main menu. `);
  }

  // After the call to the company: did it work?
  const FB = 'Did you reach a person? If yes, press 1. If no, press 2. To type a better number for them, press 3. To skip, press star.';
  function feedback(s, ctx, pre = '') {
    const c = byId(s.si);
    return ctx.menu({ ...s, s: 'srfb' }, `${pre}Back from ${c ? c.name : 'the call'}. ${FB}`, { timeout: 8 });
  }
  async function feedbackKey(s, ctx, k) {
    const c = byId(s.si);
    if (!c || k === '*') return c ? options(s, ctx) : ctx.back(s);
    if (k === '1' || k === '2') {
      const st = (await ctx.store.get(statKey(c.id)).catch(() => null)) || {};
      const next = { ok: (st.ok || 0) + (k === '1' ? 1 : 0), bad: (st.bad || 0) + (k === '2' ? 1 : 0), at: ctx.today() };
      await ctx.store.set(statKey(c.id), next, 365 * 86400).catch(() => {});
      log('support', { step: 'feedback', ok: k === '1' });
      return options(s, ctx, 'Thank you. ');
    }
    if (k === '3') return ctx.menu({ ...s, s: 'srtip' }, `Type the better number for ${c.name}, 10 digits. To go back, press star.`, { numDigits: 10, timeout: 12 });
    return feedback(s, ctx, 'That key is not an option. ');
  }
  async function tipKey(s, ctx, k) {
    const c = byId(s.si);
    if (!c || k === '*') return c ? feedback(s, ctx) : ctx.back(s);
    const d = String(k).replace(/^1(?=\d{10}$)/, '');
    if (!/^[2-9]\d{9}$/.test(d)) return ctx.menu(s, 'That is not a full phone number. Type 10 digits, or press star.', { numDigits: 10, timeout: 12 });
    const box = (await ctx.store.get('srtips').catch(() => null)) || {};
    const tips = [...(box.tips || []), { id: c.id, name: c.name, number: d, at: ctx.today() }].slice(-30);
    await ctx.store.set('srtips', { tips }, 365 * 86400).catch(() => {});
    log('support', { step: 'tip' });
    return options(s, ctx, 'Thank you. It is saved as a tip on your website, under Services. It is not used until it is checked. ');
  }

  function key(s, ctx, digits, speech) {
    switch (s.s) {
      case 'sr': return heard(s, ctx, speech, digits);
      case 'sru': return unknownKey(s, ctx, digits);
      case 'sro': return optionKey(s, ctx, digits);
      case 'srmsg': return message(s, ctx, speech, digits);
      case 'srmok': return messageKey(s, ctx, digits);
      case 'srfb': return feedbackKey(s, ctx, digits);
      case 'srtip': return tipKey(s, ctx, digits);
      case 'srdm': {
        if (digits === '*') return ctx.back(s);
        if (digits === '3') return ask(s, ctx);
        const c = byId(s.si);
        if (digits === '1' && c) return hasRoute(c, ctx) ? options({ ...s, si: c.id }, ctx) : ctx.menu({ ...s, s: 'sru', sq: c.name }, `I do not have checked routes for ${c.name} yet. To look for a chat page that works without logging in, press 1. To find their phone number on the web, press 2. To say another name, press 3. To go back, press star.`);
        if (digits === '2') return ctx.menu({ ...s, s: 'sru' }, `I do not have ${s.sq || 'that name'} on my list. To look for a chat page that works without logging in, press 1. To find their phone number on the web, press 2. To say another name, press 3. To go back, press star.`);
        return ctx.menu(s, `Did you mean ${c ? c.name : 'that'}? If yes, press 1. If no, press 2. To say it again, press 3. To go back, press star.`);
      }
      default: return ask(s, ctx);
    }
  }
  function render(s, ctx, opt = {}) {
    const pre = opt.help ? 'Help. Dialjet gives you the ways a company can be reached without logging in: its chat, its own support line, its support email, or a callback. ' : '';
    switch (s.s) {
      case 'sro': case 'sru': return s.s === 'sro' ? options(s, ctx, pre) : ctx.menu(s, pre + 'To look for a chat page, press 1. To find their phone number, press 2. To say another name, press 3. To go back, press star.');
      case 'srfb': return feedback(s, ctx, pre);
      case 'srmok': return messageKey(s, ctx, '');
      case 'srmsg': return ctx.menu(s, pre + 'Say your message after the tone, or press star to cancel.', MSG);
      case 'srtip': return ctx.menu(s, pre + 'Type the better number, 10 digits. To go back, press star.', { numDigits: 10, timeout: 12 });
      case 'srdm': return key(s, ctx, '', '');
      default: return ask(s, ctx, pre);
    }
  }
  return { ask, key, render };
}

module.exports = { createSupport, findCompany, BLOCKED, EXTRA };
