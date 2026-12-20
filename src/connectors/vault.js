'use strict';
// Secret storage. Envelope encryption: each saved value gets its own random
// data key (AES-256-GCM); that data key is itself encrypted ("wrapped") by
// one master key. Only the wrapped form is ever stored.
//
// Backends for the master key:
//   local: DIALDESK_MASTER_KEY, 64 hex characters, in the Twilio settings.
//   kms:   later, Google Cloud KMS wraps and unwraps the data key. Same
//          sealed format with kind "kms"; nothing else changes.
//
// A decrypted value never leaves the code that asked for it: it is not
// logged, not spoken, not sent to an AI, and not returned to a web page.

const crypto = require('crypto');

const VERSION = 1;

function localKeyring(masterHex) {
  if (!/^[0-9a-f]{64}$/i.test(String(masterHex || ''))) return null;
  const master = Buffer.from(masterHex, 'hex');
  const kid = crypto.createHash('sha256').update(master).digest('hex').slice(0, 8);
  return {
    kind: 'local',
    kid,
    wrap(dataKey) { return gcmSeal(master, dataKey); },
    unwrap(wrapped) { return gcmOpen(master, wrapped); },
  };
}

function gcmSeal(key, plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

function gcmOpen(key, sealed) {
  const b = Buffer.from(String(sealed), 'base64');
  if (b.length < 29) throw new Error('sealed value too short');
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

function seal(keyring, value) {
  const dataKey = crypto.randomBytes(32);
  const out = { v: VERSION, kind: keyring.kind, kid: keyring.kid, k: keyring.wrap(dataKey), d: gcmSeal(dataKey, Buffer.from(JSON.stringify(value), 'utf8')) };
  dataKey.fill(0);
  return out;
}

function open(keyring, sealed) {
  if (!isSealed(sealed)) throw new Error('not sealed');
  if (sealed.kid !== keyring.kid) throw Object.assign(new Error('sealed with another key'), { kind: 'wrong-key' });
  const dataKey = keyring.unwrap(sealed.k);
  try { return JSON.parse(gcmOpen(dataKey, sealed.d).toString('utf8')); } finally { dataKey.fill(0); }
}

const isSealed = (x) => !!x && typeof x === 'object' && x.v === VERSION && typeof x.k === 'string' && typeof x.d === 'string';

// A store wrapper: the keys named in `sealedKeys` are saved sealed and read
// back opened. A value saved before sealing was turned on (plain) is still
// read, and is sealed the next time it is saved. Without a master key the
// store is returned as it is.
function sealedStore(store, keyring, { sealedKeys = ['secrets'], audit = null, onUnreadable = null } = {}) {
  if (!store || !keyring) return store;
  const isSealedKey = (k) => sealedKeys.includes(k);
  // Keys sealed under another master key can't be opened. They count as
  // missing (so the website still signs in and the phone still works),
  // the website asks for them again, and saving overwrites them.
  const unreadable = new Set();
  return new Proxy(store, {
    get(target, prop) {
      if (prop === 'unreadable') return () => [...unreadable];
      if (prop === 'get') {
        return async (k, ...rest) => {
          const v = await target.get(k, ...rest);
          if (!isSealedKey(k)) return v;
          // Saved before sealing was turned on: seal it now, keep using it.
          if (v != null && !isSealed(v)) { await target.set(k, seal(keyring, v)).catch(() => {}); return v; }
          if (!isSealed(v)) return v;
          if (audit) audit('secret-read', { key: k });
          try {
            const out = open(keyring, v);
            unreadable.delete(k);
            return out;
          } catch (e) {
            if (!unreadable.has(k)) { unreadable.add(k); if (onUnreadable) { try { onUnreadable(k, e.kind || 'error'); } catch { /* never breaks a read */ } } }
            return null;
          }
        };
      }
      if (prop === 'set') {
        return async (k, v, ...rest) => { const r = await target.set(k, isSealedKey(k) && v != null && !isSealed(v) ? seal(keyring, v) : v, ...rest); unreadable.delete(k); return r; };
      }
      const x = target[prop];
      return typeof x === 'function' ? x.bind(target) : x;
    },
  });
}

module.exports = { localKeyring, seal, open, isSealed, sealedStore };
