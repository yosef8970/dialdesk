'use strict';
// The Email app of My phone. It reads and sends with the owner's own Gmail
// (src/gmail.js to read only, or the owner's own script, src/mailscript.js).
//   - An email goes out only from the "Check it" screen, once.
//   - Emails are never trusted: everything in them is escaped, no picture is
//     loaded, no link is opened, and bad words are hidden (hideIndecent).
//   - Nothing is ever deleted; "Put away" is Gmail's archive.
// The owner's own things are in ph-mailset (sealed): blocked senders,
// important people, ready letters, and emails put aside until later.
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const R = require('../reminders');
const UI = require('./phoneui');
const { esc, icon, ava, opt } = UI;
const { FILES, ago } = require('./phonebase');
const EMAIL = /^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i;
const MSGID = /^[0-9a-zA-Z]{6,40}$/;
const SET = 'ph-mailset', SHOW = 8, MANY = 10;
const FULL = 'There is no more room. Please delete something first.';
const NO_CARD = 'That looks like a card number, so it was not saved.';
const OLD = 'This needs the newest email script. Update it on your website, on the Connections page.';
const NO_PDF = 'Nothing was sent. That note has letters a PDF made here cannot show, such as Hebrew. Use "Email it" instead.';
const ascii = (t) => String(t).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u00a0/g, ' ');
const plain = (t) => /^[\x0a\x20-\x7e]*$/.test(ascii(t));
const low = (t) => String(t || '').toLowerCase();
const FOLDERS = {
  '': ['Inbox', 'in:inbox', 'inbox'], unread: ['Unread', 'in:inbox is:unread', 'mail'], vip: ['Important people', '', 'favorite'], star: ['Starred', 'is:starred', 'star'],
  personal: ['Personal', 'in:inbox category:primary', 'person'], bills: ['Bills', 'in:inbox (bill OR invoice OR statement OR "payment due" OR "amount due" OR autopay) newer_than:90d', 'receipt'],
  orders: ['Orders', 'in:inbox (category:purchases OR order OR shipped OR delivery OR tracking) newer_than:90d', 'local_shipping'], sales: ['Sales', 'category:promotions', 'sell'],
  files: ['With files', 'has:attachment', 'attach_file'], later: ['Put aside', '', 'schedule'], sent: ['Sent', 'in:sent', 'send'], away: ['Put away', '-in:inbox -in:sent -in:drafts', 'package_2'], drafts: ['Drafts', '', 'drafts'],
};
const READY = [['Thank you', 'Thank you very much. I appreciate it.'], ['I will call', 'I got your email. I will call you soon.'], ['Not for me', 'Thank you for writing. It is not for me, so please take me off your list.'], ['Mazel tov', 'Mazel tov! Wishing you much nachas.'], ['Please send a bill', 'Please send me a bill with the total and how to pay it. Thank you.']];

async function mine(store) {
  const d = (await store.get(SET).catch(() => null)) || {}, l = (k) => (Array.isArray(d[k]) ? d[k].filter(Boolean) : []);
  return { block: l('block'), vip: l('vip'), ready: l('ready'), later: l('later'), read: d.read === true };
}
async function keep(u, d) { if (Buffer.byteLength(JSON.stringify(d)) > u.maxSealed) return false; await u.store.set(SET, d); return true; }
const people = (v) => [...new Set(String(v || '').slice(0, 1500).split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean))];

function letter(p, u) {
  const re = MSGID.test(String(p.re || '')) ? String(p.re) : '', fw = !re && MSGID.test(String(p.fw || '')) ? String(p.fw) : '';
  const m = { re, fw, all: re && p.all === '1' ? '1' : '', to: people(p.to).join(', '), cc: re || fw ? '' : people(p.cc).join(', '), bcc: re || fw ? '' : people(p.bcc).join(', '), subject: u.line(p.subject, 150), text: u.para(p.text, re ? 2000 : 8000), at: '', nt: '' };
  if (!re && !fw) { if (/^[0-9a-zA-Z]{6,40}\.\d{1,2}$/.test(String(p.at || ''))) m.at = p.at; if (u.okId(p.nt)) m.nt = p.nt; }
  const every = [m.to, m.cc, m.bcc].flatMap(people);
  if (!re && (!people(m.to).length || every.some((x) => !EMAIL.test(x)))) m.bad = 'That email address does not look right.';
  else if (every.length > MANY && !re) m.bad = `Please send to ${MANY} people or less at one time.`;
  else if (fw && every.length > 1) m.bad = 'Please forward to one person at a time.';
  else if (!fw && !m.text) m.bad = 'Please type your email first.';
  return m;
}

