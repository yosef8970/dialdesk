'use strict';
// Drawing pieces shared by the My phone apps: colors, the bottom bar, round
// name pictures, rings and small charts. Styles: guide/phone.css.
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const { icon } = require('./theme');

// Each app's own color, mixed for light and dark screens, so words on it
// stay easy to read.
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, k) => '#' + hex(a).map((x, i) => Math.round(x + (hex(b)[i] - x) * k).toString(16).padStart(2, '0')).join('');
const tint = (c) => `--ac:${c};--al:${mix(c, '#ffffff', 0.62)};--at:${mix(c, '#ffffff', 0.86)};--ad:${mix(c, '#15151a', 0.68)};--a1:${mix(c, '#ffffff', 0.94)};--a2:${mix(c, '#121216', 0.86)}`;

const PAL = ['#a13d2d', '#1f6b4f', '#7a52b8', '#24729b', '#8a5a12', '#8c3b6b', '#3c6e2f', '#34476b', '#a34a16', '#1f6b6b'];
const hue = (s) => PAL[[...String(s || '')].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 9973, 7) % PAL.length];
const initials = (n) => (String(n || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] || '').join('') || '#').toUpperCase();
const ava = (n, cls = '') => `<span class="pav ${cls}" style="background:${hue(n)}" aria-hidden="true">${esc(initials(n))}</span>`;
const dot = (c, i) => `<span class="pic" style="background:${c}" aria-hidden="true">${icon(i)}</span>`;

// items: [[link, name, icon, badge]]; cur: the link that is open now.
const tabs = (to, items, cur) => `<nav class="phtab" aria-label="Parts of this app">${items.map(([q, n, i, b]) => to(q, `${icon(i)}<span>${esc(n)}</span>${b ? `<em class="pbdg">${b}</em>` : ''}`, q === cur ? 'on" aria-current="page' : '')).join('')}</nav>`;
const chips = (to, items, cur) => `<nav class="phtabs" aria-label="Choose">${items.map(([q, n]) => to(q, esc(n), q === cur ? 'on" aria-current="page' : '')).join('')}</nav>`;
const fab = (to, q, name, i = 'add') => `<div class="pfab">${to(q, `${icon(i)}<span>${esc(name)}</span>`)}</div>`;
const empty = (i, t, more = '') => `<div class="pemp">${icon(i)}<p>${t}</p>${more}</div>`;
const bar = (pct, label = '') => `<i class="pbar2"${label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"'}><b style="width:${Math.max(0, Math.min(100, Math.round(pct)))}%"></b></i>`;
const ring = (pct, inner = '', size = 120) => { const k = Math.max(0, Math.min(100, pct)); return `<span class="pring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/><circle cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${k} 100"${k ? '' : ' style="stroke-opacity:0"'}/></svg><span>${inner}</span></span>`; };
// A small line picture of numbers. Never the only place a number is shown.
function spark(nums, w = 300, h = 80) {
  const l = nums.filter(Number.isFinite); if (l.length < 2) return '';
  const lo = Math.min(...l), hi = Math.max(...l), k = hi - lo || 1;
  const pt = l.map((v, i) => `${((i / (l.length - 1)) * w).toFixed(1)},${(h - 6 - ((v - lo) / k) * (h - 12)).toFixed(1)}`);
  return `<svg class="pspk" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="fl" d="M0,${h}L${pt.join('L')}L${w},${h}Z"/><path class="ln" d="M${pt.join('L')}"/></svg>`;
}
// Side by side columns: [[name, number, words]]
function cols(list) {
  const hi = Math.max(1, ...list.map((x) => x[1]));
  return `<ol class="pcols">${list.map(([n, v, t]) => `<li><b>${esc(t)}</b><i style="height:${Math.max(3, Math.round((v / hi) * 90))}px" aria-hidden="true"></i><span>${esc(n)}</span></li>`).join('')}</ol>`;
}
// A file made from the owner's own things, saved to their computer.
const file = (name, type, text, words, cls = 'btn out') => `<a class="${cls}" download="${esc(name)}" href="data:${type};base64,${Buffer.from(text, 'utf8').toString('base64')}">${icon('download')} ${words}</a>`;
// One value of a comma file. A leading = + - @ would run in a spreadsheet.
const csv = (rows) => '\ufeff' + rows.map((r) => r.map((c) => { let t = String(c ?? ''); if (/^[=+\-@\t]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; }).join(',')).join('\r\n');
function qrSvg(text, label) {
  const g = require('../vendor/qrcode'); g.stringToBytes = (s) => [...Buffer.from(s, 'utf8')];
  const q = g(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return `<svg class="phqr" viewBox="0 0 ${n + 8} ${n + 8}" role="img" aria-label="${esc(label)}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
const opt = (list, sel) => list.map(([k, n]) => `<option value="${esc(k)}"${String(k) === String(sel ?? '') ? ' selected' : ''}>${esc(n)}</option>`).join('');
const printBtn = (t = 'Print') => `<button type="button" class="ghost small" data-print>${icon('print')} ${t}</button>`;
module.exports = { esc, icon, tint, hue, initials, ava, dot, tabs, chips, fab, empty, bar, ring, spark, cols, file, csv, qrSvg, opt, printBtn };
