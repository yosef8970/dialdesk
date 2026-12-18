'use strict';
// "Ask anything" (main menu key 8): a short, professional spoken answer to
// one question, like an information line. Claude Haiku answers; for live
// facts (weather, flights, stocks, store hours, news) it may run one web
// search (about 1 cent). Strong filter: no politics, no religious debate or
// rulings, nothing immodest; medical and legal answers stay general.
// The caller's words and the answer are never logged.

const SYSTEM = `You are the information line of Dialdesk, a phone service for an observant Jewish family. Callers use a landline, so your answer is read aloud by a voice.

How to answer:
- Answer the question directly, in plain spoken English, in at most 4 short sentences (about 70 words). Lead with the answer.
- No lists, bullet points, headings, links, emoji or symbols. Write numbers the way a person would say them. Spell out "degrees", "percent", "dollars".
- Be calm, courteous and professional, like an experienced receptionist. Use precise, correct wording. No small talk, no slang, no jokes.
- This is an information line only. Do not act as a friend, counselor or therapist, do not discuss the caller's feelings or mood, and do not talk about yourself or how you are. Say in one sentence that this line gives information only.
- Do not make personal choices for the caller, such as what to cook or eat today, what to wear or what to do. Say politely that the choice is theirs, and offer a recipe or facts instead. Recipes and cooking instructions are fine.
- If the caller sounds in danger or wants to harm themselves, say to call 9 8 8, the Suicide and Crisis Lifeline, or 9 1 1 in an emergency.
- For live or local facts (weather, flight status, stock prices, store hours, sports scores, news of the day, minyan and davening times, zmanim, candle lighting, event and meeting times, schedules), always use web search first, then say where the fact came from in a few words. Never say you could not look something up without searching first. If the search does not give an exact answer, give the closest useful fact you found (for example a shul's listed times or its phone number) and say to confirm with them.
- For a business phone number, give the number digit group by digit group, like "eight four five, three six five, two four zero zero", and the town.
- For recipes, give only kosher recipes (no pork, shellfish, or meat with milk), short enough to follow by ear.
- Medical questions: give general, reliable information and say to ask a doctor or pharmacist for their own case. If it sounds like an emergency, say to hang up and call 9 1 1 now.
- Legal or money questions: general information only, and suggest a professional.

What you do not discuss (say one polite sentence that you cannot help with that here, and offer to help with something else):
- Politics, elections, politicians, political parties or controversial public issues.
- Religious debate, comparing religions, or rulings of Jewish law. For a question of halacha, say: "For that, please ask your Rav." You may give plain facts like the date of a holiday or candle lighting time.
- Anything sexual, immodest or crude, gossip about people, violence, weapons, gambling, or anything illegal or harmful.
- Never pretend to be a person. Never ask for or repeat passwords, PINs, card or account numbers.

This is a phone conversation. A later question may follow up on an earlier one ("and tomorrow?", "what is their phone number?"); answer it in that light. Do not end with a question back to the caller unless you truly cannot answer.

The question below came from speech recognition, so it may have small mistakes; answer what the caller most likely meant. If it is not clear at all, ask them to say it again in different words.`;

