'use strict';
// Barcode numbers. A UPC barcode has 12 digits: a small digit printed on the
// left, ten digits under the bars, and a small check digit on the right.
// People may type all 12, or leave out the small ones; we fill them in.

function checkDigit(body) { // body: 11 digits (UPC-A) or 12 (EAN-13)
  let sum = 0;
  const d = body.split('').map(Number).reverse();
  d.forEach((x, i) => { sum += i % 2 === 0 ? x * 3 : x; });
  return String((10 - (sum % 10)) % 10);
}
const valid = (code) => checkDigit(code.slice(0, -1)) === code.slice(-1);

// Returns { ok, code, fixed } or { ok:false }.
function normalizeUpc(input) {
  const d = String(input || '').replace(/\D/g, '');
  if (d.length === 13 && d[0] === '0' && valid(d)) return { ok: true, code: d.slice(1), fixed: false };
  if (d.length === 12 || d.length === 13) return valid(d) ? { ok: true, code: d, fixed: false } : (d.length === 13 && valid(d.slice(1)) ? { ok: true, code: d.slice(1), fixed: true } : { ok: false, why: 'check' });
  if (d.length === 11) return { ok: true, code: d + checkDigit(d), fixed: true };            // left out the small right digit
  if (d.length === 10) { const b = '0' + d; return { ok: true, code: b + checkDigit(b), fixed: true }; } // left out both small digits
  if (d.length === 14 && valid(d)) return { ok: true, code: d.slice(1), fixed: true };
  if (d.length === 8) return { ok: true, code: d, fixed: false };                              // short barcode on small items
  return { ok: false, why: 'length' };
}

// Free product lookup by barcode (name and brand). Returns null if unknown.
function createUpcLookup({ fetchImpl = fetch, timeoutMs = 3500 } = {}) {
  return async function lookup(code) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl('https://api.upcitemdb.com/prod/trial/lookup?upc=' + encodeURIComponent(code), { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) return null;
      const j = await res.json();
      const it = (j.items || [])[0];
      return it && it.title ? { title: String(it.title), brand: String(it.brand || '') } : null;
    } catch { return null; } finally { clearTimeout(t); }
  };
}

module.exports = { normalizeUpc, checkDigit, createUpcLookup };
