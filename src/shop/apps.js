'use strict';
// The App Center on the private website: the owner's web apps in one place,
// for people with a computer and no smartphone. Each Dialjet has its own
// store (the owner's own Twilio account), so one person's apps are never
// seen by, or mixed with, anyone else's. Only a name and a web address are
// kept: never a password. Each app opens on its own official website.
const { randomBytes } = require('crypto');
const decency = require('../decency');

const { CATALOG, CHECKS } = require('./appcatalog');

const KEY = 'apps';
const MAX = 30; // a store item holds 16 KB
const MAX_URL = 300;
// The apps everyone starts with. `to` is a page of this website.
const START = [
  { id: 'smartlist', name: 'SmartList', mi: 'contacts', color: '#1f6b4f', url: 'https://smartlistlocal.com/', sub: 'Community phone book' },
  { id: 'maps', name: 'Maps', mi: 'map', color: '#2f6fc4', url: 'https://www.google.com/maps', sub: 'Google Maps' },
  { id: 'banking', name: 'Banking', mi: 'account_balance', color: '#34476b', to: 'accounts', sub: 'Your banks in Dialjet' },
  { id: 'email', name: 'Email', mi: 'mail', color: '#b83a30', url: 'https://mail.google.com/', sub: 'Gmail' },
  { id: 'calendar', name: 'Calendar', mi: 'calendar_month', color: '#7a52b8', url: 'https://calendar.google.com/', sub: 'Google Calendar' },
  { id: 'parking', name: 'Parking', mi: 'local_parking', color: '#24729b', url: 'https://parkmobile.io/', sub: 'ParkMobile' },
  { id: 'utilities', name: 'Utilities', mi: 'settings', color: '#5b6b7a', to: 'sites', sub: 'Your bills in Dialjet' },
];
const COLORS = ['#1f6b4f', '#2f6fc4', '#34476b', '#b83a30', '#7a52b8', '#24729b', '#5b6b7a'];