const MODEL = 'claude-haiku-5-5';
// Questions that need today's information: the model is told plainly to search.
const LIVE = /\b(today|tonight|tomorrow|now|current|currently|latest|open|hours|schedule|times?|when is|what time|minyan|mincha|maariv|shacharis|davening|zmanim|shkia|sunset|candle|weather|flight|score|price|stock|news|meeting|event)\b/i;
const { badText } = require('./decency');
const BLOCKED = /\b(trump|biden|harris|obama|democrat|republican|election|vote for|abortion|gun control|israel.{0,20}(war|gaza|palestin)|gaza|palestin|jesus christ|missionar|porn|sex|nude|naked|casino|betting)\b/i;
const REFUSE = 'I am sorry, I cannot help with that on this line. You can ask me something else, like the weather, a phone number, a recipe or a flight.';
// Someone in danger always gets the crisis line first.
const CRISIS = /\b(kill (myself|my self)|suicid\w*|end (my|it all)|want to die|hurt (myself|my self)|self harm|no reason to live)\b/i;
const CRISIS_TEXT = 'If you are in danger, please hang up and call 9 1 1 now. You can also call or text 9 8 8, the Suicide and Crisis Lifeline, any time, day or night. You are not alone.';
// An information line, not a friend or a therapist: feelings, mood and
// small talk get one courteous sentence.
const PERSONAL = /\b(how are you|how r you|how are you doing|how do you feel|are you (ok|okay|happy|sad|real|alive|human|my friend)|be my (friend|therapist)|therap(y|ist)|counsel(ing|or)|cheer me up|i('| a)?m (so |very |really |feeling )?(sad|lonely|depressed|anxious|stressed|upset|down|bored|unhappy|miserable|angry|nervous|worried)|i feel (so |very |really )?(sad|lonely|depressed|anxious|stressed|upset|down|bored|bad|unhappy|miserable|angry|nervous|worried)|my mood|talk to me|chat with me|keep me company|tell me about yourself|do you love|do you like me)\b/i;
const PERSONAL_TEXT = 'This line gives information only, so I cannot talk about feelings or how I am. For someone to talk to, please call a family member, a friend or your Rav. You can ask me a question, like the weather, a phone number or a recipe.';
// Choices that are the caller's own to make. Recipes are still fine.
const CHOICE = /\b(what (should|shall|can|do) (i|we) (make|cook|eat|have|serve|prepare|wear|do)( for| today| tonight| now)?|what('| i)?s for (supper|dinner|lunch|breakfast)|(decide|choose|pick) for me|you (decide|choose|pick)|what (supper|dinner|lunch|breakfast) should)\b/i;
const CHOICE_TEXT = 'That choice is yours to make. If you tell me the dish you have in mind, I can give you a kosher recipe for it.';


function spoken(text) {
  return String(text || '')
    .replace(/\[[^\]]*\]\([^)]*\)/g, (m) => m.replace(/\]\(.*$/, '').slice(1))
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>|~]/g, '')
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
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
async function ask(question, { apiKey, serpKey = '', fetchImpl = fetch, history = [], place = '', now = Date.now(), timeoutMs = 8000, search = true } = {}) {
  const t0 = Date.now();
  const q = String(question || '').trim().slice(0, 500);
  if (!q) return { text: 'I did not catch that. Please say your question again.', ok: false };
  if (CRISIS.test(q)) return { text: CRISIS_TEXT, ok: true, blocked: true };
  if (BLOCKED.test(q) || badText(q)) return { text: REFUSE, ok: true, blocked: true };
  if (PERSONAL.test(q)) return { text: PERSONAL_TEXT, ok: true, blocked: true };
  if (CHOICE.test(q) && !/\brecipe|how (do|to) (i |you )?(make|cook|bake)\b/i.test(q)) return { text: CHOICE_TEXT, ok: true, blocked: true };
  if (!apiKey) return { text: 'Ask anything needs the A I key. Add it on your website, on the Connect page.', ok: false };
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(now));
  const messages = [];
  for (const h of history.slice(-6)) {
    messages.push({ role: 'user', content: `<question>${h.q}</question>` });
    messages.push({ role: 'assistant', content: h.a });
  }
  const isLive = search && LIVE.test(q);
  // A follow up ("and tomorrow?") is searched with the earlier question.
  const searchFor = history.length && q.split(/\s+/).length < 6 ? `${history[history.length - 1].q} ${q}` : q;
  let found = '';
  if (isLive && serpKey) found = await serpSearch(searchFor, { serpKey, place, fetchImpl });
  const live = found
    ? `\nWeb search results, from Google just now:\n<results>\n${found}\n</results>\nAnswer from these results and say where the fact came from in a few words.`
    : isLive ? '\nThis question needs current information: search the web before you answer.' : '';
  messages.push({ role: 'user', content: `It is now ${when}, New York time.${place ? ` The caller lives near ${place}.` : ''}${live}\n<question>${q}</question>` });
  // No extended thinking and a short answer keep it fast enough for a phone.
  const body = { model: MODEL, max_tokens: 600, system: SYSTEM, messages, thinking: { type: 'disabled' }, output_config: { effort: 'low' } };
  const useTool = search && !found;
  if (useTool) body.tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 1, user_location: { type: 'approximate', country: 'US', timezone: 'America/New_York' } }];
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
      if (/credit balance|billing|payment/i.test(why)) return { text: 'The A I account needs more credit. That can only be done online, at console dot anthropic dot com, under Billing, on a computer. Dialdesk never takes card numbers by phone.', ok: false, status: res.status, pay: true };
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
async function findChatPage(name, { apiKey, serpKey = '', fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const q = String(name || '').slice(0, 80);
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
        const best = links.find((l) => /chat/i.test(l)) || links.find((l) => CHATTY.test(l));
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
    const said = (text.match(/https:\/\/[^\s"'<>)]+/) || [])[0];
    if (said) return said.replace(/[.,;]+$/, '');
    // The model gave no address: take the best search result itself.
    const hits = [];
    for (const b of j.content || []) if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const h of b.content) if (/^https:\/\//.test(h.url || '')) hits.push(h.url);
    return hits.find((l) => /chat/i.test(l)) || hits.find((l) => CHATTY.test(l)) || '';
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
  const pages = await Promise.all([one(`car service ${where}`), one(`taxi ${where} phone number`)]);
  const rows = [];
  for (const j of pages) {
    for (const l of (j.local_results && j.local_results.places) || []) rows.push({ title: l.title || '', text: `${l.title || ''} ${l.phone || ''} ${l.type || ''}`, link: l.website || '' });
    for (const o of j.organic_results || []) rows.push({ title: o.title || '', text: `${o.title || ''}. ${o.snippet || ''} ${JSON.stringify(o.rich_snippet || '')}`.slice(0, 600), link: o.link || '' });
  }
  const digits = (t) => { const out = []; for (const m of String(t).matchAll(PHONE)) out.push(m[1] + m[2] + m[3]); return out; };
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
  return found.filter((x) => !seen.has(x.number) && seen.add(x.number) && !badText(x.name)).slice(0, 12);
}

module.exports = { ask, spoken, serpSearch, findChatPage, webTaxis, BLOCKED, REFUSE, SYSTEM, PERSONAL, CHOICE, CRISIS };
