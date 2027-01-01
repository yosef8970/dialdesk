'use strict';
// "Is there a recall on strollers?" (owner's list, Jan 1). Read live and free
// from the U.S. Consumer Product Safety Commission (toys, strollers, heaters)
// and the FDA (food). Nothing personal is sent: only the item's name. Nothing
// found is said as "I did not find one", never as "it is safe".
const clean = (t) => String(t || '').replace(/&/g, ' and ').replace(/[^\w ,.'%/-]/g, ' ').replace(/\s+/g, ' ').trim();
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day = (y, m, d) => `${MONTHS[m - 1]} ${Number(d)}, ${y}`;
const short = (t, n) => { const x = clean(t); if (x.length <= n) return x; const c = x.slice(0, n); return c.slice(0, c.lastIndexOf(' ')); };

// The item in a recall question, or ''.
function read(text) {
  const t = String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9'& ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/ (?:please|right now|now|lately|recently|today|this week|this month|this year)$/, '');
  if (!/\brecall(?:s|ed)?\b/.test(t) || t.length > 100) return '';
  const m = t.match(/\brecalls? (?:on|of|for|about|with) (?:the |a |an |any |my )?(.{3,50})$/) || t.match(/^(?:is|are|was|were|did they) (?:there )?(?:the |a |an |any |my )?(.{3,50}?) (?:being |been |getting )?(?:recalled|recalls?)$/) || t.match(/^(?:any |latest |new |the )?(.{3,40}?) recalls?$/);
  const x = m ? m[1].replace(/^(?:there |any |a |the )+/, '').trim() : '';
  return latest(text) || /^(?:food|foods|toys?|products?|anything|there|any|new|latest|what are|a|the|is there a|are there any|i|you|me|can you|do you)$/.test(x) || /\b(?:email|message|call)\b/.test(x) ? '' : x;
}
// He asks to hear the newest ones, with no item.
const latest = (text) => /^(?:(?:are there|is there|what are|tell me|what's|whats|read|hear)(?: me)? )?(?:any |the |a )*(?:new|latest|newest|recent|current)?(?: product| food| toy)? ?recalls?(?: today| this week| this month| lately| right now)?$/.test(String(text || '').toLowerCase().replace(/[^a-z' ]/g, '').trim());

async function find(item, { fetchImpl = fetch, now = Date.now(), ms = 6000 } = {}) {
  const get = async (u) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { const r = await fetchImpl(u, { signal: c.signal, headers: { Accept: 'application/json' } }); return r.status === 404 ? { none: 1 } : r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); } };
  const from = new Date(now - 2 * 365 * 864e5).toISOString().slice(0, 10);
  const word = clean(item).toLowerCase().replace(/[^a-z0-9 ]/g, '');
  const one = word.replace(/ies$/, 'y').replace(/s$/, '');
  const since = word ? from : new Date(now - 30 * 864e5).toISOString().slice(0, 10);
  const ymd = (d) => d.replace(/-/g, '');
  const q = `${word ? `product_description:"${word}" AND ` : 'classification:"Class I" AND '}report_date:[${ymd(since)} TO ${ymd(new Date(now).toISOString().slice(0, 10))}]`;
  const [c, f] = await Promise.all([
    get(`https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${since}${word ? `&RecallTitle=${encodeURIComponent(one)}` : ''}`),
    get(`https://api.fda.gov/food/enforcement.json?limit=5&sort=report_date:desc&search=${encodeURIComponent(q)}`),
  ]);
  const out = [];
  for (const r of Array.isArray(c) ? c : []) { const [y, m, d] = String(r.RecallDate || '').slice(0, 10).split('-'); if (r.Title && y) out.push({ at: `${y}${m}${d}`, say: `${day(y, m, d)}: ${short(r.Title, 170)}` }); }
  for (const r of (f && f.results) || []) { const t = String(r.report_date || ''); if (/^\d{8}$/.test(t)) out.push({ at: t, say: `${day(t.slice(0, 4), t.slice(4, 6), t.slice(6))}: food, ${short(r.product_description, 100)}, from ${short(r.recalling_firm, 50)}. The reason: ${short(r.reason_for_recall, 100)}` }); }
  out.sort((a, b) => b.at.localeCompare(a.at));
  const more = Math.max(0, ((((f || {}).meta || {}).results || {}).total || 0) - ((f && f.results) || []).length);
  return { n: out.length + more, list: out, ok: Boolean(c && f), some: Boolean(c || f) };
}
const SRC = 'the government safety lists, for products and for food';
function say(item, r) {
  const what = clean(item);
  if (!r || !r.some) return 'I could not reach the recall lists right now. Please try again in a few minutes.';
  const half = r.ok ? '' : ' One of the two lists did not answer, so there may be more.';
  if (!r.list.length) return `I did not find a recall ${what ? `on ${what} in the last 2 years` : 'in the last month'} on ${SRC}.${half} That does not mean there is none. Check the brand and the number on the package too.`;
  const n = r.n || r.list.length; const top = r.list.slice(0, 3);
  return `${what ? `I found ${n === 1 ? 'one recall' : n > 3 ? `${n} recalls` : `${n} recalls`} for ${what} in the last 2 years.` : 'The newest recalls.'} ${top.map((x) => `${x.say.replace(/\.$/, '')}.`).join(' ')}${n > 3 ? ' For one brand, say the brand with the item.' : ''}${half} Check the brand and the number on the package.`;
}
module.exports = { read, latest, find, say };
