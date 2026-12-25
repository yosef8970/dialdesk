'use strict';
// Lines Dialjet never connects to (owner, Dec 24, Part 9). One list, used by
// every call Dialjet places (src/decency.js) and every number a search turns
// up. Dialjet says only "Dialjet can't call that line." and never why.

// AI chat phone lines, by number (10 digits, without the leading 1).
// 1-800-CHATGPT is OpenAI's ChatGPT phone line.
const AI_NUMBERS = new Set(['8002428478']);

// A name or listing that says it is an AI, chatbot or assistant to talk to.
const AI_WORDS = [
  'chat ?gpt', 'open ?ai', 'gpt', 'chat ?bots?', 'a ?i (assistant|chat|chatbot|companion|hotline|line|friend|girlfriend|boyfriend|helper|agent|bot|voice|phone line)',
  'talk to (an? )?a ?i', 'artificial intelligence', 'claude ai', 'google gemini', 'gemini ai', 'microsoft copilot', 'copilot ai', 'grok',
  'character ?ai', 'replika', 'perplexity', 'virtual (girlfriend|boyfriend|companion|friend)', 'robot (chat|friend|line)',
  '1 ?800 ?chat ?gpt',
  // AI assistants by name (tester T7/T20).
  // Alone, or with line, app or hotline: "Gemini Cleaners" is a business.
  '^(?:the |google |amazon |apple |microsoft )?(?:gemini|copilot|alexa|siri|claude|bard|cortana)(?: (?:ai|app|line|hotline|assistant|chat|bot))?$', 'meta ?ai', 'deep ?seek', 'mistral ai',
];
// Chat, dating, adult, psychic, gambling, betting and "party" lines by name.
// (src/decency.js already blocks most of these words for every place.)
const LINE_WORDS = [
  'chat ?lines?', 'party ?lines?', 'talk ?lines?', 'dating', 'singles (line|chat|hotline|party)', 'match ?making line', 'psychic\\w*', 'astrolog\\w*', 'horoscopes?', 'tarot', 'fortune tell\\w*', 'gambling', 'betting', 'casinos?',
  'sportsbooks?', 'lottery line', 'adult line', 'hot ?lines? for adults', 'phone (sex|chat|friends?)', 'livelinks?', 'lavalife', 'chatline',
];
const AI_RE = new RegExp(`(^|[^a-z0-9])(${AI_WORDS.join('|')})(?=$|[^a-z0-9])`, 'i');
const LINE_RE = new RegExp(`(^|[^a-z0-9])(${LINE_WORDS.join('|')})(?=$|[^a-z0-9])`, 'i');
const BAD_KIND = /\b(dating service|chat line|psychic|casino|gambling|betting|adult entertainment|telephone answering service for adults)\b/i;

const norm = (t) => String(t || '').toLowerCase().replace(/[’`]/g, "'").replace(/[*_.-]+/g, ' ').replace(/\s+/g, ' ').trim();
const d10 = (n) => String(n || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

function blockedNumber(n) { return AI_NUMBERS.has(d10(n)); }
// A business or contact name, or what the caller said ("call ChatGPT").
function blockedName(name) {
  const t = norm(name);
  if (!t) return false;
  // Just "an AI" ("call an AI", "connect me to the AI").
  if (/^(?:(?:please )?(?:call|dial|phone|connect me to|get me|talk to|speak to|speak with)\s+)?(?:an?|the|some)?\s*(?:a ?i|a i)(?:\s+(?:line|please|now|real quick|quick|haha|lol|right now|for me|i guess))*$/.test(t)) return true;
  return AI_RE.test(t) || LINE_RE.test(t);
}
// A listing: name and kind (Google Maps or a search result).
function blockedListing(x) { return !!x && (blockedName(x.name) || blockedName(x.kind) || BAD_KIND.test(String(x.kind || '')) || blockedNumber(x.phone || x.number)); }

const SAY = "Dialjet can't call that line. ";
module.exports = { blockedNumber, blockedName, blockedListing, AI_NUMBERS, SAY };