const ACTS = {
  async phreview(p, u) {
    if (!p.draft) return ''; // the "Check it" screen, drawn below
    const m = letter(p, u);
    if (!m.text) return 'Please type your email first.';
    if (hasCard(m.text)) return NO_CARD;
    const l = await u.rows(u.store, 'ph-drafts');
    return (await u.put(u.store, 'ph-drafts', [{ id: u.okId(p.dr) ? p.dr : u.newId(), to: m.to, ...(m.cc ? { cc: m.cc } : {}), ...(m.bcc ? { bcc: m.bcc } : {}), subject: m.subject, text: m.text.slice(0, 4000), at: u.now() }, ...l.filter((x) => x.id !== p.dr)].slice(0, 12))) ? 'Draft saved.' : FULL;
  },
  phdraftdel: (p, u) => u.del('ph-drafts'),
  async phsend(p, u) {
    // Sent only from the "Check it" screen, and only once: the screen's
    // own number is remembered, so a reload never sends it twice.
    const mail = u.ctx.mail;
    if (!mail || (!mail.send && !mail.reply)) return 'Email cannot be sent yet. Connect it on the Connections page.';
    const m = letter(p, u);
    if (m.bad) return m.bad;
    if (m.fw && !mail.forward) return 'Forwarding is not set up yet.';
    if (!u.okId(p.n)) return 'Please check the email again before sending.';
    const to = people(m.to), cc = people(m.cc), bcc = people(m.bcc);
    let docs = [];
    if (m.nt) {
      const n = await u.store.get('ph-note-' + m.nt).catch(() => null);
      if (!n || !n.t) return 'That note is not here any more, so nothing was sent.';
      if (!plain(n.t)) return NO_PDF;
      docs = [{ name: 'Note.pdf', b64: require('../pdf').textPdf(ascii(n.t).slice(0, 12000)).pdf.toString('base64') }];
    }
    const files = m.at ? [{ m: m.at.split('.')[0], n: Number(m.at.split('.')[1]) }] : [];
    const sent = await u.store.get('ph-sent').catch(() => null);
    const seen = Array.isArray(sent) ? sent : [];
    if (seen.includes(p.n)) return 'That email was already sent.';
    await u.store.set('ph-sent', [p.n, ...seen].slice(0, 30));
    try {
      if (m.re) await (m.all ? mail.replyAll(m.re, m.text) : mail.reply(m.re, m.text));
      else if (m.fw) await mail.forward(m.fw, m.to);
      else if (to.length > 1 || cc.length || bcc.length) await mail.send3(to, m.subject, m.text, { cc, bcc, files, docs });
      else if (files.length || docs.length) await mail.send2(m.to, m.subject, m.text, { files, docs });
      else await mail.send(m.to, m.subject, m.text);
    } catch (e) {
      u.log('phone-mail', { ok: false, kind: e.kind || 'error' });
      // The script said no before sending anything.
      if (e.kind === 'old-script' || e.kind === 'too-big' || e.kind === 'bad-to') { await u.store.set('ph-sent', seen); return `Nothing was sent. ${e.kind === 'old-script' ? OLD : e.kind === 'too-big' ? 'The file is too big for an email.' : 'An address does not look right.'}`; }
      // No clear answer: it may have gone out, so it is not offered again.
      return 'Email did not confirm that it was sent. Look in your Sent mail before trying again.';
    }
    u.log('phone-mail', { ok: true });
    if (u.okId(p.dr)) await u.store.set('ph-drafts', (await u.rows(u.store, 'ph-drafts')).filter((x) => x.id !== p.dr));
    return 'Your email was sent.';
  },
  // Star, read, put away: in the owner's own Gmail.
  async phmark(p, u) {
    const mail = u.ctx.mail, say = { read: 'Saved. It is marked as read.', unread: 'Saved. It is new again.', star: 'Saved with a star.', unstar: 'Removed the star.', away: 'Removed from your inbox. It is in Put away.', back: 'Saved. It is back in your inbox.' }[p.do];
    if (!mail || !say || !MSGID.test(String(p.i || ''))) return '';
    if (!mail.mark) return OLD;
    try { await mail.mark(p.i, p.do); return say; } catch (e) { return e.kind === 'old-script' ? OLD : 'Your email did not answer. Please try again.'; }
  },
  async phmset(p, u) {
    const d = await mine(u.store), who = low(u.line(p.who, 120)), n = u.line(p.n, 40), t = u.para(p.t, 1500);
    const add = (k, max) => { d[k] = [who, ...d[k].filter((x) => x !== who)].slice(0, max); };
    if (['block', 'vip'].includes(p.do) && !EMAIL.test(who)) return 'That email address does not look right.';
    let say = 'Saved.';
    if (p.do === 'block') { if (d.block.length >= 60 && !d.block.includes(who)) return FULL; add('block', 60); d.vip = d.vip.filter((x) => x !== who); say = 'Saved. You will not see emails from them here.'; } else if (p.do === 'vip') { if (d.vip.length >= 30 && !d.vip.includes(who)) return FULL; add('vip', 30); d.block = d.block.filter((x) => x !== who); say = 'Saved. They are in Important people.'; } else if (p.do === 'unblock' || p.do === 'unvip') { const k = p.do.slice(2); d[k] = d[k].filter((x) => x !== who); say = 'Removed.'; } else if (p.do === 'ready') {
      if (!n || !t) return 'Please type a name and the letter.';
      if (hasCard(n) || hasCard(t)) return NO_CARD;
      if (decency.badText(`${n} ${t}`)) return 'That cannot be saved here.';
      const id = u.okId(p.id) ? p.id : u.newId();
      if (d.ready.length >= 15 && !d.ready.some((x) => x.id === id)) return FULL;
      d.ready = [{ id, n, t }, ...d.ready.filter((x) => x.id !== id)];
    } else if (p.do === 'unready') { d.ready = d.ready.filter((x) => x.id !== p.id); say = 'Deleted.'; } else if (p.do === 'open') d.read = p.on === '1'; else if (p.do === 'later') {
      if (!MSGID.test(String(p.i || ''))) return '';
      const wd = new Date(u.today + 'T12:00:00Z').getUTCDay(), days = { eve: 0, tom: 1, week: ((7 - wd) % 7) || 7 }[p.w];
      if (days === undefined) return '';
      const tz = (await R.place(u.store)).tz, day = R.plus(u.today, days), at = p.w === 'eve' ? u.now() + 4 * 3600000 : Z.atClock(partsOf(day), '08:00', tz);
      d.later = [{ i: p.i, t: at }, ...d.later.filter((x) => x.i !== p.i && x.t > u.now() - 7 * 86400000)].slice(0, 50);
      say = `Saved. It comes back ${p.w === 'eve' ? 'in 4 hours' : p.w === 'tom' ? 'tomorrow morning' : 'on Sunday morning'}.`;
    } else if (p.do === 'now') { d.later = d.later.filter((x) => x.i !== p.i); say = 'Saved. It is back in your inbox.'; } else return '';
    return (await keep(u, d)) ? say : FULL;
  },
};
const Z = require('../zmanim');
const partsOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return { y, m, d }; };

