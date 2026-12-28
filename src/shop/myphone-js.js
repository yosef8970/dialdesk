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
