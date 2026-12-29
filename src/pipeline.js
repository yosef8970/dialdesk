'use strict';
// One understanding step for every spoken turn (owner, Part P1).
//   1. clean: lowercase, lead and tail words off (English and Yiddish).
//   2. correct: the owner's dictionary (src/speechfix.js, inside rules).
//   3. safety first: emergencies (src/emergency.js) and the global words
//      below win on every screen, before anything else.
//   4. the word rules, then the AI as a parser (src/intent.js understand).

const LEAD = /^(?:(?:um+|uh+|uhm+|er+|so|well|okay|ok|alright|all right|yeah|yes|hey|hi|listen|look|now|actually|wait(?: a (?:second|sec|2nd|minute))?|a (?:second|sec|2nd|minute)|hold on|also|and|you know|quick question|one more thing|real quick|nu|efsher|dial ?jet|please|excuse me)[\s,.!?]+)+/;
const TAIL = /(?:[\s,.!?]+(?:please|bees|thanks|thank you|now|ok|okay|real quick|dial ?jet))+[\s.!?]*$/;

// Common Yiddish wordings, turned into the English Dialjet understands
// (owner, P1 step 1). Longest first.
const YIDDISH = [
  [/\bvos iz der veter\b/g, 'what is the weather'], [/\bvos iz di nayes\b/g, 'what is the news'], [/\bvos far bills darf ich batsoln\b/g, 'what bills are due'],
  [/\bvos ken ich fregn\b/g, 'what can i ask'], [/\bvi kum ich tsu\b/g, 'directions to'], [/\bzog es noch amol\b/g, 'repeat'], [/\bgey tsurik\b/g, 'go back'],
  [/\bgib (?:mir )?a kuk (?:oyf|af)\b/g, 'check'], [/\bgib mir\b/g, 'give me'], [/\bder telefon numer\b/g, 'the phone number'], [/\btelefon numer\b/g, 'phone number'],
  [/\bleyent mir\b/g, 'read me'], [/\bkoyf mir\b/g, 'buy'], [/\bruf on\b/g, 'call'], [/\bhilf mir\b/g, 'help'], [/\bred shtiler\b/g, 'slower'], [/\blangsamer\b/g, 'slower'],
  [/\bshreib (.{2,40}?) (?:oyf|af) der list\b/g, 'add $1 to my list'], [/\bshreib es (?:oyf|af) der list\b/g, 'add it to my list'],
  [/\bven makht (?:men )?tsu ([a-z0-9' ]{2,40}?)(?=$| in )/g, 'when does $1 close'], [/\bkoyf\b/g, 'buy'], [/\bvifl gelt hob ich oysgegebn\b/g, 'how much did i spend'],
  [/\bhot ([a-z]+) mir geshikt an e ?mail\b/g, 'did $1 send me an email'],
  [/\bvu iz\b/g, 'where is'], [/\bvos iz\b/g, 'what is'], [/\bvi fil\b/g, 'how much'], [/\bhaynt\b/g, 'today'], [/\bmorgn\b/g, 'tomorrow'],
  [/\bmein(?:e)?\b/g, 'my'], [/\bfun\b/g, 'from'], [/\b(?:oyf|af)\b/g, 'on'], [/\bun\b/g, 'and'], [/\bnayes\b/g, 'news'], [/\bgelt\b(?! chanuka)/g, 'money'],
];
const YID_MARK = /\b(koyf|shreib|leyent|gib a kuk|vu iz|vos iz|haynt|mein|meine|oyf|ruf on|hilf mir|gey tsurik|zog es|veter|nayes|telefon|vi kum|vifl|ven makht|langsamer|shtiler|hot [a-z]+ mir geshikt)\b/;
function hasYiddish(t) { return YID_MARK.test(String(t || '').toLowerCase()); }
function yiddish(t) { let o = t; for (const [re, to] of YIDDISH) o = o.replace(re, to); return o; }

// How the phone often mishears everyday words (owner's caller dataset).
// Only fixes that cannot change a sentence that was heard right.
const MISHEARD = [
  // Davening words as the phone hears them (Dec 29, million test).
  [/\bmy (?:reave|reeve|reev|rev|ree of)\b/gi, 'maariv'], [/\bminnik on\b/gi, 'minyan in'], [/\bmint (?:ca|cha|kah|kuh)\b/gi, 'mincha'], [/\bplug (?:ha ?|a )?min(?:c?ha|ka)\b/gi, 'plag hamincha'],
  [/\b(when is|what time is|what's|whats|tell me|ven iz) plug\b/gi, '$1 plag'], [/\bfarm (?:a|uh) (?:sea|see|si)\b/gi, 'pharmacy'], [/^whether(?= (?:today|tomorrow|tonight|this|next|on|in|for|forecast)\b)/i, 'weather'], [/\btell me plug\b/gi, 'tell me plag'], [/\bsha (?:harris|haris|hairs)\b/gi, 'shacharis'],
  [/\bfemales?\b(?! (?:doctor|dentist|teacher|nurse|therapist|driver|tutor|lawyer|cousin|voice|staff))/gi, 'email'], [/\be[ -]mails?\b/gi, 'email'], [/\bodor\b/gi, 'order'],
  [/\b(?:go|get|guh|ga) ?mock\b|\bgemak\b|\bgame ach\b/gi, 'gemach'], [/\bshe ?ore\b(?= (?:line|lines|by phone))/gi, 'shiur'],
  // Yiddish heard as English words: "voss is dare better" (tester, Dec 28).
  [/\b(?:vos|voss|vaws|wus) (?:iz|is|es) (?:der|dare|dear|there) (?:veter|better|vetter|wetter|weather)(?! (?:haynt|heint|morgn|morgen))\b/gi, 'what is the weather'], [/\bto morrow\b/gi, 'tomorrow'], [/\blake wood\b/gi, 'lakewood'],
  [/\bcan sell\b/gi, 'cancel'], [/\bfind lights\b/gi, 'find flights'], [/\bbank ballads?\b/gi, 'bank balance'], [/\bnum ber\b/gi, 'number'],
  [/\bshe kia\b/gi, 'shkia'], [/\bmotzei sha ?bus\b/gi, 'motzei shabbos'], [/\bgut sha ?bus\b/gi, 'gut shabbos'], [/\bgood sha ?bus\b/gi, 'good shabbos'], [/\blick benching\b/gi, 'licht benching'], [/\bbefore (before|after)\b/gi, '$1'],
  [/\bdont\b/gi, "don't"], [/\bda (?=(?:list|last|call|hours|email|landlord|message|number|menu|results)\b)/gi, 'the '], [/[, ]+bees[.!?]*$/i, ' please'],
];
function misheard(text) { let o = String(text || ''); for (const [re, to] of MISHEARD) o = o.replace(re, to); return o; }

function clean(text) {
  let t = String(text || '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i++) {
    const n = t.replace(LEAD, '').replace(TAIL, '').trim();
    if (n === t || !n) break;
    t = n;
  }
  return yiddish(t.replace(/[.!?]+$/, '').trim());
}

// Words that only end the call: thanks, goodbye, gut Shabbos, a dank.
const BYE_WORD = /\b(good ?bye|bye( bye)?|speak (to you )?later|talk (to you )?later|that s all( for now)?|thats all( for now)?|that is all|all done|i m done|im done|i am done|gut shabbos|good shabbos|gut yom tov|good yom tov|gut voch|a gutten|have a good (day|night|one|shabbos|week)|a dank|shkoyach|yasher koach|see you|later)\b/;
const FILL = /\b(thanks|thank you( so much| very much)?|okay|ok|alright|all right|so|um|uh|you know|listen|actually|quick question|wait( a (second|sec|2nd))?|dial ?jet|that s|its|it s|for now|so much|very much|hey|that|is|it|great|perfect|good|and|a|i m|im|i am|have|day|done|bees|please)\b/g;

function command(text) {
  const t = clean(misheard(text)).replace(/[^a-z0-9' ]/g, ' ').replace(/'/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const words = t.split(' ');
  // Goodbye: only thanks and goodbye words in the sentence.
  if (/^(thanks |thank you )?(i m|im|i am) all set$|^that s it( thanks| thank you)?$|^nothing else( thanks)?$/.test(t)) return 'goodbye';
  if (BYE_WORD.test(t) && !t.replace(new RegExp(BYE_WORD.source, 'g'), ' ').replace(FILL, ' ').trim()) return 'goodbye';
  if (/^(main menu|go to (the )?main menu|start (over|again)|from the (beginning|top)|home menu)$/.test(t)) return 'main';
  if (words.length <= 10 && /\b(slow down|slower|too fast|speak lower|say that lower|more slowly|(?:repeat|say|read) (?:that|it)(?: again)? (?:lower|slowly|slow))\b/.test(t)) return 'slower';
  if (/^(forget it|never ?mind|cancel( that)?|stop)( i ll| i will) (handle|do) it myself$/.test(t)) return 'cancel';
  if (/^go back\b/.test(t) && words.length <= 9) return 'back';
  if (/^(don t do (that|it) )?cancel$/.test(t)) return 'cancel';
  if (/^repeat\b/.test(t) || /^say [a-z' ]{2,30} (message|number|address|hours) again$/.test(t)) return 'repeat';
  if (/^(go back|back|previous( menu)?|back up( one step)?|take me back( to (the|da) (list|last one|menu|results))?|go back to (the|da) (last one|list|menu|results)|back to [a-z ]{2,30} results|one step back)$/.test(t)) return 'back';
  if (/^(cancel|stop|never ?mind|forget (it|that)|cancel (that|it|this|my last request)|stop never ?mind|never ?mind cancel that|no stop|cancel that don t do it|cancel (the|my|that) (email|call|message|order|request)( (to|for) [a-z0-9 ]{2,40})?)$/.test(t)) return 'cancel';
  if (/^(i didn t (catch|hear) (that|it)|i did not (catch|hear) (that|it)) ?(repeat|say it again)?$/.test(t) || /^(go back )?i didn t hear the first one$/.test(t)) return 'repeat';
  if (/^(repeat( that| it| please)?|say (that|it) again|come again|what was that( number| again)?|pardon|huh|one more time|can you repeat( that)?|could you repeat( that)?)$/.test(t)) return 'repeat';
  if (words.length <= 10 && /\b(slow down|slower|too fast|speak lower|say that lower|more slowly)\b/.test(t)) return 'slower';
  if (words.length <= 8 && /\b(faster|speed up|too slow|hurry up|quicker)\b/.test(t) && !/\b(flight|route|way|delivery|shipping)\b/.test(t)) return 'faster';
  if (words.length <= 8 && /\b(louder|speak up|can t hear you|cannot hear you|too quiet)\b/.test(t)) return 'louder';
  if (/^help (what can you do|me)$|^what can you do$|^help what can i (say|ask)$/.test(t)) return 'help';
  if (/^(help|help me|i need help|what can i (say|do|ask)( on| on dial ?jet| here)?|how does (this|dial ?jet) work|what are (my|the) (choices|options)|what commands work|what do i say|options|i m lost|i am lost)$/.test(t)) return 'help';
  if (/^((a |an |the )?(operator|representative|real person|human|live agent|agent)|(talk|speak) to (a |an )?(person|human|operator|representative|agent))$/.test(t)) return 'operator';
  return null;
}

// What the phone does with a global word: the words the older handlers
// already know, so every screen keeps working the same way.
const SAY = { goodbye: 'goodbye', main: 'main menu', back: 'go back', cancel: 'cancel', repeat: 'repeat', slower: 'slower', faster: 'faster', louder: 'louder', help: 'help', operator: 'operator' };

// Everyday requests the word rules missed (owner's caller dataset, V7).
// Only called when the rules could not place the sentence.
function everyday(text) {
  const t = clean(text).replace(/[^a-z0-9' ]/g, ' ').replace(/'s (?=hours\b)/g, ' s ').replace(/'/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (/^what time is it( right)?( now)?( in [a-z ]{2,40})?$|^(what s|whats) the time( now)?$|^do you have the time$/.test(t)) return { do: 'clock' };
  if (/\b(where is|wheres|status of|is|track) my [a-z0-9 ]{0,30}order\b|\border status\b|\bmy last order\b|\bhas my order (shipped|come)\b|\bwhen (does|will) my order\b/.test(t)) return { do: 'orders' };
  const hrs = t.match(/^(?:what are|what s|whats|tell me)? ?(?:the )?([a-z0-9 ]{2,40}?)(?: s)? hours(?: in ([a-z ]{2,30}))?(?: today| tomorrow| on [a-z]+)?$/) || t.match(/^(?:when|what time) (?:does|do|is) ([a-z0-9 ]{2,40}?) (?:close|open|closing|opening)(?: in ([a-z ]{2,30}))?(?: today| tonight| tomorrow| on [a-z]+)?$/) || t.match(/^is ([a-z0-9 ]{2,40}?) open(?: now| today| tonight| on [a-z]+| motzei shabbos)?$/);
  if (hrs && !/^(they|it|that|he|she|them)$/.test(hrs[1])) return { do: 'nearby', what: hrs[1] + (hrs[2] ? ' in ' + hrs[2] : ''), hours: 1 };
  if (/\b(gold|silver|bitcoin|crypto|dow|nasdaq|s and p|s p 500|stock market|the market|markets|dollar to shekel|shekel|euro|oil price)\b/.test(t) && !/\b(buy|order|necklace|ring|jewelry)\b/.test(t)) return { do: 'markets' };
  const rp = t.match(/^reply to ([a-z ]{2,30}?) (?:saying|say|that|and say|tell (?:him|her|them))\b/) || t.match(/^reply to ([a-z ]{2,30}?) saying$/);
  if (rp) return { do: 'mailfrom', name: rp[1], reply: 1 };
  if (/^how (is|are) ([a-z ]{2,30}) doing( today| right now| now)?$/.test(t) && !/\b(you|my|he|she|they|it)\b/.test(t)) return { do: 'markets' };
  const PLACE_KIND = '(?:pharmacy|drug ?store|pizza(?: place| store| shop)?|pizzeria|store|stores|shop|restaurant|bakery|grocery(?: store)?|supermarket|hardware store|gas station|bank|atm|hospital|urgent care|dentist|doctor|post office|cafe|coffee shop|dry cleaner|cleaners|shoe store|barber|barbershop|laundromat|seforim store|judaica store|mikvah|mikva|car wash|toy store|bookstore|book store|florist|butcher|fish store|wig store|sheitel macher|tailor|optician|vet|library|park|playground|gym)';
  const pk = t.match(new RegExp('^(?:where is|where s|wheres|find|find me|is there|are there|any|need|i need|i m looking for|looking for|help me find|show me) (?:a |an |the |some )?((?:[a-z]+ ){0,2}' + PLACE_KIND + ')(?: (?:in|near|around|by) ([a-z0-9 ]{2,30}))?(?: open(?: now| today)?)?$'));
  if (pk) return { do: 'nearby', what: pk[1] + (pk[2] ? ' in ' + pk[2] : '') };
  const { st } = require('./speech-data');
  // A store name said alone, maybe with its town ("Bravo Pizza Lakewood").
  const bare = (x) => x.replace(/\b(kosher|inc|llc|corp|co|the|k)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const tb = bare(t);
  const { pl } = require('./speech-data');
  const towns = new Set(pl);
  let hit = null;
  for (const n0 of st) {
    const n = bare(n0);
    if (n.length < 3) continue;
    if (tb === n || tb.startsWith(n + ' ')) {
      const rest = tb.slice(n.length).trim().replace(/^(in|near|on|at) /, '');
      if (!rest || rest === 'please' || towns.has(rest) || (/^[a-z]+( [a-z]+)?$/.test(rest) && pl.some((x) => x === rest || x.startsWith(rest + ' ')))) { hit = n0; break; }
    }
  }
  if (!hit && tb.split(' ').length <= 2 && tb.length >= 4) hit = st.find((n) => bare(n).startsWith(tb + ' ') || bare(n) === tb);
  if (hit) return { do: 'nearby', what: t };
  return null;
}

// "That's all" alone also means "done adding" on a list screen; only a
// real goodbye word ("bye", "gut Shabbos", "speak later") ends the call
// there.
const STRONG_BYE = /\b(good ?bye|bye|speak (to you )?later|talk (to you )?later|gut shabbos|good shabbos|gut yom tov|good yom tov|gut voch|have a good (day|night|one|shabbos|week)|see you)\b/;
function strongBye(text) { return STRONG_BYE.test(clean(text).replace(/'/g, ' ')); }

module.exports = { clean, command, everyday, hasYiddish, strongBye, misheard, SAY };
