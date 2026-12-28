'use strict';
// Finding minyanim on the web, for the phone's minyan finder.
//
//  searchArea(place): Google results (SerpApi) for minyanim, shuls and
//    minyan groups in a town. Places with their phone numbers, plus web
//    pages worth reading. With the AI key, the AI lists what the results
//    say (WhatsApp groups, informal minyanim...). A phone number is kept
//    only if it is written in the results.
//  scanPages(urls): reads shul websites (and directory pages from the
//    search) and pulls out minyan times and phone numbers that are written
//    there, next to the word Shacharis, Mincha or Maariv. Nothing is
//    guessed: every time comes with the website it was read from.

const PHONE = /\(?\b([2-9]\d{2})\)?[\s.-]*([2-9]\d{2})[\s.-]*(\d{4})\b/g;
const MODEL = 'claude-haiku-5-5';
const PRAYER_WORD = "(shacharis|shachris|shacharit|shaharit|shachrit|mincha|minchah|minha|maariv|ma'ariv|maariv|arvit|arvis|mariv)";
const AFTER = new RegExp(`\\b(1[0-2]|0?[1-9])(?::([0-5]\\d))?\\s*([ap])\\.?\\s*m\\b(?!\\.)\\s*[-–:]?\\s*${PRAYER_WORD}`, 'gi');
const REL = new RegExp(`${PRAYER_WORD}[^\\n.;|]{0,30}?\\b(\\d{1,3})\\s*(?:min(?:ute)?s?\\.?)\\s*(before|after|prior to)\\s*(shkia|shkiah|sunset|sunrise|netz|neitz)`, 'gi');
const SKIP_HOST = /(^|\.)(facebook|instagram|twitter|x|youtube|tiktok|linkedin|yelp|tripadvisor|mapquest|google|bing|wikipedia|amazon|pinterest)\.(com|org)$/i;
const prayerOf = (w) => (/^sh/i.test(w) ? 's' : /^min/i.test(w) ? 'm' : 'a');

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }
function okUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return false;
    if (/^(localhost|[\d.]+|\[.*\])$/i.test(x.hostname) || !/\.[a-z]{2,}$/i.test(x.hostname)) return false;
    return !SKIP_HOST.test(x.hostname.replace(/^www\./, ''));
  } catch { return false; }
}
const digitsIn = (t) => { const out = []; for (const m of String(t).matchAll(PHONE)) out.push(m[1] + m[2] + m[3]); return out; };
const cleanName = (n) => String(n || '').replace(/&amp;/g, '&').replace(/[^\p{L}\p{N} .&'()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

// Which days a time is for, from the words written just before it.
function daysNear(before) {
  const t = String(before).slice(-120).toLowerCase();
  const hits = [
    [/shabbos|shabbat|saturday|sat\b|motzei/g, 'shab'], [/friday|erev shabbos|fri\b/g, 'fri'], [/sunday|sun\b/g, 'sun'],
    [/mon(day)?\s*(-|–|to|through|thru)\s*(thu|fri)|weekday|mon\b|monday|thursday|thu\b/g, 'wk'], [/daily|every day/g, 'all'],
  ];
  let best = { at: -1, d: '' };
  for (const [re, d] of hits) for (const m of t.matchAll(re)) if (m.index > best.at) best = { at: m.index, d };
  return best.d;
}

// Minyan times written in a page's text. [{ p, t:'HH:MM' | rel, days, src }]
function timesIn(text, src) {
  const out = [];
  const add = (p, h, mi, ap, at) => {
    let H = Number(h) % 12; if (/p/i.test(ap)) H += 12;
    out.push({ p, t: `${String(H).padStart(2, '0')}:${mi || '00'}`, days: daysNear(text.slice(Math.max(0, at - 120), at)), src });
  };
  // Every time written after the word, up to the next prayer or line end:
  // "Shacharis: 6:15, 7:00 and 8:00 AM".
  const words = [...text.matchAll(new RegExp(PRAYER_WORD, 'gi'))];
  words.forEach((w, i) => {
    const end = Math.min(i + 1 < words.length ? words[i + 1].index : text.length, w.index + 140);
    let seg = text.slice(w.index + w[0].length, end);
    const nl = seg.search(/\n/); if (nl > 25) seg = seg.slice(0, nl);
    if (/\b(before|after|prior)\b/i.test(seg.slice(0, 40)) && !/\d{1,2}:\d\d/.test(seg.slice(0, 15))) return;
    const ts = [...seg.matchAll(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))\s*(?:([ap])\.?\s*m\b\.?)?/gi)];
    const ap = (seg.match(/\b([ap])\.?\s*m\b/i) || [])[1];
    for (const m of ts.slice(0, 6)) if (m[3] || ap) add(prayerOf(w[1]), m[1], m[2], m[3] || ap, w.index);
    // "Mincha 4 pm" with no minutes.
    for (const m of seg.matchAll(/\b(1[0-2]|0?[1-9])\s*([ap])\.?\s*m\b/gi)) add(prayerOf(w[1]), m[1], '00', m[2], w.index);
  });
  for (const m of text.matchAll(AFTER)) add(prayerOf(m[4]), m[1], m[2], m[3], m.index);
  for (const m of text.matchAll(REL)) {
    const n = Number(m[2]); if (n > 180) continue;
    const z = /sunrise|netz|neitz/i.test(m[4]) ? 'neitz' : 'shkia';
    out.push({ p: prayerOf(m[1]), rel: { z, min: /after/i.test(m[3]) ? n : -n }, days: daysNear(text.slice(Math.max(0, m.index - 120), m.index)), src });
  }
  // Morning times for Mincha or evening times for Shacharis are misreads.
  const fine = out.filter((x) => x.rel || (x.p === 's' ? x.t < '13:00' : x.p === 'm' ? x.t >= '11:30' && x.t < '21:00' : x.t >= '15:00' || x.t < '02:00'));
  const seen = new Set();
  return fine.filter((x) => { const k = `${x.p}${x.t || JSON.stringify(x.rel)}${x.days}`; return !seen.has(k) && seen.add(k); }).slice(0, 12);
}

