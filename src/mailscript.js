'use strict';
// Email through a small Google Apps Script that the owner puts in their own
// Google account (no Google Cloud setup). It only reads: it lists messages
// and returns one message. Every request carries a long random secret.

const { bodyToSpeech } = require('./clean');
const { speakableFrom, addrOf, GmailError, hideIndecent } = require('./gmail');

const MARKS = ['read', 'unread', 'star', 'unstar', 'away', 'back'];

function makeScriptMail({ url, secret, fetchImpl = fetch, timeoutMs = 6500 }) {
  async function call(params, post = false) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const qs = new URLSearchParams({ ...params, s: secret }).toString();
      const res = post
        ? await fetchImpl(url, { method: 'POST', redirect: 'follow', signal: ctrl.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: qs })
        : await fetchImpl(url + '?' + qs, { redirect: 'follow', signal: ctrl.signal });
      if (!res.ok) throw new GmailError('api', res.status);
      const j = await res.json().catch(() => { throw new GmailError('api', 502); });
      if (j.error === 'big') return j;
      if (j.error) throw new GmailError(j.error === 'denied' ? 'auth' : j.error === 'op' ? 'old-script' : 'api', 403);
      return j;
    } catch (e) {
      if (e instanceof GmailError) throw e;
      throw new GmailError('api', 0);
    } finally { clearTimeout(t); }
  }
  return {
    async list(q) { const j = await call({ op: 'list', q }); return { ids: (j.ids || []).filter((x) => /^[0-9a-zA-Z]{6,40}$/.test(x)), more: !!j.more }; },
    async get(id) {
      if (!/^[0-9a-zA-Z]{6,40}$/.test(id)) throw new GmailError('bad-id', 400);
      const m = await call({ op: 'get', id });
      return hideIndecent({
        id: m.id || id,
        from: speakableFrom(m.from || ''),
        fromAddr: addrOf(m.from || ''),
        auth: String(m.auth || '').slice(0, 3000),
        subject: String(m.subject || '').trim() || 'no subject',
        date: Number(m.date) || 0,
        attachments: Array.isArray(m.attachments) ? m.attachments.map(String) : [],
        text: m.plain ? bodyToSpeech(String(m.plain), false) : bodyToSpeech(String(m.html || ''), true),
        links: require('./packages').trackLinks(`${m.plain || ''} ${m.html || ''}`),
        unread: !!m.unread,
        // From version 7 of the script: who else got it, the star, and how
        // many emails are in the conversation. "can" says it is there.
        ...(m.count === undefined ? {} : { can: true, to: String(m.to || '').slice(0, 1000), cc: String(m.cc || '').slice(0, 1000), star: !!m.star, count: Number(m.count) || 1, inbox: m.inbox !== false }),
      });
    },
    // Version 7. Marks one email, or puts its conversation away or back.
    // Nothing is ever deleted. An older script answers "old-script".
    async mark(id, what) {
      if (!/^[0-9a-zA-Z]{6,40}$/.test(id) || !MARKS.includes(what)) throw new GmailError('bad-id', 400);
      const r = await call({ op: 'mark', id, what }, true);
      if (!r.ok) throw new GmailError('api', 500);
      return true;
    },
    // The whole conversation of one email, the oldest first.
    async thread(id) {
      if (!/^[0-9a-zA-Z]{6,40}$/.test(id)) throw new GmailError('bad-id', 400);
      const j = await call({ op: 'thread', id });
      return (Array.isArray(j.msgs) ? j.msgs : []).slice(-15).map((m) => hideIndecent({ id: String(m.id || ''), from: speakableFrom(m.from || ''), fromAddr: addrOf(m.from || ''), subject: '', date: Number(m.date) || 0, attachments: [], text: bodyToSpeech(String(m.plain || ''), false) }));
    },
    // Like reply, to everyone who got the email. Only after "Send it now".
    async replyAll(id, text) {
      if (!/^[0-9a-zA-Z]{6,40}$/.test(id)) throw new GmailError('bad-id', 400);
      const r = await call({ op: 'replyall', id, text: String(text).slice(0, 2000) }, true);
      if (!r.ok) throw new GmailError('api', 500);
      return true;
    },
    async attachment(id, n) {
      if (!/^[0-9a-zA-Z]{6,40}$/.test(id)) throw new GmailError('bad-id', 400);
      const a = await call({ op: 'att', id, n: String(Math.max(0, Math.min(20, Number(n) || 0))) });
      return { name: String(a.name || ''), type: String(a.type || ''), size: Number(a.size) || 0, big: !!a.big, data: typeof a.data === 'string' ? a.data : '' };
    },
    // Sends a reply to the sender of one message. Called only after the caller presses 1.
    async reply(id, text) {
      if (!/^[0-9a-zA-Z]{6,40}$/.test(id)) throw new GmailError('bad-id', 400);
      const r = await call({ op: 'reply', id, text: String(text).slice(0, 2000) }, true);
      if (!r.ok) throw new GmailError('api', 500);
      return true;
    },
    // Forwards one message, with its attachments, to a saved address. Called only after the caller presses 1.
    async forward(id, to) {
      if (!/^[0-9a-zA-Z]{6,40}$/.test(id)) throw new GmailError('bad-id', 400);
      if (!/^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(to))) throw new GmailError('bad-to', 400);
      const r = await call({ op: 'fwd', id, to: String(to) }, true);
      if (!r.ok) throw new GmailError('api', 500);
      return true;
    },
    // Sends a new email (a letter said on the phone). Called only after the caller presses 1.
    async send(to, subject, text) {
      if (!/^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(to))) throw new GmailError('bad-to', 400);
      const r = await call({ op: 'send', to: String(to), subject: String(subject).slice(0, 150), text: String(text).slice(0, 8000) }, true);
      if (!r.ok) throw new GmailError('api', 500);
      return true;
    },
    // A new email with up to 3 attachments: files from emails you got
    // (copied inside your own Google account) and P D F documents made on
    // the phone. Called only after the caller presses 1.
    async send2(to, subject, text, { files = [], docs = [] } = {}) {
      if (!/^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(to))) throw new GmailError('bad-to', 400);
      const atts = files.filter((f) => f && /^[0-9a-zA-Z]{6,40}$/.test(String(f.m))).slice(0, 3).map((f) => ({ m: String(f.m), n: Math.max(0, Math.min(20, Number(f.n) || 0)) }));
      const dd = docs.filter((d) => d && d.b64).slice(0, 3).map((d) => ({ name: String(d.name || 'Document.pdf').replace(/[^\w .()-]/g, '').slice(0, 60) || 'Document.pdf', b64: String(d.b64) }));
      const r = await call({ op: 'send2', to: String(to), subject: String(subject).slice(0, 150), text: String(text).slice(0, 8000), atts: JSON.stringify(atts), docs: JSON.stringify(dd) }, true);
      if (r.error === 'big') throw new GmailError('too-big', 413);
      if (!r.ok) throw new GmailError('api', 500);
      return true;
    },
    // The same to several people, with Cc and Bcc (version 7).
    async send3(to, subject, text, { cc = [], bcc = [], files = [], docs = [] } = {}) {
      const all = [to, cc, bcc].map((l) => l.map(String));
      if (!all[0].length || all.flat().length > 20 || all.flat().some((x) => !/^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(x))) throw new GmailError('bad-to', 400);
      const atts = files.filter((f) => f && /^[0-9a-zA-Z]{6,40}$/.test(String(f.m))).slice(0, 3).map((f) => ({ m: String(f.m), n: Math.max(0, Math.min(20, Number(f.n) || 0)) }));
      const dd = docs.filter((d) => d && d.b64).slice(0, 3).map((d) => ({ name: String(d.name || 'Document.pdf').replace(/[^\w .()-]/g, '').slice(0, 60) || 'Document.pdf', b64: String(d.b64) }));
      const r = await call({ op: 'send3', to: all[0].join(','), cc: all[1].join(','), bcc: all[2].join(','), subject: String(subject).slice(0, 150), text: String(text).slice(0, 8000), atts: JSON.stringify(atts), docs: JSON.stringify(dd) }, true);
      if (r.error === 'big') throw new GmailError('too-big', 413);
      if (!r.ok) throw new GmailError('api', 500);
      return true;
    },
    ping: () => call({ op: 'ping' }),
  };
}

