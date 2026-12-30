'use strict';
// Two more My phone apps, with the same shape as src/shop/phoneplus.js:
//   Search   looks through everything the owner saved in the phone
//   Drawing  draws with the mouse or a finger; it stays in this browser
const UI = require('./phoneui');
const R = require('../reminders');
const F = require('../families');
const T = require('../trips');
const howto = require('../howto');
const { esc, icon } = UI;

const APPS = [
  { v: 'find', name: 'Search', mi: 'search', c: '#36506c', cat: 'Every day', about: 'Finds anything you saved in your phone, in every app at once.' },
  { v: 'draw', name: 'Drawing', mi: 'palette', c: '#8a3d63', cat: 'Family', about: 'Draw or sign with the mouse or a finger, and print it. Kept only on this computer.' },
];
const low = (t) => String(t || '').toLowerCase();

// Everything that can be found: [app, picture, name, list of [words, link, more words]]
async function everything(u) {
  const [ppl, cal, todo, notes, lists, days, rem, wal, places, pack, own, shul, out, fam] = await Promise.all(['ph-people', 'ph-cal', 'ph-todo', 'ph-notes', 'ph-lists', 'ph-days', R.KEY, 'ph-wallet', 'ph-places', 'ph-pack', 'ph-dirown', 'ph-shul', 'ph-outing'].map((k) => u.rows(u.store, k).catch(() => [])).concat(F.all(u.store).catch(() => [])));
  const full = await Promise.all(notes.slice(0, 100).map((n) => u.store.get('ph-note-' + n.id).catch(() => null)));
  return [
    ['people', 'Contacts', ppl.map((x) => [x.n, '&v=people&i=' + x.id, [x.ph, x.p2, x.e, x.a, x.g, x.o].filter(Boolean).join(' ')])],
    ['cal', 'Calendar', cal.map((x) => [x.t, `&v=cal&s=one&i=${x.id}&d=${x.d}`, [x.d && u.nice(x.d), x.l, x.n].filter(Boolean).join(' ')])],
    ['rem', 'Reminders', rem.map((x) => [x.t, '&v=rem&s=new&i=' + x.id, x.r ? R.REPEATS[x.r] : x.d ? u.nice(x.d) : ''])],
    ['todo', 'To do', todo.map((x) => [x.t, '&v=todo&i=' + x.id, [x.n, x.g].filter(Boolean).join(' ')])],
    ['notes', 'Notes', notes.map((x, i) => [String(x.t).split('\n')[0], '&v=notes&i=' + x.id, String((full[i] && full[i].t) || x.t)])],
    ['lists', 'Lists', lists.map((x) => [x.n, '&v=lists&id=' + x.id, (x.items || []).map((i) => i.t).join(', ')])],
    ['days', 'Birthdays', days.map((x) => [x.n, '&v=days', x.d ? u.nice(x.d) : ''])],
    ['wallet', 'Wallet', wal.map((x) => [x.n, '&v=wallet&i=' + x.id, [x.num, x.o].filter(Boolean).join(' ')])],
    ['maps', 'Places', places.map((x) => [x.n, '&v=maps&dest=' + encodeURIComponent(x.a || ''), x.a || ''])],
    ['pack', 'Packages', pack.map((x) => [x.n, '&v=pack', x.num || ''])],
    ['fam', 'Families', fam.map((x) => [F.nameOf(x), '&v=fam&s=one&id=' + x.id, [...(x.p || []).map((y) => y[1]), x.a, x.t, x.k, ...(x.g || [])].filter(Boolean).join(' ')])],
    ['shul', 'My shuls', shul.map((x) => [x.n, '&v=shul&s=one&id=' + x.id, [x.ad, x.o].filter(Boolean).join(' ')])],
    ['trips', 'Saved trips', out.map((x) => [x.n || (T.byId(x.k || x.id) || {}).name, '&v=trips&s=one&tk=' + encodeURIComponent(x.k || x.id), x.o || ''])],
    ['dir', 'My own listings', own.map((x) => [x.n, '&v=dir&s=own', Object.values(x).filter((v) => typeof v === 'string' && v !== x.id && v !== x.n).join(' ')])],
  ];
}
// The words around the match, so it is clear why it was found.
function around(t, w) { const s = String(t).replace(/\s+/g, ' '), i = low(s).indexOf(w); if (i < 0) return s.slice(0, 80); const a = Math.max(0, i - 30); return (a ? '... ' : '') + s.slice(a, a + 80); }

