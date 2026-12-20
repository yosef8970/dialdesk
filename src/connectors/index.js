'use strict';
// The connector registry. The phone menu asks it for the enabled
// connectors; adding a service means adding a folder here, not editing
// the PIN check, the session code or the call routing.
//
// Enforced here, in code:
//  1. Kill switch: DIALDESK_KILL (whole line) or DIALDESK_ACCOUNTS_OFF.
//  2. Opt-in: a connector runs only if its id is in DIALDESK_CONNECTORS
//     (set on the website), e.g. ["alerts.zelle"].
//  3. Tier 2 also needs DIALDESK_TIER2=on. It is off.
//  4. Sensitive connectors need a fresh confirmation PIN (state.su).
//  5. Everything spoken is redacted (src/connectors/redact.js), and a test
//     fails the build if anything unsafe is left.
//  6. Read-only: the contract has no send, pay or transfer.
//  7. Connector output never goes to the AI.
//  8. Failure is said by voice. There is no hand-off to a person.

const { check } = require('./contract');
const { redact, unsafe } = require('./redact');
const { stepUpFresh } = require('../security');

const FAIL_SAY = 'I cannot reach that account right now. Please try again later.';

function parseList(v) {
  if (Array.isArray(v)) return v.map(String);
  try { const j = JSON.parse(v || '[]'); return Array.isArray(j) ? j.map(String) : []; } catch { return String(v || '').split(/[\s,]+/).filter(Boolean); }
}

function createRegistry({ env = {}, connectors = [], ctx = {}, now = () => Date.now(), log = () => {}, audit = () => {} } = {}) {
  const off = /^(1|on|true|yes)$/i.test(String(env.DIALDESK_KILL || '')) || /^(1|on|true|yes)$/i.test(String(env.DIALDESK_ACCOUNTS_OFF || ''));
  const optIn = parseList(env.DIALDESK_CONNECTORS);
  const tier2 = env.DIALDESK_TIER2 === 'on';
  const good = connectors.filter((c) => {
    const why = check(c);
    if (why.length) { log('connector-rejected', { id: String((c && c.id) || 'unknown').slice(0, 40) }); return false; }
    return true;
  });

  function enabled() {
    if (off) return [];
    return good.filter((c) => optIn.includes(c.id) && (c.tier !== '2' || tier2));
  }

  const clean = (t) => { const r = redact(String(t || '')).slice(0, 600); return unsafe(r) ? null : r; };

  async function run(id, state, fn) {
    const c = enabled().find((x) => x.id === id);
    if (!c) return { say: 'That account is not turned on.', ok: false };
    if (c.sensitive && !stepUpFresh(state, now())) return { stepUp: true, ok: false };
    audit('connector-use', { id: c.id });
    try {
      const out = await fn(c);
      return { ok: true, ...out };
    } catch (e) {
      log('connector-error', { id: c.id, kind: e && e.kind ? String(e.kind).slice(0, 30) : 'error' });
      return { say: FAIL_SAY, ok: false };
    }
  }

  async function list(id, state) {
    return run(id, state, async (c) => {
      const items = await c.list(ctx);
      return { items: (Array.isArray(items) ? items : []).slice(0, 20).map((x) => ({ id: String(x.id || '').slice(0, 60), say: clean(x.say) })).filter((x) => x.say) };
    });
  }

  async function detail(id, itemId, state) {
    return run(id, state, async (c) => {
      if (typeof c.detail !== 'function') return { say: 'There is nothing more about that.' };
      const d = await c.detail(ctx, itemId);
      return { say: clean(d && d.say) || 'There is nothing more about that.' };
    });
  }

  return { enabled, list, detail, titles: () => enabled().map((c) => c.title), off, FAIL_SAY };
}

module.exports = { createRegistry, parseList, FAIL_SAY };
