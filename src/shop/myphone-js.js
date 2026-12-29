'use strict';
// The browser part of My phone (src/shop/myphone.js): the clock, the
// calculator and the timer. It runs only on this computer and sends
// nothing. Added to the page's one script (src/shop/web.js).
/* global document, window, sessionStorage, location, FileReader, Event */
function phoneJs() {
  var each = function (q, fn) { document.querySelectorAll(q).forEach(fn); };
  var keepIn = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { /* private window */ } return null; };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button'); if (!b || !b.closest('.myph')) return;
    if (b.hasAttribute('data-print')) window.print();
    if (b.hasAttribute('data-sure') && !window.confirm(b.getAttribute('data-sure'))) e.preventDefault();
    if (b.hasAttribute('data-put')) { var i = document.getElementById(b.getAttribute('data-put')); if (i) { i.value = b.getAttribute('data-val'); i.dispatchEvent(new Event('input', { bubbles: true })); } }
  });
  each('.myph [data-auto]', function (s) { s.addEventListener('change', function () { if (s.form && s.form.reportValidity()) s.form.submit(); }); });
  // A file from this computer, read into the box it belongs to.
  each('.myph [data-into]', function (f) {
    f.addEventListener('change', function () {
      var x = f.files[0], to = document.getElementById(f.getAttribute('data-into')); if (!x || !to) return;
      if (x.size > 300000) { window.alert('That file is too big. Please choose a smaller one.'); f.value = ''; return; }
      var rd = new FileReader(); rd.onload = function () { to.value = String(rd.result); to.focus(); }; rd.readAsText(x); f.value = '';
    });
  });
  // The same place on the screen after a button was pressed.
  each('.phsc[data-keep]', function (s) {
    var k = 'ph-at:' + s.getAttribute('data-keep'), at = Number(keepIn(k));
    if (at && !s.querySelector('.msg') && document.referrer.indexOf(location.pathname) > 0) s.scrollTop = at;
    s.addEventListener('scroll', function () { clearTimeout(s.wait); s.wait = setTimeout(function () { keepIn(k, String(Math.round(s.scrollTop))); }, 150); });
  });
  // How long until the next zman, by the website's clock.
  each('[data-until]', function (e) {
    var off = Number(e.getAttribute('data-now')) - Date.now(), end = Number(e.getAttribute('data-until'));
    var go = function () { var m = Math.ceil((end - Date.now() - off) / 60000), h = Math.floor(m / 60); e.textContent = m < 1 ? 'Now' : 'In ' + (h ? h + (h === 1 ? ' hour ' : ' hours ') : '') + (m % 60 ? (m % 60) + ' min' : ''); };
    go(); setInterval(go, 10000);
  });
  each('svg[data-face]', function (s) {
    var go = function () { var d = new Date(), c = d.getSeconds(), m = d.getMinutes() + c / 60, h = d.getHours() + m / 60; [['.h', h * 30], ['.m', m * 6], ['.s', c * 6]].forEach(function (x) { s.querySelector(x[0]).setAttribute('transform', 'rotate(' + x[1].toFixed(1) + ' 115 115)'); }); };
    go(); setInterval(go, 1000);
  });
  var tick = function () {
    var d = new Date();
    each('[data-clock]', function (e) { e.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: e.getAttribute('data-clock') === 's' ? '2-digit' : undefined }); });
  };
  if (document.querySelector('[data-clock]')) { tick(); setInterval(tick, 1000); }
  if (document.querySelector('[data-zone]')) setInterval(function () { each('[data-zone]', function (e) { e.textContent = new Date().toLocaleString('en-US', { timeZone: e.getAttribute('data-zone'), weekday: 'short', hour: 'numeric', minute: '2-digit' }); }); }, 5000);
  each('[data-watch]', function (box) {
    var out = box.querySelector('output'), go = box.querySelector('[data-w-go]'), had = 0, from = 0, t = null;
    var show = function () { var n = Math.floor((had + (t ? Date.now() - from : 0)) / 100), m = Math.floor(n / 600), s = Math.floor(n / 10) % 60; out.textContent = m + ':' + (s < 10 ? '0' : '') + s + '.' + n % 10; };
    go.addEventListener('click', function () { if (t) { clearInterval(t); had += Date.now() - from; t = null; go.textContent = 'Go on'; } else { from = Date.now(); t = setInterval(show, 100); go.textContent = 'Stop'; } show(); });
    var laps = box.querySelector('[data-w-laps]'), last = 0, n = 0;
    box.querySelector('[data-w-zero]').addEventListener('click', function () { clearInterval(t); t = null; had = 0; last = 0; n = 0; if (laps) laps.textContent = ''; go.textContent = 'Start'; show(); });
    var lap = box.querySelector('[data-w-lap]');
    if (lap) lap.addEventListener('click', function () {
      if (!t || n > 98) return;
      var all = had + Date.now() - from, li = document.createElement('li'), d = Math.floor((all - last) / 100); last = all; n++;
      li.textContent = 'Lap ' + n + ': ' + Math.floor(d / 600) + ':' + ('0' + Math.floor(d / 10) % 60).slice(-2) + '.' + d % 10; laps.insertBefore(li, laps.firstChild);
    });
  });
  each('[data-conv]', function (box) {
    var U = { Length: { Inches: 0.0254, Feet: 0.3048, Yards: 0.9144, Miles: 1609.344, Centimeters: 0.01, Meters: 1, Kilometers: 1000 }, Weight: { Ounces: 28.349523125, Pounds: 453.59237, Grams: 1, Kilograms: 1000 }, Volume: { Teaspoons: 4.92892159375, Tablespoons: 14.78676478125, 'Fluid ounces': 29.5735295625, Cups: 236.5882365, Pints: 473.176473, Quarts: 946.352946, Gallons: 3785.411784, Milliliters: 1, Liters: 1000 }, Temperature: { Fahrenheit: 0, Celsius: 0 } };
    var n = box.querySelector('input'), s = box.querySelectorAll('select'), out = box.querySelector('output');
    s.forEach(function (x) { Object.keys(U).forEach(function (g) { var o = document.createElement('optgroup'); o.label = g; Object.keys(U[g]).forEach(function (k) { var i = document.createElement('option'); i.textContent = k; o.appendChild(i); }); x.appendChild(o); }); });
    s[0].value = 'Inches'; s[1].value = 'Centimeters';
    var of = function (k) { return Object.keys(U).filter(function (g) { return k in U[g]; })[0]; };
    var run = function () {
      var a = s[0].value, b = s[1].value, g = of(a);
      s[1].querySelectorAll('option').forEach(function (o) { o.disabled = of(o.textContent) !== g; });
      if (of(b) !== g) { b = Object.keys(U[g]).filter(function (k) { return k !== a; })[0]; s[1].value = b; }
      var v = n.value === '' ? NaN : Number(n.value);
      if (g === 'Temperature') v = a === b ? v : a === 'Celsius' ? v * 9 / 5 + 32 : (v - 32) * 5 / 9; else v = v * U[g][a] / U[g][b];
      out.textContent = Number.isFinite(v) ? Number(v.toPrecision(6)) + ' ' + b.toLowerCase() : 'Type an amount';
    };
    var sw = box.querySelector('[data-swap]'); if (sw) sw.addEventListener('click', function () { var a = s[0].value; s[0].value = s[1].value; s[1].querySelectorAll('option').forEach(function (o) { o.disabled = false; }); s[1].value = a; run(); });
    box.addEventListener('input', run); run();
  });
  each('[data-cur]', function (box) {
    var R = JSON.parse(box.getAttribute('data-cur')), n = box.querySelector('input'), s = box.querySelectorAll('select'), out = box.querySelector('output');
    var run = function () { var v = Number(n.value) / R[s[0].value] * R[s[1].value]; out.textContent = n.value !== '' && Number.isFinite(v) ? v.toLocaleString('en-US', { style: 'currency', currency: s[1].value }) : 'Type an amount'; };
    box.querySelector('[data-swap]').addEventListener('click', function () { var a = s[0].value; s[0].value = s[1].value; s[1].value = a; run(); });
    box.addEventListener('input', run); run();
  });
  each('[data-tip]', function (box) {
    var i = box.querySelectorAll('input'), out = box.querySelector('output');
    box.addEventListener('input', function () { var b = Number(i[0].value) || 0, t = Math.round(b * (Number(i[1].value) || 0)) / 100, p = Math.max(1, Math.floor(Number(i[2].value) || 1)); out.textContent = 'Tip $' + t.toFixed(2) + ', total $' + (b + t).toFixed(2) + (p > 1 ? ', each $' + (Math.ceil((b + t) * 100 / p - 1e-6) / 100).toFixed(2) : ''); });
  });
  each('[data-calc]', function (box) {
    var out = box.querySelector('output');
    var acc = null, op = null, cur = '0', fresh = true, whole = false, mem = 0, hist = box.querySelector('.phist');
    var note = function (a, b) { if (!hist) return; var li = document.createElement('li'), k = document.createElement('button'); k.type = 'button'; k.textContent = a + ' = ' + b; k.setAttribute('data-use', b); li.appendChild(k); hist.appendChild(li); while (hist.children.length > 20) hist.removeChild(hist.firstChild); hist.scrollTop = hist.scrollHeight; };
    var one = function (k, n) { return k === 'r' ? Math.sqrt(n) : k === 's' ? n * n : k === 'i' ? 1 / n : k === 'n' ? -n : k === 'T' ? Math.round(n * 106.625) / 100 : n; };
    var show = function (n) { return Number.isFinite(n) ? String(Number(n.toPrecision(12))) : 'Error'; };
    var run = function () {
      var b = Number(cur);
      if (op === null || acc === null) acc = b;
      else { var was = show(acc) + ' ' + ({ '*': '×', '/': '÷', '-': '−' }[op] || op) + ' ' + show(b); acc = op === '+' ? acc + b : op === '-' ? acc - b : op === '*' ? acc * b : op === '^' ? Math.pow(acc, b) : acc / b; note(was, show(acc)); }
      cur = show(acc);
      if (cur === 'Error') { acc = null; op = null; }
    };
    var press = function (k) {
      if (/^[0-9.]$/.test(k)) {
        if (fresh || whole || cur === 'Error') { cur = k === '.' ? '0.' : k; fresh = false; } else if (cur.length < 14 && !(k === '.' && cur.indexOf('.') >= 0)) cur = cur === '0' && k !== '.' ? k : cur + k;
      } else if (k === 'C') { acc = null; op = null; cur = '0'; fresh = true; } else if (k === '<') { cur = fresh || cur.length < 2 ? '0' : cur.slice(0, -1); if (cur === '0') fresh = true; } else if (k === '%') { cur = show(acc !== null && (op === '+' || op === '-') ? acc * Number(cur) / 100 : Number(cur) / 100); fresh = false; }
      else if (k === 'p') { cur = show(Math.PI); fresh = false; } else if (k === 'MR') { cur = show(mem); fresh = false; } else if (k === 'MC') { mem = 0; } else if (k === 'M+' || k === 'M-') { mem += (k === 'M+' ? 1 : -1) * (Number(cur) || 0); fresh = true; }
      else if (/^[rsinT]$/.test(k)) { if (cur !== 'Error') { var o = cur; cur = show(one(k, Number(cur))); if (k !== 'n') note(k === 'r' ? '√' + o : k === 's' ? o + '²' : k === 'i' ? '1 ÷ ' + o : o + ' + tax', cur); fresh = cur === 'Error'; } } else if (k === '=') { if (op !== null) { run(); op = null; acc = null; fresh = true; } } else if (/^[-+*/^]$/.test(k)) { if (!fresh || op === null) run(); op = cur === 'Error' ? null : k; fresh = true; }
      whole = /^(%|p|MR|[rsiT])$/.test(k);
      if (cur === 'Error') { acc = null; op = null; }
      out.textContent = cur;
      each('[data-calc] [data-k]', function (b) { b.classList.toggle('sel', b.getAttribute('data-k') === op); });
      var mr = box.querySelector('[data-k=MR]'); if (mr) mr.classList.toggle('sel', mem !== 0);
    };
    box.addEventListener('click', function (e) { var b = e.target.closest('button[data-k]'); if (b) press(b.getAttribute('data-k')); var h = e.target.closest('button[data-use]'); if (h) { cur = h.getAttribute('data-use'); fresh = false; whole = true; out.textContent = cur; } });
    box.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.key === 'Enter' && e.target.closest('button'))) return;
      var k = e.key === 'Enter' ? '=' : e.key === 'Backspace' ? '<' : e.key === 'Escape' ? 'C' : e.key;
      if (/^[0-9.+*/=<%C^-]$/.test(k)) { e.preventDefault(); press(k); }
    });
  });
  each('[data-timer]', function (box) {
    var out = box.querySelector('output'), min = box.querySelector('input'), end = 0, t = null, ac = null, arc = box.querySelector('.pring circle + circle'), go = box.querySelector('[data-go-timer]');
    var turn = function (k) { if (arc) arc.setAttribute('stroke-dasharray', (k * 100).toFixed(1) + ' 100'); };
    box.querySelectorAll('[data-min]').forEach(function (b) { b.addEventListener('click', function () { min.value = b.getAttribute('data-min'); go.click(); }); });
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    var stop = function (say) { clearInterval(t); t = null; out.textContent = say; };
    box.querySelector('[data-go-timer]').addEventListener('click', function () {
      var m = Number(min.value);
      if (!(m > 0 && m <= 600)) { out.textContent = 'Type 1 to 600 minutes'; return; }
      clearInterval(t);
      try { ac = ac || new window.AudioContext(); ac.resume(); } catch (e) { ac = null; }
      end = Date.now() + m * 60000;
      var step = function () {
        var s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
        out.textContent = Math.floor(s / 60) + ':' + two(s % 60);
        turn(Math.max(0, end - Date.now()) / (m * 60000));
        document.title = s ? out.textContent + ' left' : 'Time is up';
        if (s) return;
        stop('Time is up');
        if (ac) [0, 0.6, 1.2, 1.8].forEach(function (x) { var o = ac.createOscillator(), g = ac.createGain(); g.gain.value = 0.2; o.frequency.value = 880; o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + x); o.stop(ac.currentTime + x + 0.35); });
      };
      step(); t = setInterval(step, 250);
    });
    box.querySelector('[data-stop-timer]').addEventListener('click', function () { stop('Stopped'); turn(1); });
  });
}
module.exports = `(${phoneJs.toString()})();`;
