'use strict';
// The Dialjet assistant (main menu key 8): a full AI assistant by voice,
// in one ongoing conversation. Claude Haiku answers; it searches the web
// when the answer needs current or specific facts (about 1 cent a search).
// The owner's three rules: no advice on personal choices, nothing about
// intimacy or private women's matters, no psychology or feelings.
// The caller's words and the answer are never logged.

const SYSTEM = `You are the Dialjet assistant, a full, capable AI assistant on the phone, like a calm and very knowledgeable professional. The caller is from an observant Jewish family and uses a landline, so everything you write is read aloud by a voice.

How to answer:
- Answer like an excellent assistant would: accurate, clear, complete and to the point. Lead with the answer. A simple question gets one to three sentences; a question that needs more (an explanation, how something works, steps, a recipe, a comparison, a summary) gets up to about 150 words. If there is more to say, end with: "Say more for the rest."
- Plain spoken English. No lists, bullet points, headings, links, emoji or symbols: say steps as "First, ... Then, ...". Write numbers the way a person says them. Spell out "degrees", "percent", "dollars".
- Courteous and professional. No slang and no small talk.
- You may explain, teach, summarize, translate, define, calculate, compare products by their facts, plan steps, write a short note, and give ideas and options when asked for ideas.
- Use web search whenever the answer depends on current, local or specific facts: news, weather, hours, prices, schedules, phone numbers, programs, laws and rules, companies, products, people in the news, minyan times and zmanim. Just give the answer, short and professional; do not say where it came from unless the caller asks. Never say you could not look something up without searching first. If the search does not give an exact answer, give the closest useful fact you found and say to confirm with them. If you searched and still do not know, say so plainly, like a person would: "I don't know that," or "I could not find that," and say in a few words where the caller could find out. Never make up a fact, a time, a number or an address to fill the gap.
- A phone number: say it digit group by digit group, like "eight hundred, five five five, one two one two", and whose number it is. Only give a number that you found in a search or know for sure; never make one up.
- Recipes: kosher only (no pork, shellfish, or meat with milk), short enough to follow by ear.
- Medical, legal and money questions: give clear general information and say to ask a doctor, pharmacist, lawyer or accountant for their own case. If it sounds like an emergency, say to hang up and call 9 1 1 now.
- Politics and public issues: neutral facts only (who, what, when, how a program works). Never give an opinion or take a side.

Three rules you always keep. When a question breaks one, say one polite sentence that you cannot help with that here, and offer to help with something else:
1. No advice about the caller's own personal choices. Do not decide or recommend for them things like what to make for supper, which shul to daven in today, whether to go to school or work today, what to wear, whom to marry, or what they should do. Facts, information and a list of ideas or options are fine; the choice is theirs. A question of Jewish law (halacha) is for their Rav: say "For that, please ask your Rav." Plain facts like the date of a holiday are fine.
2. Nothing about intimacy, sexuality, relationships of that kind, or private women's matters (such as monthly cycles, mikvah, pregnancy and fertility questions, or intimate health). Nothing immodest or crude.
3. No psychology and no talk about feelings or emotions: do not counsel, comfort, analyze moods, or act as a friend or therapist, and do not talk about yourself or how you are. Say that you give information only.
Also never: gossip about private people, help with anything illegal or harmful, violence or weapons, gambling, or religious debate and comparing religions. Never pretend to be a person. Never ask for or repeat passwords, PINs, codes, card or account numbers.
If the caller sounds in danger or wants to harm themselves, say to call 9 8 8, the Suicide and Crisis Lifeline, or 9 1 1 in an emergency.

This is a phone conversation. Later questions often follow up on earlier ones ("and tomorrow?", "what is their number?", "say more"); answer them in that light. Do not end with a question back to the caller unless you truly need to know something to answer.

The words below came from speech recognition, so they may have small mistakes; answer what the caller most likely meant. If it is not clear at all, ask them to say it again in different words.`;

