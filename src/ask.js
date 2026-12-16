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
- Be warm, calm and professional, like a good receptionist. No small talk.
- For live facts (weather, flight status, stock prices, store hours, sports scores, news of the day), use web search once, then say where the fact came from in a few words.
- For a business phone number, give the number digit group by digit group, like "eight four five, three six five, two four zero zero", and the town.
- For recipes, give only kosher recipes (no pork, shellfish, or meat with milk), short enough to follow by ear.
- Medical questions: give general, reliable information and say to ask a doctor or pharmacist for their own case. If it sounds like an emergency, say to hang up and call 9 1 1 now.
- Legal or money questions: general information only, and suggest a professional.

What you do not discuss (say one polite sentence that you cannot help with that here, and offer to help with something else):
- Politics, elections, politicians, political parties or controversial public issues.
- Religious debate, comparing religions, or rulings of Jewish law. For a question of halacha, say: "For that, please ask your Rav." You may give plain facts like the date of a holiday or candle lighting time.
- Anything sexual, immodest or crude, gossip about people, violence, weapons, gambling, or anything illegal or harmful.
- Never pretend to be a person. Never ask for or repeat passwords, PINs, card or account numbers.

The question below came from speech recognition, so it may have small mistakes; answer what the caller most likely meant. If it is not clear at all, ask them to say it again in different words.`;

const MODEL = 'claude-haiku-5-5';
const BLOCKED = /\b(trump|biden|harris|obama|democrat|republican|election|vote for|abortion|gun control|israel.{0,20}(war|gaza|palestin)|gaza|palestin|jesus christ|missionar|porn|sex|nude|naked|casino|betting)\b/i;
const REFUSE = 'I am sorry, I cannot help with that on this line. You can ask me something else, like the weather, a phone number, a recipe or a flight.';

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

// history: [{ q, a }] from this call, oldest first (at most 3 kept).
async function ask(question, { apiKey, fetchImpl = fetch, history = [], place = '', now = Date.now(), timeoutMs = 8000, search = true } = {}) {
  const q = String(question || '').trim().slice(0, 500);
  if (!q) return { text: 'I did not catch that. Please say your question again.', ok: false };
  if (BLOCKED.test(q)) return { text: REFUSE, ok: true, blocked: true };
  if (!apiKey) return { text: 'Ask anything needs the A I key. Add it on your website, on the Connect page.', ok: false };
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(now));
  const messages = [];
  for (const h of history.slice(-3)) {
    messages.push({ role: 'user', content: `<question>${h.q}</question>` });
    messages.push({ role: 'assistant', content: h.a });
  }
  messages.push({ role: 'user', content: `It is now ${when}, New York time.${place ? ` The caller lives near ${place}.` : ''}\n<question>${q}</question>` });
  const body = { model: MODEL, max_tokens: 1200, system: SYSTEM, messages, output_config: { effort: 'low' } };
  if (search) body.tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 1, user_location: { type: 'approximate', country: 'US', timezone: 'America/New_York' } }];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) return { text: 'Sorry, the answer service is not working right now. Please try again later.', ok: false, status: res.status };
    const j = await res.json();
    if (j.stop_reason === 'refusal') return { text: REFUSE, ok: true, blocked: true };
    const text = spoken((j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' '));
    const searches = (j.usage && j.usage.server_tool_use && j.usage.server_tool_use.web_search_requests) || 0;
    if (!text) return { text: 'Sorry, I could not find an answer to that. Try asking in a different way.', ok: false, searches };
    return { text, ok: true, searches };
  } catch (e) {
    const slow = e && e.name === 'AbortError';
    return { text: slow ? 'Sorry, that took too long to look up. Please try again, maybe in fewer words.' : 'Sorry, the answer service is not working right now.', ok: false, slow };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { ask, spoken, BLOCKED, REFUSE, SYSTEM };
