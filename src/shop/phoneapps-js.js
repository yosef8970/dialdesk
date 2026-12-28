'use strict';
// The browser parts of some My phone apps (src/shop/phoneapps.js). Only the
// pages that need them carry them, each allowed by its own hash
// (src/shop/web.js). Pictures are read and kept on this computer only.
/* global document, window, navigator, indexedDB, createImageBitmap, jsQR, location */
function qrJs() {
  document.querySelectorAll('[data-qr]').forEach(function (box) {
    var $ = function (q) { return box.querySelector(q); };
    var msg = $('[data-qr-msg]'), out = $('[data-qr-out]'), add = box.hasAttribute('data-otp-add'), stream = null;
    var say = function (t) { msg.textContent = t; };
    var canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
    var look = function (src, w, h, sizes) {
      for (var i = 0; i < sizes.length; i++) {
        var k = Math.min(1, sizes[i] / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
        // A white edge, because a tight screenshot has none.
        canvas.width = cw + 40; canvas.height = ch + 40;
        g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.drawImage(src, 20, 20, cw, ch);
        var r = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (r && r.data) return r.data;
      }
      return '';
    };
    var stop = function () { if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; $('video').hidden = true; } };
    var kindOf = function (t) {
      if (/^otpauth(-migration)?:/i.test(t)) return ['A login code for an authenticator app', 'This is private. Add it, and do not show it to anyone.'];
      var w = /^WIFI:/i.test(t), f = function (k) { var m = new RegExp('(?:^WIFI:|;)' + k + ':((?:\\\\.|[^;\\\\])*)', 'i').exec(t); return m ? m[1].replace(/\\(.)/g, '$1') : ''; };
      if (w) return ['Wi-Fi', 'Network: ' + f('S') + '\nPassword: ' + (f('P') || 'none')];
      if (/^https?:\/\//i.test(t)) return ['A web address', t];
      if (/^mailto:/i.test(t)) return ['An email address', t.replace(/^mailto:/i, '').split('?')[0]];
      if (/^tel:/i.test(t)) return ['A phone number', t.replace(/^tel:/i, '')];
      if (/^BEGIN:VCARD/i.test(t)) return ['A person\'s card', t.split(/\r?\n/).filter(function (l) { return /^(FN|TEL|EMAIL|ORG|ADR|URL)/i.test(l); }).map(function (l) { return l.replace(/^[^:]*:/, '').replace(/;+/g, ' ').trim(); }).join('\n')];
      return ['Words', t];
    };
    var show = function (t) {
      stop();
      if (add) {
        if (!/^otpauth:/i.test(t)) { say(/^otpauth-migration:/i.test(t) ? 'That is an export from another app. Please add each account from its own website.' : 'That is a different kind of code, not a login code.'); return; }
        $('form [name=key]').value = t; say('Got it. Adding...'); $('form').submit(); return;
      }
      var k = kindOf(t), open = $('[data-qr-open]'), form = $('form.photpadd'), otp = /^otpauth:/i.test(t);
      say(''); out.hidden = false; $('[data-qr-kind]').textContent = k[0]; $('[data-qr-text]').textContent = k[1];
      $('[data-qr-copy]').hidden = otp; $('[data-qr-copy]').onclick = function () { navigator.clipboard.writeText(k[1]).then(function () { say('Copied.'); }, function () { say('Mark the words and copy them.'); }); };
      form.hidden = !otp; if (otp) form.querySelector('[name=key]').value = t;
      open.hidden = true;
      if (/^https?:\/\//i.test(t)) {
        var u = null; try { u = new URL(t); } catch (e) { u = null; }
        if (u && new RegExp(box.getAttribute('data-block'), 'i').test(u.hostname)) say('This website is not opened from here.');
        else if (u) { open.hidden = false; open.href = u.href; say('This goes to ' + u.hostname + '. Open it only if you trust where the code came from.'); }
      }
    };
    var read = function (file) {
      if (!file) return;
      if (out) out.hidden = true;
      if (!/^image\//.test(file.type || 'image/')) { say('Please choose a picture.'); return; }
      say('Reading...');
      createImageBitmap(file).then(function (b) {
        var t = look(b, b.width, b.height, [1000, 600, 1700, 2600, 350]);
        if (t) show(t); else say('No QR code was found. Try a closer, straight and sharp picture.');
      }).catch(function () { say('That picture could not be opened. A screenshot or a JPG or PNG picture works best.'); });
    };
    $('input[type=file]').addEventListener('change', function () { read(this.files[0]); this.value = ''; });
    document.addEventListener('paste', function (e) {
      var l = (e.clipboardData && e.clipboardData.items) || [];
      for (var i = 0; i < l.length; i++) if (/^image\//.test(l[i].type)) { e.preventDefault(); read(l[i].getAsFile()); return; }
    });
    var cam = $('[data-qr-cam]');
    if (cam) cam.addEventListener('click', function () {
      if (stream) { stop(); cam.textContent = 'Use this computer\'s camera'; say(''); return; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('This computer has no camera here. Choose a picture instead.'); return; }
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (s) {
        stream = s; var v = $('video'); v.srcObject = s; v.hidden = false; v.play(); cam.textContent = 'Stop the camera'; say('Hold the code in front of the camera.');
        var step = function () { if (!stream) return; if (v.videoWidth) { var t = look(v, v.videoWidth, v.videoHeight, [640]); if (t) { cam.textContent = 'Use this computer\'s camera'; show(t); return; } } setTimeout(step, 200); };
        step();
      }).catch(function () { say('The camera could not be used. Choose a picture instead.'); });
    });
  });
  var otps = document.querySelector('[data-otps]');
  if (otps) {
    // Timed by the website's clock, so a computer with a wrong clock is fine.
    var off = Number(otps.getAttribute('data-now')) - Date.now();
    var turn = setInterval(function () {
      var n = Date.now() + off, done = false;
      otps.querySelectorAll('[data-otp]').forEach(function (o) {
        var end = Number(o.getAttribute('data-end')), p = Number(o.getAttribute('data-p')), left = end - n;
        if (left <= 0) { o.textContent = o.getAttribute('data-next'); left += p; }
        if (left <= 0) { done = true; o.textContent = '- - -'; }
        o.parentNode.querySelector('[data-left]').textContent = 'New code in ' + Math.max(0, Math.ceil(left / 1000)) + ' seconds';
      });
      if (done && document.visibilityState === 'visible') { clearInterval(turn); location.href = location.pathname + '?p=apps&v=auth'; }
    }, 500);
  }
}
function moreJs() {
  document.querySelectorAll('[data-photos]').forEach(function (box) {
    var $ = function (q) { return box.querySelector(q); };
    var list = $('[data-ph-list]'), one = $('[data-ph-one]'), msg = $('[data-ph-msg]'), db = null, now = null;
    var say = function (t) { msg.textContent = t; };
    var store = function (mode) { return db.transaction('p', mode).objectStore('p'); };
    var paint = function (canvas, blob, max) { return createImageBitmap(blob).then(function (b) { var k = Math.min(1, max / Math.max(b.width, b.height)); canvas.width = Math.round(b.width * k); canvas.height = Math.round(b.height * k); canvas.getContext('2d').drawImage(b, 0, 0, canvas.width, canvas.height); }); };
    var all = function () {
      one.hidden = true; list.hidden = false; list.textContent = '';
      store('readonly').getAll().onsuccess = function (e) {
        var l = e.target.result.reverse();
        if (!l.length) say('No pictures yet.');
        l.forEach(function (x) {
          var b = document.createElement('button'), c = document.createElement('canvas');
          b.type = 'button'; b.className = 'phpic'; b.setAttribute('aria-label', x.n); b.appendChild(c); list.appendChild(b); paint(c, x.b, 220).catch(function () {});
          b.addEventListener('click', function () { now = x; list.hidden = true; one.hidden = false; say(x.n); paint($('canvas'), x.b, 1400).catch(function () { say('This picture could not be opened.'); }); });
        });
      };
    };
    $('[data-ph-back]').onclick = function () { say(''); all(); };
    $('[data-ph-save]').onclick = function () { var a = document.createElement('a'); a.href = URL.createObjectURL(now.b); a.download = now.n; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); };
    $('[data-ph-del]').onclick = function () { if (window.confirm('Delete this picture?')) store('readwrite').delete(now.id).onsuccess = function () { say('Deleted.'); all(); }; };
    var open; try { open = indexedDB.open('dialjet-photos', 1); } catch (e) { say('This browser does not keep pictures.'); return; }
    open.onupgradeneeded = function () { open.result.createObjectStore('p', { keyPath: 'id', autoIncrement: true }); };
    open.onerror = function () { say('This browser does not keep pictures. A private window never does.'); };
    open.onsuccess = function () { db = open.result; all(); };
    $('input[type=file]').addEventListener('change', function () {
      var f = Array.prototype.slice.call(this.files), n = 0, bad = 0; this.value = '';
      if (!db || !f.length) return;
      var next = function () {
        var x = f.shift();
        if (!x) { say(n + (n === 1 ? ' picture was added.' : ' pictures were added.') + (bad ? ' ' + bad + ' could not be opened.' : '')); all(); return; }
        createImageBitmap(x).then(function () { var r = store('readwrite').add({ n: x.name.slice(0, 80), b: x }); r.onsuccess = function () { n++; next(); }; r.onerror = function () { bad++; next(); }; }, function () { bad++; next(); });
      };
      next();
    });
  });
  var mix = function (a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  document.querySelectorAll('[data-sudoku]').forEach(function (box) {
    var table = box.querySelector('table'), msg = box.querySelector('[data-sd-msg]'), full = [], cells = [];
    // Only puzzles with one answer: a number is taken away only when the
    // rest still leads to a single solution.
    var can = function (g, i) { var u = {}, r = Math.floor(i / 9), c = i % 9; for (var k = 0; k < 9; k++) { u[g[r * 9 + k]] = 1; u[g[k * 9 + c]] = 1; u[g[(Math.floor(r / 3) * 3 + Math.floor(k / 3)) * 9 + Math.floor(c / 3) * 3 + k % 3]] = 1; } return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(function (v) { return !u[v]; }); };
    var count = function (g, lim) { var best = -1, opts = null; for (var i = 0; i < 81; i++) if (!g[i]) { var o = can(g, i); if (!opts || o.length < opts.length) { best = i; opts = o; } if (!o.length) return 0; } if (best < 0) return 1; var n = 0; for (var k = 0; k < opts.length && n < lim; k++) { g[best] = opts[k]; n += count(g, lim - n); } g[best] = 0; return n; };
    var make = function (holes) {
      var d = mix([1, 2, 3, 4, 5, 6, 7, 8, 9]), band = function () { var o = []; mix([0, 1, 2]).forEach(function (b) { mix([0, 1, 2]).forEach(function (r) { o.push(b * 3 + r); }); }); return o; }, rs = band(), cs = band();
      full = []; for (var r = 0; r < 9; r++) for (var c = 0; c < 9; c++) full.push(d[(rs[r] * 3 + Math.floor(rs[r] / 3) + cs[c]) % 9]);
      var g = full.slice(), left = holes, order = mix(Array.from({ length: 81 }, function (_, i) { return i; }));
      for (var q = 0; q < 81 && left; q++) { var i = order[q], v = g[i]; g[i] = 0; if (count(g.slice(), 2) === 1) left--; else g[i] = v; }
      table.textContent = ''; cells = [];
      for (r = 0; r < 9; r++) { var tr = table.insertRow(); for (c = 0; c < 9; c++) { var td = tr.insertCell(), at = r * 9 + c; if (g[at]) td.textContent = g[at]; else { var n = document.createElement('input'); n.inputMode = 'numeric'; n.maxLength = 1; n.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1)); n.addEventListener('input', function () { this.value = this.value.replace(/[^1-9]/g, ''); this.className = ''; }); td.appendChild(n); cells.push([n, at]); } } }
      msg.textContent = 'Fill in 1 to 9: each number once in every row, column and box.';
    };
    box.querySelectorAll('[data-sd-new]').forEach(function (b) { b.addEventListener('click', function () { make(Number(b.getAttribute('data-sd-new'))); }); });
    box.querySelector('[data-sd-check]').addEventListener('click', function () { var bad = 0, empty = 0; cells.forEach(function (x) { if (!x[0].value) empty++; else if (Number(x[0].value) !== full[x[1]]) { bad++; x[0].className = 'bad'; } }); msg.textContent = bad ? bad + (bad === 1 ? ' number is' : ' numbers are') + ' not right.' : empty ? 'Good so far. ' + empty + ' left.' : 'You finished it. Well done!'; });
    make(36);
  });
  document.querySelectorAll('[data-match]').forEach(function (box) {
    var grid = box.querySelector('.phmatch'), msg = box.querySelector('[data-mt-msg]');
    var start = function () {
      var open = [], done = 0, tries = 0; grid.textContent = ''; msg.textContent = 'Find the pairs.';
      mix(['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח']).forEach(function (l, i) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = '?'; b.setAttribute('aria-label', 'Card ' + (i + 1));
        b.addEventListener('click', function () {
          if (open.length > 1 || b.textContent !== '?') return;
          b.textContent = l; b.setAttribute('aria-label', 'Card ' + (i + 1) + ': ' + l); open.push([b, l, i]);
          if (open.length < 2) return;
          tries++;
          if (open[0][1] === open[1][1]) { open = []; done++; msg.textContent = done === 8 ? 'You found them all in ' + tries + ' tries.' : 'A pair!'; return; }
          setTimeout(function () { open.forEach(function (x) { x[0].textContent = '?'; x[0].setAttribute('aria-label', 'Card ' + (x[2] + 1)); }); open = []; }, 900);
        });
        grid.appendChild(b);
      });
    };
    box.querySelector('[data-mt-new]').addEventListener('click', start); start();
  });
}
const QR = `(${qrJs.toString()})();`;
const MORE = `(${moreJs.toString()})();`;
const LIB = require('../vendor/jsqr');
module.exports = { QR, MORE, LIB, tags: { qr: `<script>${LIB}</script><script>${QR}</script>`, more: `<script>${MORE}</script>` }, scripts: [LIB, QR, MORE] };