function pageText(html) {
  return String(html).slice(0, 600000)
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|td|th)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8211;|&ndash;/g, '-').replace(/&#\d+;/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n');
}
// A link on the home page to the times page ("Davening times", "Schedule").
function timesLink(html, base) {
  for (const m of String(html).matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi)) {
    const label = m[2].replace(/<[^>]+>/g, ' ');
    if (/(davening|minyan|minyanim|prayer|service|schedule|zmanim|times)/i.test(label + ' ' + m[1])) {
      try { const u = new URL(m[1], base).toString(); if (okUrl(u) && hostOf(u) === hostOf(base)) return u; } catch { /* next */ }
    }
  }
  return '';
}

async function getPage(url, fetchImpl, ms) {
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (compatible; minyan-finder)', accept: 'text/html' } });
    if (!r.ok || !/html|text/i.test(String((r.headers && r.headers.get && r.headers.get('content-type')) || 'text/html'))) return '';
    return (await r.text()).slice(0, 600000);
  } catch { return ''; } finally { clearTimeout(tm); }
}

// The nusach, only when the page says it in words ("Nusach Sefard").
function nusachIn(text) {
  const m = String(text).match(/\bnus+[ae]?ch\s*(?:hari\b|ha-?ari\b|ari\b|sfard\b|sefard\b|sephard\b|ashkenaz\b|edot\s*ha-?mizrach\b|eidot\s*ha-?mizrach\b|sephardi\b)/i);
  if (!m) return '';
  const w = m[0].toLowerCase();
  return /ari/.test(w) && !/sf|se|ash|mizr/.test(w.replace(/^nus+[ae]?ch/, '')) ? 'Nusach Ari' : /ash/.test(w) ? 'Nusach Ashkenaz' : /mizr/.test(w) ? 'Edot HaMizrach' : 'Nusach Sefard';
}

