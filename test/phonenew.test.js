'use strict';
// Shopping, Directory, Email, Search and the newer parts of My phone.
const test = require('node:test');
const assert = require('node:assert/strict');
const { signed, MAIL } = require('./phonesite');
const decency = require('../src/decency');
const D = require('../src/jdir-data'), { GROUPS, AREAS } = require('../src/jdir-groups'), C = require('../src/catalog-data'), { DEPTS, BASKETS } = require('../src/shop/departments');
const { blocked } = require('../src/shop/plan');
const R = require('../src/reminders');
const clean = (b, v) => { assert.doesNotMatch(b, /undefined|\[object|NaN/, v); for (const m of b.matchAll(/(?:href|src)="([^"]+)"/g)) assert.match(m[1], /^(https:\/\/dd\.example\/|#|tel:|data:)/, `${v}: ${m[1]}`); };

test('the directory and the catalog hold nothing improper and no phone numbers', () => {
  assert.ok(D.rows.length > 9000);
  for (const r of D.rows) {
    assert.ok(!decency.badName(r[0]) && !decency.badText(`${r[0]} ${r[5]}`), r[0]);
    assert.doesNotMatch(r.filter((x) => typeof x === 'string').join(' '), /\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/, r[0]);
    assert.ok(GROUPS[r[1]] && AREAS[r[2]]);
  }
  for (const [k, l] of Object.entries(C)) for (const [brands, items] of l) for (const x of [...brands, ...items]) assert.ok(!decency.badText(x) && !blocked(x), `${k}: ${x}`);
  for (const d of DEPTS) for (const x of d.a) assert.ok(!blocked(x[1]) && !decency.badText(`${x[0]} ${x[1]}`), x[0]);
  for (const b of BASKETS) for (const x of b[2]) assert.ok(!blocked(x), x);
});

test('every screen of Shopping, Directory and Email opens, with no outside link or picture', async () => {
  const s = await signed({ env: { ZINC_API_KEY: 'zn_test_x' } });
  for (const x of ['', 'cart', 'saved', 'orders', 'set', 'code', 'many', 'bask']) clean(await s.go({ v: 'shop', s: x }), 'shop ' + x);
  for (const d of DEPTS) { clean(await s.go({ v: 'shop', s: 'dept', d: d.k }), d.k); clean(await s.go({ v: 'shop', s: 'aisle', d: d.k, n: '0' }), d.k + ' aisle'); }
  for (const x of ['', 'shul', 'work', 'trips', 'papers', 'fav', 'own', 'priv']) clean(await s.go({ v: 'dir', s: x }), 'dir ' + x);
  for (const g of GROUPS) clean(await s.go({ v: 'dir', s: 'list', g: g[0] }), g[0]);
  for (const x of ['', 'find', 'more', 'lists', 'unread', 'vip', 'personal', 'bills', 'orders', 'sales', 'star', 'files', 'later', 'sent', 'away', 'drafts']) clean(await s.go({ v: 'mail', s: x }), 'mail ' + x);
  for (const [v, x] of [['find', ''], ['draw', ''], ['auth', 'maker'], ['zmanim', 'week'], ['zmanim', 'shab'], ['cal', 'week'], ['cal', 'list'], ['spend', ''], ['health', '']]) clean((await s.go({ v, s: x })).replace(/<script>[\s\S]*?<\/script>/g, ''), v + x);
  assert.equal(s.asked.filter((u) => u.hostname === 'api.zinc.com' && u.pathname === '/search').length, 0, 'opening screens never searches the stores');
});

test('Directory: a number only on a press, own listings are checked, words are filtered', async () => {
  const s = await signed();
  const i = D.rows.findIndex((r) => /&|</.test(r[0])) + 0;
  const b = await s.go({ v: 'dir', s: 'one', i: String(Math.max(0, i)) });
  assert.doesNotMatch(b, /tel:/);
  assert.equal(s.asked.filter((u) => /google/.test(u.hostname) && u.hostname !== 'script.google.com').length, 0);
  assert.match(await s.go({ v: 'dir', a: 'phdirfav', s: 'one', i: '5' }), /Saved to your favorites/);
  assert.ok((await s.go({ v: 'dir', s: 'fav' })).includes(D.rows[5][0].replace(/&/g, '&amp;').slice(0, 12)));
  assert.match(await s.go({ v: 'dir', a: 'phdirown', s: 'own', n: 'My <i>tailor</i>', ph: '845-555-0100', addr: '1 Main St' }), /My &lt;i&gt;tailor/);
  assert.match(await s.go({ v: 'dir', a: 'phdirown', s: 'own', n: 'x', ph: '12' }), /10 digit/);
  assert.match(await s.go({ v: 'dir', s: 'list', q: 'strip club' }), /cannot be searched/);
});

test('Shopping: saved lists, watched prices and many things at once', async () => {
  const s = await signed({ env: { ZINC_API_KEY: 'zn_test_x' } });
  assert.match(await s.go({ v: 'shop', a: 'phshop', do: 'many', s: 'many', text: '2 paper towels\ngrape juice\nbikini' }), /2|Added/);
  const cart = await s.go({ v: 'shop', s: 'cart' });
  assert.match(cart, /paper towels/i); assert.match(cart, /grape juice/i); assert.doesNotMatch(cart, /bikini/i);
  assert.match(await s.go({ v: 'shop', a: 'phshop', do: 'savelist', n: 'Weekly' }), /Saved as/);
  await s.go({ v: 'shop', a: 'phshop', do: 'clear', s: 'cart' });
  const id = (await s.store.get('ph-shopx')).lists[0].id;
  await s.go({ v: 'shop', a: 'phshop', do: 'uselist', id, s: 'saved' });
  assert.match(await s.go({ v: 'shop', s: 'cart' }), /grape juice/i);
  await s.go({ v: 'shop', a: 'phshop', do: 'watch', name: 'Paper towels', price: '799', r: 'Target' });
  const w = (await s.store.get('ph-shopx')).watch[0].id;
  assert.match(await s.go({ v: 'shop', a: 'phshop', do: 'check', id: w, s: 'saved' }), /went down \$2\.00/);
  assert.match(await s.go({ v: 'shop', a: 'phshop', do: 'later', name: 'thong' }), /not sold|cannot/i);
});

test('Email: several people, Cc, files, notes and conversations; each goes out once', async () => {
  const s = await signed(), n = 'a'.repeat(12);
  const one = await s.go({ v: 'mail', i: MAIL[0].id });
  assert.match(one, /Reply all/); assert.match(one, /whole conversation \(3\)/); assert.doesNotMatch(one, /<script>x|<b>order/);
  assert.match(await s.go({ v: 'mail', i: MAIL[0].id, th: '1' }), /Did you send it/);
  assert.match(await s.go({ v: 'mail', i: MAIL[1].id }), /<b>482913<\/b>/);
  assert.match(await s.go({ v: 'mail', i: MAIL[0].id, n: '1' }), /not opened here/, 'pictures stay closed');
  assert.match(await s.go({ v: 'mail', i: MAIL[0].id, n: '0' }), /Send it to someone/);
  const p = { v: 'mail', to: 'a@example.com, b@example.com', cc: 'c@example.com', subject: 'Hi', text: 'Good Shabbos' };
  const chk = await s.go({ ...p, a: 'phreview' });
  assert.match(chk, /to 3 people/); assert.equal(s.sent.length, 0);
  assert.match(await s.go({ ...p, a: 'phsend', n }), /was sent/); assert.match(await s.go({ ...p, a: 'phsend', n }), /already sent/);
  assert.deepEqual([s.sent[0].op, s.sent[0].to, s.sent[0].cc], ['send3', 'a@example.com,b@example.com', 'c@example.com']); assert.equal(s.sent.length, 1);
  assert.match(await s.go({ v: 'mail', a: 'phreview', to: Array.from({ length: 12 }, (_, i) => `a${i}@example.com`).join(','), text: 'x' }), /10 people or less/);
  assert.match(await s.go({ v: 'mail', a: 'phreview', to: 'a@example.com', text: 'The bill is attached' }), /no file is on this email/);
  await s.go({ v: 'notes', a: 'phnote', text: 'Camp list' }); const nt = (await s.store.get('ph-notes'))[0].id;
  assert.match(await s.go({ v: 'new', nt }), /as a PDF/);
  assert.match(await s.go({ v: 'mail', a: 'phsend', to: 'a@example.com', text: 'See it', nt, n: 'b'.repeat(12) }), /was sent/);
  assert.match(s.sent[1].docs, /Note\.pdf/);
  await s.go({ v: 'notes', a: 'phnote', text: '\u05e9\u05dc\u05d5\u05dd' }); assert.match(await s.go({ v: 'new', nt: (await s.store.get('ph-notes'))[0].id }), /such as Hebrew/);
  assert.match(await s.go({ v: 'mail', a: 'phsend', re: MAIL[0].id, all: '1', to: 'x', text: 'Thanks', n: 'c'.repeat(12) }), /was sent/);
  assert.equal(s.sent[2].op, 'replyall');
  assert.match(await s.go({ v: 'mail', a: 'phmark', i: MAIL[0].id, do: 'star' }), /Saved with a star/);
  assert.equal(s.sent[3].what, 'star');
  await s.go({ v: 'mail', a: 'phmark', i: MAIL[0].id, do: 'delete' }); assert.equal(s.sent.length, 4, 'nothing can delete');
});

test('Email: blocked senders, put aside, ready letters and exact search', async () => {
  const s = await signed();
  await s.go({ v: 'mail', a: 'phmset', do: 'block', who: 'News@Evergreen.example' });
  await s.go({ v: 'mail' }); assert.match(s.asked.q, /in:inbox -from:news@evergreen\.example/);
  assert.match(await s.go({ v: 'mail', a: 'phmset', do: 'later', i: MAIL[2].id, w: 'tom' }), /tomorrow morning/);
  assert.doesNotMatch(await s.go({ v: 'mail' }), /Your bill is ready/);
  assert.match(await s.go({ v: 'mail', s: 'later' }), /Your bill is ready/);
  s.now.t += 26 * 3600000; await s.login(); assert.match(await s.go({ v: 'mail' }), /Your bill is ready/, 'it comes back');
  await s.go({ v: 'mail', s: 'find', from: 'avi" OR in:trash', subj: 'papers', file: '1', d1: '2026-12-01', d2: '2026-12-31' });
  assert.equal(s.asked.q, 'from:(avi OR in trash) subject:(papers) has:attachment after:2026/12/01 before:2027/01/01');
  assert.match(await s.go({ v: 'mail', s: 'lists', a: 'phmset', do: 'ready', n: 'Late', t: 'I am running late.' }), /Late/);
  const id = (await s.store.get('ph-mailset')).ready[0].id;
  assert.match(await s.go({ v: 'new', tp: id }), /I am running late/);
  assert.match(await s.go({ v: 'mail', s: 'lists', a: 'phmset', do: 'ready', n: 'Card', t: '4111 1111 1111 1111' }), /card number/);
});

test('Email: with the older script everything else still works, and nothing is half sent', async () => {
  const s = await signed({ old: true });
  const b = await s.go({ v: 'mail', i: MAIL[0].id });
  assert.doesNotMatch(b, /Reply all<\/a>|Put away<|whole conversation \(/); assert.match(b, /newest email script/);
  assert.match(await s.go({ v: 'mail', a: 'phsend', to: 'a@example.com, b@example.com', text: 'x', n: 'a'.repeat(12) }), /Nothing was sent[\s\S]*newest email script/);
  assert.match(await s.go({ v: 'mail', a: 'phsend', to: 'a@example.com', text: 'x', n: 'a'.repeat(12) }), /was sent/, 'the same screen can send again');
  assert.equal(s.sent.length, 1);
  assert.match(await s.go({ v: 'mail', a: 'phmark', i: MAIL[0].id, do: 'star' }), /newest email script/);
});

test('the mail script the owner pastes is good code, checks every address, and never deletes', () => {
  const code = require('../src/mailscript').scriptCode('s3cret');
  const did = [], th = { getMessages: () => [m], getMessageCount: () => 1, isInInbox: () => true, moveToArchive: () => did.push('away') };
  const m = { getId: () => 'aaaa1111', getFrom: () => 'A <a@b.co>', getSubject: () => 'x', getDate: () => new Date(0), isUnread: () => true, getHeader: () => '', getAttachments: () => [], getPlainBody: () => 'hi', getTo: () => '', getCc: () => '', isStarred: () => false, getThread: () => th, star: () => did.push('star') };
  const G = { getMessageById: () => m, sendEmail: (...a) => did.push(a) };
  const run = new Function('GmailApp', 'ContentService', 'Utilities', code + '; return doPost;')(G, { MimeType: {}, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) }, {});
  const go = (p, post = true) => run({ parameter: { s: 's3cret', ...p }, ...(post ? { postData: {} } : {}) });
  assert.equal(go({ op: 'ping' }).v, 7); assert.equal(go({ op: 'ping', s: 'no' }).error, 'denied');
  assert.equal(go({ op: 'get', id: 'aaaa1111' }).count, 1); assert.equal(go({ op: 'thread', id: 'aaaa1111' }).msgs.length, 1);
  assert.equal(go({ op: 'mark', id: 'aaaa1111', what: 'star' }, false).error, 'op', 'only by POST');
  go({ op: 'mark', id: 'aaaa1111', what: 'star' }); go({ op: 'mark', id: 'aaaa1111', what: 'away' });
  assert.deepEqual(did, ['star', 'away']);
  assert.equal(go({ op: 'send3', to: 'a@b.co,bad', text: 'x' }).error, 'op'); assert.equal(go({ op: 'send3', to: 'a@b.co', bcc: 'x', text: 'x' }).error, 'op');
  assert.equal(go({ op: 'send3', to: 'a@b.co,c@d.co', cc: 'e@f.co', text: 'x' }).ok, true); assert.equal(did[2][0], 'a@b.co,c@d.co'); assert.equal(did[2][3].cc, 'e@f.co');
  assert.doesNotMatch(code, /moveToTrash|moveToSpam|\.remove\(|deleteLabel/);
});

test('Search finds what was saved in every app', async () => {
  const s = await signed();
  await s.go({ v: 'people', a: 'phperson', n: 'Dr. Weiss', ph: '845-555-0111', b: '1980-05-04' });
  await s.go({ v: 'notes', a: 'phnote', text: 'Shopping\nAsk Weiss about the form' });
  await s.go({ v: 'cal', a: 'phevent', d: '2027-01-06', h: '10:00', t: 'Weiss appointment' });
  const b = await s.go({ v: 'find', q: 'weiss' });
  assert.match(b, /3 found/); for (const t of ['Contacts', 'Notes', 'Calendar']) assert.ok(b.includes(`<h3>${t}</h3>`), t);
  assert.match(await s.go({ v: 'find', q: '<img src=x>' }), /&lt;img/);
  const p = (await s.store.get('ph-people'))[0];
  assert.match(await s.go({ v: 'people', a: 'phday', n: p.n, d: p.b, kind: 'b', c: 'h', i: p.id }), /Added/);
  assert.equal((await s.store.get('ph-days')).length, 1);
});

test('to do that repeats comes back; a plan can stop repeating; notes have folders', async () => {
  const s = await signed();
  await s.go({ v: 'todo', a: 'phtodo', t: 'Water the plants', r: 'week', due: '2027-01-04', g: 'Home' });
  const id = (await s.store.get('ph-todo'))[0].id;
  assert.match(await s.go({ v: 'todo', a: 'phtododone', id }), /comes back on Monday, January 11/);
  const x = (await s.store.get('ph-todo'))[0]; assert.equal(x.due, '2027-01-11'); assert.ok(!x.done);
  await s.go({ v: 'todo', a: 'phtodo', t: 'Rent', r: 'month', due: '2027-01-31' });
  const y = (await s.store.get('ph-todo'))[1].id; await s.go({ v: 'todo', a: 'phtododone', id: y });
  assert.equal((await s.store.get('ph-todo'))[1].due, '2027-02-28');
  await s.go({ v: 'cal', a: 'phevent', d: '2027-01-04', t: 'Class', r: 'day', u: '2027-01-06' });
  const e = (await s.store.get('ph-cal'))[0];
  assert.deepEqual(['2027-01-06', '2027-01-07'].map((d) => R.rings(e, d)), [true, false]);
  assert.match(await s.go({ v: 'cal', s: 'one', i: e.id, d: '2027-01-04' }), /until Wednesday, January 6/);
  await s.go({ v: 'notes', a: 'phnote', text: 'Paint colors', g: 'House' }); await s.go({ v: 'notes', a: 'phnote', text: 'Other thing' });
  const n = await s.go({ v: 'notes', g2: 'House' }); assert.match(n, /Paint colors/); assert.doesNotMatch(n, /Other thing/);
});
