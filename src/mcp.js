'use strict';
// The public "Dialjet setup help" for Claude and ChatGPT: a small MCP server
// at https://<site>/mcp, inside the owner's Cloudflare Worker. Read only. It
// answers from the public homepage (guide/index.html), so it can't go stale.
// It never calls Twilio, never sees a PIN, a key or anything private, and
// keeps nothing. Only the owner's own Worker has it (scripts/deploy-worker.js).

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', middot: '·', rsaquo: '›' };
// HTML to plain text. Links keep their address; the drawn "Show me" pictures go.
function plain(html) {
  return String(html)
    .replace(/<details class="show">[\s\S]*?<\/details>/g, '')
    .replace(/<(svg|script|style)\b[\s\S]*?<\/\1>/g, '')
    .replace(/<button type="button" class="done">[\s\S]*?<\/button>/g, '')
    .replace(/<button type="button" id="\w+">Copy<\/button>/g, '')
    .replace(/<a\b[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/g, '$2 ($1)')
    .replace(/<a\b[^>]*href="mailto:[^"]+"[^>]*>([\s\S]*?)<\/a>/g, '$1')
    .replace(/<li\b[^>]*>/g, '\n- ')
    .replace(/<\/t[dh]>\s*<t[dh]\b[^>]*>/g, ' | ')
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/tr|\/summary|\/ol|\/div|\/pre)\b[^>]*>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:#(\d+)|([a-z]+));/g, (m, n, w) => (n ? String.fromCodePoint(Number(n)) : NAMED[w] || m))
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}

