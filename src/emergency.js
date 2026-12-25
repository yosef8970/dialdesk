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
];
const OTHER = /\b(ambulance|emergency|nine one one|9 ?1 ?1|police|cops|poison control|poison|poisoned|paramedics?|heart attack|can t breathe|cannot breathe|not breathing|overdose|stroke|choking|bleeding badly|unconscious)\b|\bfire\b(?! ?(?:station|place|places|works|wood|island|pit|truck toy|sale|drill))/;

function norm(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }

// What was said, if it is about an emergency. On a dictation screen (an
// email or a reply), only a plain request counts ("call Hatzalah",
// "I need an ambulance", "emergency"), so a letter can mention a fire.
function detect(speech, { dictating = false } = {}) {
  const t = norm(speech);
  if (!t) return null;
  const line = LINES.find(([, , re]) => re.test(t));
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
  for (const [k] of LINES) if (v && v[k] && usNumber(v[k].n) && v[k].ok) out[k] = { n: usNumber(v[k].n), ok: true };
  return out;
}
async function save(store, v) {
  const out = {};
  for (const [k] of LINES) if (v[k] && usNumber(v[k].n) && v[k].ok) out[k] = { n: usNumber(v[k].n), ok: true };
  await store.set(KEY, out);
  return out;
}

const SAY = 'If this is an emergency, hang up now and dial 9 1 1.';

module.exports = { KEY, LINES, detect, lines, save, usNumber, SAY };