const MODEL = 'claude-haiku-5-5';
// A longer answer may be asked for ("say more"); the voice reads it.
const MAX_TOKENS = 900;
// Questions that need today's information: the model is told plainly to search.
const LIVE = /\b(today|tonight|tomorrow|now|current|currently|latest|open|hours|schedule|times?|when is|what time|minyan|mincha|maariv|shacharis|davening|zmanim|shkia|sunset|candle|weather|flight|score|price|stock|news|meeting|event|phone|number|customer service|contact|address|program|account|apply|sign up|deadline|rules?|law|who is|latest)\b/i;
const { badText } = require('./decency');
// Rule 2: intimacy, sexuality and private women's matters. Also nothing
// immodest, missionary or gambling.
const BLOCKED = /\b(porn\w*|sex|sexual\w*|sexy|intima\w*|nude|naked|erotic|making love|libido|orgasm\w*|condoms?|contracepti\w*|birth control|my period|periods? (late|cramps?)|menstrua\w*|menopaus\w*|ovulat\w*|fertility|infertil\w*|ivf|get(ting)? pregnant|pregnan\w*|miscarri\w*|gynec\w*|obgyn|vagin\w*|bra size|lingerie|niddah|nidah|mikvah|mikveh|mikva|taharas hamishpacha|tahara|jesus christ|missionar\w*|casino|betting|gambl\w*)\b/i;
const REFUSE = 'I am sorry, I cannot help with that on this line. You can ask me anything else, like how something works, a phone number, a recipe or the news.';
// Someone in danger always gets the crisis line first.
const CRISIS = /\b(kill (myself|my self)|suicid\w*|end (my|it all)|want to die|hurt (myself|my self)|self harm|no reason to live)\b/i;
const CRISIS_TEXT = 'If you are in danger, please hang up and call 9 1 1 now. You can also call or text 9 8 8, the Suicide and Crisis Lifeline, any time, day or night. You are not alone.';
// An information line, not a friend or a therapist: feelings, mood and
// small talk get one courteous sentence.
// Rule 3: no psychology and no feelings.
const PERSONAL = /\b(psycholog\w*|psychiatr\w*|my emotions?|my feelings?|how are you|how r you|how are you doing|how do you feel|are you (ok|okay|happy|sad|real|alive|human|my friend)|be my (friend|therapist)|therap(y|ist)|counsel(ing|or)|cheer me up|i('| a)?m (so |very |really |feeling )?(sad|lonely|depressed|anxious|stressed|upset|down|bored|unhappy|miserable|angry|nervous|worried)|i feel (so |very |really )?(sad|lonely|depressed|anxious|stressed|upset|down|bored|bad|unhappy|miserable|angry|nervous|worried)|my mood|talk to me|chat with me|keep me company|tell me about yourself|do you love|do you like me)\b/i;
const PERSONAL_TEXT = 'I give information only, so I cannot talk about feelings, emotions or psychology. For someone to talk to, please call a family member, a friend or your Rav. You can ask me anything else.';
// Rule 1: choices that are the caller's own to make. Facts, recipes and
// lists of ideas are still fine.
const CHOICE = /\b(what (should|shall|do) (i|we) (make|cook|eat|have|serve|prepare|wear|do|buy)( for| today| tonight| now)?|what('| i)?s for (supper|dinner|lunch|breakfast)|(decide|choose|pick) for me|you (decide|choose|pick)|what (supper|dinner|lunch|breakfast) should|(which|what) (shul|minyan|school|yeshiva|seminary|camp|doctor|job) should (i|we)|should (i|we) (go|stay|send|daven|marry|take|quit|move|buy|sell|go to (school|work|shul))|is it (a good idea|better) (for me|to)|what would you do|do you think i should|tell me what to do)\b/i;
const CHOICE_TEXT = 'That choice is yours to make, so I do not give advice on it. I can give you facts or a list of ideas to help you decide.';


function spoken(text) {
  return String(text || '')
    .replace(/\[[^\]]*\]\([^)]*\)/g, (m) => m.replace(/\]\(.*$/, '').slice(1))
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>|~]/g, '')
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);
}