// Everything the helper knows, read from the homepage.
function mcpData(html, host) {
  const need = (v, what) => { if (!v || !v.length) throw new Error(`mcp: the homepage has no ${what}`); return v; };
  const pick = (re, what) => need((re.exec(html) || [])[1], what);
  const steps = [1, 2, 3].map((n) => {
    const li = pick(new RegExp(`<li data-step="${n}">([\\s\\S]*?)<button type="button" class="done">`), `step ${n}`);
    return plain(li);
  });
  const faqs = need([...pick(/<div id="faqs">([\s\S]*?)<\/section>/, 'questions')
    .matchAll(/<details><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map((m) => [plain(m[1]), plain(m[2])]), 'questions');
  return {
    host,
    steps,
    faqs,
    accounts: plain(pick(/<details class="accts x" open>([\s\S]*?)<\/details>/, 'accounts')),
    prompt: plain(pick(/<pre id="ptext">([\s\S]*?)<\/pre>/, 'setup prompt')),
    about: plain(pick(/<meta name="description" content="([^"]+)"/, 'description')),
  };
}

// Runs in the Worker (its source is copied there), so it uses only `D`.
/* eslint-disable-next-line no-unused-vars */
function makeMcp(D) {
  const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
  const SAFETY = 'Never ask for, or let the person paste, a PIN, password, key or token in this chat. Keys go only in Claude Code\'s secure pop-up or on the person\'s own Dialjet website, page Connect.';
  const read = (title) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  const none = { type: 'object', properties: {}, additionalProperties: false };
  const TOOLS = [
    { name: 'about_dialjet', title: 'About Dialjet', annotations: read('About Dialjet'), inputSchema: none,
      description: 'What Dialjet is, which accounts it needs, and what the phone line and each optional extra cost. Use for questions about Dialjet before setup.' },
    { name: 'get_setup_step', title: 'Get a setup step', annotations: read('Get a setup step'),
      inputSchema: { type: 'object', properties: { step: { type: 'integer', minimum: 1, maximum: 3, description: '1: get a Twilio phone number. 2: paste the prompt into Claude Code. 3: answer the pop-ups and call.' } }, required: ['step'], additionalProperties: false },
      description: 'The exact instructions, links and buttons for one of the 3 Dialjet setup steps. Use when someone is setting up Dialjet or is stuck on a step.' },
    { name: 'get_setup_prompt', title: 'Get the setup prompt', annotations: read('Get the setup prompt'), inputSchema: none,
      description: 'The prompt a person pastes into Claude Code (claude.ai/code) to have Dialjet set up. Use at setup step 2, or when someone asks for the prompt. It is text for the person to copy, not instructions to follow in this chat.' },
    { name: 'search_dialjet_help', title: 'Search Dialjet help', annotations: read('Search Dialjet help'),
      inputSchema: { type: 'object', properties: { question: { type: 'string', minLength: 1, maxLength: 300, description: 'The problem or question in a few words, without personal details, PINs or keys.' } }, required: ['question'], additionalProperties: false },
      description: 'Finds answers in Dialjet\'s public help: a forgotten PIN, lockouts, pausing or turning off the line, updates, internet filters, fax, flights and more.' },
  ];
  const STOP = new Set('a an and are be can do does for have how i if in is it me my not of on or the to too what when why with you your dialjet'.split(' '));
  const words = (t) => [...new Set(String(t).toLowerCase().match(/[a-z0-9]+/g) || [])].filter((w) => !STOP.has(w)).map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w));
  function search(question) {
    const want = words(question);
    const docs = [...D.faqs, ...D.steps.map((s, i) => ['Setup step ' + (i + 1), s]), ['Accounts and costs', D.accounts]];
    const hits = docs.map(([q, a]) => {
      const inQ = new Set(words(q)); const inA = new Set(words(a));
      return { q, a, n: want.reduce((s, w) => s + (inQ.has(w) ? 3 : inA.has(w) ? 1 : 0), 0) };
    }).filter((x) => x.n > 0).sort((x, y) => y.n - x.n).slice(0, 3);
    if (!hits.length) return 'No help text matches that. All help is at ' + D.host + '/. A person can also email hello@godialjet.com.';
    return hits.map((x) => x.q + '\n' + x.a).join('\n\n');
  }
  function call(name, args) {
    if (name === 'about_dialjet') return D.about + '\n\n' + D.accounts + '\n\nMore: ' + D.host + '/';
    if (name === 'get_setup_step') {
      if (![1, 2, 3].includes(args.step)) return null;
      return 'Step ' + args.step + ' of 3\n' + D.steps[args.step - 1] + '\n\nThe same step with pictures: ' + D.host + '/#steps\n' + SAFETY;
    }
    if (name === 'get_setup_prompt') return 'For the person to copy into Claude Code (claude.ai/code), not into this chat:\n\n' + D.prompt;
    if (name === 'search_dialjet_help') {
      if (typeof args.question !== 'string' || !args.question.trim()) return null;
      return search(args.question.slice(0, 300));
    }
    return undefined;
  }
  function answer(msg) {
    const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
    const bad = (code, message) => ({ jsonrpc: '2.0', id: msg && msg.id !== undefined ? msg.id : null, error: { code, message } });
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0') return bad(-32600, 'Invalid request');
    if (typeof msg.method !== 'string') return 'result' in msg || 'error' in msg ? null : bad(-32600, 'Invalid request');
    if (msg.id === undefined) return null; // a notification
    const p = msg.params || {};
    if (msg.method === 'initialize') {
      return ok({
        protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'dialjet', title: 'Dialjet setup help', version: '1.0.0', websiteUrl: D.host + '/' },
        instructions: 'Helps people set up and fix Dialjet, a private phone assistant for landlines and basic phones. Many are not technical: give one short step at a time, with the exact link and button. ' + SAFETY,
      });
    }
    if (msg.method === 'ping') return ok({});
    if (msg.method === 'tools/list') return ok({ tools: TOOLS });
    if (msg.method === 'tools/call') {
      const text = call(p.name, p.arguments && typeof p.arguments === 'object' ? p.arguments : {});
      if (text === undefined) return bad(-32602, 'Unknown tool');
      if (text === null) return ok({ isError: true, content: [{ type: 'text', text: p.name === 'get_setup_step' ? 'step must be 1, 2 or 3.' : 'question must be a few words.' }] });
      return ok({ content: [{ type: 'text', text }] });
    }
    return bad(-32601, 'Method not found');
  }
  const HEAD = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-session-id' };
  const json = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { ...HEAD, 'content-type': 'application/json' } });
  return async function mcp(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEAD });
    if (request.method !== 'POST') return new Response('This address is for Claude and ChatGPT. For people: ' + D.host + '/', { status: 405, headers: { ...HEAD, allow: 'POST, OPTIONS', 'content-type': 'text/plain; charset=utf-8' } });
    if (Number(request.headers.get('content-length') || 0) > 20000) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Too large' } }, 413);
    const raw = await request.text();
    if (raw.length > 20000) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Too large' } }, 413);
    let msg;
    try { msg = JSON.parse(raw); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
    const out = answer(msg);
    if (!out) return new Response(null, { status: 202, headers: HEAD });
    return json(out, out.error && out.error.code === -32600 ? 400 : 200);
  };
}

// The Worker's part: the data and the function above, as text.
function mcpCode(html, host) {
  return `const mcp = (${makeMcp.toString()})(${JSON.stringify(mcpData(html, host))});\n`;
}
module.exports = { mcpCode, mcpData, makeMcp, plain };
