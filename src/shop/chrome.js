'use strict';
// The public pages' shared top bar and footer (the same as the homepage's),
// for the short article pages and the "page not found" page.
const { icon } = require('./theme');

const SECTIONS = [['/#menu', 'What it does'], ['/#cost', 'Cost'], ['/#steps', 'Setup'], ['/#safety', 'Safety'], ['/#faq', 'Questions']];

function topBar() {
  const links = SECTIONS.map(([h, t]) => `<a href="${h}">${t}</a>`).join('');
  return `<a class="skip" href="#main">Skip to main content</a>
<header class="bar"><div class="wrap">
<a class="mark" href="/"><img class="logo" src="/logo-192.png" width="32" height="32" alt="">Dialjet</a>
<nav class="links" aria-label="Sections">${links}</nav>
<a class="btn" href="/#steps">Start setup</a>
<details class="drawer"><summary aria-label="Menu">${icon('menu', 'ic i-open')}${icon('close', 'ic i-close')}</summary>
<nav aria-label="Sections, menu">${links}<a href="/#steps">Start setup</a></nav></details>
</div></header>`;
}

function footer(pages) {
  return `<footer class="foot"><div class="wrap">
<a class="mark" href="/"><img class="logo" src="/logo-192.png" width="32" height="32" alt="">Dialjet</a>
<p>Made by a landline user who wanted everything in one phone call, and shared free so you don't have to start from scratch.</p>
<nav aria-label="More pages"><a href="/">Dialjet home</a>${pages.map((o) => `<a href="${o.path}">${o.link}</a>`).join('')}<a href="https://github.com/yosef8970/dialdesk">Code on GitHub</a></nav>
<p>Prices checked on December 17, 2026 (Plaid on December 21, 2026). Dialjet is free and independent, and is not affiliated with Twilio, Anthropic, Google or the other companies named here.</p>
</div></footer>`;
}

module.exports = { topBar, footer };