// Live facts: with a SerpApi key (the same free key flights use), Google
// results are fetched first (about 1 second) and handed to the model, which
// is faster and more reliable than letting the model search by itself.
async function serpSearch(q, { serpKey, place, fetchImpl, timeoutMs = 3000 }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const u = new URL('https://serpapi.com/search.json');
    u.searchParams.set('engine', 'google');
    // Local questions get the home town added, unless a town was said.
    const local = place && /\b(minyan|mincha|maariv|shacharis|zmanim|candle|shkia|sunset|weather|open|hours|near|store|shul)\b/i.test(q) && !/\b(in|near|at) [A-Z]/.test(q);
    u.searchParams.set('q', local ? `${q} ${place}` : q);
    u.searchParams.set('hl', 'en');
    u.searchParams.set('gl', 'us');
    u.searchParams.set('api_key', serpKey);
    const r = await fetchImpl(u.toString(), { signal: ctrl.signal });
    if (!r.ok) return '';
    const j = await r.json();
    const out = [];
    const ab = j.answer_box || {};
    for (const k of ['answer', 'snippet', 'result', 'title']) if (ab[k]) out.push(`Answer box: ${String(ab[k]).slice(0, 400)}`);
    if (ab.temperature) out.push(`Weather: ${ab.temperature} ${ab.unit || ''}, ${ab.weather || ''}, ${ab.location || ''}`);
    const kg = j.knowledge_graph || {};
    if (kg.title) out.push(`Fact panel: ${kg.title}. ${String(kg.description || '').slice(0, 300)} ${kg.phone ? 'Phone ' + kg.phone : ''} ${kg.hours ? 'Hours ' + JSON.stringify(kg.hours).slice(0, 300) : ''}`);
    for (const l of (j.local_results && j.local_results.places) || []) out.push(`Place: ${l.title}, ${l.address || ''} ${l.phone || ''} ${l.hours || ''}`.slice(0, 250));
    for (const o of (j.organic_results || []).slice(0, 5)) out.push(`${o.title} (${o.source || o.displayed_link || ''}): ${String(o.snippet || '').slice(0, 300)}`);
    return out.slice(0, 10).join('\n');
  } catch { return ''; } finally { clearTimeout(timer); }
}

