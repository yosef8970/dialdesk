'use strict';
// Which words are the thing to buy, and is it a thing to buy at all (owner,
// Jan 1: "I want a minyan shacharis" went to shopping as an item; "I want
// great airbuds"; "I need something to get my fruit flies away"). Every
// "I want ..." used to be shopping. Now: a known item is looked up without
// the words around it, a problem becomes the thing that fixes it, words that
// sound like davening or another feature are asked about, and anything else
// that is not a known item is asked first, never just shopped for.

const { sound, soundApart } = require('./fixword');
const products = require('./products');

const norm = (s) => String(s || '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim();

// Things people buy that the grocery lists do not have. The last word of
// what he said ("bluetooth speaker") or the whole of it.
const GOODS = new Set(`airbud earbud airpod headphone headset earphone earpiece charger cable adapter speaker microphone phone cellphone flip-phone case tablet laptop computer printer ink toner keyboard mouse monitor screen usb flashdrive hard-drive router modem battery powerbank camera tripod radio clock watch timer alarm calculator projector scanner shredder typewriter
lamp flashlight lantern bulb nightlight extension-cord cord power-strip surge-protector plug outlet fan heater humidifier dehumidifier purifier conditioner thermostat vacuum mop broom dustpan bucket squeegee duster sponge brush plunger hamper hanger ironing-board iron steamer clothesline clothespin
blender mixer toaster oven microwave kettle urn hotplate plata crockpot slow-cooker pressure-cooker air-fryer griddle grill juicer processor grinder scale thermometer pot pan skillet wok lid colander strainer peeler grater spatula ladle whisk tongs knife fork spoon cutlery tray platter pitcher mug thermos lunchbox container canister bin basket rack shelf organizer opener corkscrew
bed mattress pillow pillowcase sheet blanket comforter quilt duvet towel curtain blind shade rug carpet mat chair table desk couch sofa recliner stool bench dresser bookcase cabinet drawer mirror frame crib bassinet stroller carseat highchair playpen pack-n-play bouncer swing walker gate monitor diaper wipe bottle pacifier bib formula onesie
shirt pants skirt dress suit jacket coat sweater cardigan vest robe pajama nightgown sock stocking tights hosiery undershirt shoe boot sneaker slipper sandal crocs glove mitten scarf hat cap yarmulke kippah beret snood tichel sheitel wig belt tie bowtie cufflink button zipper apron umbrella raincoat poncho bag backpack briefcase suitcase luggage duffel wallet purse tote keychain glasses sunglasses jewelry necklace bracelet earring ring
hammer screwdriver drill wrench plier saw tape-measure ruler level nail screw bolt anchor hook glue caulk tape duct-tape sandpaper paint paintbrush roller ladder toolbox lock padlock key lockbox doorbell doorknob hinge faucet showerhead toilet-seat hose sprinkler nozzle shovel rake hoe pruner mower trimmer blower wheelbarrow planter seed fertilizer mulch soil tarp rope chain bungee zip-tie wire
fruit-fly-trap mousetrap trap repellent bug-spray zapper swatter netting insecticide roach-bait ant-bait
pen pencil marker crayon highlighter eraser sharpener stapler staple notebook binder folder envelope stamp label sticker scissors tape-dispenser whiteboard chalk paper notepad calendar planner gift-wrap ribbon card balloon candle
toy doll lego puzzle game blocks ball bike bicycle tricycle scooter helmet skate sled kite truck train-set magna-tiles playdough slime trampoline swing-set pool float goggles
shampoo conditioner soap bodywash lotion cream sunscreen deodorant toothbrush toothpaste floss mouthwash razor shaver clipper hairdryer straightener curler comb hairbrush bandage band-aid gauze ointment tylenol advil motrin vitamin supplement heating-pad ice-pack brace crutch cane wheelchair blood-pressure-monitor inhaler nebulizer earplug mask sanitizer tissue
tefillin tallis tzitzis mezuzah siddur sefer seforim chumash machzor menorah candlestick havdalah-set kiddush-cup becher besamim challah-cover challah-board esrog lulav sukkah schach shofar dreidel megillah gragger negel-vasser washing-cup yahrzeit-candle
tire wiper antifreeze motor-oil jumper-cable jack car-seat-cover air-freshener windshield-fluid dashcam phone-holder phone-mount
tent sleeping-bag cooler grill-cover charcoal lighter match firewood folding-chair canopy`.split(/\s+/).flatMap((w) => [w.replace(/-/g, ' '), w.replace(/-/g, ' ').replace(/(?:([^s])|(ss|sh|ch|x))$/, (m) => (/(?:ss|sh|ch|x)$/.test(w) ? m + 'es' : m + 's'))]));
const one = (w) => w.replace(/ies$/, 'y').replace(/([sxz]|sh|ch)es$/, '$1').replace(/([^s])s$/, '$1');

// Words about a thing, not the thing.
const PRAISE = 'really|very|super|so|extra|pretty|great|good|nice|best|better|perfect|amazing|excellent|decent|fantastic|wonderful|awesome|beautiful|gorgeous|quality|high quality|good quality|top quality|reliable|solid|fancy|cheap|cheaper|cheapest|inexpensive|affordable|reasonable|new|brand new|strong|sturdy|comfortable|certain|specific|particular|normal|regular|simple|basic|proper|real|favorite|geshmak|geshmake|gute|heimish|heimishe';
const LEAD = new RegExp(`^(?:(?:one of (?:those|these|the)|(?:a )?(?:couple|few|bunch|kind|type|sort|pair) of|a|an|the|some|any|my|one|few|couple|those|these|another|um|uh|like|maybe|please|just|also|${PRAISE})\\s+)+`);
const TAIL = /\s+(?:please|thanks|thank you|quickly|today|tomorrow|tonight|right now|now|asap|soon|already|if (?:you can|possible)|for (?:me|us|myself|a good price|cheap|(?:my|the) (?:wife|husband|kids?|son|daughter|mother|father|parents|house|home|car|baby|family|kitchen|office|room))|in (?:my|the) house|(?:that|which) (?:(?:is|are)|'?s) (?:not (?:so |too |that |very )?\w+|\w+)|that (?:works?|lasts?|will last|will work|do(?:es)?(?:n'?t| not) (?:break|cost (?:a lot|much|too much)|fall apart))(?: (?:well|good|long|a long time))?|with good reviews|on sale|online|somewhere|or something|and stuff|you know)$/;
const WANT = /^(?:(?:um|uh|hi|hello|hey|okay|ok|so|listen|please|yes|yeah|can you|could you|can i|may i|i think|i was wondering if you can|dialjet)\s+)*(?:i(?:'?m| am)? (?:want|need|wanna|would like|'?d like|like|gotta|have to|must|want to|need to|am)?\s*(?:(?:to )?(?:buy|order|get|purchase|find|look(?:ing)? (?:up|for|to buy)|shop(?:ping)? for|search(?:ing)? for|in need of)(?: me)?)?|we (?:need|want|are out of|ran out of)(?: to (?:buy|order|get))?|i(?:'?m| am) (?:looking for|out of|in need of)|(?:buy|order|get|find|shop for|search for|look up|looking for|show)(?: me)?|how much (?:is|are|does|do|for)|(?:what(?:'s| is| are) )?(?:the )?(?:best )?price (?:of|for)|where can i (?:get|buy|find)|do (?:you|they) (?:have|sell)|add|put)\s+/;
const wanted = (s) => WANT.test(norm(s));

