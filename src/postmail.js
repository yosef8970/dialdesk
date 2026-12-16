'use strict';
// Mail a PDF as a real letter by USPS First-Class, through PostGrid
// (postgrid.com; docs.postgrid.com: POST /print-mail/v1/letters, x-api-key).
// PostGrid prints it, adds a blank first page with the address, and mails
// it. A test_sk_ key is practice mode: nothing is really mailed.

const URL_LETTERS = 'https://api.postgrid.com/print-mail/v1/letters';

function createPostMail({ apiKey, fetchImpl = fetch, timeoutMs = 9000 }) {
  if (!/^(live|test)_sk_[\w-]{10,200}$/.test(String(apiKey || ''))) return null;
  const live = String(apiKey).startsWith('live_sk_');

  function contact(form, who, a) {
    const parts = String(a.name || '').trim().split(/\s+/);
    form.append(`${who}[firstName]`, parts[0] || 'Resident');
    if (parts.length > 1) form.append(`${who}[lastName]`, parts.slice(1).join(' '));
    form.append(`${who}[addressLine1]`, a.line1);
    if (a.line2) form.append(`${who}[addressLine2]`, a.line2);
    form.append(`${who}[city]`, a.city);
    form.append(`${who}[provinceOrState]`, a.state);
    form.append(`${who}[postalOrZip]`, a.zip);
    form.append(`${who}[countryCode]`, 'US');
  }

  // pdf: base64 text of a PDF, or html: a letter to print. to/from: { name, line1, line2, city, state, zip }.
  async function send({ pdf, html, to, from, description }) {
    const form = new FormData();
    contact(form, 'to', to);
    contact(form, 'from', from);
    if (html) form.append('html', String(html));
    else form.append('pdf', new Blob([Buffer.from(pdf, 'base64')], { type: 'application/pdf' }), 'document.pdf');
    form.append('addressPlacement', 'insert_blank_page');
    form.append('mailingClass', 'first_class');
    form.append('color', 'false');
    form.append('doubleSided', 'false');
    form.append('description', String(description || 'Mailed by phone').slice(0, 100));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(URL_LETTERS, { method: 'POST', headers: { 'x-api-key': apiKey }, body: form, signal: ctrl.signal });
      let j = null;
      try { j = await res.json(); } catch { j = null; }
      if (!res.ok || !j || !j.id) {
        const code = (j && j.error && j.error.type) || 'error';
        throw Object.assign(new Error('postgrid ' + code), { kind: 'postgrid', status: res.status, code });
      }
      return { id: j.id, live: j.live === true };
    } finally {
      clearTimeout(timer);
    }
  }

  return { live, send };
}

// A mailing address saved on the website.
function cleanMailAddress(x) {
  if (!x) return null;
  const c = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const a = { name: c(x.name, 40), line1: c(x.line1, 60), line2: c(x.line2, 60), city: c(x.city, 40), state: c(x.state, 3).toUpperCase(), zip: c(x.zip, 10) };
  if (!a.name || !a.line1 || !a.city || !/^[A-Z]{2}$/.test(a.state) || !/^\d{5}(-\d{4})?$/.test(a.zip)) return null;
  return a;
}

module.exports = { createPostMail, cleanMailAddress };