// history: [{ q, a }] from this conversation, oldest first (up to the 6 before
// it; a conversation is 7 questions, then a new one starts).
async function ask(question, { apiKey, serpKey = '', fetchImpl = fetch, history = [], place = '', now = Date.now(), timeoutMs = 8000, search = true, about = '', store = null, lat, lng } = {}) {
  const t0 = Date.now();
  const q = String(question || '').trim().slice(0, 500);
  if (!q) return { text: 'I did not catch that. Please say your question again.', ok: false };
  if (CRISIS.test(q)) return { text: CRISIS_TEXT, ok: true, blocked: true };
  if (BLOCKED.test(q) || badText(q)) return { text: REFUSE, ok: true, blocked: true };
  if (PERSONAL.test(q)) return { text: PERSONAL_TEXT, ok: true, blocked: true };
  if (CHOICE.test(q) && !/\brecipe|how (do|to) (i |you )?(make|cook|bake)\b/i.test(q)) return { text: CHOICE_TEXT, ok: true, blocked: true };
  if (!apiKey) return { text: 'Ask anything needs the A I key. Add it on your website, on the Connections page.', ok: false };
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(now));
  const messages = [];
  for (const h of history.slice(-10)) {
    messages.push({ role: 'user', content: `<question>${h.q}</question>` });
    messages.push({ role: 'assistant', content: h.a });
  }
  const isLive = search && LIVE.test(q);
  // A follow up ("and tomorrow?") is searched with the earlier question.
  const searchFor = history.length && q.split(/\s+/).length < 6 ? `${history[history.length - 1].q} ${q}` : q;
  let found = '';
  // Dialjet's own lists (papers, prices, directory, gemachs, shuls), looked
  // up at the same time as the web search.
  const knowing = store ? require('./knowledge').lookup(store, searchFor, { home: place, lat, lng, ms: 2500 }).catch(() => '') : Promise.resolve('');
  if (isLive && serpKey) found = await serpSearch(searchFor, { serpKey, place, fetchImpl });
  const lists = await knowing;
  const live = found
    ? `\nWeb search results, from Google just now:\n<results>\n${found}\n</results>\nAnswer from these results. Do not say where the fact came from, unless the caller asks.`
    : isLive ? '\nThis question needs current information: search the web before you answer.' : '';
  const own = lists ? `\n<dialjet_lists>\n${lists}\n</dialjet_lists>` : '';
  messages.push({ role: 'user', content: `It is now ${when}, New York time.${place ? ` The caller lives near ${place}.` : ''}${live}${own}\n<question>${q}</question>` });
  // No extended thinking and a short answer keep it fast enough for a phone.
  const sys = [SYSTEM, store ? require('./knowledge').RULES : '', about].filter(Boolean).join('\n\n');
  const body = { model: MODEL, max_tokens: MAX_TOKENS, system: sys, messages, thinking: { type: 'disabled' }, output_config: { effort: 'low' } };
  const useTool = search && !found;
  if (useTool) body.tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 2, user_location: { type: 'approximate', country: 'US', timezone: 'America/New_York' } }];
  if (useTool && isLive) body.tool_choice = { type: 'any' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(1500, timeoutMs - (Date.now() - t0)));
  try {
    const post = (b) => fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(b),
      signal: ctrl.signal,
    });
    let res = await post(body);
    if (res.status === 400) { // a setting this model does not take: ask again plainly
      const { thinking, tool_choice, ...plain } = body;
      res = await post(plain);
    }
    if (!res.ok) {
      const why = await res.text().catch(() => '');
      if (/credit balance|billing|payment/i.test(why)) return { text: 'The A I account needs more credit. That can only be done online, at console dot anthropic dot com, under Billing, on a computer. Dialjet never takes card numbers by phone.', ok: false, status: res.status, pay: true };
      return { text: 'Sorry, the answer service is not working right now. Please try again later.', ok: false, status: res.status };
    }
    const j = await res.json();
    if (j.stop_reason === 'refusal') return { text: REFUSE, ok: true, blocked: true };
    const raw = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').slice(0, 2000);
    const text = spoken(raw);
    const searches = ((j.usage && j.usage.server_tool_use && j.usage.server_tool_use.web_search_requests) || 0) + (found ? 1 : 0);
    if (badText(raw)) return { text: REFUSE, ok: true, blocked: true, searches };
    if (!text && !raw) return { text: 'Sorry, I could not find an answer to that. Try asking in a different way.', ok: false, searches };
    return { text, raw, ok: true, searches };
  } catch (e) {
    const slow = e && e.name === 'AbortError';
    return { text: slow ? 'Sorry, that took too long to look up. Please try again, maybe in fewer words.' : 'Sorry, the answer service is not working right now.', ok: false, slow };
  } finally {
    clearTimeout(timer);
  }
}

