'use strict';
// Emergencies (owner, T32): caught first, on every screen. Dialjet says to
// hang up and dial 9 1 1. It offers a local line (Hatzalah, Shomrim,
// Chaverim) only when the owner saved and checked that number on his
// website. It never finds an emergency number from a search.

const KEY = 'emergency-lines';
const LINES = [
  ['hatzalah', 'Hatzalah', /\b(hatzalah|hatzolah|hatzala|hatzola|hatzoloh|hatsalah|hatsala|hotzalah|hatzalla)\b/],
  ['shomrim', 'Shomrim', /\b(shomrim|shomrem)\b/],
  ['chaverim', 'Chaverim', /\b(chaverim|chaveirim|haverim)\b/],
  // Bereavement lines (owner's checked directory, Dec 27): not 911.
  ['misaskim', 'Misaskim', /\b(misaskim|misaskem)\b/],
  ['cse', 'Chesed Shel Emes', /\bchesed shel emes\b/],
];
const OTHER = /\b(ambulance|emergency|nine one one|9 ?1 ?1|police|cops|poison control|poison|poisoned|paramedics?|heart attack|can t breathe|cannot breathe|not breathing|overdose|stroke|choking|bleeding badly|unconscious|fainted|passed out|collapsed|not responding|chest pains?|seizure|having a seizure|can t wake (?:him|her|them)|fell and can t get up|bleeding a lot|allergic reaction|stopped breathing|isn t breathing|smell (?:of )?gas|gas leak|car accident|bad accident|been in an accident|hit by a car|broke into (?:my|our|the) (?:house|home|apartment|car)|someone is breaking in|break ?in at|swallowed (?:pills|poison|bleach|medicine|a battery|batteries)|drowning|can ?t find my (?:child|son|daughter|kid)|missing child)\b|\bfire\b(?! ?(?:station|place|places|works|wood|island|pit|truck toy|sale|drill))/;

// How the phone often mishears them (the owner's dictionary), only after
// "call", "I need" and the like, so "hot salad" alone stays food.
const HEARD = [
  ['hatzalah', /^(?:please )?(?:call|get|i need|we need|need|send|connect me to|contact|i want|roof on|ruf on|rough on)\s+(?:the |a )?(?:hot salad|hat salad|hot sala|hat sala|had zal ah|hatz olla|hot zolla|hats a la|hot salah|hot solo)\b/],
  ['shomrim', /^(?:please )?(?:call|get|i need|we need|need|send|connect me to|contact|i want|roof on|ruf on|rough on)\s+(?:the )?(?:show rim|show me rim|shower rim|shroom rim|show rem|show room)\b/],
  ['chaverim', /^(?:please )?(?:call|get|i need|we need|need|send|connect me to|contact|i want|roof on|ruf on|rough on)\s+(?:have a rim|have rim|have a rem|cavern|hovering)\b/],
];
function norm(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }

// What was said, if it is about an emergency. On a dictation screen (an
// email or a reply), only a plain request counts ("call Hatzalah",
// "I need an ambulance", "emergency"), so a letter can mention a fire.
function detect(speech, { dictating = false } = {}) {
  const t = norm(speech);
  if (!t) return null;
  let line = LINES.find(([, , re]) => re.test(t));
  if (!line) {
    const lead = t.replace(/^(?:(?:um|uh|so|okay|ok|alright|hey|listen|actually|quick question|you know|wait a second|wait a 2nd|a second|a 2nd|a sec|wait|please)\s+)+/, '');
    const h = HEARD.find(([, re]) => re.test(lead));
    if (h) line = LINES.find(([k]) => k === h[0]);
  }
  const hit = line || OTHER.test(t);
  if (!hit) return null;
  if (dictating && !/^(?:please )?(?:(?:call|get|i need|we need|need|send|help|connect me to)\b.{0,30})?(?:hatzalah|hatzolah|hatzala|hatzola|shomrim|chaverim|an? ambulance|the police|police|emergency|9 ?1 ?1|nine one one)(?: please| now)?$/.test(t)) return null;
  return { line: line ? line[0] : '', name: line ? line[1] : '' };
}

function usNumber(v) {
  const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? '+1' + d : '';
}

async function lines(store) {
  const v = store ? await store.get(KEY).catch(() => null) : null;
  const out = {};
  for (const [k] of LINES.slice(0, 3)) if (v && v[k] && usNumber(v[k].n) && v[k].ok) out[k] = { n: usNumber(v[k].n), ok: true };
  return out;
}
async function save(store, v) {
  const out = {};
  for (const [k] of LINES.slice(0, 3)) if (v[k] && usNumber(v[k].n) && v[k].ok) out[k] = { n: usNumber(v[k].n), ok: true };
  await store.set(KEY, out);
  return out;
}

const SAY = 'If this is an emergency, hang up now and dial 9 1 1.';

// "Locked out", "flat tire": Chaverim, not 911 (owner, D5e).
const ROAD = /\b(locked (my keys )?out|keys? locked in|lock(ed)? my keys in|flat tire|flat tyre|car (won'?t|will not|doesn'?t) start|dead battery|need a jump|jump start|boost my car|ran out of gas|out of gas)\b/;
function roadside(speech) { return ROAD.test(String(speech || '').toLowerCase()) ? { line: 'chaverim', name: 'Chaverim', road: true } : null; }

module.exports = { roadside, KEY, LINES, detect, lines, save, usNumber, SAY };