// A safe https address, or ''. A user name or password in it is refused.
function cleanUrl(v) {
  let t = String(v || '').trim();
  if (!t) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = 'https://' + t;
  let u;
  try { u = new URL(t); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password) return '';
  if (!/^([a-z0-9-]+\.)+([a-z]{2,}|xn--[a-z0-9-]+)$/i.test(u.hostname)) return '';
  return u.href.length <= MAX_URL ? u.href : '';
}
const cleanName = (v) => String(v || '').replace(/[<>"\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);

async function load(store) {
  const d = (await store.get(KEY)) || {};
  return {
    hide: (Array.isArray(d.hide) ? d.hide : []).filter((id) => START.some((x) => x.id === id)),
    phone: cleanUrl(d.phone),
    mine: (Array.isArray(d.mine) ? d.mine : []).filter((x) => x && x.id && cleanName(x.name) && cleanUrl(x.url)).slice(0, MAX),
  };
}
async function list(store) {
  const d = await load(store);
  const mine = d.mine.map((x) => ({ id: x.id, name: cleanName(x.name), url: cleanUrl(x.url), sub: new URL(cleanUrl(x.url)).hostname.replace(/^www\./, ''), color: COLORS[[...x.id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length] }));
  return { phone: d.phone, apps: START.filter((x) => !d.hide.includes(x.id)).concat(mine), hidden: d.hide.length };
}
async function add(store, { name, url }) {
  const n = cleanName(name);
  if (!n) return 'Please type a name for the app.';
  const u = cleanUrl(url);
  if (!u) return 'That web address does not look right. Type it like mybank.com.';
  const host = new URL(u).hostname.replace(/^www\./, '');
  if (decency.badName(n) || decency.badName(host)) return 'That app is not allowed.';
  const d = await load(store);
  if (d.mine.length >= MAX) return `You already have ${MAX} apps of your own, the most allowed.`;
  if (d.mine.some((x) => cleanUrl(x.url) === u)) return 'That app is already in your App Center.';
  d.mine.push({ id: 'a' + randomBytes(5).toString('hex'), name: n, url: u });
  await store.set(KEY, d);
  return `Added ${n}.`;
}
async function remove(store, id) {
  const d = await load(store);
  if (START.some((x) => x.id === id)) { if (!d.hide.includes(id)) d.hide.push(id); } else if (d.mine.some((x) => x.id === id)) d.mine = d.mine.filter((x) => x.id !== id);
  else return 'That app was already removed.';
  await store.set(KEY, d);
  return 'Removed.';
}
// The web address of the owner's own cloud phone (a real Android phone they
// rent from a cloud phone company), for apps that have no website. Dialjet
// only opens it: the sign-in stays between the owner and that company.
async function setPhone(store, url) {
  const d = await load(store);
  if (!String(url || '').trim()) { await store.set(KEY, { ...d, phone: '' }); return 'Your cloud phone was removed from this page.'; }
  const u = cleanUrl(url);
  if (!u) return 'That web address does not look right. Copy it from your cloud phone company\'s website.';
  if (decency.badName(new URL(u).hostname)) return 'That website is not allowed.';
  await store.set(KEY, { ...d, phone: u });
  return 'Saved your cloud phone.';
}
async function restore(store) {
  const d = await load(store);
  await store.set(KEY, { ...d, hide: [] });
  return 'The starting apps were added back.';
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
async function render({ store, f, base }) {
  const { icon } = require('./theme');
  const { apps, hidden, phone } = await list(store);
  const pic = (x) => `<span class="appi" style="background:${x.color}">${x.mi ? icon(x.mi) : `<b aria-hidden="true">${esc([...x.name][0].toUpperCase())}</b>`}</span><b>${esc(x.name)}</b><span class="muted">${esc(x.sub)}</span>`;
  const tile = (x) => `<li data-name="${esc((x.name + ' ' + x.sub).toLowerCase())}">${x.to ? `<a class="appt" href="${base}/shop?p=${x.to}">` : `<a class="appt" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">`}${pic(x)}</a></li>`;
  const have = new Set(apps.map((x) => x.url).filter(Boolean));
  const more = CATALOG.map(([cat, rows]) => [cat, rows.filter(([, u]) => !have.has(cleanUrl(u)))]).filter(([, rows]) => rows.length).map(([cat, rows]) => `<h3>${esc(cat)}</h3>${rows.map(([n, u]) => f('appadd', `<input type="hidden" name="name" value="${esc(n)}"><input type="hidden" name="url" value="${esc(u)}"><button class="ghost small" aria-label="Add ${esc(n)}">+ ${esc(n)}</button>`, 'inline')).join('')}`).join('');
  return `<section class="card"><h2>Your apps</h2><p>Open your apps from your computer. No smartphone needed.</p>
<label class="f">Search your apps <input type="search" data-find="apps" autocomplete="off"></label>
<ul class="appg" id="apps">${phone ? `<li data-name="my cloud phone"><a class="appt" href="${esc(phone)}" target="_blank" rel="noopener noreferrer"><span class="appi" style="background:#b3121c">${icon('smartphone')}</span><b>My cloud phone</b><span class="muted">All your phone apps</span></a></li>` : ''}${apps.map(tile).join('')}<li><a class="appt" href="#addapp"><span class="appi" style="background:#5b6b7a">${icon('apps')}</span><b>More apps</b><span class="muted">Add your own</span></a></li></ul>
<p class="muted" id="apps-none" role="status" hidden>No app with that name. You can add it below.</p></section>
<section class="card" id="addapp"><h2>Add an app</h2>${f('appadd', '<label class="f">Name <input name="name" maxlength="30" required placeholder="My bank"></label><label class="f">Web address <input name="url" maxlength="300" required inputmode="url" autocapitalize="off" spellcheck="false" placeholder="mybank.com"></label><button>Add app</button>')}
<p class="muted">Works with any app that also has a website. For an app made only for smartphones, see My cloud phone below.</p></section>
${more ? `<details class="card"><summary><b>Add well-known apps</b></summary>${more}</details>` : ''}
<section class="card"><h2>My cloud phone</h2><p>For apps made only for smartphones. A cloud phone is a real Android phone on the internet that you see and use in your browser. You rent it from a cloud phone company in your own name, so your apps, sign-ins and data stay in your own account.</p>${f('appphone', `<label class="f">Your cloud phone's web address <input name="url" maxlength="300" inputmode="url" autocapitalize="off" spellcheck="false" value="${esc(phone)}"></label><button>Save</button>`)}<p class="muted">The company charges you directly. Many bank apps refuse to run on a cloud phone, or do not allow it, so do not count on one for depositing checks. To take it off this page, empty the box and click Save.</p></section>
<details class="card"><summary><b>Remove apps</b></summary>${apps.map((x) => `<div class="item">${f('appdel', `<input type="hidden" name="id" value="${esc(x.id)}">${esc(x.name)} <button class="ghost small" aria-label="Remove ${esc(x.name)}">Remove</button>`)}</div>`).join('')}${hidden ? f('appback', '<button class="ghost">Add back the starting apps</button>') : ''}</details>
<section class="card"><h2>Depositing a check</h2><p>${esc(CHECKS)}</p></section>
<section class="card"><h2>Only yours</h2><p>This list is saved in your own Dialjet, behind your PIN. Other people's Dialjets have their own lists. Dialjet saves only the name and web address, never a password.</p><p class="muted">You sign in on each app's own website, and your browser remembers that. If several people share this computer, each should use their own computer user or browser profile, and sign out when done.</p></section>`;
}
module.exports = { KEY, MAX, START, cleanUrl, list, add, remove, setPhone, restore, render };
