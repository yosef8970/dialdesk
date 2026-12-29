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
// The websites everyone starts with. Each one is a company's own website.
const START = [
  { id: 'smartlist', name: 'SmartList', mi: 'contacts', color: '#1f6b4f', url: 'https://smartlistlocal.com/', sub: 'Community phone book' },
  { id: 'maps', name: 'Maps', mi: 'map', color: '#2f6fc4', url: 'https://www.google.com/maps', sub: 'Google Maps' },
  { id: 'email', name: 'Email', mi: 'mail', color: '#b83a30', url: 'https://mail.google.com/', sub: 'Gmail' },
  { id: 'calendar', name: 'Calendar', mi: 'calendar_month', color: '#7a52b8', url: 'https://calendar.google.com/', sub: 'Google Calendar' },
  { id: 'parking', name: 'Parking', mi: 'local_parking', color: '#24729b', url: 'https://parkmobile.io/', sub: 'ParkMobile' },
];
// Only useful websites (owner, December 28): no videos, social media,
// games of chance, music, dating or open web search, by address or name.
const BLOCKED = /(^|\.)(youtube|youtu|youtube-nocookie|vimeo|dailymotion|tiktok|instagram|facebook|fb|messenger|threads|twitter|x|snapchat|reddit|tumblr|pinterest|discord|twitch|telegram|t|whatsapp|omegle|netflix|hulu|disneyplus|primevideo|max|hbomax|peacocktv|paramountplus|crunchyroll|roku|tubitv|spotify|soundcloud|pandora|deezer|tinder|bumble|match|hinge|okcupid|draftkings|fanduel|bet365|betmgm|stake|pokerstars|bovada|roblox|steampowered|steamcommunity|epicgames|chatroulette|imdb|espn)\.[a-z]{2,6}(\.[a-z]{2})?$|^(www\.|images\.)?(google|bing|yahoo|duckduckgo|yandex|baidu)\.[a-z.]{2,6}$/i;
const okSite = (url) => { try { const u = new URL(url); return !decency.badHost(u.hostname) && !decency.badText(decodeURIComponent(u.pathname + u.search).replace(/[\/_+=&?.-]+/g, ' ')) && !BLOCKED.test(u.hostname) || (/^(www\.)?google\.com$/i.test(u.hostname) && /^\/maps\b/.test(u.pathname)); } catch { return false; } };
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
    mine: (Array.isArray(d.mine) ? d.mine : []).filter((x) => x && x.id && cleanName(x.name) && cleanUrl(x.url) && okSite(cleanUrl(x.url))).slice(0, MAX),
  };
}
async function list(store) {
  const d = await load(store);
  const mine = d.mine.map((x) => ({ id: x.id, name: cleanName(x.name), url: cleanUrl(x.url), sub: new URL(cleanUrl(x.url)).hostname.replace(/^www\./, ''), color: COLORS[[...x.id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length] }));
  return { apps: START.filter((x) => !d.hide.includes(x.id)).concat(mine), hidden: d.hide.length };
}
async function add(store, { name, url }) {
  const n = cleanName(name);
  if (!n) return 'Please type a name for the app.';
  const u = cleanUrl(url);
  if (!u) return 'That web address does not look right. Type it like mybank.com.';
  const host = new URL(u).hostname.replace(/^www\./, '');
  if (!okSite(u) || decency.badName(n) || decency.badName(host)) return 'That website cannot be added here.';
  const d = await load(store);
  if (d.mine.length >= MAX) return `You already have ${MAX} apps of your own, the most allowed.`;
  if (d.mine.some((x) => cleanUrl(x.url) === u)) return 'That app is already in your list.';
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
async function restore(store) {
  const d = await load(store);
  await store.set(KEY, { ...d, hide: [] });
  return 'The starting apps were added back.';
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
async function render({ store, f, base }) {
  const { icon } = require('./theme');
  const { apps, hidden } = await list(store);
  const pic = (x) => `<span class="appi" style="background:${x.color}">${x.mi ? icon(x.mi) : `<b aria-hidden="true">${esc([...x.name][0].toUpperCase())}</b>`}</span><b>${esc(x.name)}</b><span class="muted">${esc(x.sub)}</span>`;
  const tile = (x) => `<li data-name="${esc((x.name + ' ' + x.sub).toLowerCase())}"><a class="appt" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${pic(x)}</a></li>`;
  const have = new Set(apps.map((x) => x.url).filter(Boolean));
  const more = CATALOG.map(([cat, rows]) => [cat, rows.filter(([, u]) => !have.has(cleanUrl(u)))]).filter(([, rows]) => rows.length).map(([cat, rows]) => `<h3>${esc(cat)}</h3>${rows.map(([n, u]) => f('appadd', `<input type="hidden" name="name" value="${esc(n)}"><input type="hidden" name="url" value="${esc(u)}"><button class="ghost small" aria-label="Add ${esc(n)}">+ ${esc(n)}</button>`, 'inline')).join('')}`).join('');
  return `<section class="card"><h2>Websites</h2><p>These open on the company's own website, in a new tab. Everything else on your phone stays right here.</p>
<label class="f">Search <input type="search" data-find="apps" autocomplete="off"></label>
<ul class="appg" id="apps">${apps.map(tile).join('')}<li><a class="appt" href="#addapp"><span class="appi" style="background:#5b6b7a">${icon('apps')}</span><b>Add more</b><span class="muted">Add your own</span></a></li></ul>
<p class="muted" id="apps-none" role="status" hidden>No app with that name. You can add it below.</p></section>
<section class="card" id="addapp"><h2>Add a website</h2>${f('appadd', '<label class="f">Name <input name="name" maxlength="30" required placeholder="My bank"></label><label class="f">Web address <input name="url" maxlength="300" required inputmode="url" autocapitalize="off" spellcheck="false" placeholder="mybank.com"></label><button>Add</button>')}
<p class="muted">An app made only for smartphones has no website, so it will not open here.</p></section>
${more ? `<details class="card"><summary><b>Add well-known ones</b></summary>${more}</details>` : ''}
<details class="card"><summary><b>Remove</b></summary>${apps.map((x) => `<div class="item">${f('appdel', `<input type="hidden" name="id" value="${esc(x.id)}">${esc(x.name)} <button class="ghost small" aria-label="Remove ${esc(x.name)}">Remove</button>`)}</div>`).join('')}${hidden ? f('appback', '<button class="ghost">Add back the starting apps</button>') : ''}</details>
<section class="card"><h2>Depositing a check</h2><p>${esc(CHECKS)}</p></section>
<section class="card"><h2>Only yours</h2><p>This list is saved in your own Dialjet, behind your PIN. Other people's Dialjets have their own lists. Dialjet saves only the name and web address, never a password.</p><p class="muted">You sign in on each app's own website, and your browser remembers that. If several people share this computer, each should use their own computer user or browser profile, and sign out when done.</p></section>`;
}
module.exports = { BLOCKED, okSite, KEY, MAX, START, cleanUrl, list, add, remove, restore, render };
