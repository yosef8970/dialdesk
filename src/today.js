'use strict';
// Today (main menu 5): weather, news headlines and markets, in one short
// menu. Everything here is free and needs no key: news from the papers'
// own RSS feeds, stock prices from Yahoo Finance's public chart data and
// dollar rates from the European Central Bank (frankfurter). Results are
// kept a few minutes in Sync, so most calls read them instantly.

const decency = require('./decency');

// News sources the owner can choose on the website (Settings).
const FEEDS = {
  gnews: { name: 'Google News, top U S stories', url: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en' },
  ywn: { name: 'Yeshiva World News', url: 'https://www.theyeshivaworld.com/feed' },
  hamodia: { name: 'Hamodia', url: 'https://hamodia.com/feed/' },
  npr: { name: 'N P R News', url: 'https://feeds.npr.org/1001/rss.xml' },
  bbc: { name: 'B B C World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  toi: { name: 'The Times of Israel', url: 'https://www.timesofisrael.com/feed/' },
  biz: { name: 'C N B C business', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114' },
};
const DEFAULT_FEEDS = ['gnews', 'ywn'];

const INDEXES = [
  { sym: '^GSPC', say: 'The S and P 500' },
  { sym: '^DJI', say: 'The Dow' },
  { sym: '^IXIC', say: 'The Nasdaq' },
];
const CURRENCIES = { ILS: 'Israeli shekels', EUR: 'euros', GBP: 'British pounds', CAD: 'Canadian dollars' };

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '-', mdash: ', ', hellip: '...' };
function untag(s) {
  return untag1(untag1(s));
}
function untag1(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+\d*);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 31 && n < 0x10000 ? String.fromCharCode(n) : ' '; }
      return ENT[e.toLowerCase()] ?? ' ';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The items of an RSS or Atom feed: title, a short summary and the time.
function parseFeed(xml, source = '') {
  const out = [];
  const items = String(xml || '').match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  for (const it of items.slice(0, 15)) {
    const pick = (tag) => { const m = it.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')); return m ? untag(m[1]) : ''; };
    let title = pick('title');
    // Google News adds " - Paper name" at the end.
    if (/news\.google/.test(source)) title = title.replace(/\s+-\s+[^-]{2,60}$/, '');
    let sum = (pick('description') || pick('summary')).replace(/\s*(The post .* appeared first on .*|Continue reading.*|Read more.*)$/i, '');
    if (/news\.google/.test(source)) {
      // Google News gives only a list of other papers' headlines: say who reported it instead.
      const raw = (it.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i) || [])[1] || '';
      const html = String(raw).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      const papers = [...new Set((html.match(/<font\b[^>]*>([\s\S]*?)<\/font>/gi) || []).map((f) => untag(f)).filter((x) => x && x.length < 60))].slice(0, 4);
      sum = papers.length ? `Reported by ${papers.length > 1 ? `${papers.slice(0, -1).join(', ')} and ${papers[papers.length - 1]}` : papers[0]}.` : '';
    }
    const when = Date.parse(pick('pubDate') || pick('updated') || pick('published')) || 0;
    if (title.length < 8) continue;
    out.push({ t: title.slice(0, 220), d: sum && sum !== title ? sum.slice(0, 600) : '', w: when });
  }
  return out;
}

// Ads that some feeds mix in with the news.
const AD = /\b(sale|% off|percent off|sponsored|advertisement|promo(tion)? code|discount|coupon|limited time|register now|sign up now|order now|giveaway|raffle)\b|\bad:|\bon sale\b/i;
function okItem(x) {
  return !AD.test(x.t) && !decency.badText(`${x.t} ${x.d}`);
}

function createToday({ fetchImpl = globalThis.fetch, store = null, now = () => Date.now(), log = () => {} } = {}) {
  async function get(url, ms = 3500, headers = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetchImpl(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (Dialjet phone reader)', accept: '*/*', ...headers } });
      if (!r.ok) { const e = new Error('http ' + r.status); e.status = r.status; throw e; }
      return await r.text();
    } finally { clearTimeout(t); }
  }
  async function cached(key, secs, fn) {
    if (store) {
      const c = await store.get(key).catch(() => null);
      if (c && c.at && now() - c.at < secs * 1000) return c.v;
    }
    const v = await fn();
    if (store && v) await store.set(key, { at: now(), v }, Math.max(secs * 4, 600)).catch(() => {});
    return v;
  }

  // Headlines from the chosen feeds, newest first, the feeds taking turns.
  async function news(feeds = DEFAULT_FEEDS) {
    const ids = (Array.isArray(feeds) && feeds.length ? feeds : DEFAULT_FEEDS).filter((f) => FEEDS[f]).slice(0, 4);
    return (await cached('today:news3:' + ids.join(','), 20 * 60, async () => {
      const lists = await Promise.all(ids.map((id) => get(FEEDS[id].url).then((x) => parseFeed(x, FEEDS[id].url).filter(okItem).slice(0, 10).map((i) => ({ ...i, s: id }))).catch(() => [])));
      log('today', { what: 'news', got: lists.map((l) => l.length).join(',') });
      const out = [];
      const seen = new Set();
      for (let i = 0; i < 10; i++) {
        for (const l of lists) {
          const x = l[i];
          if (!x) continue;
          const k = x.t.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
          if (seen.has(k)) continue;
          seen.add(k);
          out.push(x);
        }
      }
      return out.length ? out.slice(0, 24) : null;
    })) || [];
  }

  async function quote(sym) {
    const txt = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=1d`, 3500);
    const j = JSON.parse(txt);
    const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
    if (!m || !Number.isFinite(m.regularMarketPrice)) return null;
    // The day's change: against the last close before today.
    // With a one-day range, Yahoo's "chart previous close" is the last
    // close before today's session.
    const prev = Number.isFinite(m.previousClose) ? m.previousClose : m.chartPreviousClose;
    return { sym, price: m.regularMarketPrice, prev: Number.isFinite(prev) ? prev : null, name: m.shortName || m.longName || '', time: (m.regularMarketTime || 0) * 1000, cur: m.currency || 'USD' };
  }

  // The closing prices of the last months, for the line in My phone's Stocks.
  const RANGES = { '1mo': '1d', '6mo': '1d', '1y': '1wk' };
  async function history(sym, range = '1mo') {
    if (!/^[A-Z0-9.^=-]{1,10}$/.test(sym) || !RANGES[range]) return null;
    return cached(`today:h:${range}:${sym}`, 60 * 60, async () => {
      const j = JSON.parse(await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${RANGES[range]}`, 3500));
      const r = j && j.chart && j.chart.result && j.chart.result[0];
      const c = ((r && r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || []).filter(Number.isFinite).map((x) => Math.round(x * 100) / 100);
      return c.length > 1 ? c : null;
    });
  }

  async function rates() {
    const to = Object.keys(CURRENCIES).join(',');
    let txt;
    try { txt = await get(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${to}`, 3000); } catch { txt = await get(`https://api.frankfurter.app/latest?from=USD&to=${to}`, 3000); }
    const j = JSON.parse(txt);
    return j && j.rates ? { rates: j.rates, date: j.date || '' } : null;
  }

  async function markets(symbols = []) {
    const mine = (Array.isArray(symbols) ? symbols : []).filter((x) => /^[A-Z.^=-]{1,10}$/.test(x)).slice(0, 6);
    return cached('today:mkt2:' + mine.join(','), 10 * 60, async () => {
      const [q, fx] = await Promise.all([
        Promise.all([...INDEXES.map((x) => x.sym), ...mine].map((s) => quote(s).catch(() => null))),
        rates().catch(() => null),
      ]);
      log('today', { what: 'markets', got: q.filter(Boolean).length, fx: !!fx });
      if (!q.some(Boolean) && !fx) return null;
      return { q: q.filter(Boolean), fx };
    });
  }

  // Any company or fund by name ("Meta", "Amazon", "S and P 500 fund") -> its stock symbol.
  async function lookup(name) {
    const said = String(name || '').toLowerCase().replace(/\b(stocks?|shares?|the|company|inc|corp|corporation|holding|trading|price|of)\b/g, ' ').replace(/[^a-z0-9.&' -]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!said) return null;
    if (KNOWN[said]) return KNOWN[said];
    // "Meta's", "metas", or "metastock" heard as one word (owner, Dec 27).
    const base = said.replace(/'s$|'$/, '').replace(/(?:stocks?|stak|stack|shares?)$/, '').trim();
    if (KNOWN[base]) return KNOWN[base];
    if (/s$/.test(base) && KNOWN[base.slice(0, -1)]) return KNOWN[base.slice(0, -1)];
    if (base && base !== said) return lookup(base);
    return cached('today:sym:' + said, 7 * 24 * 3600, async () => {
      const txt = await get(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(said)}&quotesCount=6&newsCount=0&listsCount=0`, 3000);
      const j = JSON.parse(txt);
      const qs = (j && j.quotes || []).filter((q) => q && q.symbol && /^(EQUITY|ETF|INDEX|MUTUALFUND)$/.test(q.quoteType || ''));
      const us = qs.find((q) => !/[.=]/.test(q.symbol) || /^\^/.test(q.symbol)) || qs[0];
      return us ? us.symbol.toUpperCase() : null;
    });
  }
  // The price of one stock by name: { sym, name, price, prev, cur } or null.
  async function stock(name) {
    const sym = await lookup(name);
    if (!sym) return null;
    return cached('today:q:' + sym, 5 * 60, () => quote(sym));
  }

  return { news, markets, history, quote, rates, lookup, stock };
}

// Common names said on the phone, so they need no lookup.
const KNOWN = { meta: 'META', facebook: 'META', amazon: 'AMZN', apple: 'AAPL', google: 'GOOGL', alphabet: 'GOOGL', microsoft: 'MSFT', tesla: 'TSLA', nvidia: 'NVDA', netflix: 'NFLX', walmart: 'WMT', costco: 'COST', 'berkshire': 'BRK-B', 'berkshire hathaway': 'BRK-B', 'jp morgan': 'JPM', jpmorgan: 'JPM', 'coca cola': 'KO', 'coca-cola': 'KO', disney: 'DIS', intel: 'INTC', boeing: 'BA', 'the s&p 500': '^GSPC', 's&p 500': '^GSPC', 's and p 500': '^GSPC', 's and p': '^GSPC', dow: '^DJI', 'dow jones': '^DJI', nasdaq: '^IXIC', gold: 'GC=F', bitcoin: 'BTC-USD' };

// One stock, said plainly: "Meta Platforms is at 612 dollars, up 1.2 percent today."
function speakQuote(q) {
  if (!q) return '';
  const idx = INDEXES.find((x) => x.sym === q.sym);
  const name = idx ? idx.say : String(q.name || q.sym).replace(/,? (Inc|Corp|Corporation|Ltd|plc|Co|Holdings?)\.?$/i, '').replace(/[^\w&'. -]/g, ' ').trim();
  const mv = sayMove(q.price, q.prev);
  const unit = idx ? '' : (q.cur === 'USD' ? ' dollars' : ` ${q.cur}`);
  return `${name} is at ${sayNum(q.price)}${unit}${mv ? `, ${mv} today` : ''}.`;
}

// "up 1.2 percent" / "down 0.3 percent" / "unchanged".
function sayMove(price, prev) {
  if (!Number.isFinite(prev) || !prev) return '';
  const pct = ((price - prev) / prev) * 100;
  if (Math.abs(pct) < 0.05) return 'about unchanged';
  return `${pct > 0 ? 'up' : 'down'} ${Math.abs(pct).toFixed(1)} percent`;
}
function sayNum(n) {
  if (n >= 1000) return Math.round(n).toLocaleString('en-US');
  if (n >= 100) return n.toFixed(0);
  return n.toFixed(2);
}

function speakMarkets(m) {
  if (!m) return 'I could not get the markets right now. Try again in a few minutes.';
  const parts = [];
  for (const q of m.q) {
    const idx = INDEXES.find((x) => x.sym === q.sym);
    const name = idx ? idx.say : `${(q.name || q.sym).replace(/,? (Inc|Corp|Corporation|Ltd|plc|Co)\.?$/i, '')}`;
    const mv = sayMove(q.price, q.prev);
    const unit = idx ? '' : (q.cur === 'USD' ? ' dollars' : ` ${q.cur}`);
    parts.push(`${name} is at ${sayNum(q.price)}${unit}${mv ? `, ${mv}` : ''}.`);
  }
  if (m.fx && m.fx.rates) {
    const r = m.fx.rates;
    const fx = Object.keys(CURRENCIES).filter((c) => Number.isFinite(r[c])).map((c) => `${r[c].toFixed(2)} ${CURRENCIES[c]}`);
    if (fx.length) parts.push(`One U S dollar buys ${fx.join(', ')}.`);
  }
  return parts.join(' ') || 'I could not get the markets right now.';
}

module.exports = { okItem, createToday, parseFeed, untag, speakMarkets, speakQuote, KNOWN, sayMove, FEEDS, DEFAULT_FEEDS, CURRENCIES, INDEXES };
