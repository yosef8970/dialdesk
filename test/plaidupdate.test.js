'use strict';
// A6 (owner, Dec 23): Amex failed in Plaid update mode with INVALID_FIELD
// because investments were asked for a card issuer. Extras now follow what
// each bank offers; signing in again sends none; a refusal is retried once
// with none; Plaid's own message and code are shown.
const test = require('node:test');
const assert = require('node:assert');
const plaidLib = require('../src/connectors/plaid');

const INST = { 'access-amex': 'ins_10', 'access-robin': 'ins_54', 'access-chase': 'ins_56' };
const PRODUCTS = { ins_10: ['transactions', 'liabilities'], ins_54: ['transactions', 'investments'], ins_56: ['transactions', 'investments', 'liabilities'] };

function fake(seen, { refuse = false } = {}) {
  return async (url, init = {}) => {
    const path = String(url).replace(/^https:\/\/(?:sandbox|production)\.plaid\.com/, '');
    const body = JSON.parse(init.body || '{}');
    seen.push({ path, body });
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    const bad = (code, msg) => ({ ok: false, status: 400, json: async () => ({ error_code: code, error_type: 'INVALID_REQUEST', error_message: msg }) });
    if (path === '/item/get') return ok({ item: { institution_id: INST[body.access_token] } });
    if (path === '/institutions/get_by_id') return ok({ institution: { name: body.institution_id, products: PRODUCTS[body.institution_id] } });
    if (path === '/link/token/create') {
      if (refuse && body.additional_consented_products) return bad('INVALID_FIELD', 'additional_consented_products must be supported by the institution, access-production-abc123 was used');
      return ok({ link_token: 'link-1', hosted_link_url: 'https://hosted.plaid.com/1' });
    }
    return bad('NOT_ALLOWED', 'no');
  };
}
function memStore() {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), set: async (k, v) => { m.set(k, JSON.stringify(v)); }, del: async (k) => { m.delete(k); } };
}
const items = [{ id: 'i-amex', at: 'access-amex', name: 'American Express' }, { id: 'i-robin', at: 'access-robin', name: 'Robinhood' }, { id: 'i-chase', at: 'access-chase', name: 'Chase' }];

test('A6: a card issuer offers card statements only; an investments bank offers investments; cached', async () => {
  const seen = [];
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fake(seen) });
  const store = memStore();
  const p = await plaidLib.bankProducts({ plaid, store, items });
  assert.deepEqual(plaidLib.extrasFor(p['i-amex']), ['liabilities']);
  assert.deepEqual(plaidLib.extrasFor(p['i-robin']), ['investments']);
  assert.deepEqual(plaidLib.extrasFor(p['i-chase']), ['investments', 'liabilities']);
  const n = seen.length;
  await plaidLib.bankProducts({ plaid, store, items });
  assert.equal(seen.length, n, 'the second look comes from the cache');
  assert.equal(plaidLib.extrasFor(undefined), null);
});

test('A6: update mode sends only the extras asked; signing in again sends none', async () => {
  const seen = [];
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fake(seen) });
  await plaid.linkToken('o', 'access-amex', { extras: ['liabilities'] });
  assert.deepEqual(seen.pop().body.additional_consented_products, ['liabilities']);
  await plaid.linkToken('o', 'access-amex');
  const fix = seen.pop().body;
  assert.equal(fix.access_token, 'access-amex');
  assert.equal(fix.additional_consented_products, undefined, 'bankfix: no extras');
  await plaid.linkToken('o', 'access-amex', { extras: ['investments', 'bogus'] });
  assert.deepEqual(seen.pop().body.additional_consented_products, ['investments']);
});

test('A6: INVALID_FIELD in update mode is retried once with no extras, and says which extra the bank lacks', async () => {
  const seen = [];
  const logs = [];
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: fake(seen, { refuse: true }) });
  const r = await plaidLib.updateLink({ plaid, userId: 'o', item: items[0], extras: ['investments', 'liabilities'], log: (k, v) => logs.push([k, v]) });
  assert.equal(r.url, 'https://hosted.plaid.com/1');
  assert.deepEqual(r.dropped, ['investments', 'liabilities']);
  const creates = seen.filter((x) => x.path === '/link/token/create');
  assert.equal(creates.length, 2);
  assert.equal(creates[1].body.additional_consented_products, undefined);
  assert.equal(plaidLib.extrasSay(r.dropped), 'investments and card statements');
  assert.equal(logs[0][1].code, 'INVALID_FIELD');
  assert.match(logs[0][1].msg, /must be supported by the institution/);
  assert.doesNotMatch(JSON.stringify(logs), /access-production-abc123/, 'no token in the log');
  // With no extras there is nothing to drop: the error goes to the owner.
  const plaid2 = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error_code: 'INVALID_FIELD', error_message: 'bad field' }) }) });
  await assert.rejects(plaidLib.updateLink({ plaid: plaid2, userId: 'o', item: items[0], extras: [] }), (e) => e.code === 'INVALID_FIELD');
});

test('A6: each error code gets its own message; "did not answer" only for timeout and network', async () => {
  assert.equal(plaidLib.errorSay({ code: 'TIMEOUT' }), 'Plaid did not answer. Please try again in a minute.');
  assert.equal(plaidLib.errorSay({ code: 'NETWORK' }), 'Plaid did not answer. Please try again in a minute.');
  assert.match(plaidLib.errorSay({ code: 'MAX_ITEMS' }), /banks linked, the most allowed/);
  for (const [code, msg] of [['INVALID_FIELD', 'additional_consented_products is not supported'], ['ITEM_LOGIN_REQUIRED', 'the login details of this item have changed'], ['INSTITUTION_DOWN', 'This financial institution is not currently responding'], ['RATE_LIMIT_EXCEEDED', 'rate limit exceeded']]) {
    const t = plaidLib.errorSay({ code, plaidMsg: msg });
    assert.equal(t, `Plaid said: ${msg}. (Plaid code ${code})`);
    assert.doesNotMatch(t, /did not answer/);
  }
  assert.equal(plaidLib.errorSay({ code: 'X' }), 'Plaid said: Plaid could not do that. (Plaid code X)');
  // A real refusal from Plaid carries its message, without tokens or tags.
  const plaid = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error_code: 'INVALID_FIELD', display_message: null, error_message: '<b>bad</b> link-sandbox-1234abcd field' }) }) });
  await assert.rejects(plaid.linkToken('o', 'access-x', { extras: ['investments'] }), (e) => e.code === 'INVALID_FIELD' && e.plaidMsg === 'bbad/b [token] field');
  // A network failure is a network failure.
  const down = plaidLib.makePlaid({ clientId: 'c', secret: 's', mode: 'sandbox', fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  await assert.rejects(down.linkToken('o'), (e) => e.code === 'NETWORK' && plaidLib.errorSay(e) === 'Plaid did not answer. Please try again in a minute.');
});
