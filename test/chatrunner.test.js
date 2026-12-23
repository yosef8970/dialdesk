'use strict';
// The hidden chat browser (runner/chat-runner.js) against a fake chat widget
// whose menu is inside an iframe with a plain address (owner, Dec 23:
// Snapfish's menu was in a frame, and the phone said "needs a sign-in").
// Runs only where Playwright and its browser are installed (CI installs them).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

let pw = null;
try { pw = require('playwright'); } catch { /* not installed here */ }
let chrome = '';
try { chrome = pw ? pw.chromium.executablePath() : ''; } catch { chrome = ''; }
const fs = require('node:fs');
const ready = !!(pw && chrome && fs.existsSync(chrome));

const PAGE = `<!doctype html><html><body><h1>Shop</h1>
<button id="open" onclick="var f=document.createElement('iframe');f.src='/w';f.style='width:380px;height:520px';document.body.appendChild(f);this.remove()">Chat with us</button>
</body></html>`;
const WIDGET = `<!doctype html><html><body><p>Hi! How can we help you today?</p><div id="m">
<button onclick="pick(1)">Where is my Order</button>
<button onclick="pick(2)">Problem With My Order</button>
<button onclick="pick(3)">Something Else</button></div>
<script>
function pick(n){
  var m=document.getElementById('m');
  if(n===2){ m.innerHTML='<p>Would you like an agent?</p><button onclick="agent()">Yes! Connect to live agent</button><button>No thanks</button>'; }
}
function agent(){ document.getElementById('m').innerHTML='<p>Connecting you now.</p><textarea placeholder="Type your message"></textarea>'; }
</script></body></html>`;

function run(url, pick) {
  const mods = path.dirname(path.dirname(require.resolve('playwright')));
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(__dirname, '..', 'runner', 'chat-runner.js')], {
      env: { ...process.env, PROBE_URL: url, PROBE_PICK: pick, CHROME_PATH: chrome, NODE_PATH: [mods, process.env.NODE_PATH].filter(Boolean).join(path.delimiter) },
    });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    c.on('close', () => resolve(out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l))));
  });
}

test('chat menu inside an iframe: read as choices, the picked one is clicked, then the chat box is found (no sign-in claimed)', { skip: !ready && 'Playwright browser not installed', timeout: 120000 }, async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url.startsWith('/w') ? WIDGET : PAGE); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/support`;
  try {
    const log = await run(url, 'Problem With My Order|Yes! Connect to live agent');
    const steps = log.map((x) => x.step);
    const ch = log.filter((x) => x.step === 'probe-choices');
    assert.deepEqual(ch[0] && ch[0].opts, ['Where is my Order', 'Problem With My Order', 'Something Else'], JSON.stringify(log));
    assert.deepEqual(ch[1] && ch[1].opts, ['Yes! Connect to live agent', 'No thanks'], 'after the pick, only the new choices');
    assert.ok(steps.includes('found-box'), JSON.stringify(steps));
    assert.ok(!steps.includes('topic-login'), 'no sign-in was shown, so none is claimed');
  } finally { srv.close(); }
});
