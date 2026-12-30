'use strict';
// The Assistant app of My phone: one conversation that answers from the
// owner's own things and Dialjet's lists first (src/localask.js, free and
// private), then from the ready answers (src/howto.js), and then from the AI
// with the owner's own key. It can save a reminder, a plan, a to-do or a note,
// and always asks first. The last six conversations are kept, sealed, in the
// owner's own storage (ph-ask-0 to ph-ask-5).
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const howto = require('../howto');
const local = require('../localask');
const UI = require('./phoneui');
const { esc, icon } = UI;
const KEYS = [0, 1, 2, 3, 4, 5].map((i) => 'ph-ask-' + i);
const CARD = 'That looks like a card number, so it was not used. Never type a card number here.';
const load = async (store) => Promise.all(KEYS.map((k) => store.get(k).then((d) => (d && d.id && Array.isArray(d.m) ? d : null), () => null)));
const words = (r) => [r.say, r.act ? `${r.act.what} (${r.act.say})` : '', ...(r.rows || []).map((x) => `${x.t}${x.s ? ': ' + x.s : ''}`)].filter(Boolean).join('\n');

const ACTS = {
  phask: async () => '',
  async phaskdel(p, u) {
    if (p.all === '1') { await Promise.all(KEYS.map((k) => u.store.del(k))); return 'Cleared.'; }
    const l = await load(u.store), i = l.findIndex((x) => x && x.id === p.id); if (i < 0) return 'Already deleted.';
    await u.store.del(KEYS[i]); return 'Deleted.';
  },
};
const TIPS = [['What do I have tomorrow?', 'calendar_month'], ['Next Mincha near me', 'synagogue'], ['Indoor trips within an hour', 'explore'], ['Remind me to call the school tomorrow at 9', 'notifications'], ['When is candle lighting?', 'candle'], ['How do I scan a QR code?', 'help_center']];

