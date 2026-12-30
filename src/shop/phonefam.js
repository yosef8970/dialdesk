'use strict';
// The Families app of My phone: the owner's own phone book of families
// (src/families.js), the way a community book is printed: A to Z, by town and
// by group, with everyone's numbers. Only the owner sees it, sealed in their
// own storage. Nothing here is shared, sent or looked up anywhere else.
const { hasCard } = require('../cardcheck');
const decency = require('../decency');
const F = require('../families');
const UI = require('./phoneui');
const { esc, icon, ava, opt } = UI;
const APPS = [{ v: 'fam', name: 'Families', mi: 'family_restroom', c: '#7b3a4e', cat: 'Every day', about: 'Your own phone book of families: numbers, addresses and children, by name, town or group. Print it.' }];
const FULL = 'There is no more room. Please delete something first.', CARD = 'That looks like a card number, so it was not saved.';
const EMAIL = /^[^\s@<>,;]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i;
const GROUPS = ['Family', 'Neighbors', 'Friends', 'Shul', 'School', 'Work'];
const WHO = ['Home', 'His cell', 'Her cell', 'Work', 'Other'];
const enc = encodeURIComponent;
const num = (v) => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{9}$/.test(d) ? d : String(v || '').trim().startsWith('+') && d.length > 7 && d.length < 16 ? '+' + d : ''; };
const tel = (d) => (d[0] === '+' ? d : `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`);
const call = (d) => `<a href="tel:${d[0] === '+' ? d : '+1' + d}">${tel(d)}</a>`;

function clean(p, u) {
  const x = { l: u.line(p.l, 40), h: u.line(p.h, 40), w: u.line(p.w, 40), k: u.line(p.ch, 240), p: [], e: u.line(p.e, 120), a: u.line(p.a2, 100), t: u.line(p.t, 40), z: /^\d{5}$/.test(p.z || '') ? p.z : '', o: u.line(p.o, 200), g: [] };
  if (!x.l) return { bad: 'Please type the family name.' };
  for (let i = 0; i < 5; i++) {
    const v = u.line(p['n' + i], 24); if (!v) continue;
    const d = num(v); if (!d) return { bad: `Please check the number ${v}. It needs 10 digits.` };
    if (decency.badNumber(d.replace(/^\+1?/, ''))) return { bad: 'That cannot be saved here.' };
    if (!x.p.some((y) => y[1] === d)) x.p.push([u.line(p['q' + i], 20) || WHO[i], d]);
  }
  if (x.e && !EMAIL.test(x.e)) return { bad: 'That email address does not look right.' };
  x.g = [...new Set([...GROUPS.filter((g, i) => p['g' + i] === '1'), ...u.line(p.gx, 80).split(',').map((g) => u.line(g, 24))].filter(Boolean))].slice(0, 8);
  if ([x.l, x.h, x.w, x.k, x.a, x.o].some((v) => hasCard(v))) return { bad: CARD };
  if ([x.l, x.h, x.w, x.k].some((v) => v && decency.badName(v)) || decency.badText(`${x.a} ${x.t} ${x.o} ${x.g.join(' ')}`)) return { bad: 'That cannot be saved here.' };
  for (const k of Object.keys(x)) if (!x[k] || (Array.isArray(x[k]) && !x[k].length)) delete x[k];
  return { x };
}
// Lines from a spreadsheet or a typed list. With a first line of headings the
// columns are known; without one: Last name, First names, then numbers, an
// email, an address with a street number, and a town, in any order.
const HEAD = [['l', /last|family|surname/], ['w', /wife|her name|mother/], ['h', /first|husband|his name|father|names?$/], ['k', /child|kids/], ['e', /mail/], ['z', /zip|postal/], ['t', /town|city/], ['a', /address|street/], ['g', /group|class|shul/], ['o', /note|comment/], ['p', /phone|cell|mobile|home|work|tel|number/]];
const split = (r) => { const out = []; let c = '', q = false; const s = r.includes('\t') ? '\t' : ','; for (let i = 0; i < r.length; i++) { const ch = r[i]; if (ch === '"') { if (q && r[i + 1] === '"') { c += '"'; i++; } else q = !q; } else if (ch === s && !q) { out.push(c.trim()); c = ''; } else c += ch; } out.push(c.trim()); return out; };
function read(text) {
  const rows = String(text || '').slice(0, 200000).replace(/\r\n?/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 1500).map(split);
  if (!rows.length) return [];
  const heads = rows[0].map((c) => (/\d/.test(c) ? null : (HEAD.find((h) => h[1].test(c.toLowerCase())) || [])[0])), known = heads.filter(Boolean).length >= 2 && heads.includes('p');
  return (known ? rows.slice(1) : rows).map((c) => {
    const o = { ps: [] };
    if (known) c.forEach((v, i) => { const k = heads[i]; if (!v || !k) return; if (k === 'p') o.ps.push([rows[0][i].slice(0, 20), v]); else o[k] = o[k] ? `${o[k]} ${v}` : v; });
    else {
      const [l, ...rest] = c; o.l = l;
      for (const v of rest) { if (!v) continue; if (/^[+()\d\s.x-]{7,}$/.test(v)) o.ps.push(['', v]); else if (EMAIL.test(v)) o.e = v; else if (/^\d{5}$/.test(v)) o.z = v; else if (/^\d+\w?\s+\S/.test(v)) o.a = v; else if (!o.h && !o.ps.length && !o.a) o.h = v; else if (!o.t) o.t = v; else o.o = o.o ? `${o.o}, ${v}` : v; }
    }
    // "Moshe & Sara" in one column.
    const m = !o.w && /^(.+?)\s*(?:&| and )\s*(.+)$/.exec(o.h || ''); if (m) { o.h = m[1]; o.w = m[2]; }
    return o;
  }).filter((o) => o.l);
}