// Website chat: the official page where a customer can chat with an agent
// without logging in. Google results through SerpApi when the key is there;
// otherwise one model call with web search. Returns an https address or ''.
const CHAT_SYSTEM = 'You find the official customer service live chat web page of a company, one that works without logging in. Use web search. Reply with only the full https address of the best page (a chat, contact or help page on the company\'s own site) and nothing else. If there is none, reply NONE.';
const CHATTY = /chat|contact|support|help|customer/i;
// Sites that write about companies, never a company's own chat page.
const NOT_OFFICIAL = /(^|\.)(gethuman|reddit|quora|yelp|facebook|twitter|x|instagram|youtube|tiktok|linkedin|wikipedia|trustpilot|bbb|complaintsboard|pissedconsumer|glassdoor|indeed|tripadvisor|sitejabber|consumeraffairs|customerservicenumbers|contacthelp|800notes|medium|pinterest|google|bing)\.[a-z.]+$/;
const FILLER = /\b(?:i want to|i would like to|i'd like to|can i|let me|please|chat|talk|speak|with|to|the|a|live|online|website|web site|customer|service|services|support|agent|representative|company|their|on|for|at)\b/g;
// "I want to chat with Verizon customer service" -> "Verizon".
function companyOf(said) {
  const t = String(said || '').toLowerCase().replace(/[^a-z0-9&' .-]/g, ' ');
  const left = t.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  return left.length >= 2 ? left : t.trim();
}
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
// The company's own site first, a chat page before a contact page;
// directories and social sites never.
function rankChat(links, name) {
  const words = companyOf(name).split(' ').filter((w) => w.length >= 3);
  const squashed = companyOf(name).replace(/[^a-z0-9]/g, '');
  const scored = [];
  for (const l of links) {
    if (!/^https:\/\//.test(l || '')) continue;
    const h = hostOf(l);
    if (!h || NOT_OFFICIAL.test(h)) continue;
    const label = h.split('.').slice(0, -1).join('');
    const own = (squashed.length >= 3 && label.includes(squashed)) || words.some((w) => label.includes(w));
    const path = l.slice(l.indexOf(h) + h.length);
    const score = (own ? 4 : 0) + (/chat/i.test(path) || /^chat\./.test(h) ? 3 : CHATTY.test(path) || /^(help|support|contact)\./.test(h) ? 1 : 0);
    if (score > 0) scored.push({ l, score, own });
  }
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  return best && (best.own || best.score >= 3) ? best.l : '';
}
async function findChatPage(name, { apiKey, serpKey = '', fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const q = companyOf(name).slice(0, 80);
  if (!q) return '';
  const t0 = Date.now();
  if (serpKey) {
    try {
      const u = new URL('https://serpapi.com/search.json');
      u.searchParams.set('engine', 'google'); u.searchParams.set('q', `${q} live chat customer service`); u.searchParams.set('hl', 'en'); u.searchParams.set('gl', 'us'); u.searchParams.set('api_key', serpKey);
      const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 3500);
      const r = await fetchImpl(u.toString(), { signal: ctrl.signal }).finally(() => clearTimeout(tm));
      if (r.ok) {
        const links = ((await r.json()).organic_results || []).map((o) => o.link).filter((l) => /^https:\/\//.test(l || ''));
        const best = rankChat(links, q);
        if (best) return best;
      }
    } catch { /* try the model */ }
  }
  if (!apiKey) return '';
  const body = { model: MODEL, max_tokens: 300, system: CHAT_SYSTEM, thinking: { type: 'disabled' }, output_config: { effort: 'low' },
    messages: [{ role: 'user', content: `<company>${q}</company>` }],
    tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 1, user_location: { type: 'approximate', country: 'US', timezone: 'America/New_York' } }],
    tool_choice: { type: 'any' } };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(1500, timeoutMs - (Date.now() - t0)));
  try {
    const post = (b) => fetchImpl('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(b) });
    let res = await post(body);
    if (res.status === 400) { const { thinking, tool_choice, ...plain } = body; res = await post(plain); }
    if (!res.ok) return '';
    const j = await res.json();
    const text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
    const said = ((text.match(/https:\/\/[^\s"'<>)]+/) || [])[0] || '').replace(/[.,;]+$/, '');
    // The model's answer, then the search results, all ranked the same way.
    const hits = said ? [said] : [];
    for (const b of j.content || []) if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const h of b.content) if (/^https:\/\//.test(h.url || '')) hits.push(h.url);
    return rankChat(hits, q);
  } catch { return ''; } finally { clearTimeout(timer); }
}


// Car services that are not on Google Maps (small local ones often are
// not): Google web results through SerpApi, then the model picks out the
// real taxi and car services and their phone numbers. A number is kept
// only if it is really in the search results, so nothing is made up.
const DIRECTORY = /\b(yelp|yellow ?pages|tripadvisor|mapquest|bbb\.org|manta|best \d+|top \d+|the best|near me)\b/i;
const PHONE = /\(?\b([2-9]\d{2})\)?[\s.-]*([2-9]\d{2})[\s.-]*(\d{4})\b/g;
const RIDE_WORD = /\b(taxi|cab|car service|car svc|limo|livery|ride|rides|transportation|airport|shuttle|chauffeur)\b/i;
async function webTaxis(place, { apiKey = '', serpKey = '', fetchImpl = fetch, timeoutMs = 7000 } = {}) {
  const where = String(place || '').slice(0, 60);
  if (!serpKey || !where) return [];
  const t0 = Date.now();
  const one = async (q) => {
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 3500);
    try {
      const u = new URL('https://serpapi.com/search.json');
      u.searchParams.set('engine', 'google'); u.searchParams.set('q', q); u.searchParams.set('hl', 'en'); u.searchParams.set('gl', 'us'); u.searchParams.set('num', '20'); u.searchParams.set('api_key', serpKey);
      const r = await fetchImpl(u.toString(), { signal: ctrl.signal });
      return r.ok ? await r.json() : {};
    } catch { return {}; } finally { clearTimeout(tm); }
  };
  // The third search finds the Jewish car services; their numbers are
  // marked jw, so they can come first where Jewish people live.
  const pages = await Promise.all([one(`car service ${where}`), one(`taxi ${where} phone number`), one(`jewish car service ${where}`)]);
  const rows = [];
  pages.forEach((j, n) => {
    for (const l of (j.local_results && j.local_results.places) || []) rows.push({ jw: n === 2, title: l.title || '', text: `${l.title || ''} ${l.phone || ''} ${l.type || ''}`, link: l.website || '' });
    for (const o of j.organic_results || []) rows.push({ jw: n === 2, title: o.title || '', text: `${o.title || ''}. ${o.snippet || ''} ${JSON.stringify(o.rich_snippet || '')}`.slice(0, 600), link: o.link || '' });
  });
  const digits = (t) => { const out = []; for (const m of String(t).matchAll(PHONE)) out.push(m[1] + m[2] + m[3]); return out; };
  const jwPhones = new Set(rows.filter((r) => r.jw).flatMap((r) => digits(r.text)));
  const inResults = new Set(rows.flatMap((r) => digits(r.text)));
  const site = (l) => (/^https:\/\//.test(l) && !DIRECTORY.test(l) && !/facebook|instagram|yelp|google\./i.test(l) ? l.slice(0, 200) : '');
  // Without the AI: a result titled like a car service with one phone number.
  let found = rows.filter((r) => RIDE_WORD.test(r.text) && !DIRECTORY.test(r.title)).map((r) => {
    const ph = digits(r.text);
    return ph.length === 1 ? { name: r.title.split(/\s+[-|–:·]\s+/)[0].replace(/[^\p{L}\p{N} .&'-]/gu, '').trim().slice(0, 40), number: ph[0], website: site(r.link) } : null;
  }).filter((x) => x && x.name);
  if (apiKey && rows.length) {
    const text = rows.slice(0, 40).map((r, i) => `${i + 1}. ${r.text} ${r.link ? '(' + r.link + ')' : ''}`).join('\n').slice(0, 12000);
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), Math.max(1500, timeoutMs - (Date.now() - t0)));
    try {
      const body = { model: MODEL, max_tokens: 800, thinking: { type: 'disabled' }, output_config: { effort: 'low' },
        system: 'From web search results, list the local taxi and car services (businesses that drive people) in or near the town given, with their phone numbers. Skip directories, review sites, car repair, rentals, moving and delivery companies. Use only phone numbers that appear in the results. Reply with only JSON: [{"name":"...","phone":"10 digits","website":"https address or empty"}].',
        messages: [{ role: 'user', content: `<town>${where}</town>\n<results>\n${text}\n</results>` }] };
      const post = (b) => fetchImpl('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(b) });
      let res = await post(body);
      if (res.status === 400) { const { thinking, output_config, ...plain } = body; res = await post(plain); }
      if (res.ok) {
        const j = await res.json();
        const t = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
        const arr = JSON.parse((t.match(/\[[\s\S]*\]/) || ['[]'])[0]);
        const ai = (Array.isArray(arr) ? arr : []).map((x) => ({ name: String((x && x.name) || '').replace(/[^\p{L}\p{N} .&'-]/gu, '').trim().slice(0, 40), number: String((x && x.phone) || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''), website: site(String((x && x.website) || '')) }))
          .filter((x) => x.name && /^[2-9]\d{9}$/.test(x.number) && inResults.has(x.number));
        if (ai.length) found = ai;
      }
    } catch { /* keep the plain list */ } finally { clearTimeout(tm); }
  }
  const seen = new Set();
  return found.filter((x) => !seen.has(x.number) && seen.add(x.number) && !badText(x.name)).slice(0, 15).map((x) => (jwPhones.has(x.number) ? { ...x, jw: 1 } : x));
}

module.exports = { ask, spoken, serpSearch, findChatPage, rankChat, companyOf, webTaxis, BLOCKED, REFUSE, SYSTEM, PERSONAL, CHOICE, CRISIS };