// The script the owner pastes into script.google.com.
function scriptCode(secret) {
  return `// Dialjet email for your phone line. It reads your email, opens attachments,
// and sends a reply, an email (with attachments) or forwards an email only
// when you press 1 on the phone.
// It can also mark an email as read, star it, or put it away, when you
// press that in My phone.
// It never deletes anything.
var SECRET = '${secret}';
function okAll(t) { return String(t).split(',').every(function (x) { return /^[^\\s@<>,;]+@[^\\s@<>,;]+\\.[a-z]{2,}$/i.test(x); }); }
function doPost(e) { return doGet(e); }
function doGet(e) {
  var p = (e && e.parameter) || {};
  var out;
  try {
    if (p.s !== SECRET) out = { error: 'denied' };
    else if (p.op === 'ping') out = { ok: true, v: 7 };
    else if (p.op === 'list') {
      var threads = GmailApp.search(p.q || 'in:inbox', 0, 50);
      var msgs = GmailApp.getMessagesForThreads(threads);
      out = { ids: msgs.map(function (m) { return m[m.length - 1].getId(); }), more: threads.length === 50 };
    } else if (p.op === 'get') {
      var m = GmailApp.getMessageById(p.id);
      var auth = '';
      try { auth = String(m.getHeader('Authentication-Results') || ''); } catch (err) { auth = ''; }
      out = { id: m.getId(), from: m.getFrom(), subject: m.getSubject(), date: m.getDate().getTime(), unread: m.isUnread(), auth: auth.slice(0, 3000),
        to: m.getTo(), cc: m.getCc(), star: m.isStarred(), count: m.getThread().getMessageCount(), inbox: m.getThread().isInInbox(),
        attachments: m.getAttachments().map(function (a) { return a.getName(); }), plain: m.getPlainBody().slice(0, 20000) };
    } else if (p.op === 'att') {
      var a = GmailApp.getMessageById(p.id).getAttachments()[Number(p.n) || 0];
      if (!a) out = { error: 'none' };
      else if (a.getSize() > 3000000) out = { name: a.getName(), type: a.getContentType(), size: a.getSize(), big: true };
      else out = { name: a.getName(), type: a.getContentType(), size: a.getSize(), data: Utilities.base64Encode(a.getBytes()) };
    } else if (p.op === 'thread') {
      var ms = GmailApp.getMessageById(p.id).getThread().getMessages().slice(-15);
      out = { msgs: ms.map(function (x) { return { id: x.getId(), from: x.getFrom(), date: x.getDate().getTime(), plain: x.getPlainBody().slice(0, 4000) }; }) };
    } else if (p.op === 'mark' && e.postData) {
      var g = GmailApp.getMessageById(p.id);
      if (p.what === 'read') g.markRead();
      else if (p.what === 'unread') g.markUnread();
      else if (p.what === 'star') g.star();
      else if (p.what === 'unstar') g.unstar();
      else if (p.what === 'away') g.getThread().moveToArchive();
      else if (p.what === 'back') g.getThread().moveToInbox();
      out = { ok: true };
    } else if (p.op === 'replyall' && e.postData) {
      GmailApp.getMessageById(p.id).replyAll(String(p.text || '').slice(0, 2000) + '\\n\\n(Sent by phone)');
      out = { ok: true };
    } else if (p.op === 'reply' && e.postData) {
      GmailApp.getMessageById(p.id).reply(String(p.text || '').slice(0, 2000) + '\\n\\n(Sent by phone)');
      out = { ok: true };
    } else if (p.op === 'fwd' && e.postData && /^[^\\s@<>,;]+@[^\\s@<>,;]+\\.[a-z]{2,}$/i.test(String(p.to || ''))) {
      GmailApp.getMessageById(p.id).forward(String(p.to), { body: 'Forwarded by phone.' });
      out = { ok: true };
    } else if (p.op === 'send' && e.postData && /^[^\\s@<>,;]+@[^\\s@<>,;]+\\.[a-z]{2,}$/i.test(String(p.to || ''))) {
      GmailApp.sendEmail(String(p.to), String(p.subject || 'A letter').slice(0, 150), String(p.text || '').slice(0, 8000) + '\\n\\n(Sent by phone)');
      out = { ok: true };
    } else if ((p.op === 'send2' || p.op === 'send3') && e.postData && okAll(p.to || '') && (!p.cc || okAll(p.cc)) && (!p.bcc || okAll(p.bcc))) {
      var files = [];
      var atts = JSON.parse(p.atts || '[]').slice(0, 3);
      for (var i = 0; i < atts.length; i++) {
        if (!/^[0-9a-zA-Z]{6,40}$/.test(String(atts[i].m))) continue;
        var f = GmailApp.getMessageById(String(atts[i].m)).getAttachments()[Number(atts[i].n) || 0];
        if (f) files.push(f.copyBlob());
      }
      var docs = JSON.parse(p.docs || '[]').slice(0, 3);
      for (var j = 0; j < docs.length; j++) files.push(Utilities.newBlob(Utilities.base64Decode(String(docs[j].b64)), 'application/pdf', String(docs[j].name || 'Document.pdf').slice(0, 60)));
      var size = 0;
      for (var k = 0; k < files.length; k++) size += files[k].getBytes().length;
      if (size > 20000000) out = { error: 'big' };
      else {
        GmailApp.sendEmail(String(p.to), String(p.subject || 'A message').slice(0, 150), String(p.text || '').slice(0, 8000) + '\\n\\n(Sent by phone)', { attachments: files, cc: String(p.cc || ''), bcc: String(p.bcc || '') });
        out = { ok: true };
      }
    } else out = { error: 'op' };
  } catch (err) { out = { error: 'failed' }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
`;
}

module.exports = { makeScriptMail, scriptCode };