// A problem, said any way, and the thing that fixes it.
const AWAY = /\b(?:clogg?ed|stuffed|against|dry|polish|away|out|rid|kill|kills|stop|stops|stopping|keep|keeps|against|catch|trap|remove|removes|removing|clean|cleans|fix|fixes|help|helps|helping|for|from|problem|infestation|full of|too many|so many|all over|everywhere|bothering)\b/;
const FIX = [
  [/\bfruit ?fl(?:y|ys|ies|ie|ights?)\b|\bgnats?\b/, 'fruit fly trap', 'fruit flies'], [/\b(?:house ?)?fl(?:ys|ies)\b/, 'fly trap', 'flies'], [/\bmosquito(?:e?s)?\b/, 'mosquito repellent', 'mosquitoes'],
  [/\b(?:mouse|mice)\b(?! ?pad)/, 'mouse trap', 'mice'], [/\brats?\b/, 'rat trap', 'rats'], [/\b(?:cock)?roach(?:es)?\b|\bwater ?bugs?\b/, 'roach killer', 'roaches'], [/\bants?\b/, 'ant traps', 'ants'],
  [/\bbed ?bugs?\b/, 'bed bug spray', 'bed bugs'], [/\bmoths?\b/, 'moth traps', 'moths'], [/\bspiders?\b/, 'spider killer', 'spiders'], [/\b(?:bees?|wasps?|hornets?)\b/, 'wasp and hornet spray', 'bees and wasps'], [/\bbugs?\b|\binsects?\b/, 'bug spray', 'bugs'],
  [/\blice\b/, 'lice treatment', 'lice'], [/\b(?:clogg?ed|stuffed|blocked) (?:up )?(?:drain|sink|tub|shower)\b|\b(?:drain|sink|tub) (?:is |that is |that's )?(?:clogg?ed|stuffed|blocked)\b|\bunclog\b.*\b(?:drain|sink|tub)\b/, 'drain cleaner', 'a clogged drain'],
  [/\b(?:clogg?ed|stuffed|blocked) (?:up )?toilet\b|\btoilet (?:is |that is |that's )?(?:clogg?ed|stuffed|blocked)\b|\bunclog\b.*\btoilet\b/, 'toilet plunger', 'a clogged toilet'],
  [/\bmold\b|\bmildew\b/, 'mold remover', 'mold'], [/\brust\b/, 'rust remover', 'rust'], [/\blime ?scale\b|\bhard water\b/, 'limescale remover', 'limescale'],
  [/\b(?:carpet|rug)\b.*\bstains?\b|\bstains?\b.*\b(?:carpet|rug|couch|sofa)\b/, 'carpet stain remover', 'a carpet stain'], [/\b(?:stains?|spots?)\b/, 'stain remover', 'stains'], [/\bwrinkles?\b|\bwrinkled\b/, 'wrinkle release spray', 'wrinkles'],
  [/\b(?:bad )?(?:smells?|odou?rs?|stinks?|stinky)\b/, 'odor eliminator', 'a bad smell'], [/\bgrease\b|\bgreasy\b/, 'degreaser', 'grease'], [/\bpet hair\b|\blint\b/, 'lint roller', 'lint'],
  [/\b(?:squeak|squeaky|creaky|squeaking)\b/, 'WD-40', 'a squeak'], [/\bdraft\b|\bcold air\b.*\b(?:door|window)\b/, 'door draft stopper', 'a draft'], [/\bleaky? (?:pipe|faucet)\b|\b(?:pipe|faucet) (?:is )?(?:leaking|leaks)\b/, 'plumber tape', 'a leak'],
  [/\b(?:ice|snow) on (?:the |my )?(?:steps|driveway|sidewalk|walkway)\b|\bmelt (?:the )?ice\b|\bslippery (?:steps|ice)\b/, 'ice melt', 'ice'], [/\bstatic\b/, 'dryer sheets', 'static'],
  [/\b(?:snor(?:e|es|ing))\b/, 'snoring aid', 'snoring'], [/\bblock (?:out )?(?:the )?noise\b|\bnoise\b/, 'ear plugs', 'noise'], [/\bdry (?:hands|skin)\b/, 'hand cream', 'dry skin'], [/\bdry air\b/, 'humidifier', 'dry air'], [/\bchapped lips\b|\bdry lips\b/, 'lip balm', 'dry lips'], [/\bdandruff\b/, 'dandruff shampoo', 'dandruff'],
  [/\bsunburn\b/, 'aloe vera gel', 'a sunburn'], [/\bblisters?\b/, 'blister bandages', 'blisters'],
  [/\bopen (?:cans|a can)\b/, 'can opener', 'opening cans'], [/\bopen (?:wine|a (?:wine )?bottle|bottles)\b/, 'bottle opener', 'opening bottles'], [/\bhang (?:up )?(?:my |the |a )?(?:pictures?|frames?)\b/, 'picture hanging strips', 'hanging pictures'], [/\bhang (?:up )?(?:my |the )?(?:clothes|coats|shirts)\b/, 'hangers', 'hanging clothes'],
  [/\bcharge (?:up )?(?:my |the |a )?(?:cell ?)?phone\b/, 'phone charger', 'charging a phone'], [/\bkeep (?:my |the )?(?:food|coffee|soup|tea) (?:hot|warm)\b/, 'thermos', 'keeping food hot'], [/\bkeep (?:my |the )?(?:food|drinks?|soda) cold\b/, 'cooler', 'keeping drinks cold'],
  [/\bwarm (?:up )?(?:the |my )?(?:room|basement|house|office)\b/, 'space heater', 'warming a room'], [/\bcool (?:off |down )?(?:the |my )?(?:room|basement|house|office)\b/, 'fan', 'cooling a room'],
  [/\bglue (?:my |a |the )?(?:broken )?\w+ (?:back )?(?:together|back)\b|\bstick (?:two|things?) .*together\b/, 'super glue', 'gluing'], [/\b(?:measure|check) (?:my |the |a )?(?:fever|temperature)\b/, 'thermometer', 'checking a fever'], [/\b(?:measure|check) (?:my |the )?blood pressure\b/, 'blood pressure monitor', 'blood pressure'],
  [/\bwash (?:the |my )?(?:windows?|mirrors?|glass)\b|\bclean (?:the |my )?(?:windows?|mirrors?|glass)\b/, 'glass cleaner', 'windows'], [/\b(?:clean|wash|scrub) (?:the |my )?toilets?\b/, 'toilet bowl cleaner', 'toilets'], [/\b(?:clean|wash|mop) (?:the |my )?floors?\b/, 'floor cleaner', 'floors'], [/\b(?:clean|scrub) (?:the |my )?oven\b/, 'oven cleaner', 'the oven'], [/\b(?:clean|polish) (?:the |my )?silver\b|\btarnish(?:ed)?\b/, 'silver polish', 'silver'],
];
// "Something to get my fruit flies away". A bare name ("mouse") is not a problem.
const THING = /\b(?:something|anything|stuff|a thing|thing|what can i|what do i|how (?:do|can) i|get rid|get(?:ting)? .{2,30} (?:away|out|off)|keep .{2,30} (?:away|out|off)|kill|i have (?:a |an |so many |too many |lots of |a lot of )?)\b/;
function problem(said) {
  const t = norm(said);
  if (/\b(?:get|go|drive|walk|directions) to\b(?! (?:get|kill|stop|keep|clean|remove|fix|help|open|make))/.test(t)) return null;
  if (!THING.test(t) || !(AWAY.test(t) || /\bi have\b/.test(t) || /\bto\b/.test(t))) return null;
  if (/\b(?:doctor|dentist|exterminator|plumber|number|call|hospital|hatzol?ah?|weather|directions|shiur|email|appointment|remind)\b/.test(t)) return null;
  for (const [re, item, what] of FIX) if (re.test(t)) return { item, what };
  return null;
}

// The thing itself, without the words around it.
function strip(said) {
  let t = norm(said), was;
  do { was = t; t = t.replace(WANT, ''); } while (t !== was && t);
  const whole = t;
  do {
    was = t;
    // "Great Value milk", "Old Spice", "New York cream cheese": the brand
    // keeps its words.
    const bare = t.replace(/^(?:one of (?:those|these)|a|an|the|some) /, ''), b = / /.test(bare) && products.split(bare).brand;
    if (listed(bare) || (b && b.name.includes(' ') && LEAD.test(bare))) { t = bare.replace(listed(bare) ? /$^/ : TAIL, '').trim(); continue; }
    t = t.replace(LEAD, '').replace(TAIL, '').trim();
  } while (t !== was && t);
  return t || whole;
}

const isGood = (t) => GOODS.has(t) || GOODS.has(one(t));
const numbered = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|dozen|half|pack|packs|box|boxes|bag|bags|bottle|bottles|can|cans|case|cases|size|large|small|medium|of|inch|ounce|oz|gallon|pound|for|with|and|without)$/;
// A thing the lists know. how: 'all' every word is a shopping word, 'some'
// its main word is, '' not known.
function known(item) {
  const t = norm(item), w = t.split(' ').filter(Boolean);
  if (!w.length || (!isGood(t) && w.every((x) => numbered.test(x)))) return '';
  const good = (x) => isGood(x) || WORD().has(x) || WORD().has(one(x));
  const end = isGood(t) || isGood(w[w.length - 1]) || (w.length > 1 && isGood(w.slice(-2).join(' ')));
  if (w.length === 1 && !end && !listed(t) && !products.isBrand(t)) return '';
  if (products.known(t) || end || (w.length > 1 && /^(?:for|with)$/.test(w[1]) && good(w[0]))) return w.every((x) => numbered.test(x) || good(x)) ? 'all' : 'some';
  const head = t.split(/ (?:for|with) /)[0];
  return head.length < t.length && known(head) ? 'some' : '';
}
const endGood = (t) => { const w = norm(t).split(' '); return isGood(w[w.length - 1]) || /^(?:mix|snack|snacks|chips|crackers|sauce|seasoning)$/.test(w[w.length - 1]); };
// On the lists by its whole name.
let LS = null;
function listed(t) { if (!LS) { LS = new Set(); try { const d = require('./shop-data'); for (const i of [...d.all, ...d.top, ...d.everyday]) LS.add(norm(i)); } catch { /* none */ } } const x = norm(t); return LS.has(x) || LS.has(one(x)) || LS.has(x + 's'); }
let SN = null;
// "Get me Pizza Plus" is that store.
function aStore(t) { if (!SN) { SN = new Set(); try { for (const x of require('./localdata').stores()) SN.add(norm(Array.isArray(x) ? x[0] : x.name)); } catch { /* none */ } } return SN.has(norm(t)); }
let WD = null;
function WORD() {
  if (WD) return WD;
  WD = new Set(require('./shop/spell').WORDS);
  for (const g of GOODS) for (const w of g.split(' ')) WD.add(w);
  try { const c = new Map(); const d = require('./shop-data'); for (const i of [...d.top, ...d.everyday]) for (const w of norm(i).split(' ')) c.set(w, (c.get(w) || 0) + 1); for (const [w, n] of c) if (n >= 2 && w.length > 2) WD.add(w); } catch { /* none */ }
  return WD;
}

// ---- words that sound like another feature ----
// [what he meant, in his words; how it is said back; the words it sounds like]
const TOPICS = [
  ['when is shacharis', 'Shacharis', ['shacharis', 'shachris', 'shacharit', 'shachrit']], ['when is mincha', 'Mincha', ['mincha', 'minchah', 'minche']], ['when is maariv', 'Maariv', ['maariv', 'mayriv', 'arvit']],
  ['find me a minyan', 'a minyan', ['minyan', 'minyen', 'minyanim']], ['when is shkia', 'shkia', ['shkia', 'shkiya', 'shkiah']], ['zmanim', 'zmanim', ['zmanim', 'zemanim']], ['candle lighting', 'candle lighting', ['candle lighting', 'licht bentching', 'hadlakas neiros']],
  ['weather', 'the weather', ['weather', 'weather forecast']], ['my emails', 'your emails', ['my emails', 'my email']], ['find a gemach', 'a gemach', ['gemach', 'gemachs']], ['find a shul', 'a shul', ['a shul']],
  ['call a taxi', 'a taxi', ['a taxi', 'car service']], ['news', 'the news', ['the news']], ['directions', 'directions', ['directions']],
];
let TS = null;
const topics = () => TS || (TS = TOPICS.flatMap(([say, name, ws]) => ws.map((w) => ({ say, name, s: sound(w.replace(/ /g, '')), n: w.split(' ').length }))));
// The feature his words sound like: { say, name, d } or null. Words that are
// themselves things to buy ("mint", "can") do not count alone.
const MINYAN = /^(?:minion|minyon|minions|million|minyan|minian|mignon|menu|mini|union|onion|opinion|mean|minute)$/;
function topic(said) {
  const w = norm(said).replace(WANT, '').split(' ').filter((x) => x && !/^(?:a|an|the|some|please|for|to|uh|um|and|of)$/.test(x));
  let best = null;
  for (let i = 0; i < w.length; i++) for (let n = 1; n <= 3 && i + n <= w.length; n++) {
    const part = w.slice(i, i + n), s = sound(part.join(''));
    if (s.length < 4) continue;
    const allThings = part.every((x) => WORD().has(x));
    for (const t of topics()) {
      if (Math.abs(s.length - t.s.length) > 3) continue;
      const d = soundApart(s, t.s, 0.34) + (allThings ? 0.08 : 0);
      if (d <= (t.s.length <= 5 ? 0.26 : 0.34) && (!best || d < best.d - 0.02)) best = { say: t.say, name: t.name, d, prays: /^(?:when is|find me a m)/.test(t.say) };
    }
  }
  // "a million ...", "a minion ...": a minyan, when nothing nearer was heard.
  if (!best && /^(?:min|men|man|main|pin|mean|me) (?:an|yen|ion|in|any|on|none)$/.test(w.join(' '))) return { say: 'find me a minyan', name: 'a minyan', d: 0.24, prays: true };
  const first = w.find((x) => MINYAN.test(x));
  if (first && (!best || (best.name === 'a minyan'))) { if (w.length === 1 || !known(w.join(' '))) return { say: 'find me a minyan', name: 'a minyan', d: best ? best.d : 0.3, prays: true }; }
  // "minion shock race": the prayer, with the minyan heard before it.
  if (best && first && best.prays) best.d = Math.max(0, best.d - 0.1);
  return best;
}

// What the rules took for shopping, looked at again. null: leave it.
// { do:'shop', item } a clear item; { do:'check', item } ask if it is one;
// { do:'check', say, name } ask if he meant that; { do:'minyan' } plain.
const PRAY = /\b(?:minyan|minyanim|mincha|maariv|mayriv|shacharis|shachris|shacharit|daven|davening)\b/;
const SEFER = /\b(?:siddur|siddurim|sefer|seforim|book|poster|clock|tallis|tefillin|bag|cd|shirt|toy)\b/;
const prayer = (t) => (/\bmincha\b/.test(t) ? 'm' : /\bma[ay]r?iv\b/.test(t) ? 'a' : /\bshach/.test(t) ? 's' : 'n');
// Answers another rule gave to "I want to buy a mezuzah" or "what can I get
// for ants": shopping after all. Never ones about safety, money or people.
const OTHER = /^(?:minyan|zmanim|flights|find|directions|markets|nearby|weather|today|call|balance|ask|holiday|stock|cant|email|packages|money|secret)$/;
const BUY = /\b(?:buy|order|purchase|get|want|need|looking for|find me|i would like)\b/;
// Only when it is about having the thing, not a place, a time or a number.
const ELSE = /\b(?:when|what time|where is|number|phone number|call|near|nearby|in [a-z]+ (?:park|heights)|directions|store|stores|shop|restaurant|gemach|borrow|rent|open|closed|hours|weather|stock|flight|flights|bus|train|taxi|ride|news|how far|address|doctor|appointment|remind|email|emails|balance|bank)\b/;
function settle(said, it) {
  if (!it) return null;
  const guess = it.do === 'ask' && it.guess, t = norm(said);
  const was = it.do === 'shop' || guess;
  if (!was && !OTHER.test(it.do)) return null;
  if (it.do === 'minyan') {
    if (/\b(?:filet|fillet|fillay)\b/.test(t)) return { do: 'shop', item: 'filet mignon', sure: true };
    // The whole sentence is understood: nothing was misheard.
    if (require('./davenask').read(said)) return null;
    // "I want a shul": any shul near home, not one named "I want a".
    if (it.shul && /^(?:i|we)\b.*\b(?:a|an|any|want|need)$/.test(norm(it.shul))) return { do: 'minyan', prayer: it.prayer || 'n', place: 'home', sure: true };
    // "A minion shock race": the prayer heard wrong after it.
    if (it.prayer === 'n' && !it.shul && t.split(' ').some((w) => MINYAN.test(w)) && !/\bnext\b/.test(t) && (!it.place || it.place === 'home') && !isGood(strip(said)) && !listed(strip(said))) { const n = topic(t.split(' ').filter((w) => !MINYAN.test(w)).join(' ')); const c = n && { Shacharis: 's', Mincha: 'm', Maariv: 'a' }[n.name]; if (c) return { ...it, prayer: c, sure: true }; }
  }
  if (/\b(?:my|the|to|shopping|grocery) (?:list|cart)\b|\bmy orders?\b|\b(?:where|what|when|track|cancel|status)\b.*\borders?\b/.test(t)) return null;
  const p = problem(said);
  if (p && (was || it.do !== 'call' || /\bsomething\b/.test(t))) return { do: 'shop', item: p.item, why: p.what, sure: true };
  const item = it.do === 'shop' && it.item && !wanted(said) ? strip(it.item) : strip(said);
  // What is never sold here is refused where it always was, not asked about.
  try { if (require('./shop/plan').blocked(item)) return null; } catch { /* none */ }
  const k = known(item), exact = listed(item);
  if (!was) {
    // Another feature took it. A plain thing to buy, asked for as one.
    if (wanted(said) && BUY.test(t) && (!ELSE.test(t) || (exact && item.split(' ').length > 2)) && !PRAY.test(t) && k && (it.do !== 'call' || (isGood(item) || exact || endGood(item)) && !aStore(item)) && (exact || isGood(item) || (k === 'all' && !/^(?:nearby|cant|email|packages|money|secret)$/.test(it.do)) || (it.do === 'nearby' && item.split(' ').length > 1 && endGood(item)))) return { do: 'shop', item, sure: true };
    if (/^(?:find|weather|balance|email)$/.test(it.do) && wanted(said) && !ELSE.test(t)) { const n = topic(said); if (PRAY.test(t)) return { do: 'minyan', prayer: prayer(t), place: 'home', sure: true }; if (n && n.prays && (it.do !== 'find' || (/\bfind me\b/.test(t) && !/ in /.test(` ${item}`) && item.split(' ').length <= 3))) return { do: 'check', say: n.say, name: n.name }; }
    // "I want to buy tuesday crandish" has nothing to do with a balance.
    if (it.do === 'balance' && /\b(?:buy|order)\b/.test(t) && !/\b(?:balance|account|bank|money|checking|savings|credit|card)\b/.test(t)) return { do: 'check', item };
    return null;
  }
  if (PRAY.test(t) && !SEFER.test(t) && (it.do === 'shop' || wanted(said))) return { do: 'minyan', prayer: prayer(t), place: 'home', sure: true };
  if (it.do === 'shop' && !it.item && !(wanted(said) && (k || /\b(?:buy|order|purchase) \w/.test(t) && item && !/^(?:something|anything|stuff|things?|online|order|it|this|that|groceries|food|more)$/.test(item)))) return null;
  if (Array.isArray(it.items) && it.items.length > 1 && it.items.every((x) => known(strip(x)))) return null;
  const near = exact || isGood(item) ? null : topic(wanted(said) ? said.replace(/\bfor my (?:wife|husband|son|house|daughter)\b/gi, '') : item);
  const go = () => (it.do === 'shop' && item !== norm(it.item) ? { ...it, item, items: undefined, sure: true } : guess && wanted(said) ? { do: 'shop', item, sure: true } : null);
  if (near && near.prays && near.d <= (k === 'all' ? 0.24 : k ? 0.26 : 0.34)) return { do: 'check', say: near.say, name: near.name };
  // "I want to go to sleep" is not an item; "something for my back" has no
  // name yet: the assistant gives ideas.
  if (/^(?:to|go (?:to|home|out|there|back|sleep|away)|be|know|hear|talk|speak|listen|see|ask|tell|you|it|that|this|them|him|her|help|nothing|everything|what|when|where|why|how|who)$|^(?:to|go (?:to|home|out|there|back)|be|know|hear|talk|speak|listen|see|ask|tell|you|help|what|when|where|why|how|who) /.test(item) && !exact && !(k && products.split(item).brand)) return guess ? null : { do: 'check', item };
  if (/^(?:something|anything|somethings?|stuff|things?)\b/.test(item)) return guess ? null : { do: 'ideas', q: said };
  if (/\b(?:gift|present)s?\b/.test(item)) return null;
  if (k === 'all') return go();
  if (near && !near.prays && near.d <= (k ? 0.06 : 0.14)) return { do: 'check', say: near.say, name: near.name };
  if (k) return go();
  // Said as a thing to buy, and nothing known: asked.
  if (guess) return wanted(said) && /\b(?:buy|order|purchase|get me|get a|get some|looking for|find me a|would like a)\b/.test(t) && !ELSE.test(t) && item.split(' ').length <= 3 ? { do: 'check', item } : null;
  return { do: 'check', item };
}
// What is asked. { q }
function question(r, heard) {
  const h = String(heard || '').replace(/[.?!]+$/, '').slice(0, 80);
  if (r.name) return `I heard: ${h}. Did you mean ${r.name}? Say yes, or press 1. If not, just say it again.`;
  return `I heard: ${h}. Is ${r.item} something you want to buy? Say yes, or press 1. If not, just say it again.`;
}

// The answer to that question: 'yes', 'no', or { say } what he said instead
// ("no, challah", "not members, Pampers", "I said Shacharis").
function reply(text) {
  const t = norm(String(text || '').replace(/,/g, ' '));
  if (/^(?:(?:um|uh|oh) )?(?:yes|yeah|yep|yup|ya|yo|sure|correct|right|exactly|of course|ok|okay|that'?s (?:it|right|correct)|it is)(?: (?:yes|yeah|it is|i do|i did|please|sure|correct|right|exactly|that'?s (?:it|right|correct|what i (?:want|said|meant))|of course|thank you|thanks))*$/.test(t)) return 'yes';
  if (/^(?:(?:um|uh|oh) )?(?:no|nope|nah|neyn|nein|wrong|incorrect|not (?:at all|really|that|it|right))(?: (?:no|nope|it'?s? (?:is )?not|it isn'?t|i don'?t|i didn'?t(?: say that)?|that'?s (?:not (?:it|right|what i (?:want|said|meant))|wrong)|thank you|thanks|not that|wrong))*$/.test(t)) return 'no';
  let x = t.replace(/^(?:(?:no|nope|nah|sorry|wait|um|uh)\s+)+(?=\S)/, '');
  const m = x.match(/^not (?:a |an |the )?.+? (?:but|i (?:said|meant|mean|want)|it'?s|rather) (.+)$/) || (/,/.test(String(text)) && String(text).toLowerCase().match(/^(?:no,? )?not [^,]+, *(.+)$/)) || x.match(/^not (?:a |an |the )?\S+ (.+)$/);
  if (m) x = norm(m[1]);
  x = x.replace(/^(?:(?:i (?:said|meant|mean|was saying|asked for)|it'?s|it is|what i (?:said|meant) (?:is|was)|i'?m talking about)\s+)+(?:a |an |the |some )?/, '');
  return { say: x || t, changed: x !== t };
}

module.exports = { reply, listed, settle, question, strip, known, topic, problem, wanted, norm, GOODS, FIX, TOPICS, WORD };