const VIEWS = {
  async find(p, u) {
    const q = u.line(p.q, 60), ws = low(q).split(' ').filter(Boolean);
    const form = `<form method="get" action="${u.base}/shop" class="psrch" role="search">${u.hid({ p: 'apps', v: 'find' })}<input name="q" type="search" maxlength="60" value="${esc(q)}" required placeholder="Search your whole phone" aria-label="Search your whole phone"><button aria-label="Search">${icon('search')}</button></form>`;
    const enc = encodeURIComponent(q);
    if (!ws.length) return { body: `${form}${UI.empty('search', 'People, plans, notes, lists, reminders, cards, places and apps, all in one search.')}` };
    const hit = (t) => ws.every((w) => low(t).includes(w));
    const apps = u.apps.filter((a) => a.v !== 'find' && hit(`${a.name} ${a.about || ''}`)).slice(0, 6);
    const l = (await everything(u)).map(([v, n, rows]) => [v, n, rows.filter((r) => r[0] && hit(`${r[0]} ${r[2]}`))]).filter((x) => x[2].length);
    const how = howto.find(q).slice(0, 2);
    const a = (v) => u.apps.find((x) => x.v === v) || {};
    const total = l.reduce((n, x) => n + x[2].length, 0);
    const go = [['&v=mail&q=' + enc, 'mail', 'Search my email'], ['&v=dir&s=list&q=' + enc, 'groups', 'Search the directory'], ['&v=shop&s=home&q=' + enc, 'shopping_cart', 'Look in Shopping']];
    return { body: `${form}<p class="muted" role="status">${total ? `${total} found in your phone.` : 'Nothing you saved has those words.'}</p>${apps.length ? `<h3>Apps</h3><ul class="phlist">${apps.map((x) => `<li>${u.to('&v=' + x.v, `${UI.dot(x.c, x.mi)}<span class="g"><b>${esc(x.name)}</b></span>`, 'prow')}</li>`).join('')}</ul>` : ''}${l.map(([v, n, rows]) => `<h3>${n}</h3><ul class="phlist">${rows.slice(0, 8).map((r) => `<li>${u.to(r[1], `${UI.dot(a(v).c || '#36506c', a(v).mi || 'search')}<span class="g"><b>${esc(String(r[0]).slice(0, 80))}</b>${r[2] ? `<span class="muted">${esc(around(r[2], ws[0]))}</span>` : ''}</span>`, 'prow')}</li>`).join('')}</ul>${rows.length > 8 ? `<p class="muted">And ${rows.length - 8} more. Add a word to find it faster.</p>` : ''}`).join('')}${how.length ? `<h3>How to do it</h3>${how.map((x) => `<details><summary><b>${esc(x.q)}</b></summary><p>${esc(x.a)}</p></details>`).join('')}` : ''}<h3>Look further</h3><ul class="phlist">${go.map(([x, i, t]) => `<li>${u.to(x, `${icon(i)}<span class="g">${t} for "${esc(q)}"</span>`, 'prow')}</li>`).join('')}</ul>` };
  },
  draw: async () => ({ scripts: 'draw', body: `<div data-draw><canvas width="760" height="860" class="pdraw" aria-label="Drawing board"></canvas><fieldset class="pick"><legend>Color</legend>${[['#1b1b1f', 'Black'], ['#1f3f77', 'Blue'], ['#a3201b', 'Red'], ['#1f6b4f', 'Green'], ['#c77700', 'Orange'], ['#6b44ad', 'Purple'], ['#ffffff', 'Eraser']].map(([c, n], i) => `<label><input type="radio" name="dc" value="${c}"${i ? '' : ' checked'}><span class="cl" style="background:${c}"><span class="vh">${n}</span></span></label>`).join('')}</fieldset><label class="f">How thick <input type="range" min="2" max="40" value="5" data-dr-size></label><p class="row"><button type="button" class="ghost small" data-dr-undo>Undo</button><button type="button" class="ghost small" data-dr-clear>Start over</button><button type="button" class="ghost small" data-dr-save>${icon('download')} Save a copy</button>${UI.printBtn()}</p><p role="status" data-dr-msg></p></div><p class="muted">The white circle is the eraser. Your drawing stays in this browser.</p>` }),
};
module.exports = { APPS, ACTS: {}, VIEWS };
