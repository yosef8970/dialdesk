'use strict';
// What every connector must look like (docs/ACCOUNTS-ARCHITECTURE.md, section 2).
//
//   id        unique name, like "alerts.zelle"
//   tier      "1A" (direct API) | "1B" (read-only aggregator) | "1C" (email alerts) | "2" (blind worker)
//   title     what the phone says, like "Zelle alerts"
//   scopes    ["read"] only. There is no send, pay or transfer.
//   sensitive true: the confirmation PIN is needed first
//   needsSetup true: one-time setup on the website comes first
//   list(ctx) and detail(ctx, id): read-only, short spoken summaries
//
// ctx is all a connector gets: { vault, fetch, log, now, settings }.

const TIERS = ['1A', '1B', '1C', '2'];
const FORBIDDEN = ['send', 'pay', 'transfer', 'withdraw', 'move', 'login', 'write'];

function check(c) {
  const why = [];
  if (!c || typeof c !== 'object') return ['not an object'];
  if (!/^[a-z0-9]+(\.[a-z0-9-]+)*$/.test(String(c.id || ''))) why.push('id');
  if (!TIERS.includes(c.tier)) why.push('tier');
  if (typeof c.title !== 'string' || !c.title || c.title.length > 40) why.push('title');
  if (!Array.isArray(c.scopes) || c.scopes.some((x) => x !== 'read') || !c.scopes.length) why.push('scopes must be ["read"]');
  if (typeof c.list !== 'function') why.push('list');
  for (const f of FORBIDDEN) if (typeof c[f] === 'function') why.push(`no ${f}()`);
  return why;
}

module.exports = { check, TIERS };