// Reads each page (and its times page, if it links to one), all at once.
// { [url]: { times, phones } }
async function scanPages(urls, { fetchImpl = fetch, ms = 6000 } = {}) {
  const list = [...new Set(urls.filter(okUrl))].slice(0, 10);
  const t0 = Date.now();
  const out = {};
  await Promise.all(list.map(async (u) => {
    const html = await getPage(u, fetchImpl, Math.min(4000, ms));
    if (!html) return;
    let text = pageText(html);
    let times = timesIn(text, hostOf(u));
    const left = ms - (Date.now() - t0);
    if (times.length < 2 && left > 1500) {
      const more = timesLink(html, u);
      if (more && more !== u) {
        const h2 = await getPage(more, fetchImpl, left - 300);
        if (h2) { const t2 = pageText(h2); text += '\n' + t2; times = times.concat(timesIn(t2, hostOf(u))).slice(0, 12); }
      }
    }
    out[u] = { times, phones: [...new Set(digitsIn(text))].slice(0, 3), nusach: nusachIn(text) };
  }));
  return out;
}

async function serp(q, serpKey, fetchImpl) {
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 4000);
  try {
    const u = new URL('https://serpapi.com/search.json');
    u.searchParams.set('engine', 'google'); u.searchParams.set('q', q); u.searchParams.set('hl', 'en'); u.searchParams.set('num', '20'); u.searchParams.set('api_key', serpKey);
    const r = await fetchImpl(u.toString(), { signal: ctrl.signal });
    const j = r.ok ? await r.json() : {};
    if (!r.ok) { const e = new Error('search'); e.status = r.status; e.why = String(j.error || ''); throw e; }
    return j;
  } finally { clearTimeout(tm); }
}

// Minyanim, shuls and minyan groups in a place, from Google.
// { places: [{ name, phone, address, website, kind, note, src }], pages: [url], times: [...] }
async function searchArea(place, { serpKey = '', apiKey = '', fetchImpl = fetch, timeoutMs = 7500 } = {}) {
  const where = String(place || '').slice(0, 80);
  if (!serpKey || !where) return { places: [], pages: [] };
  const t0 = Date.now();
  const res = await Promise.allSettled([serp(`minyan ${where}`, serpKey, fetchImpl), serp(`synagogue ${where}`, serpKey, fetchImpl)]);
  const bad = res.find((r) => r.status === 'rejected' && r.reason && r.reason.status);
  const pagesJ = res.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!pagesJ.length && bad) throw bad.reason;
  const places = []; const rows = []; const pages = []; const snippetTimes = [];
  for (const j of pagesJ) {
    const local = (j.local_results && (j.local_results.places || j.local_results)) || [];
    for (const l of Array.isArray(local) ? local : []) {
      const ph = digitsIn(l.phone || '')[0] || '';
      const g = l.gps_coordinates || {};
      places.push({ name: cleanName(l.title), phone: ph, phoneSrc: ph ? String(l.place_id ? 'Google Maps listing ' + l.place_id : l.links && l.links.directions || l.website || 'Google Maps listing').slice(0, 200) : '', lat: Number(g.latitude), lng: Number(g.longitude), address: String(l.address || '').slice(0, 120), website: okUrl(l.website || '') ? String(l.website).slice(0, 200) : '', kind: String(l.type || ''), src: 'Google' });
      rows.push(`${l.title || ''}, ${l.type || ''}, ${l.address || ''}, phone ${l.phone || 'none'}`);
    }
    for (const o of j.organic_results || []) {
      const text = `${o.title || ''}. ${o.snippet || ''}`.slice(0, 500);
      rows.push(`${text} (${o.link || ''})`);
      if (okUrl(o.link || '') && /minyan|shul|synagog|chabad|daven|congregation|beth|beis|bais|young israel|godaven/i.test(text + o.link)) pages.push(String(o.link).slice(0, 300));
      for (const t of timesIn(text, hostOf(o.link || ''))) snippetTimes.push({ ...t, title: cleanName(o.title) });
    }
  }
  // Each number in the results, with the page (or listing) it is written on:
  // a number is kept only with the page it came from (owner, Part F4).
  const srcOf = new Map();
  for (const r of rows) {
    const link = (r.match(/\((https?:[^)\s]*)\)$/) || [])[1] || 'Google Maps listing';
    for (const d of digitsIn(r)) if (!srcOf.has(d)) srcOf.set(d, link.slice(0, 200));
  }
  const inResults = { has: (d) => srcOf.has(d) };
  if (apiKey && rows.length && Date.now() - t0 < timeoutMs - 2000) {
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), Math.max(1500, timeoutMs - (Date.now() - t0)));
    try {
      const body = { model: MODEL, max_tokens: 900, thinking: { type: 'disabled' }, output_config: { effort: 'low' },
        system: 'From web search results, list every Orthodox shul, minyan, Chabad house, kollel, beis medrash, airport or hospital minyan, and minyan group (WhatsApp, text or email groups) in or near the place given. Use only names and phone numbers written in the results; never guess. kind: shul, chabad, group or minyan. note: how to join a group or where exactly it meets, only if written. Reply with only JSON: [{"name":"...","phone":"10 digits or empty","kind":"shul","note":"","website":"https address or empty"}].',
        messages: [{ role: 'user', content: `<place>${where}</place>\n<results>\n${rows.slice(0, 50).join('\n').slice(0, 14000)}\n</results>` }] };
      const post = (b) => fetchImpl('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(b) });
      let r = await post(body);
      if (r.status === 400) { const { thinking, output_config, ...plain } = body; r = await post(plain); }
      if (r.ok) {
        const j = await r.json();
        const t = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
        const arr = JSON.parse((t.match(/\[[\s\S]*\]/) || ['[]'])[0]);
        for (const x of Array.isArray(arr) ? arr : []) {
          const name = cleanName(x && x.name);
          if (!name) continue;
          const ph = String((x && x.phone) || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
          const okPh = /^[2-9]\d{9}$/.test(ph) && inResults.has(ph);
          places.push({ name, phone: okPh ? ph : '', phoneSrc: okPh ? srcOf.get(ph) : '', address: '', website: okUrl(String((x && x.website) || '')) ? String(x.website).slice(0, 200) : '', kind: String((x && x.kind) || ''), note: String((x && x.note) || '').replace(/[<>]/g, '').slice(0, 120), src: 'the web' });
        }
      }
    } catch { /* keep the plain list */ } finally { clearTimeout(tm); }
  }
  return { places: places.filter((p) => p.name).slice(0, 40), pages: [...new Set(pages)].slice(0, 6), times: snippetTimes.slice(0, 20) };
}

