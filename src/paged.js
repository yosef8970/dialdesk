'use strict';
// Long menus say 5 choices at a time. Every key keeps its number, so a
// caller who knows the key can press it before it is said; 9 says the rest,
// and 9 again goes back to the first ones.

const MAX = 5;

function splitPrompt(prompt) {
  const parts = (String(prompt).match(/[^.?]+[.?]/g) || []).map((p) => p.trim());
  const isChoice = (p) => /\bpress [0-8]\.$/.test(p);
  // The choices are the last run of "press N" sentences; before it is the
  // lead (which may hold its own "press 8"), after it the tail ("star").
  let end = parts.length;
  while (end > 0 && !isChoice(parts[end - 1])) end -= 1;
  let start = end;
  while (start > 0 && isChoice(parts[start - 1])) start -= 1;
  return { lead: parts.slice(0, start), choices: parts.slice(start, end), tail: parts.slice(end) };
}

// page 0: the lead, 5 choices, "For more, press 9." and the tail.
// page 1: the rest, the tail, and how to hear the first ones again.
function paged(prompt, page = 0) {
  const { lead, choices, tail } = splitPrompt(prompt);
  if (choices.length <= MAX) return String(prompt);
  if (!page) return [...lead, ...choices.slice(0, MAX), 'For more, press 9.', ...tail].join(' ');
  return ['More choices.', ...choices.slice(MAX), ...tail, 'To hear the first choices again, press 9.'].join(' ');
}

module.exports = { paged, splitPrompt, MAX };
