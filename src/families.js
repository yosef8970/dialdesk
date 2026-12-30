'use strict';
// The owner's own family listings, like a printed community phone book:
// families, their numbers, address, children and groups. Only what the owner
// typed or pasted. Kept sealed in the owner's own storage, in 16 parts
// (ph-fam-0 to ph-fam-f; a store item holds 16 KB). Used by the Families app
// (src/shop/phonefam.js), the assistant, and ready for the phone line.
//   { id, l: last name, h: husband, w: wife, k: children, p: [[whose, number]],
//     e: email, a: address, t: town, z: ZIP, g: [groups], o: note, at }
// A family is found by name, town or group. Never by a number alone (rule N2).
const HEX = [...'0123456789abcdef'];
const KEYS = HEX.map((x) => 'ph-fam-' + x);
const PART = 10000; // sealed, this is about 13.5 KB
const low = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const CMP = new Intl.Collator('en', { sensitivity: 'base' }).compare;
const byName = (a, b) => CMP(a.l, b.l) || CMP(String(a.h || a.w || ''), String(b.h || b.w || ''));
const nameOf = (x) => [x.l, [x.h, x.w].filter(Boolean).join(' and ')].filter(Boolean).join(', ');

async function parts(store) { return Promise.all(KEYS.map(async (k) => { const d = await store.get(k); return Array.isArray(d) ? d.filter((x) => x && x.id && x.l) : []; })); }
async function all(store) { return (await parts(store)).flat().sort(byName); }
const size = (l) => Buffer.byteLength(JSON.stringify(l));
// Saves one or many. Each new one goes to the part with the most room.
// Returns how many were kept.
async function save(store, list, newId) {
  const ps = await parts(store), touched = new Set(); let n = 0;
  for (const x of list) {
    let i = x.id ? HEX.indexOf(x.id[0]) : -1; const at = i >= 0 ? ps[i].findIndex((y) => y.id === x.id) : -1;
    if (at >= 0) { const was = ps[i][at]; ps[i][at] = x; if (size(ps[i]) > PART) { ps[i][at] = was; continue; } } else {
      i = ps.map((p, j) => [size(p), j]).sort((a, b) => a[0] - b[0])[0][1];
      const y = { ...x, id: HEX[i] + newId().slice(1) };
      if (size([...ps[i], y]) > PART) continue;
      ps[i].push(y); x.id = y.id;
    }
    touched.add(i); n++;
  }
  await Promise.all([...touched].map((i) => store.set(KEYS[i], ps[i])));
  return n;
}
async function drop(store, id) {
  const i = HEX.indexOf(String(id || '')[0]); if (i < 0) return false;
  const l = await store.get(KEYS[i]), k = Array.isArray(l) ? l.filter((x) => x && x.id !== id) : [];
  if (!Array.isArray(l) || k.length === l.length) return false;
  await store.set(KEYS[i], k); return true;
}
// Every word must start a word of the name, the children, the town, the
// street or a group. The family name counts the most.
function search(list, q, town = '') {
  const ws = low(q).split(' ').filter((w) => w && !/^(the|family|of|in|and|mr|mrs|rabbi)$/.test(w)), tn = low(town);
  if (!ws.length || ws.every((w) => /^\d{5,}$/.test(w))) return [];
  const out = [];
  for (const x of list) {
    if (tn && !low(x.t).startsWith(tn)) continue;
    const l = low(x.l).split(' '), f = low(`${x.h || ''} ${x.w || ''}`).split(' '), r = low(`${x.k || ''} ${x.t || ''} ${x.a || ''} ${(x.g || []).join(' ')}`).split(' ');
    let s = 0;
    for (const w of ws) { const v = w.length > 4 ? w.replace(/s$/, '') : w; if (l.includes(w) || l.includes(v)) s += 6; else if (l.some((y) => y.startsWith(v))) s += 4; else if (f.some((y) => y.startsWith(w))) s += 3; else if (r.some((y) => y.startsWith(w))) s += 1; else { s = 0; break; } }
    if (s) out.push([x, s]);
  }
  return out.sort((a, b) => b[1] - a[1] || byName(a[0], b[0])).map((x) => x[0]);
}
module.exports = { KEYS, all, save, drop, search, byName, nameOf, low };
