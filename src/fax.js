'use strict';
// Send a fax through the owner's own Telnyx account (telnyx.com, about
// 1 cent a page). The owner makes a Fax Application and a number in Telnyx
// and pastes one API key; the app and number are found from the key.

const API = 'https://api.telnyx.com/v2';

function createFax({ apiKey, fetchImpl = fetch, timeoutMs = 7000 }) {
  if (!/^KEY[\w-]{20,200}$/.test(String(apiKey || ''))) return null;
  const auth = { Authorization: 'Bearer ' + apiKey };
  async function req(path, init = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(API + path, { ...init, headers: { ...auth, ...(init.headers || {}) }, signal: ctrl.signal });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j) throw Object.assign(new Error('telnyx ' + res.status), { kind: 'fax', status: res.status, code: String((j && j.errors && j.errors[0] && (j.errors[0].detail || j.errors[0].title)) || '').slice(0, 120) });
      return j;
    } finally { clearTimeout(t); }
  }
  // The Fax Application and a number on it (or any number on the account).
  async function setup() {
    const apps = (await req('/fax_applications?page[size]=5')).data || [];
    if (!apps.length) throw Object.assign(new Error('no fax app'), { kind: 'fax-setup', why: 'app' });
    const nums = (await req('/phone_numbers?page[size]=20')).data || [];
    const num = nums.find((n) => String(n.connection_id) === String(apps[0].id)) || null;
    if (!num) throw Object.assign(new Error('no fax number'), { kind: 'fax-setup', why: 'number' });
    return { connection: String(apps[0].id), from: num.phone_number };
  }
  // pdf: a Buffer. to: 10-digit US fax number.
  async function send({ pdf, to }) {
    if (!/^\d{10}$/.test(String(to))) throw Object.assign(new Error('bad fax number'), { kind: 'fax', status: 400 });
    const { connection, from } = await setup();
    const form = new FormData();
    const name = 'dd' + Date.now().toString(36) + '.pdf';
    form.append('media', new Blob([pdf], { type: 'application/pdf' }), name);
    form.append('media_name', name);
    form.append('ttl_secs', '3600');
    const up = await req('/media', { method: 'POST', body: form });
    const f = await req('/faxes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ connection_id: connection, from, to: '+1' + to, media_name: (up.data && up.data.media_name) || name }) });
    return { id: f.data && f.data.id };
  }
  return { send, setup };
}

module.exports = { createFax };