// A shul's own website, when its Google listing has none (owner, Dec 28:
// "Lutsk has a very clear website and it never found it"). One web search
// for the name and town; a result counts only if the shul's name words are
// in its title or address, and never a directory or social site.
async function findShulSite(name, town, { serpKey = '', fetchImpl = fetch } = {}) {
  const n = String(name || '').slice(0, 60), w = String(town || '').slice(0, 40);
  if (!serpKey || !n) return '';
  const j = await serp(`${n} ${w} shul minyan times`, serpKey, fetchImpl).catch(() => null);
  if (!j) return '';
  const STOPW = /^(congregation|cong|the|of|bais|beis|beth|medrash|midrash|hamedrash|shul|synagogue|khal|kehilas|ahavas|and|in)$/;
  const key = n.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((x) => x.length > 2 && !STOPW.test(x));
  if (!key.length) return '';
  const soft = (x) => x.replace(/tz/g, 'ts').replace(/z/g, 's').replace(/ch/g, 'kh');
  for (const o of j.organic_results || []) {
    const link = String(o.link || '');
    if (!okUrl(link) || /godaven|facebook|instagram|yelp|mapquest|yellowpages|wikipedia|youtube|linkedin|twitter|x\.com|tripadvisor|chabad\.org\/jewish-centers/i.test(link)) continue;
    const hay = soft(`${o.title || ''} ${link}`.toLowerCase().replace(/[^a-z]/g, ''));
    if (key.every((k) => hay.includes(soft(k)))) return link.slice(0, 300);
  }
  return '';
}
module.exports = { nusachIn, findShulSite, searchArea, scanPages, timesIn, pageText, timesLink, daysNear, okUrl, hostOf };