async function help(p, u) {
  const { to, f, hid } = u, q = u.para(p.q, 300), all = await load(u.store);
  const TAB = ['help', [['&v=help', 'Ask', 'help_center'], ['&v=help&s=old', 'Before', 'schedule'], ['&v=help&s=how', 'How to', 'menu_book']], '&v=help' + (['old', 'how'].includes(u.s) && p.a !== 'phask' ? '&s=' + u.s : '')];
  if (u.s === 'how' && p.a !== 'phask') return { tab: TAB, title: 'How to', body: `<div class="psrch"><input type="search" data-find="phhow" autocomplete="off" placeholder="Search the answers" aria-label="Search the answers"></div><ul class="phlist" id="phhow">${howto.LIST.map(([a, k, t]) => `<li data-name="${esc((a + ' ' + k).toLowerCase())}"><details><summary>${esc(a)}</summary><p>${esc(t)}</p></details></li>`).join('')}</ul><p id="phhow-none" role="status" hidden>Nothing with those words. Try asking instead.</p>` };
  if (u.s === 'old' && p.a !== 'phask') {
    const l = all.filter(Boolean).sort((a, b) => b.at - a.at);
    return { tab: TAB, title: 'Before', body: l.length ? `<ul class="phlist">${l.map((x) => `<li><div class="prow">${to('&v=help&c=' + x.id, `<span class="g"><b>${esc(x.m[0].q)}</b><span class="muted">${esc(u.when(x.at))}, ${x.m.length} ${x.m.length === 1 ? 'question' : 'questions'}</span></span>`, 'prow g')}${u.x('phaskdel', x.id, 'this conversation', { s: 'old' })}</div></li>`).join('')}</ul><p>${f('phaskdel', `${hid({ s: 'old', all: 1 })}<button class="ghost" data-sure="Delete every conversation?">Delete all</button>`)}</p><p class="muted">The last six are kept, only in your own Dialjet.</p>` : UI.empty('schedule', 'What you ask is kept here, so you can come back to it.') };
  }

  let c = all.find((x) => x && x.id === p.c) || null, fresh = '';
  const it = (t) => `<div class="pbub it">${t}</div>`, go = (v, n, link) => { const a = u.apps.find((x) => x.v === v); return a ? `<p>${to(link || '&v=' + v, esc(n === undefined ? 'Open ' + a.name : n), 'btn small out')}</p>` : ''; };
  const ai = u.ctx.ask, aiBtn = (t) => (ai ? f('phask', `${hid({ q, ai: 1, ...(c ? { c: c.id } : {}) })}<button class="ghost small">${t}</button>`) : '');
  if (p.a === 'phask' && q) {
    let text = '', mine = 1;
    if (hasCard(q)) fresh = it(`<p class="warn">${CARD}</p>`);
    else {
      const r = p.ai === '1' ? null : await local.answer(q, { store: u.store, now: u.now(), today: u.today, tz: u.tz, lat: u.at.lat, lng: u.at.lon, home: u.st.homeZip ? u.at.city || 'your town' : '' });
      if (r) {
        text = words(r);
        fresh = it(`<p>${esc(r.say)}</p>${r.act ? `<div class="pcard prow">${icon(r.act.mi)}<span class="g"><b>${esc(r.act.what)}</b><span class="muted">${esc(r.act.say)}</span></span></div>${f(r.act.a, `${hid({ ...Object.fromEntries(Object.entries(r.act.f).filter((x) => x[1])), yes: 1 })}<button>Yes, save it</button>`, 'inline')}` : ''}${(r.rows || []).length ? `<ul class="phlist">${r.rows.map((x) => `<li>${to(x.to, `${UI.dot(x.c, x.mi)}<span class="g"><b>${esc(x.t)}</b>${x.s ? `<span class="muted">${esc(x.s)}</span>` : ''}</span>`, 'prow')}</li>`).join('')}</ul>` : ''}${r.app ? go(r.app[0], r.to ? r.app[1] : undefined, r.to) : ''}`) + (r.act ? '' : aiBtn('Ask the AI instead'));
      } else {
        const h = p.ai === '1' ? [] : howto.find(q), sure = h[0] && h[0].sure, card = (x) => `<b>${esc(x.q)}</b><p>${esc(x.a)}</p>${x.app ? go(x.app) : ''}`;
        const rest = (l) => l.map((x) => `<details><summary><b>${esc(x.q)}</b></summary><p>${esc(x.a)}</p>${x.app ? go(x.app) : ''}</details>`).join('');
        if (sure) { text = `${h[0].q}\n${h[0].a}`; fresh = it(card(h[0])) + rest(h.slice(1)) + aiBtn('Ask the AI for more'); } else if (ai) {
          // Only the questions the AI answered go back to it, never what came from the owner's own things.
          const a = await ai(q, (c ? c.m : []).filter((x) => x.ai).slice(-5).map((x) => ({ q: x.q, a: x.a }))).catch(() => null);
          text = (a && a.ok !== false && a.text) || ''; mine = 0;
          fresh = it(`<div class="phtext" style="margin:0">${esc(text || (a && a.text) || 'There is no answer right now. Please try again in a minute.')}</div>`) + (text ? `<p class="muted">From the AI, about a cent or two. It can make mistakes, so check anything important.</p>${f('phnote', `${hid({ text: `${q}\n\n${text}`.slice(0, 2900) })}<button class="ghost small">${icon('sticky_note')} Keep in Notes</button>`, 'inline')}` : '') + rest(h.slice(0, 2));
        } else { fresh = it(h.length ? 'These may help:' : 'There is no ready answer for that.') + rest(h) + `<p class="muted">To ask anything at all, connect the AI key once. <a href="${u.base}/shop?p=connect">Go to Connections</a></p>`; }
      }
      if (text && !decency.badText(q)) {
        const i = c ? all.indexOf(c) : all.findIndex((x) => !x) >= 0 ? all.findIndex((x) => !x) : all.indexOf([...all].sort((a, b) => a.at - b.at)[0]);
        const d = { id: c ? c.id : u.newId(), at: u.now(), m: [...(c ? c.m : []), { q, a: text.slice(0, 1600), ...(mine ? {} : { ai: 1 }) }].slice(-20) };
        while (d.m.length > 1 && Buffer.byteLength(JSON.stringify(d)) > u.maxSealed) d.m.shift();
        const before = c ? c.m : []; await u.store.set(KEYS[i], d).catch(() => {}); c = { ...d, before };
      }
    }
    fresh = `<div class="pbub me">${esc(q)}</div>${fresh}`;
  } else if (!c && p.a && p.a !== 'phaskdel' && p.yes === '1') fresh = u.bad ? '' : it(`<p>Done.</p>${go({ phrem: 'rem', phevent: 'cal', phtodo: 'todo', phnote: 'notes', phlist: 'lists' }[p.a] || 'cal')}`);
  const past = (c ? c.before || (p.a === 'phask' ? [] : c.m) : []).map((x) => `<div class="pbub me">${esc(x.q)}</div>${it(`<div class="phtext" style="margin:0">${esc(x.a)}</div>`)}`).join('');
  const box = f('phask', `${c ? hid({ c: c.id }) : ''}<div class="psrch"><input name="q" required maxlength="300" placeholder="${c ? 'Ask more' : 'Ask anything'}" aria-label="Ask anything"><button aria-label="Ask">${icon('send')}</button></div>`);
  const talk = past + fresh;
  return { tab: TAB, title: 'Assistant', head: talk ? to('&v=help', icon('add') + '<span class="vh">New conversation</span>') : '', body: talk ? `<div class="ptalk" aria-live="polite">${talk}</div>${box}` : `<div class="phero pask"><b style="font-size:27px;line-height:33px">How can I help?</b><p>Your calendar, people, minyanim, trips, and anything else you want to know.</p></div>${box}<ul class="phlist">${TIPS.map(([t, i]) => `<li>${f('phask', `${hid({ q: t })}<button class="ptip">${icon(i)}<span>${esc(t)}</span></button>`)}</li>`).join('')}</ul><p class="muted">${ai ? 'Answers from your own phone are free. For anything else it asks the AI with your own account, about a cent or two.' : 'It answers from your phone and from our lists. To ask it anything at all, connect the AI key on the Connections page.'}</p>` };
}
module.exports = { ACTS, VIEWS: { help }, KEYS };