const ACTS = {
  async phfamsave(p, u) {
    const r = clean(p, u); if (r.bad) return r.bad;
    r.x.at = u.now(); if (u.okId(p.id)) r.x.id = p.id;
    if (r.x.id && !(await F.all(u.store)).some((x) => x.id === r.x.id)) return 'That family is not here any more.';
    return (await F.save(u.store, [r.x], u.newId)) ? 'Saved.' : FULL;
  },
  phfamdel: async (p, u) => ((await F.drop(u.store, p.id)) ? 'Deleted.' : 'Already deleted.'),
  async phfamin(p, u) {
    const got = read(p.text), g = u.line(p.g, 24); if (!got.length) return 'No families were found in that.';
    if (g && decency.badText(g)) return 'That cannot be saved here.';
    const have = await F.all(u.store), seen = new Set(have.map((x) => F.low(`${x.l} ${x.h || ''} ${x.a || ''}`))), ok = []; let skip = 0;
    for (const o of got) {
      const q = { l: o.l, h: o.h, w: o.w, ch: o.k, e: o.e, a2: o.a, t: o.t, z: String(o.z || '').slice(0, 5), o: o.o, gx: [o.g, g].filter(Boolean).join(',') }; o.ps.slice(0, 5).forEach((n, i) => { q['n' + i] = num(n[1]) ? n[1] : ''; q['q' + i] = n[0]; });
      const r = clean(q, u), k = r.x && F.low(`${r.x.l} ${r.x.h || ''} ${r.x.a || ''}`);
      if (r.bad || seen.has(k)) { skip++; continue; }
      seen.add(k); ok.push({ ...r.x, at: u.now() });
    }
    const n = ok.length ? await F.save(u.store, ok, u.newId) : 0;
    return `Added ${n} ${n === 1 ? 'family' : 'families'}.${skip ? ` ${skip} skipped (already here, or not complete).` : ''}${n < ok.length ? ' ' + FULL : ''}`;
  },
};

