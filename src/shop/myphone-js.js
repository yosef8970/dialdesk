'use strict';
// The browser part of My phone (src/shop/myphone.js): the clock, the
// calculator and the timer. It runs only on this computer and sends
// nothing. Added to the page's one script (src/shop/web.js).
/* global document, window */
function phoneJs() {
  var each = function (q, fn) { document.querySelectorAll(q).forEach(fn); };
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
    box.querySelector('[data-w-zero]').addEventListener('click', function () { clearInterval(t); t = null; had = 0; go.textContent = 'Start'; show(); });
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
    box.addEventListener('input', run); run();
  });
  each('[data-tip]', function (box) {
    var i = box.querySelectorAll('input'), out = box.querySelector('output');
    box.addEventListener('input', function () { var b = Number(i[0].value) || 0, t = Math.round(b * (Number(i[1].value) || 0)) / 100, p = Math.max(1, Math.floor(Number(i[2].value) || 1)); out.textContent = 'Tip $' + t.toFixed(2) + ', total $' + (b + t).toFixed(2) + (p > 1 ? ', each $' + (Math.ceil((b + t) * 100 / p - 1e-6) / 100).toFixed(2) : ''); });
  });
  each('[data-calc]', function (box) {
    var out = box.querySelector('output');
    var acc = null, op = null, cur = '0', fresh = true;
    var show = function (n) { return Number.isFinite(n) ? String(Number(n.toPrecision(12))) : 'Error'; };
    var run = function () {
      var b = Number(cur);
      if (op === null || acc === null) acc = b;
      else acc = op === '+' ? acc + b : op === '-' ? acc - b : op === '*' ? acc * b : acc / b;
      cur = show(acc);
      if (cur === 'Error') { acc = null; op = null; }
    };
    var press = function (k) {
      if (/^[0-9.]$/.test(k)) {
        if (fresh || cur === 'Error') { cur = k === '.' ? '0.' : k; fresh = false; } else if (cur.length < 14 && !(k === '.' && cur.indexOf('.') >= 0)) cur = cur === '0' && k !== '.' ? k : cur + k;
      } else if (k === 'C') { acc = null; op = null; cur = '0'; fresh = true; } else if (k === '<') { cur = fresh || cur.length < 2 ? '0' : cur.slice(0, -1); if (cur === '0') fresh = true; } else if (k === '%') { cur = show(Number(cur) / 100); fresh = true; } else if (k === '=') { if (op !== null) { run(); op = null; acc = null; fresh = true; } } else if (/^[-+*/]$/.test(k)) { if (!fresh || op === null) run(); op = cur === 'Error' ? null : k; fresh = true; }
      out.textContent = cur;
    };
    box.addEventListener('click', function (e) { var b = e.target.closest('button[data-k]'); if (b) press(b.getAttribute('data-k')); });
    box.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.key === 'Enter' && e.target.closest('button'))) return;
      var k = e.key === 'Enter' ? '=' : e.key === 'Backspace' ? '<' : e.key === 'Escape' ? 'C' : e.key;
      if (/^[0-9.+*/=<%C-]$/.test(k)) { e.preventDefault(); press(k); }
    });
  });
  each('[data-timer]', function (box) {
    var out = box.querySelector('output'), min = box.querySelector('input'), end = 0, t = null, ac = null;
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
        if (s) return;
        stop('Time is up');
        if (ac) [0, 0.6, 1.2, 1.8].forEach(function (x) { var o = ac.createOscillator(), g = ac.createGain(); g.gain.value = 0.2; o.frequency.value = 880; o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + x); o.stop(ac.currentTime + x + 0.35); });
      };
      step(); t = setInterval(step, 250);
    });
    box.querySelector('[data-stop-timer]').addEventListener('click', function () { stop('Stopped'); });
  });
}
module.exports = `(${phoneJs.toString()})();`;
