'use strict';
// The setup help for Claude and ChatGPT (/mcp in the owner's Worker).
const test = require('node:test');
const assert = require('node:assert/strict');
const { workerCode } = require('../src/worker-code');
const { mcpCode } = require('../src/mcp');
const GUIDE = require('../src/shop/guide');
const HOST = 'https://godialjet.com';

// The real Worker text, loaded as a module. Any fetch means it left the Worker.
async function worker(opt = { mcp: mcpCode(GUIDE, HOST) }) {
  const code = workerCode('https://dialdesk-1234.twil.io', '', opt);
  return (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))).default;
}
async function rpc(w, body, init = {}) {
  const real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('the helper reached the network'); };
  try {
    return await w.fetch(new Request(HOST + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body), ...init }), {}, {});
  } finally { globalThis.fetch = real; }
}
const ask = async (w, method, params) => (await rpc(w, { jsonrpc: '2.0', id: 1, method, params })).json();
const tool = async (w, name, args) => (await ask(w, 'tools/call', { name, arguments: args })).result;

test('mcp: connects, and every tool is read only with a title', async () => {
  const w = await worker();
  const init = (await ask(w, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result;
  assert.equal(init.protocolVersion, '2025-06-18');
  assert.equal((await rpc(w, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const { tools } = (await ask(w, 'tools/list')).result;
  assert.equal(tools.length, 4);
  for (const t of tools) {
    assert.ok(t.title && t.description && t.name.length <= 64);
    assert.deepEqual([t.annotations.readOnlyHint, t.annotations.destructiveHint, t.annotations.openWorldHint], [true, false, false]);
  }
});

test('mcp: the answers come from the homepage', async () => {
  const w = await worker();
  const text = async (n, a) => (await tool(w, n, a)).content[0].text;
  assert.match(await text('get_setup_step', { step: 1 }), /https:\/\/www\.twilio\.com\/try-twilio[\s\S]*Buy a phone number/);
  assert.match(await text('get_setup_step', { step: 2 }), /claude\.ai\/code[\s\S]*Techloq/);
  assert.match(await text('get_setup_step', { step: 3 }), /Write down your PIN/);
  assert.match(await text('get_setup_prompt', {}), /Please set up Dialjet for me[\s\S]*LESSONS\.md/);
  assert.match(await text('about_dialjet', {}), /Twilio \| Your phone number|Twilio \(https/);
  assert.match(await text('search_dialjet_help', { question: 'I forgot my PIN' }), /^What if I forget my PIN\?/);
  assert.match(await text('search_dialjet_help', { question: 'pause the line' }), /^How do I pause it\?/);
  assert.match(await text('search_dialjet_help', { question: 'zzzz' }), /No help text matches/);
  for (const [n, a] of [['about_dialjet', {}], ['get_setup_step', { step: 2 }], ['get_setup_prompt', {}]]) assert.doesNotMatch(await text(n, a), /<\/?[a-z]+[ >]|&(amp|lt|gt|quot);|click here|CopyPlease/);
});

test('mcp: bad requests get a clear answer', async () => {
  const w = await worker();
  assert.equal((await tool(w, 'get_setup_step', { step: 9 })).isError, true);
  assert.equal((await tool(w, 'search_dialjet_help', {})).isError, true);
  assert.equal((await ask(w, 'tools/call', { name: 'nope' })).error.code, -32602);
  assert.equal((await ask(w, 'nope')).error.code, -32601);
  assert.equal((await rpc(w, '{')).status, 400);
  assert.equal((await rpc(w, 'null')).status, 400);
  assert.equal((await rpc(w, 'x'.repeat(20001))).status, 413);
  assert.equal((await w.fetch(new Request(HOST + '/mcp'), {}, {})).status, 405);
  assert.equal((await w.fetch(new Request(HOST + '/mcp', { method: 'OPTIONS' }), {}, {})).status, 204);
});

test('mcp: other people\'s copies of the Worker do not have it', () => {
  assert.doesNotMatch(workerCode('https://dialdesk-1234.twil.io'), /\/mcp|about_dialjet/);
});

test('homepage: the Ask Claude and Ask ChatGPT buttons carry a typed question', () => {
  const links = [...GUIDE.matchAll(/href="(https:\/\/(?:claude\.ai\/new|chatgpt\.com\/)\?q=[^"]+)" target="_blank" rel="noopener"/g)].map((m) => new URL(m[1]));
  assert.equal(links.length, 4);
  for (const u of links) assert.match(u.searchParams.get('q'), /^Read https:\/\/godialjet\.com\/llms\.txt/);
});