async function fam(p, u) {
  const { to, f, hid } = u, a = String(p.a || ''), l = await F.all(u.store);
  let s = u.s; if (a === 'phfamdel') s = '';
  const groups = [...new Set(l.flatMap((x) => x.g || []))].sort(), towns = [...new Set(l.map((x) => x.t).filter(Boolean))].sort();
  const TAB = ['fam', [['&v=fam', 'Families', 'family_restroom'], ['&v=fam&s=by', 'Groups', 'groups'], ['&v=fam&s=book', 'Print', 'print'], ['&v=fam&s=in', 'Bring in', 'upload']], '&v=fam' + (['by', 'book', 'in'].includes(s) ? '&s=' + s : '')];
  const row = (x) => `<li data-name="${esc(F.low(`${x.l} ${x.h || ''} ${x.w || ''} ${x.k || ''} ${x.t || ''} ${x.a || ''} ${(x.g || []).join(' ')}`))}">${to('&v=fam&s=one&id=' + x.id, `${ava(x.l)}<span class="g"><b>${esc(F.nameOf(x))}</b><span class="muted">${esc([x.p && tel(x.p[0][1]), x.t].filter(Boolean).join(', '))}</span></span>`, 'prow')}</li>`;
  const az = (list) => { let c = ''; return list.map((x) => { const y = (x.l[0] || '').toUpperCase(); const h = y !== c ? `<li class="paz" id="az-${esc(y)}" aria-hidden="true">${esc(y)}</li>` : ''; c = y; return h + row(x); }).join(''); };

  if (s === 'one') {
    const x = l.find((y) => y.id === p.id);
    if (!x) return { tab: TAB, back: '&v=fam', body: '<p>That family is not here any more.</p>' };
    const addr = [x.a, x.t, x.z].filter(Boolean).join(', '), same = l.filter((y) => y.id !== x.id && F.low(y.l) === F.low(x.l)).slice(0, 12);
    return { tab: TAB, back: '&v=fam', title: 'Family', head: UI.printBtn('<span class="vh">Print</span>'), body: `<div class="phero pfam"><b style="font-size:30px;line-height:36px">${esc(x.l)}</b><p>${esc([x.h, x.w].filter(Boolean).join(' and '))}</p></div>
${x.p ? `<div class="pcard">${x.p.map(([n, d]) => `<p class="pfn"><span class="muted">${esc(n)}</span>${call(d)}</p>`).join('')}</div>` : ''}
<div class="pact">${addr ? to('&v=maps&dest=' + enc(addr), icon('directions_car') + 'Directions') : ''}${x.e ? to(`&v=mail&s=new&to=${enc(x.e)}`, icon('mail') + 'Email') : ''}${to('&v=fam&s=edit&id=' + x.id, icon('edit') + 'Change')}${to(`&v=people&s=edit&n=${enc(`${x.h || x.w || ''} ${x.l}`.trim().slice(0, 50))}${x.p ? '&ph=' + enc(x.p[0][1]) : ''}${addr ? '&ad=' + enc(addr.slice(0, 120)) : ''}`, icon('person_add') + 'To Contacts')}</div>
<div class="pcard pfacts">${[['location_on', 'Address', addr], ['mail', 'Email', x.e], ['child_care', 'Children', x.k], ['sticky_note', 'Note', x.o]].filter((y) => y[2]).map(([i, n, v]) => `<div>${icon(i)}<span><b>${n}</b><br>${esc(v)}</span></div>`).join('') || '<p class="muted">Press Change to add an address, the children or a note.</p>'}</div>
${x.g ? `<p class="row">${x.g.map((g) => to('&v=fam&g=' + enc(g), esc(g), 'btn out small')).join('')}</p>` : ''}
${same.length ? `<h3>More ${esc(x.l)} families</h3><ul class="phlist">${same.map(row).join('')}</ul>` : ''}<p>${u.x('phfamdel', x.id, F.nameOf(x))}</p>` };
  }

  if (s === 'edit' && !(a && !u.bad)) {
    const e = l.find((x) => x.id === p.id), v = u.bad ? { id: p.id, l: p.l, h: p.h, w: p.w, k: p.ch, e: p.e, a: p.a2, t: p.t, z: p.z, o: p.o, p: [0, 1, 2, 3, 4].map((i) => [p['q' + i], p['n' + i] || '']), g: [...GROUPS.filter((g, i) => p['g' + i] === '1'), ...String(p.gx || '').split(',').filter(Boolean)] } : e || {};
    const n = Math.min(5, Math.max(3, (v.p || []).length + 1)), gs = v.g || [];
    return { back: e ? '&v=fam&s=one&id=' + e.id : '&v=fam', title: e ? 'Change' : 'Add a family', body: f('phfamsave', `${hid({ s: 'edit', ...(u.okId(v.id) ? { id: v.id } : {}) })}<label class="f">Family name <input name="l" required maxlength="40" value="${esc(v.l || '')}"></label><div class="pick2"><label class="f">Husband <input name="h" maxlength="40" value="${esc(v.h || '')}"></label><label class="f">Wife <input name="w" maxlength="40" value="${esc(v.w || '')}"></label></div>
<h3>Phone numbers</h3>${Array.from({ length: n }, (_, i) => { const y = (v.p || [])[i] || ['', ''], w = y[0] || WHO[i]; return `<div class="pick2"><label class="f">Whose <select name="q${i}">${opt([...new Set([...WHO, w])].map((z) => [z, z]), w)}</select></label><label class="f">Number <input name="n${i}" type="tel" maxlength="24" value="${esc(y[1] && num(y[1]) ? tel(num(y[1])) : y[1])}"></label></div>`; }).join('')}
<h3>Where</h3><label class="f">Address <input name="a2" maxlength="100" value="${esc(v.a || '')}"></label><div class="pick2"><label class="f">Town <input name="t" maxlength="40" value="${esc(v.t || '')}"></label><label class="f">ZIP code <input name="z" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" value="${esc(v.z || '')}"></label></div>
<h3>More</h3><label class="f">Children <input name="ch" maxlength="240" value="${esc(v.k || '')}" placeholder="Yossi, Chani, Dovid"></label><label class="f">Email <input name="e" type="email" maxlength="120" value="${esc(v.e || '')}"></label><fieldset class="pgr"><legend>Groups</legend>${GROUPS.map((g, i) => `<label class="chk"><input type="checkbox" name="g${i}" value="1"${gs.includes(g) ? ' checked' : ''}> ${g}</label>`).join('')}</fieldset><label class="f">Your own groups, with commas <input name="gx" maxlength="80" value="${esc(gs.filter((g) => !GROUPS.includes(g)).join(', '))}" placeholder="Carpool, Class of 5780"></label><label class="f">Note <input name="o" maxlength="200" value="${esc(v.o || '')}"></label><button>Save</button>`) };
  }

  if (s === 'in') return { tab: TAB, title: 'Bring in many families', body: `<p>From a spreadsheet, a typed list or a class list: copy it and paste it here. One family on each line.</p><pre class="phtext">Klein, Moshe and Sara, 732-555-0100, 12 Main St, Lakewood</pre><p class="muted">A first line of headings also works, such as: Last name, Husband, Wife, Home phone, Cell, Address, Town, Children.</p>${f('phfamin', `${hid({ s: 'in' })}<label class="f">The list <textarea name="text" rows="9" required maxlength="200000">${u.bad ? esc(String(p.text || '').slice(0, 200000)) : ''}</textarea></label><label class="f">Put them all in a group (optional) <input name="g" maxlength="24" placeholder="Shul"></label><button>Bring them in</button>`)}<p class="muted">Bring in only a list you are allowed to keep. It stays in your own Dialjet.</p>` };

  if (s === 'by') return { tab: TAB, title: 'Groups and towns', body: l.length ? [['Groups', groups, 'g', (x, g) => (x.g || []).includes(g)], ['Towns', towns, 'tn', (x, t) => x.t === t]].filter((y) => y[1].length).map(([n, list, k, ok]) => `<h3>${n}</h3><ul class="phlist">${list.map((g) => `<li>${to(`&v=fam&${k}=${enc(g)}`, `${UI.dot(UI.hue(g), k === 'g' ? 'groups' : 'location_on')}<span class="g">${esc(g)}</span><span class="end muted">${l.filter((x) => ok(x, g)).length}</span>`, 'prow')}</li>`).join('')}</ul>`).join('') || '<p>Add a group or a town to a family to see it here.</p>' : UI.empty('groups', 'Neighbors, shul, school: each family can be in groups.') };

  const g = groups.includes(p.g) ? p.g : '', tn = towns.includes(p.tn) ? p.tn : '', some = l.filter((x) => (!g || (x.g || []).includes(g)) && (!tn || x.t === tn));
  if (s === 'book') return { tab: TAB, title: 'Phone book', head: UI.printBtn('<span class="vh">Print</span>'), body: `${l.length ? `<form method="get" action="${u.base}/shop" class="phnp">${hid({ p: 'apps', v: 'fam', s: 'book' })}${groups.length ? `<label class="f">Which <select name="g" data-auto>${opt([['', 'Everyone'], ...groups.map((x) => [x, x])], g)}</select></label>` : ''}<noscript><button>Show</button></noscript></form><p class="phnp">${UI.printBtn('Print the book')}</p><div class="pbook"><h3>${esc(g || 'Our phone book')}</h3>${some.map((x) => `<div><b>${esc(F.nameOf(x))}</b>${(x.p || []).map(([n, d]) => `<span>${esc(n)}: ${tel(d)}</span>`).join('')}${x.a || x.t ? `<span>${esc([x.a, x.t].filter(Boolean).join(', '))}</span>` : ''}${x.k ? `<span>${esc(x.k)}</span>` : ''}</div>`).join('')}</div>` : UI.empty('print', 'Add families, and print them here as a phone book.')}` };

  const add = ['&v=fam&s=edit', 'Add a family', 'add'], letters = [...new Set(some.map((x) => (x.l[0] || '').toUpperCase()))];
  return { tab: TAB, title: g || tn || undefined, back: g || tn ? '&v=fam&s=by' : undefined, fab: add, body: l.length ? `<div class="psrch"><input type="search" data-find="phfam" autocomplete="off" placeholder="Search ${some.length === 1 ? 'your family' : some.length + ' families'}" aria-label="Search the families"></div>${some.length > 12 ? `<nav class="pletters" aria-label="Letters">${letters.map((x) => `<a href="#az-${esc(x)}">${esc(x)}</a>`).join('')}</nav>` : ''}<ul class="phlist" id="phfam">${az(some)}</ul><p id="phfam-none" role="status" hidden>No family with those words.</p>` : `<div class="phero pfam"><b style="font-size:27px;line-height:33px">Your own phone book</b><p>Families, numbers, addresses and children. Only you can see it.</p></div>${UI.empty('family_restroom', 'No families yet.', `<p>${to('&v=fam&s=edit', 'Add a family', 'btn')} ${to('&v=fam&s=in', 'Paste a whole list', 'btn out')}</p>`)}` };
}
module.exports = { APPS, ACTS, VIEWS: { fam }, read };