// A login or pickup code inside an email, to show it big.
function codeIn(t) {
  const m = /\b(?:code|passcode|pin|verification|confirm\w*)\b[^\d\n]{0,60}\b(\d{4,8})\b/i.exec(t) || /\b(\d{4,8})\b[^\d\n]{0,30}\b(?:is your|code)\b/i.exec(t);
  return m && !/^(19|20)\d\d$/.test(m[1]) ? m[1] : '';
}

async function mail(p, u) {
  const { ctx, to, f, hid } = u, box0 = ctx.mail;
  if (!box0) return { body: UI.empty('mail', 'Your email is not connected yet.', `<p><a class="btn" href="${u.base}/shop?p=connect">Connect email</a></p>`) };
  const a = String(p.a || ''), [drafts, d, ppl] = await Promise.all([u.rows(u.store, 'ph-drafts'), mine(u.store), u.rows(u.store, 'ph-people')]);
  const enc = encodeURIComponent, sig = u.set.sig ? '\n\n' + u.set.sig : '';
  const s = ['more', 'find', 'ready', 'lists'].includes(u.s) ? u.s : '', box = !s && Object.prototype.hasOwnProperty.call(FOLDERS, u.s) ? u.s : '';
  const tab = ['mail', [['&v=mail', 'Inbox', 'inbox'], ['&v=mail&s=find', 'Search', 'search'], ['&v=mail&s=more', 'Folders', 'list_alt'], ['&v=mail&s=lists', 'Settings', 'tune']], s ? '&v=mail&s=' + (s === 'ready' ? 'lists' : s) : box ? '&v=mail&s=more' : '&v=mail'];
  const fb = box0.send ? ['&v=new', 'Write', 'edit'] : null;

  const write = async (m) => {
    const book = await u.store.get('book').catch(() => null);
    const l = [...ppl.map((y) => [y.n, y.e]), ...(Array.isArray(book) ? book : []).map((y) => [y && y.name, y && y.email])].filter(([, e]) => e);
    const addr = (n, words, v, need = '') => `<label class="f">${words} <input name="${n}" maxlength="600" autocapitalize="off" list="phto"${need} value="${esc(v || '')}"></label>`;
    const top = m.re ? hid({ re: m.re, to: m.to, ...(m.all ? { all: 1 } : {}) }) + `<p>Reply to <b>${esc(m.to)}</b>${m.all ? ' and everyone else on it' : ''}</p>` : `${addr('to', 'To', m.to, ' required')}${m.fw ? hid({ fw: m.fw }) : `<details${m.cc || m.bcc ? ' open' : ''}><summary>Cc and Bcc</summary>${addr('cc', 'Cc (everyone sees them)', m.cc)}${addr('bcc', 'Bcc (nobody sees them)', m.bcc)}</details><label class="f">Subject <input name="subject" maxlength="150" value="${esc(m.subject)}"></label>`}`;
    const att = m.at || m.nt ? `${hid({ ...(m.at ? { at: m.at } : {}), ...(m.nt ? { nt: m.nt } : {}) })}<p class="pbest">${icon('attach_file')} ${m.nt ? 'Your note, as a PDF' : esc(m.atName || 'A file from your email')}</p>` : '';
    return f('phreview', `${top}${m.fw ? '<p class="muted">The email goes out as it is, with its files.</p>' : `<label class="f">Your email <textarea name="text" rows="9" required maxlength="${m.re ? 2000 : 8000}">${esc(m.text)}</textarea></label>`}${att}${m.dr ? hid({ dr: m.dr }) : ''}<datalist id="phto">${l.map(([n, e]) => `<option value="${esc(e)}">${esc(n)}</option>`).join('')}</datalist><p class="row"><button>${icon('send')} Check it before sending</button>${m.re || m.fw ? '' : '<button class="ghost" name="draft" value="1" formnovalidate>Save as a draft</button>'}</p>`);
  };

  if (a === 'phreview' && !p.draft) {
    const m = letter(p, u); m.dr = u.okId(p.dr) ? p.dr : '';
    const n = [m.to, m.cc, m.bcc].flatMap(people).length;
    return { back: '&v=mail', title: m.bad ? 'Write an email' : 'Check it', body: m.bad ? `<p class="warn">${esc(m.bad)}</p>${await write(m)}` : `<div class="pcard"><p><b>To:</b> ${esc(m.to)}${m.all ? ' and everyone else on it' : ''}</p>${m.cc ? `<p><b>Cc:</b> ${esc(m.cc)}</p>` : ''}${m.bcc ? `<p><b>Bcc:</b> ${esc(m.bcc)}</p>` : ''}${m.re || m.fw ? '' : `<p><b>Subject:</b> ${esc(m.subject || 'none')}</p>`}<div class="phtext">${m.fw ? 'Forwards the email you were reading.' : esc(m.text)}</div>${m.at || m.nt ? `<p>${icon('attach_file')} ${m.nt ? 'Your note, as a PDF' : 'The file from your email'}</p>` : ''}</div>${!m.re && !m.fw && !m.subject ? '<p class="muted">There is no subject. You can still send it.</p>' : ''}${/\b(attached|attachment)\b/i.test(m.text) && !m.at && !m.nt && !m.fw ? '<p class="warn">You wrote about a file, but no file is on this email.</p>' : ''}${f('phsend', `${hid({ re: m.re, fw: m.fw, all: m.all, to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, text: m.text, at: m.at, nt: m.nt, dr: m.dr, n: u.newId() })}<button class="big">${icon('send')} Send it now${n > 1 ? ` to ${n} people` : ''}</button>`)}<details><summary>Change it</summary>${await write(m)}</details>` };
  }

  if (p.v === 'new') {
    const dr = u.okId(p.dr) && drafts.find((x) => x.id === p.dr), n = u.okId(p.note) && !dr ? await u.store.get('ph-note-' + p.note).catch(() => null) : null;
    const ls = u.okId(p.ls) && !dr ? (await u.rows(u.store, 'ph-lists')).find((x) => x.id === p.ls) : null;
    const rd = /^r\d$/.test(p.tp || '') ? READY[Number(p.tp[1])] && { t: READY[Number(p.tp[1])][1] } : d.ready.find((x) => x.id === p.tp);
    const at = /^[0-9a-zA-Z]{6,40}\.\d{1,2}$/.test(String(p.at || '')) ? p.at : '', nt = u.okId(p.nt) ? p.nt : '';
    if (nt) { const x = await u.store.get('ph-note-' + nt).catch(() => null); if (!x || !plain(x.t)) return { back: '&v=notes&i=' + nt, title: 'Email as a PDF', body: `<p>That note has letters a PDF made here cannot show, such as Hebrew.</p><p>${to('&v=new&note=' + nt, 'Email it as words instead', 'btn')}</p>` }; }
    let atName = ''; if (at) { const m = await box0.get(at.split('.')[0]).catch(() => null); if (!m || m.hidden || !m.attachments[Number(at.split('.')[1])]) return { back: '&v=mail', body: '<p>That file is not there any more.</p>' }; atName = m.attachments[Number(at.split('.')[1])]; }
    const who = people(p.to).filter((x) => EMAIL.test(x)).join(', ');
    const names = [...d.ready.map((x) => [x.id, x.n]), ...READY.map((x, i) => ['r' + i, x[0]])];
    const m = dr ? { ...dr, re: '', dr: dr.id } : { re: '', to: who, subject: at ? 'A file for you' : nt ? 'My note' : ls ? ls.n : '', text: (rd ? rd.t : n ? n.t : ls ? (ls.items || []).map((x) => `${x.done ? 'Done: ' : '- '}${x.t}`).join('\n') : at || nt ? 'See the file with this email.' : '') + sig, at, nt, atName };
    return { back: '&v=mail', title: 'Write an email', body: `${dr || at || nt || n || ls ? '' : `<details><summary>Start from a ready letter</summary><div class="pbrand">${names.map(([k, t]) => to(`&v=new&tp=${k}${who ? '&to=' + enc(who) : ''}`, esc(t), 'btn out small')).join('')}</div></details>`}${await write(m)}` };
  }

  const act = (k, i, words, ic, more = {}) => f('phmark', `${hid({ i, do: k, ...more })}<button>${icon(ic)}${words}</button>`);
  const opened = MSGID.test(String(p.i || '')) && (!a || a === 'phmark' || (a === 'phmset' && ['vip', 'unvip'].includes(p.do)));
  if (opened && !(a === 'phmark' && p.do === 'away' && /^Removed/.test(ctx.msg || ''))) {
    let m; try { m = await box0.get(p.i); } catch { return { back: '&v=mail', body: '<p>This email could not be opened right now. Please try again.</p>' }; }
    const from = Object.prototype.hasOwnProperty.call(FOLDERS, u.s) && u.s ? '&s=' + u.s : '';
    if (p.fw === '1' && box0.forward && !m.hidden) return { back: '&v=mail&i=' + p.i, title: 'Forward', body: `<div class="pcard"><b>${esc(m.subject)}</b></div>${await write({ re: '', fw: p.i, to: '', subject: '', text: '' })}` };
    if (p.re === '1' && box0.reply && !m.hidden) return { back: '&v=mail&i=' + p.i, title: p.all === '1' ? 'Reply to all' : 'Reply', body: `<div class="pcard"><b>${esc(m.subject)}</b></div>${await write({ re: p.i, all: p.all === '1' && m.can ? '1' : '', to: m.fromAddr || m.from, subject: '', text: sig })}` };
    if (/^\d{1,2}$/.test(String(p.n || '')) && box0.attachment && !m.hidden && m.attachments[+p.n]) {
      const name = String(m.attachments[+p.n]), ext = (/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1];
      let out = '<p>Pictures, videos and programs are not opened here.</p>';
      if (ext && Object.prototype.hasOwnProperty.call(FILES, low(ext))) {
        const x = await box0.attachment(p.i, +p.n).catch(() => null);
        out = !x ? '<p>That file could not be opened right now. Please try again.</p>' : x.big || !x.data || x.data.length > 2800000 ? '<p>That file is too big to open here. Open it in your Gmail.</p>' : `<p><a class="btn big" download="${esc(name.replace(/[^\w .()-]/g, '_').slice(-80))}" href="data:${FILES[low(ext)]};base64,${x.data.replace(/[^A-Za-z0-9+/=]/g, '')}">${icon('download')} Save the file</a></p><p class="muted">Open a file only if you know who sent it.</p>${box0.send2 ? `<p>${to(`&v=new&at=${p.i}.${+p.n}`, `${icon('forward')} Send it to someone`, 'btn out')}</p>` : ''}`;
      }
      return { back: '&v=mail&i=' + p.i, title: 'File', body: `${UI.empty('attach_file', esc(name))}${out}` };
    }
    if (p.th === '1' && box0.thread && m.can && !m.hidden) {
      const l = await box0.thread(p.i).catch(() => null);
      return { back: '&v=mail&i=' + p.i, title: 'Conversation', head: UI.printBtn('<span class="vh">Print</span>'), body: `<h3>${esc(m.subject)}</h3>${l ? l.map((x, i) => `<details class="pcard"${i === l.length - 1 ? ' open' : ''}><summary><b>${esc(x.from)}</b> <span class="muted">${x.date ? esc(u.when(x.date)) : ''}</span></summary><div class="phtext">${esc(x.text)}</div></details>`).join('') : '<p>The conversation did not open. Please try again.</p>'}` };
    }
    if (d.read && m.can && m.unread && !a && box0.mark) { await box0.mark(p.i, 'read').catch(() => {}); m.unread = false; }
    const addr = low(m.fromAddr), known = ppl.some((c) => low(c.e) === addr), vip = d.vip.includes(addr), code = m.hidden ? '' : codeIn(`${m.subject}\n${String(m.text).slice(0, 2500)}`);
    const quick = (t) => f('phreview', `${hid({ re: p.i, to: m.fromAddr || m.from, text: t })}<button class="ghost small">${t}</button>`, 'inline');
    const about = enc(String(m.subject).slice(0, 80)), aside = d.later.some((x) => x.i === p.i && x.t > u.now());
    const L = (q, i, t) => `<li>${to(q, `${icon(i)}<span class="g">${t}</span>`, 'prow')}</li>`;
    return { back: '&v=mail' + from, title: 'Email', head: UI.printBtn('<span class="vh">Print</span>'), body: `<h3>${esc(m.subject)}</h3><div class="prow">${ava(m.from)}<span class="g"><b>${esc(m.from)}${vip ? ` ${icon('favorite')}<span class="vh">Important person</span>` : ''}</b><span class="muted">${esc(m.fromAddr || '')}${m.date ? '<br>' + esc(u.when(m.date)) : ''}</span></span></div>${m.can && (m.to || m.cc) ? `<details><summary class="muted">Who got it</summary><p>To: ${esc(m.to)}${m.cc ? `<br>Cc: ${esc(m.cc)}` : ''}</p></details>` : ''}
${m.hidden ? '' : `<div class="pact">${box0.reply ? to(`&v=mail&i=${p.i}&re=1`, icon('reply') + 'Reply') : ''}${box0.replyAll && m.can && (people(m.to).length > 1 || m.cc) ? to(`&v=mail&i=${p.i}&re=1&all=1`, icon('groups') + 'Reply all') : ''}${box0.forward ? to(`&v=mail&i=${p.i}&fw=1`, icon('forward') + 'Forward') : ''}${m.can ? act(m.star ? 'unstar' : 'star', p.i, m.star ? 'Take off star' : 'Star', 'star') + act(m.inbox ? 'away' : 'back', p.i, m.inbox ? 'Put away' : 'Back to inbox', m.inbox ? 'package_2' : 'inbox') : ''}</div>`}
${code ? `<div class="pcard"><p>The code in this email</p><p class="phcode"><b>${code}</b></p></div>` : ''}${m.attachments.length ? `<ul class="phlist">${m.attachments.map((n, i) => `<li>${box0.attachment ? to(`&v=mail&i=${p.i}&n=${i}`, `${icon('attach_file')}<span class="g">${esc(n)}</span>`, 'prow') : `<div>${esc(n)}</div>`}</li>`).join('')}</ul>` : ''}<div class="phtext">${esc(m.text)}</div>${m.can && m.count > 1 && !m.hidden ? `<p>${to(`&v=mail&i=${p.i}&th=1`, `${icon('forum')} See the whole conversation (${m.count})`, 'btn out')}</p>` : ''}
${m.hidden || !box0.reply ? '' : `<p class="row">${['Thank you.', 'Got it.', 'I will call you.'].map(quick).join('')}</p>`}${m.hidden ? '' : `<h3>What to do with it</h3><ul class="phlist">${L(`&v=rem&s=new&t=${enc('Email: ')}${about}`, 'notifications', 'Ring my phone about it')}${L(`&v=cal&s=edit&t=${about}`, 'calendar_month', 'Put it on the calendar')}${L(`&v=todo&t=${about}`, 'checklist', 'Add it to my to do list')}${!known && EMAIL.test(m.fromAddr || '') ? L(`&v=people&s=edit&n=${enc(m.from)}&e=${enc(m.fromAddr)}`, 'person_add', 'Save the sender in Contacts') : ''}</ul>`}
<details><summary><b>More</b></summary><div class="row">${m.can ? f('phmark', `${hid({ i: p.i, do: m.unread ? 'read' : 'unread' })}<button class="ghost small">Mark as ${m.unread ? 'read' : 'new'}</button>`, 'inline') : ''}${EMAIL.test(addr) ? f('phmset', `${hid({ do: vip ? 'unvip' : 'vip', who: addr, i: p.i })}<button class="ghost small">${vip ? 'Not an important person' : 'Important person'}</button>`, 'inline') + f('phmset', `${hid({ do: 'block', who: addr })}<button class="ghost small" data-sure="Hide every email from ${esc(addr)}?">Block this sender</button>`, 'inline') : ''}</div>${aside ? '' : `<p>Put it aside until:</p><div class="row">${[['eve', '4 hours from now'], ['tom', 'Tomorrow morning'], ['week', 'Sunday morning']].map(([k, t]) => f('phmset', `${hid({ do: 'later', i: p.i, w: k })}<button class="ghost small">${t}</button>`, 'inline')).join('')}</div>`}${m.can || !box0.reply ? '' : `<p class="muted">Stars, Put away, Reply all and conversations come with the newest email script. <a href="${u.base}/shop?p=connect">Update it on Connections</a>.</p>`}</details>` };
  }

  if (s === 'more') return { tab, fab: fb, title: 'Folders', body: `<ul class="phlist">${Object.entries(FOLDERS).map(([k, [n, , i]]) => { const c = k === 'drafts' ? drafts.length : k === 'later' ? d.later.filter((x) => x.t > u.now()).length : 0; return `<li>${to('&v=mail' + (k ? '&s=' + k : ''), `${UI.dot({ star: '#8a5a12', vip: '#a82450', bills: '#34476b', orders: '#3c6e2f', sales: '#a34a16', sent: '#24729b', files: '#5b5e66', later: '#6b44ad', drafts: '#5b5e66', away: '#5b5e66' }[k] || '#b3261e', i)}<span class="g"><b>${n}</b></span>${c ? `<b class="end">${c}</b>` : ''}`, 'prow')}</li>`; }).join('')}</ul>` };

  if (s === 'lists' || s === 'ready') {
    const who = (k, words, none) => (d[k].length ? `<ul class="phlist">${d[k].map((x) => `<li><div class="prow"><span class="g">${esc(x)}</span>${f('phmset', `${hid({ s: 'lists', do: 'un' + k, who: x })}<button class="ghost small" aria-label="Take off ${esc(x)}">${icon('delete')}</button>`, 'inline')}</div></li>`).join('')}</ul>` : `<p class="muted">${none}</p>`) + f('phmset', `${hid({ s: 'lists', do: k })}<div class="psrch"><input name="who" type="email" required maxlength="120" list="phwho" placeholder="Email address" aria-label="${words}"><button>Add</button></div>`);
    const one = u.okId(p.id) && !a ? d.ready.find((x) => x.id === p.id) : null;
    return { tab, title: 'Email settings', body: `<datalist id="phwho">${ppl.filter((x) => x.e).map((x) => `<option value="${esc(x.e)}">${esc(x.n)}</option>`).join('')}</datalist><h3>Important people</h3><div class="pcard">${who('vip', 'Add an important person', 'Their emails get their own folder.')}</div><h3>Blocked senders</h3><div class="pcard">${who('block', 'Block a sender', 'Emails from people you block are not shown here.')}</div><h3>Ready letters</h3><div class="pcard">${d.ready.length ? `<ul class="phlist">${d.ready.map((x) => `<li><div class="prow"><span class="g"><b>${esc(x.n)}</b><span class="muted">${esc(x.t.slice(0, 60))}</span></span>${to('&v=mail&s=lists&id=' + x.id, `${icon('edit')}<span class="vh">Change ${esc(x.n)}</span>`, 'btn out small')}${f('phmset', `${hid({ s: 'lists', do: 'unready', id: x.id })}<button class="ghost small" data-sure="Delete ${esc(x.n)}?" aria-label="Delete ${esc(x.n)}">${icon('delete')}</button>`, 'inline')}</div></li>`).join('')}</ul>` : '<p class="muted">A letter you send often, one press away.</p>'}<details${one || (u.bad && p.do === 'ready') ? ' open' : ''}><summary>${one ? 'Change it' : 'Add a letter'}</summary>${f('phmset', `${hid({ s: 'lists', do: 'ready', ...(one ? { id: one.id } : {}) })}<label class="f">Name <input name="n" required maxlength="40" value="${esc(one ? one.n : u.bad ? p.n || '' : '')}"></label><label class="f">The letter <textarea name="t" rows="6" required maxlength="1500">${esc(one ? one.t : u.bad ? p.t || '' : '')}</textarea></label><button>Save</button>`)}</details></div><h3>Reading</h3><div class="pcard">${f('phmset', `${hid({ s: 'lists', do: 'open' })}<label class="chk"><input type="checkbox" name="on" value="1"${d.read ? ' checked' : ''}> Mark an email as read when I open it</label><button class="small">Save</button>`)}<p>${to('&v=set', 'Your signature is in Settings', 'btn out small')}</p></div>` };
  }

  // Search, by words or piece by piece.
  const safe = (v, n = 60) => u.line(v, n).replace(/[{}()<>"\\:]/g, ' ').replace(/\s+/g, ' ').trim();
  const adv = { from: safe(p.from), who: safe(p.who2), subj: safe(p.subj), file: p.file === '1', d1: u.day(p.d1), d2: u.day(p.d2) };
  const q0 = u.line(p.q, 80).replace(/[{}()<>"\\]/g, ' ').trim();
  const built = [q0, adv.from && `from:(${adv.from})`, adv.who && `to:(${adv.who})`, adv.subj && `subject:(${adv.subj})`, adv.file && 'has:attachment', adv.d1 && 'after:' + adv.d1.replace(/-/g, '/'), adv.d2 && 'before:' + R.plus(adv.d2, 1).replace(/-/g, '/')].filter(Boolean).join(' ');
  const top = `<form method="get" action="${u.base}/shop" class="psrch" role="search">${hid({ p: 'apps', v: 'mail' })}<input name="q" type="search" maxlength="80" value="${esc(q0)}" placeholder="Search all your email" aria-label="Search all your email"><button aria-label="Search">${icon('search')}</button></form>`;
  if (s === 'find' && !built) {
    const FAST = [['With files', 'has:attachment'], ['This week', 'newer_than:7d'], ['Tickets and trips', 'flight OR hotel OR itinerary'], ['Receipts', 'receipt'], ['Appointments', 'appointment'], ['From me', 'in:sent']];
    return { tab, fab: fb, title: 'Search', body: `${top}<div class="pbrand">${FAST.map(([n, q]) => to('&v=mail&q=' + enc(q), n, 'btn out small')).join('')}</div><h3>Find it exactly</h3><form method="get" action="${u.base}/shop" class="pcard">${hid({ p: 'apps', v: 'mail', s: 'find' })}<label class="f">From <input name="from" maxlength="60" list="phfrom"></label><datalist id="phfrom">${ppl.filter((x) => x.e).map((x) => `<option value="${esc(x.e)}">${esc(x.n)}</option>`).join('')}</datalist><label class="f">Sent to <input name="who2" maxlength="60"></label><label class="f">Subject has <input name="subj" maxlength="60"></label><label class="f">The email has <input name="q" maxlength="80"></label><div class="two"><label class="f">From day <input name="d1" type="date"></label><label class="f">To day <input name="d2" type="date"></label></div><label class="chk"><input type="checkbox" name="file" value="1"> Only with files</label><button>${icon('search')} Search</button></form>` };
  }
  const chips = ['', 'unread', 'vip', 'personal', 'bills', 'orders', 'sales', 'star', 'drafts'];
  const head = `${top}${UI.chips(to, chips.map((k) => ['&v=mail' + (k ? '&s=' + k : ''), k === 'drafts' && drafts.length ? `Drafts (${drafts.length})` : FOLDERS[k][0]]), built ? '-' : '&v=mail' + (box ? '&s=' + box : ''))}`;
  const title = built ? 'Search' : box ? FOLDERS[box][0] : undefined;
  if (box === 'drafts' && !built) return { tab, title, fab: fb, body: head + (drafts.length ? `<ul class="phlist">${drafts.map((x) => `<li><div class="prow">${to('&v=new&dr=' + x.id, `<span class="g"><b>${esc(x.subject || 'No subject')}</b><span class="muted">${esc(x.to || 'To nobody yet')}, ${esc(ago(x.at, u))}</span></span>`, 'prow g')}${u.x('phdraftdel', x.id, 'this draft')}</div></li>`).join('')}</ul>` : UI.empty('drafts', 'No drafts.')) };
  if (box === 'vip' && !built && !d.vip.length) return { tab, title, fab: fb, body: head + UI.empty('favorite', 'Choose the people whose emails matter most.', `<p>${to('&v=mail&s=lists', 'Choose them', 'btn')}</p>`) };
  try {
    const aside = new Map(d.later.filter((x) => x.t > u.now()).map((x) => [x.i, x.t]));
    const no = built || /^(sent|star|away)$/.test(box) ? '' : d.block.map((x) => ` -from:${x}`).join('');
    let ids, more = false;
    if (box === 'later' && !built) ids = [...aside.keys()];
    else { const r = await box0.list((built || (box === 'vip' ? `{${d.vip.map((x) => 'from:' + x).join(' ')}}` : FOLDERS[box][1])) + no); ids = built ? r.ids : r.ids.filter((x) => !aside.has(x)); more = r.more; }
    const pg = Math.max(0, Math.min(9, parseInt(p.pg, 10) || 0));
    const got = await Promise.all(ids.slice(pg * SHOW, (pg + 1) * SHOW).map((id) => box0.get(id).then((m) => ({ ...m, id }), () => null)));
    const ok = got.filter(Boolean);
    const link = (n) => `&v=mail${box && !built ? '&s=' + box : s === 'find' ? '&s=find' : ''}${q0 ? '&q=' + enc(q0) : ''}${adv.from ? '&from=' + enc(adv.from) : ''}${adv.who ? '&who2=' + enc(adv.who) : ''}${adv.subj ? '&subj=' + enc(adv.subj) : ''}${adv.file ? '&file=1' : ''}${adv.d1 ? '&d1=' + adv.d1 : ''}${adv.d2 ? '&d2=' + adv.d2 : ''}&pg=${n}`;
    const row = (m) => `<li${m.unread ? ' class="new"' : ''}>${to(`&v=mail&i=${m.id}${box && !built ? '&s=' + box : ''}`, `${ava(m.from)}<span class="g"><b>${m.unread ? '<span class="vh">New: </span>' : ''}${esc(m.from)}${m.count > 1 ? ` <span class="muted">${m.count}</span>` : ''}</b><span class="sub">${esc(m.subject)}</span><span class="muted">${esc(String(m.text || '').replace(/\s+/g, ' ').slice(0, 90))}</span></span><span class="end muted">${m.date ? esc(ago(m.date, u)) : ''}${m.star || m.attachments.length ? `<br>${m.star ? icon('star') + '<span class="vh">Star</span>' : ''}${m.attachments.length ? icon('attach_file') + '<span class="vh">Has a file</span>' : ''}` : ''}</span>`, 'prow')}${aside.has(m.id) && box === 'later' ? f('phmset', `${hid({ s: 'later', do: 'now', i: m.id })}<span class="muted">Until ${esc(u.when(aside.get(m.id)))}</span> <button class="ghost small">Bring it back</button>`) : ''}</li>`;
    const empty = { later: 'Nothing is put aside.', unread: 'You read everything.' }[box] || 'No emails here.';
    return { tab, title, fab: fb, body: `${head}${built ? `<p class="muted" role="status">${ids.length}${more ? ' or more' : ''} found. ${to('&v=mail&s=find', 'Search again')}</p>` : ''}<ul class="phlist mail">${ok.map(row).join('')}</ul>${ok.length < got.length ? '<p class="muted">Some emails were slow to load. Reload to try again.</p>' : ''}${got.length ? '' : UI.empty('inbox', built ? 'Nothing was found.' : empty)}<p class="row">${pg ? to(link(pg - 1), 'Newer', 'btn out') : ''}${ids.length > (pg + 1) * SHOW && pg < 9 ? to(link(pg + 1), 'Older', 'btn out') : ''}</p>${more && pg === 9 ? '<p class="muted">Older emails can be found with Search.</p>' : ''}` };
  } catch { return { tab, title, fab: fb, body: head + '<p>Email was slow to answer. Please try again in a minute.</p>' }; }
}
module.exports = { ACTS, VIEWS: { mail }, codeIn };
