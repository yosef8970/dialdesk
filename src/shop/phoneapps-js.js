'use strict';
// The browser parts of some My phone apps (src/shop/phoneapps.js). Only the
// pages that need them carry them, each allowed by its own hash
// (src/shop/web.js). Pictures are read and kept on this computer only.
/* global document, window, navigator, indexedDB, createImageBitmap, jsQR, location, localStorage, Blob, CustomEvent, URLSearchParams, globalThis */
// Login codes, like an authenticator app (RFC 6238). Everything stays on
// this computer. A setup key is kept as a browser key that can make codes
// but can never be read out again, not even by this page.
function otpJs() {
  var C = (typeof window === 'undefined' ? globalThis : window).crypto;
  var ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', bad = function (t) { return { bad: t }; };
  var bytes = function (s) { var b = 0, n = 0, o = []; for (var i = 0; i < s.length; i++) { n = (n << 5) | ABC.indexOf(s[i]); b += 5; if (b >= 8) { b -= 8; o.push((n >> b) & 255); n &= (1 << b) - 1; } } return new Uint8Array(o); };
  var clean = function (v) { return String(v || '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, ''); }, good = function (k) { return /^[A-Z2-7]{16,128}$/.test(k); };
  var tidy = function (n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 40); };
  var read = function (v, name) {
    var t = String(v || '').trim(), s;
    if (/^otpauth-migration:/i.test(t)) return bad('That is an export from another authenticator app. Please add each account from its own website instead.');
    if (!/^otpauth:/i.test(t)) {
      s = clean(t);
      if (!good(s)) return bad('That setup key does not look right. It is usually 16 to 32 letters and numbers.');
      return tidy(name) ? { n: tidy(name), s: s, a: 'SHA-1', g: 6, p: 30 } : bad('Please type a name, like Google.');
    }
    var m = /^otpauth:\/\/([^/?#]+)\/?([^?#]*)\??([^#]*)/i.exec(t);
    if (!m) return bad('That code could not be read.');
    if (m[1].toLowerCase() !== 'totp') return bad('That kind of code is not supported. Choose "authenticator app" on the website.');
    var q = new URLSearchParams(m[3]), a = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }[(q.get('algorithm') || 'SHA1').toUpperCase().replace('-', '')], g = Number(q.get('digits') || 6), p = Number(q.get('period') || 30), label = '';
    s = clean(q.get('secret'));
    if (!good(s) || !a || [6, 7, 8].indexOf(g) < 0 || !(p >= 15 && p <= 120)) return bad('That code could not be read.');
    try { label = decodeURIComponent(m[2]); } catch (e) { label = ''; }
    var i = label.indexOf(':'), n = tidy(name) || tidy([q.get('issuer') || label.slice(0, Math.max(0, i)), label.slice(i + 1)].join(' '));
    return n ? { n: n, s: s, a: a, g: g, p: p } : bad('Please type a name, like Google.');
  };
  var key = function (x) { return C.subtle.importKey('raw', bytes(x.s), { name: 'HMAC', hash: x.a }, false, ['sign']); };
  var code = function (x, ms) {
    var d = new DataView(new ArrayBuffer(8)), c = Math.floor(ms / 1000 / x.p); d.setUint32(0, Math.floor(c / 4294967296)); d.setUint32(4, c >>> 0);
    return C.subtle.sign('HMAC', x.key, d.buffer).then(function (r) { var h = new DataView(r), o = h.getUint8(h.byteLength - 1) & 15; return ('00000000' + (h.getUint32(o) & 0x7fffffff) % Math.pow(10, x.g)).slice(-x.g); });
  };
  var db = function (mode, run) {
    return new Promise(function (yes, no) {
      var o = indexedDB.open('dialjet-codes', 1);
      o.onupgradeneeded = function () { o.result.createObjectStore('k', { keyPath: 'id', autoIncrement: true }); };
      o.onerror = o.onblocked = no;
      o.onsuccess = function () { var t = o.result.transaction('k', mode), r = run(t.objectStore('k')); t.oncomplete = function () { o.result.close(); yes(r.result); }; t.onerror = t.onabort = function () { o.result.close(); no(t.error || {}); }; };
    });
  };
  var all = function () { return db('readonly', function (s) { return s.getAll(); }); };
  var add = function (text, name) {
    var x = read(text, name), stop = function (t) { return Promise.reject({ say: t }); };
    if (x.bad) return stop(x.bad);
    return Promise.all([all(), key(x)]).then(function (r) {
      var y = { n: x.n, a: x.a, g: x.g, p: x.p, key: r[1] };
      if (r[0].length >= 60) return stop('This list is full. Delete one first.');
      // The same key makes the same code.
      return Promise.all([code(y, 1e12)].concat(r[0].map(function (z) { return z.p === y.p && z.g === y.g ? code(z, 1e12) : ''; }))).then(function (c) {
        if (c.indexOf(c[0], 1) > 0) return stop('That one is already here.');
        return db('readwrite', function (s) { return s.add(y); }).then(function () { return x.n; });
      });
    });
  };
  return { read: read, key: key, code: code, all: all, add: add, del: function (id) { return db('readwrite', function (s) { return s.delete(id); }); } };
}
function qrJs(otp, views) {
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
    // Improper words are never shown, wherever the code came from.
    var dirty = function (t) { var s = t; try { s = decodeURIComponent(t); } catch (e) { s = t; } return views(s.replace(/[/+=&?]+/g, ' ')).some(function (v) { return new RegExp(box.getAttribute('data-words'), 'i').test(v) || new RegExp(box.getAttribute('data-joined'), 'i').test(v); }); };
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
    var old = $('[data-qr-old]'), had = [];
    var keepOld = function () { try { localStorage.setItem('dialjet-qr', JSON.stringify(had)); } catch (e) { /* private window */ } };
    var drawOld = function () {
      if (!old) return; old.textContent = '';
      if (!had.length) { var p = document.createElement('li'); p.textContent = 'Nothing yet.'; old.appendChild(p); return; }
      had.forEach(function (t, i) { var li = document.createElement('li'), a = document.createElement('button'), d = document.createElement('button'); li.className = 'prow'; a.type = d.type = 'button'; a.className = 'ghost small g'; a.textContent = kindOf(t)[0] + ': ' + kindOf(t)[1].replace(/\n/g, ', ').slice(0, 60); a.onclick = function () { show(t, true); out.scrollIntoView({ block: 'center' }); }; d.className = 'ghost small'; d.textContent = 'Delete'; d.onclick = function () { had.splice(i, 1); keepOld(); drawOld(); }; li.appendChild(a); li.appendChild(d); old.appendChild(li); });
    };
    if (old) { try { had = (JSON.parse(localStorage.getItem('dialjet-qr')) || []).filter(function (x) { return typeof x === 'string'; }).slice(0, 10); } catch (e) { had = []; } drawOld(); }
    var show = function (t, again) {
      stop();
      if (!add && !/^(otpauth|WIFI)/i.test(t) && dirty(t)) { out.hidden = true; say('This code is not shown here.'); return; }
      if (old && !again && !/^otpauth/i.test(t) && !/^WIFI:/i.test(t)) { had = [t].concat(had.filter(function (x) { return x !== t; })).slice(0, 10); keepOld(); drawOld(); }
      if (add) {
        if (!/^otpauth:/i.test(t)) { say(/^otpauth-migration:/i.test(t) ? 'That is an export from another app. Please add each account from its own website.' : 'That is a different kind of code, not a login code.'); return; }
        say('');
        var page = box.closest('[data-auth]'), sendForm = $('form.potpadd');
        if (page) page.dispatchEvent(new CustomEvent('dj-otp', { detail: t }));
        else { sendForm.querySelector('[name=key]').value = t; sendForm.requestSubmit(); }
        return;
      }
      var k = kindOf(t), open = $('[data-qr-open]'), form = $('[data-qr-otp]'), isOtp = /^otpauth:/i.test(t);
      say(''); out.hidden = false; $('[data-qr-kind]').textContent = k[0]; $('[data-qr-text]').textContent = k[1];
      $('[data-qr-copy]').hidden = isOtp; $('[data-qr-copy]').onclick = function () { navigator.clipboard.writeText(k[1]).then(function () { say('Copied.'); }, function () { say('Mark the words and copy them.'); }); };
      form.hidden = !isOtp; form.querySelector('button').onclick = function () { otp.add(t, '').then(function (n) { form.hidden = true; say('Added ' + n + '. Open Authenticator to see its code.'); }, function (e) { say(e.say || 'It could not be saved in this browser.'); }); };
      open.hidden = true;
      if (/^https?:\/\//i.test(t)) {
        var u = null; try { u = new URL(t); } catch (e) { u = null; }
        if (u && (new RegExp(box.getAttribute('data-block'), 'i').test(u.hostname) || new RegExp(box.getAttribute('data-host'), 'i').test(u.hostname) || dirty(u.pathname + u.search))) say('This website is not opened from here.');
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
  // By phone: the login is kept on this computer too, then sent.
  document.querySelectorAll('form.potpadd').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      e.preventDefault(); var go = function () { f.submit(); };
      otp.add(f.querySelector('[name=key]').value, f.querySelector('[name=n]').value).then(go, go);
    });
  });
  var au = document.querySelector('[data-auth]');
  if (!au) return;
  var A = function (q) { return au.querySelector(q); }, list = A('[data-au-list]'), rows = [], turn = 0;
  // Timed by the website's clock, so a computer with a wrong clock is fine.
  var off = Number(au.getAttribute('data-now')) - Date.now(), tell = function (t) { A('[data-au-msg]').textContent = t; };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  var split = function (c) { return c.length === 6 ? c.slice(0, 3) + ' ' + c.slice(3) : c; };
  var draw = function () {
    otp.all().then(function (l) {
      l.sort(function (a, b) { return a.n.localeCompare(b.n); }); list.textContent = ''; rows = [];
      A('[data-au-first]').hidden = !!l.length; A('[data-au-find]').hidden = l.length < 5;
      if (!l.length) A('[data-au-new]').open = true;
      l.forEach(function (x) {
        var li = el('li'), box = el('div', 'potp'), mid = el('span'), code = el('output', 'phcode', '- - -'), left = el('span', 'muted'), side = el('span', 'pside'), copy = el('button', 'ghost small', 'Copy'), ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), cs = [0, 1].map(function () { var c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', '60'); c.setAttribute('cy', '60'); c.setAttribute('r', '50'); svg.appendChild(c); return c; });
        svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('class', 'cd'); svg.setAttribute('aria-hidden', 'true'); cs[1].setAttribute('pathLength', '100');
        li.setAttribute('data-name', x.n.toLowerCase());
        copy.type = 'button'; copy.setAttribute('aria-label', 'Copy the code for ' + x.n);
        copy.onclick = function () { var done = function (w) { copy.textContent = w; setTimeout(function () { copy.textContent = 'Copy'; }, 2000); }; try { navigator.clipboard.writeText(code.textContent.replace(/\s/g, '')).then(function () { done('Copied'); }, function () { done('Not copied'); }); } catch (e) { done('Not copied'); } };
        mid.appendChild(el('b', '', x.n)); mid.appendChild(el('br')); mid.appendChild(code); mid.appendChild(el('br')); mid.appendChild(left);
        side.appendChild(svg); side.appendChild(copy);
        box.appendChild(el('span', 'pdot', x.n.charAt(0).toUpperCase())); box.appendChild(mid); box.appendChild(side); li.appendChild(box);
        var d = el('details'), lab = el('label', 'chk'), chk = el('input'), del = el('button', 'ghost small', 'Delete ' + x.n);
        chk.type = 'checkbox'; del.type = 'button'; lab.appendChild(chk); lab.appendChild(document.createTextNode(' I turned off 2-step login on that website, or I have another way in'));
        del.onclick = function () { if (!chk.checked) { tell('Please check the box first.'); return; } otp.del(x.id).then(function () { tell('Deleted.'); draw(); }); };
        d.appendChild(el('summary', '', 'Delete')); d.appendChild(lab); d.appendChild(del); li.appendChild(d); list.appendChild(li);
        rows.push({ x: x, code: code, left: left, svg: svg, ring: cs[1], at: -1 });
      });
      clearInterval(turn); turn = setInterval(step, 500); step();
    }).catch(function () { tell('This browser does not keep login codes. A private window may be the reason.'); });
  };
  var step = function () {
    rows.forEach(function (r) {
      var p = r.x.p * 1000, now = Date.now() + off, n = Math.floor(now / p), left = (n + 1) * p - now;
      if (n !== r.at) { r.at = n; otp.code(r.x, now).then(function (c) { if (r.at === n) r.code.textContent = split(c); }, function () { r.code.textContent = '- - -'; }); }
      r.left.textContent = 'New code in ' + Math.ceil(left / 1000) + ' seconds';
      r.ring.setAttribute('stroke-dasharray', (left / p * 100).toFixed(1) + ' 100'); r.svg.setAttribute('class', left < 6000 ? 'cd low' : 'cd');
    });
  };
  var added = function (text, name) {
    otp.add(text, name).then(function (n) { A('[data-au-key]').value = A('[data-au-name]').value = ''; A('[data-qr-msg]').textContent = ''; A('[data-au-new]').open = false; tell('Added ' + n + '. Now type its code on the other website to finish.'); draw(); }, function (e) { tell(''); A('[data-qr-msg]').textContent = e.say || 'It could not be saved in this browser.'; });
  };
  au.addEventListener('dj-otp', function (e) { added(e.detail, ''); });
  A('[data-au-add]').onclick = function () { added(A('[data-au-key]').value, A('[data-au-name]').value); };
  A('[data-au-find] input').oninput = function () { var q = this.value.toLowerCase().trim(); list.querySelectorAll('li').forEach(function (li) { li.hidden = li.getAttribute('data-name').indexOf(q) < 0; }); };
  draw();
}
function moreJs() {
  document.querySelectorAll('[data-photos]').forEach(function (box) {
    var $ = function (q) { return box.querySelector(q); };
    var list = $('[data-ph-list]'), one = $('[data-ph-one]'), msg = $('[data-ph-msg]'), db = null, now = null, pics = [], play = null, cam = null, big = one.querySelector('canvas'), keep = $('[data-ph-keep]');
    var openPic = function (x) { now = x; keep.hidden = true; list.hidden = true; one.hidden = false; say(x.n + ' (' + (pics.indexOf(x) + 1) + ' of ' + pics.length + ')'); return paint(big, x.b, 1400).catch(function () { say('This picture could not be opened.'); }); };
    var step = function (k) { if (pics.length) openPic(pics[(pics.indexOf(now) + k + pics.length) % pics.length]); };
    var halt = function () { clearInterval(play); play = null; };
    var say = function (t) { msg.textContent = t; };
    var store = function (mode) { return db.transaction('p', mode).objectStore('p'); };
    var paint = function (canvas, blob, max) { return createImageBitmap(blob).then(function (b) { var k = Math.min(1, max / Math.max(b.width, b.height)); canvas.width = Math.round(b.width * k); canvas.height = Math.round(b.height * k); canvas.getContext('2d').drawImage(b, 0, 0, canvas.width, canvas.height); }); };
    var all = function () {
      one.hidden = true; list.hidden = false; list.textContent = '';
      store('readonly').getAll().onsuccess = function (e) {
        var l = pics = e.target.result.reverse();
        if (!l.length) say('No pictures yet.');
        l.forEach(function (x) {
          var b = document.createElement('button'), c = document.createElement('canvas');
          b.type = 'button'; b.className = 'phpic'; b.setAttribute('aria-label', x.n); b.appendChild(c); list.appendChild(b); paint(c, x.b, 220).catch(function () {});
          b.addEventListener('click', function () { openPic(x); });
        });
      };
    };
    $('[data-ph-back]').onclick = function () { halt(); say(''); all(); };
    $('[data-ph-prev]').onclick = function () { halt(); step(-1); };
    $('[data-ph-next]').onclick = function () { halt(); step(1); };
    $('[data-ph-show]').onclick = function () { if (!pics.length) { say('Add some pictures first.'); return; } halt(); openPic(pics[0]); play = setInterval(function () { step(1); }, 4000); };
    var save = function (name, c, after) { c.toBlob(function (b) { if (!b || !db) { say('That picture could not be saved.'); return; } var r = store('readwrite').add({ n: name.slice(0, 80), b: b }); r.onsuccess = after; r.onerror = function () { say('There is no room for this picture.'); }; }, 'image/jpeg', 0.9); };
    one.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ed]'); if (!b) return; halt();
      var how = b.getAttribute('data-ed'), g = big.getContext('2d'), w = big.width, h = big.height;
      if (how === 'turn') { var c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(big, 0, 0); big.width = h; big.height = w; g = big.getContext('2d'); g.translate(h, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0); } else {
        var d = g.getImageData(0, 0, w, h), p = d.data;
        for (var i = 0; i < p.length; i += 4) {
          var y = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
          for (var j = 0; j < 3; j++) p[i + j] = how === 'light' ? p[i + j] * 1.1 + 10 : how === 'dark' ? p[i + j] * 0.88 : how === 'gray' ? y : (y - 90) * 2.1;
        }
        g.putImageData(d, 0, 0);
      }
      keep.hidden = false;
    });
    keep.onclick = function () { save('Changed ' + now.n, big, function () { say('Saved as a new picture.'); all(); }); };
    var camBox = $('[data-ph-cambox]'), video = $('video');
    var camOff = function () { if (cam) cam.getTracks().forEach(function (t) { t.stop(); }); cam = null; camBox.hidden = true; };
    $('[data-ph-camoff]').onclick = camOff;
    $('[data-ph-cam]').onclick = function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('This computer has no camera here.'); return; }
      navigator.mediaDevices.getUserMedia({ video: true }).then(function (s) { cam = s; video.srcObject = s; camBox.hidden = false; video.play(); say(''); }).catch(function () { say('The camera could not be used. Check that this computer has one and that it is allowed.'); });
    };
    $('[data-ph-snap]').onclick = function () { if (!video.videoWidth) return; var c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0); save('Picture ' + new Date().toLocaleString() + '.jpg', c, function () { say('The picture was saved.'); all(); }); };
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
    var table = box.querySelector('table'), msg = box.querySelector('[data-sd-msg]'), full = [], cells = [], from = Date.now(), over = false, time = box.querySelector('[data-sd-time]');
    var left = function () { return cells.filter(function (x) { return Number(x[0].value) !== full[x[1]]; }); };
    var clock = function () { var s = Math.floor((Date.now() - from) / 1000); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); };
    setInterval(function () { if (!over) time.textContent = clock(); }, 1000);
    var won = function () { if (!over && !left().length) { over = true; time.textContent = clock(); msg.textContent = 'You finished it in ' + clock() + '. Well done!'; } };
    box.querySelector('[data-sd-hint]').addEventListener('click', function () { var l = left(); if (!l.length) return; var x = l[Math.floor(Math.random() * l.length)]; x[0].value = full[x[1]]; x[0].className = ''; won(); });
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
      for (r = 0; r < 9; r++) { var tr = table.insertRow(); for (c = 0; c < 9; c++) { var td = tr.insertCell(), at = r * 9 + c; if (g[at]) td.textContent = g[at]; else { var n = document.createElement('input'); n.inputMode = 'numeric'; n.maxLength = 1; n.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1)); n.addEventListener('input', function () { this.value = this.value.replace(/[^1-9]/g, ''); this.className = ''; won(); }); td.appendChild(n); cells.push([n, at]); } } }
      from = Date.now(); over = false;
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
  document.querySelectorAll('[data-2048]').forEach(function (box) {
    var grid = box.querySelector('.p2048'), msg = box.querySelector('[data-msg]'), b = [], pts = 0, best = 0, over = false;
    try { best = Number(localStorage.getItem('dialjet-2048')) || 0; } catch (e) { best = 0; }
    var add = function () { var o = []; b.forEach(function (v, i) { if (!v) o.push(i); }); if (o.length) b[o[Math.floor(Math.random() * o.length)]] = Math.random() < 0.9 ? 2 : 4; };
    var draw = function () {
      grid.textContent = ''; b.forEach(function (v) { var i = document.createElement('i'); i.textContent = v || ''; if (v) i.setAttribute('data-n', v > 2048 ? 'x' : v); grid.appendChild(i); });
      if (pts > best) { best = pts; try { localStorage.setItem('dialjet-2048', String(best)); } catch (e) { /* private window */ } }
      box.querySelector('[data-pts]').textContent = pts; box.querySelector('[data-best]').textContent = best;
      grid.setAttribute('aria-label', 'The board, row by row: ' + b.map(function (v) { return v || 'empty'; }).join(', '));
    };
    var lineOf = function (m, i) { return [0, 1, 2, 3].map(function (k) { return m === 'l' ? i * 4 + k : m === 'r' ? i * 4 + 3 - k : m === 'u' ? k * 4 + i : (3 - k) * 4 + i; }); };
    var slide = function (m, a) { var moved = false, got = 0; for (var i = 0; i < 4; i++) { var at = lineOf(m, i), l = at.map(function (x) { return a[x]; }).filter(Boolean), o = []; while (l.length) { var v = l.shift(); if (l[0] === v) { v += l.shift(); got += v; } o.push(v); } at.forEach(function (x, k) { var n = o[k] || 0; if (a[x] !== n) { a[x] = n; moved = true; } }); } return [moved, got]; };
    var move = function (m) {
      if (over) return; var had = b.indexOf(2048) >= 0, r = slide(m, b); if (!r[0]) return; pts += r[1]; add(); draw();
      if (!had && b.indexOf(2048) >= 0) msg.textContent = 'You made 2048! You can go on.';
      if (!['l', 'r', 'u', 'd'].some(function (k) { return slide(k, b.slice())[0]; })) { over = true; msg.textContent = 'No more moves. You have ' + pts + ' points.'; }
    };
    var start = function () { b = Array(16).fill(0); pts = 0; over = false; add(); add(); draw(); msg.textContent = 'Push the tiles. Two of the same number join into one.'; };
    box.addEventListener('click', function (e) { var k = e.target.closest('[data-mv]'); if (k) move(k.getAttribute('data-mv')); });
    document.addEventListener('keydown', function (e) { var m = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' }[e.key]; if (m && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); move(m); } });
    var sx = 0, sy = 0;
    grid.addEventListener('pointerdown', function (e) { sx = e.clientX; sy = e.clientY; });
    grid.addEventListener('pointerup', function (e) { var x = e.clientX - sx, y = e.clientY - sy; if (Math.max(Math.abs(x), Math.abs(y)) > 24) move(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'r' : 'l') : (y > 0 ? 'd' : 'u')); });
    box.querySelector('[data-new]').addEventListener('click', start); start();
  });
  document.querySelectorAll('[data-15]').forEach(function (box) {
    var grid = box.querySelector('.p15'), msg = box.querySelector('[data-msg]'), b = [], n = 0;
    var near = function (i, j) { return Math.abs(Math.floor(i / 4) - Math.floor(j / 4)) + Math.abs(i % 4 - j % 4) === 1; };
    var put = function (i) { var z = b.indexOf(0); if (!near(i, z)) return false; b[z] = b[i]; b[i] = 0; return true; };
    var draw = function () { grid.textContent = ''; b.forEach(function (v, i) { var k = document.createElement('button'); k.type = 'button'; k.textContent = v || ''; k.disabled = !v; if (!v) k.setAttribute('aria-label', 'Empty'); k.addEventListener('click', function () { if (!put(i)) return; n++; draw(); if (b.every(function (x, q) { return x === (q + 1) % 16; })) msg.textContent = 'You finished it in ' + n + ' moves!'; else msg.textContent = 'Moves: ' + n; }); grid.appendChild(k); }); };
    // Mixed by real moves, so it can always be finished.
    var start = function () { b = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0]; for (var q = 0; q < 400; q++) put(Math.floor(Math.random() * 16)); n = 0; draw(); msg.textContent = 'Put the numbers in order, 1 to 15.'; };
    box.querySelector('[data-new]').addEventListener('click', start); start();
  });
}
// Recorder and Player: sound kept in this browser only.
function audioJs() {
  var rec = document.querySelector('[data-rec]'), pl = document.querySelector('[data-player]'), box = rec || pl; if (!box) return;
  var $ = function (q) { return box.querySelector(q); }, name = rec ? 'rec' : 'aud';
  var msg = $('[data-au-msg]'), ul = $('[data-au-list]'), db = null, items = [], say = function (t) { msg.textContent = t; };
  var store = function (m) { return db.transaction('a', m).objectStore('a'); };
  var mmss = function (s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); };
  var btn = function (t, fn, label) { var b = document.createElement('button'); b.type = 'button'; b.className = 'ghost small'; b.textContent = t; if (label) b.setAttribute('aria-label', label); b.onclick = fn; return b; };
  var down = function (x) { var a = document.createElement('a'); a.href = URL.createObjectURL(x.b); a.download = x.n + (/\.\w+$/.test(x.n) ? '' : /mp4/.test(x.b.type) ? '.m4a' : '.webm'); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); };
  var after = null;
  var draw = function () {
    store('readonly').getAll().onsuccess = function (e) {
      items = e.target.result.filter(function (x) { return x.k === name; }); if (rec) items.reverse(); ul.textContent = '';
      if (!items.length) { var no = document.createElement('li'); no.textContent = rec ? 'No recordings yet.' : 'No audio yet.'; ul.appendChild(no); }
      items.forEach(function (x) {
        var li = document.createElement('li'), t = document.createElement('b'), r = document.createElement('div'); t.textContent = x.n; r.className = 'row';
        var s = document.createElement('span'); s.className = 'muted'; s.textContent = (x.len ? mmss(x.len) : '') + (x.at > 5 && pl ? ' You were at ' + mmss(x.at) : '');
        li.appendChild(t); li.appendChild(document.createElement('br')); li.appendChild(s); li.appendChild(r);
        if (rec) { var a = document.createElement('audio'); a.controls = true; a.preload = 'none'; a.src = URL.createObjectURL(x.b); li.insertBefore(a, r); } else r.appendChild(btn('Play', function () { play(items.indexOf(x)); }, 'Play ' + x.n));
        r.appendChild(btn('Rename', function () { var n = window.prompt('New name', x.n); if (n && n.trim()) { x.n = n.trim().slice(0, 80); store('readwrite').put(x).onsuccess = draw; } }, 'Rename ' + x.n));
        r.appendChild(btn('Save a copy', function () { down(x); }, 'Save a copy of ' + x.n));
        r.appendChild(btn('Delete', function () { if (window.confirm('Delete ' + x.n + '?')) store('readwrite').delete(x.id).onsuccess = function () { say('Deleted.'); draw(); }; }, 'Delete ' + x.n));
        ul.appendChild(li);
      });
      if (after) { after(); after = null; }
    };
  };
  var play = function () {};
  var o; try { o = indexedDB.open('dialjet-audio', 1); } catch (e) { say('This browser does not keep sound.'); return; }
  o.onupgradeneeded = function () { o.result.createObjectStore('a', { keyPath: 'id', autoIncrement: true }); };
  o.onerror = function () { say('This browser does not keep sound. A private window never does.'); };
  o.onsuccess = function () { db = o.result; draw(); };
  if (rec) {
    var go = $('[data-rec-go]'), time = $('[data-rec-time]'), cv = $('canvas'), g = cv.getContext('2d'), r = null, from = 0, timer = null;
    go.addEventListener('click', function () {
      if (r) { r.stop(); return; }
      if (!db || !navigator.mediaDevices || !window.MediaRecorder) { say('This browser cannot record. A microphone is needed.'); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        var parts = [], ac = null, an = null, lv = [];
        try { ac = new window.AudioContext(); an = ac.createAnalyser(); an.fftSize = 512; ac.createMediaStreamSource(s).connect(an); } catch (e) { an = null; }
        r = new window.MediaRecorder(s); from = Date.now(); go.className = 'prec on'; go.setAttribute('aria-label', 'Stop'); say('Recording. Press the button to stop.');
        r.ondataavailable = function (e) { if (e.data.size) parts.push(e.data); };
        r.onstop = function () {
          var len = (Date.now() - from) / 1000; clearInterval(timer); s.getTracks().forEach(function (t) { t.stop(); }); if (ac) ac.close();
          go.className = 'prec'; go.setAttribute('aria-label', 'Record'); time.textContent = '0:00'; g.clearRect(0, 0, cv.width, cv.height);
          var q = store('readwrite').add({ k: name, n: 'Recording ' + new Date(from).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), b: new Blob(parts, { type: r.mimeType }), len: len }); r = null;
          q.onsuccess = function () { say('Saved.'); draw(); }; q.onerror = function () { say('There is no room to save it.'); };
        };
        r.start(1000);
        var buf = an ? new Uint8Array(an.fftSize) : null;
        timer = setInterval(function () {
          var sec = (Date.now() - from) / 1000; time.textContent = mmss(sec); if (sec > 3 * 3600 && r) r.stop(); if (!an) return;
          an.getByteTimeDomainData(buf); var m = 0; for (var i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i] - 128)); lv.push(m / 128); if (lv.length > 95) lv.shift();
          g.clearRect(0, 0, cv.width, cv.height); g.fillStyle = '#ff6b5e'; lv.forEach(function (v, i) { var h = Math.max(2, v * 60); g.fillRect(i * 4, 32 - h / 2, 2.5, h); });
        }, 100);
      }).catch(function () { say('The microphone could not be used. Check that this computer has one and that it is allowed.'); });
    });
    window.addEventListener('beforeunload', function (e) { if (r) e.preventDefault(); });
    return;
  }
  var au = $('audio'), cur = null, url = '', speed = $('[data-au-speed]'), sleep = $('[data-au-sleep]'), nap = null, last = 0;
  play = function (i) {
    if (!items[i]) return; cur = items[i]; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(cur.b); au.src = url; $('[data-au-now]').textContent = cur.n; say('');
    var me = cur; au.onloadedmetadata = function () { au.playbackRate = Number(speed.value); if (Number.isFinite(au.duration)) me.len = au.duration; if (me.at > 5 && !(me.at > au.duration - 5)) au.currentTime = me.at; };
    au.play().catch(function () { say('Press play to start.'); });
  };
  var mark = function () { if (cur && db) { cur.at = au.currentTime; store('readwrite').put(cur); } };
  au.addEventListener('timeupdate', function () { if (Math.abs(au.currentTime - last) > 5) { last = au.currentTime; mark(); } });
  au.addEventListener('pause', mark);
  au.addEventListener('error', function () { if (cur) say('This file cannot be played here. MP3 files work best.'); });
  au.addEventListener('ended', function () { if (!cur) return; cur.at = 0; store('readwrite').put(cur); play(items.indexOf(cur) + 1); });
  $('[data-au-prev]').onclick = function () { play(items.indexOf(cur) - 1); }; $('[data-au-next]').onclick = function () { play(items.indexOf(cur) + 1); };
  $('[data-au-back]').onclick = function () { au.currentTime = Math.max(0, au.currentTime - 15); }; $('[data-au-fwd]').onclick = function () { au.currentTime += 30; };
  speed.onchange = function () { au.playbackRate = Number(speed.value); };
  sleep.onchange = function () { clearTimeout(nap); var m = Number(sleep.value); if (m) { nap = setTimeout(function () { au.pause(); sleep.value = '0'; }, m * 60000); say('It stops in ' + m + ' minutes.'); } else say(''); };
  $('input[type=file]').addEventListener('change', function () {
    var f = Array.prototype.slice.call(this.files), n = 0, bad = 0; this.value = ''; if (!db) return;
    var next = function () { var x = f.shift(); if (!x) { after = function () { say(n + (n === 1 ? ' file was added.' : ' files were added.') + (bad ? ' ' + bad + ' could not be added.' : '')); }; draw(); return; } if (!/^audio\//.test(x.type)) { bad++; next(); return; } var q = store('readwrite').add({ k: name, n: x.name.replace(/\.\w{2,4}$/, '').slice(0, 80), b: x, at: 0 }); q.onsuccess = function () { n++; next(); }; q.onerror = function () { bad++; next(); }; };
    next();
  });
}
// Drawing, and making a password. Nothing here is sent anywhere.
function drawJs(WORDS) {
  document.querySelectorAll('[data-draw]').forEach(function (box) {
    var $ = function (q) { return box.querySelector(q); }, c = $('canvas'), g = c.getContext('2d'), old = [], on = false, msg = $('[data-dr-msg]'), KEY = 'dialjet-draw';
    var blank = function () { g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); };
    var keep = function () { try { localStorage.setItem(KEY, c.toDataURL('image/png')); } catch (e) { msg.textContent = 'This drawing is too big to keep here. Save a copy.'; } };
    var at = function (e) { var r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    blank();
    var was = null; try { was = localStorage.getItem(KEY); } catch (e) { was = null; }
    if (was && /^data:image\/png;base64,/.test(was)) fetchBlob(was, function (b) { createImageBitmap(b).then(function (i) { g.drawImage(i, 0, 0); }); });
    function fetchBlob(u, done) { var s = atob(u.split(',')[1]), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); done(new Blob([a], { type: 'image/png' })); }
    c.addEventListener('pointerdown', function (e) { e.preventDefault(); if (c.setPointerCapture) c.setPointerCapture(e.pointerId); old.push(g.getImageData(0, 0, c.width, c.height)); if (old.length > 12) old.shift(); on = true; var p = at(e), k = box.querySelector('input[name=dc]:checked').value; g.strokeStyle = k; g.lineWidth = Number($('[data-dr-size]').value) * (k === '#ffffff' ? 3 : 1.5); g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + 0.1, p[1]); g.stroke(); });
    c.addEventListener('pointermove', function (e) { if (!on) return; var p = at(e); g.lineTo(p[0], p[1]); g.stroke(); });
    var end = function () { if (on) { on = false; keep(); } }; c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    $('[data-dr-undo]').addEventListener('click', function () { var x = old.pop(); if (x) { g.putImageData(x, 0, 0); keep(); } });
    $('[data-dr-clear]').addEventListener('click', function () { old.push(g.getImageData(0, 0, c.width, c.height)); blank(); keep(); });
    $('[data-dr-save]').addEventListener('click', function () { c.toBlob(function (b) { var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'drawing.png'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 9000); }); });
  });
  document.querySelectorAll('[data-pwm]').forEach(function (box) {
    var $ = function (q) { return box.querySelector(q); }, out = $('[data-pw-out]'), ABC = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    // An even pick: numbers past the last full round are thrown away.
    var pick = function (n) { var a = new Uint32Array(1), top = Math.floor(4294967296 / n) * n; do { window.crypto.getRandomValues(a); } while (a[0] >= top); return a[0] % n; };
    var make = function () {
      var k = $('[data-pw-kind]').value, n = Number($('[data-pw-len]').value), s = '', i, bits;
      if (k === 'words') { var w = []; for (i = 0; i < n + 2; i++) { var t = WORDS[pick(WORDS.length)]; w.push(t.charAt(0).toUpperCase() + t.slice(1)); } s = w.join('-') + '-' + (10 + pick(90)); bits = (n + 2) * Math.log(WORDS.length) / Math.LN2 + 6.5; } else if (k === 'pin') { for (i = 0; i < n + 3; i++) s += pick(10); bits = 0; } else { for (i = 0; i < 8 + n * 4; i++) s += ABC.charAt(pick(ABC.length)); bits = (8 + n * 4) * 5.8; }
      out.textContent = s; $('[data-pw-how]').textContent = k === 'pin' ? 'Good for a door or a voicemail, not for a website.' : bits > 60 ? 'Very strong' : bits > 44 ? 'Strong' : 'Make it longer for a bank or email'; $('[data-pw-msg]').textContent = '';
    };
    ['[data-pw-kind]', '[data-pw-len]'].forEach(function (q) { $(q).addEventListener('input', make); });
    $('[data-pw-new]').addEventListener('click', make);
    $('[data-pw-copy]').addEventListener('click', function () { navigator.clipboard.writeText(out.textContent).then(function () { $('[data-pw-msg]').textContent = 'Copied.'; }, function () { $('[data-pw-msg]').textContent = 'Please copy it by hand.'; }); });
    make();
  });
}
// Short everyday words, easy to spell.
const WORDS = 'apple anchor arrow autumn bagel barrel basket beacon berry blanket bottle bread breeze bridge bright broom bucket butter button cabin candle canvas carrot castle cedar chair cherry circle clever cloud clover coffee copper corner cotton cousin cradle crayon cricket crystal curtain daisy dawn desert dinner doctor dollar donkey dragonfly drawer eagle early earth easel eight elbow engine evening fabric falcon family farmer feather fiddle fifty finger flower forest fossil fountain friend garden garlic gentle ginger glove golden grape gravel green guitar hammer handle harbor harvest hazel helmet honey horizon hundred island jacket jelly journey jungle kettle kitchen ladder lantern laundry lemon letter library lily linen little lucky magnet mango maple marble market meadow melon middle mirror mitten monday morning mountain muffin napkin needle nickel night noodle number oatmeal ocean olive onion orange orchard otter oven paper parrot pasture peach peanut pebble pencil pepper picture pillow pilot planet plum pocket pony potato prairie puddle pumpkin puzzle quarter quiet quilt rabbit radish rainbow raisin river robin rocket rooster saddle sailor salmon sandwich sapphire season seven shadow silver simple sister spoon spring squirrel station stone summer sunny table tablet teacup thunder ticket timber tomato towel tractor train travel tulip turtle umbrella valley velvet village violin wagon walnut water weather whistle willow window winter wonder yellow zebra'.split(' ');
const DRAW = `(${drawJs.toString()})(${JSON.stringify(WORDS)});`;
const AUDIO = `(${audioJs.toString()})();`;
const ascii = (s) => s.replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const QR = `(${qrJs.toString()})((${otpJs.toString()})(), ${ascii(require('../decency').views.toString())});`;
const MORE = `(${moreJs.toString()})();`;
const LIB = require('../vendor/jsqr');
// Clothing: a photo that does not load gives way to the drawing under it.
const PICS = "document.querySelectorAll('.pwear img').forEach(function(i){var no=function(){i.remove();};i.addEventListener('error',no);if(i.complete&&!i.naturalWidth)no();});";
module.exports = { otpJs, QR, MORE, LIB, tags: { qr: `<script>${LIB}</script><script>${QR}</script>`, more: `<script>${MORE}</script>`, audio: `<script>${AUDIO}</script>`, draw: `<script>${DRAW}</script>`, pics: `<script>${PICS}</script>` }, scripts: [LIB, QR, MORE, AUDIO, DRAW, PICS] };
