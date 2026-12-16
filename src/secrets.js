'use strict';
// Keys connected from the Dialdesk website (stored in Twilio Sync under
// "secrets"; never shown on any page, never logged). They fill in what the
// Twilio settings do not have; a live Zinc key replaces the practice key.

const ok = {
  anthropicKey: (v) => /^sk-ant-[\w-]{20,200}$/.test(v),
  zincKey: (v) => /^zn_live_[\w-]{10,200}$/.test(v),
  mailUrl: (v) => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{10,200}\/exec$/.test(v),
  mailSecret: (v) => /^[a-f0-9]{32}$/.test(v),
  telnyxKey: (v) => /^KEY[\w-]{20,200}$/.test(v),
  postgridKey: (v) => /^(live|test)_sk_[\w-]{10,200}$/.test(v),
};
const valid = (k, v) => typeof v === 'string' && ok[k] && ok[k](v);

function applySecrets(env, sec) {
  if (!sec) return env;
  const out = { ...env };
  if (valid('anthropicKey', sec.anthropicKey) && !env.ANTHROPIC_API_KEY) out.ANTHROPIC_API_KEY = sec.anthropicKey;
  if (valid('zincKey', sec.zincKey) && !/^zn_live_/.test(env.ZINC_API_KEY || '')) out.ZINC_API_KEY = sec.zincKey;
  if (valid('mailUrl', sec.mailUrl) && valid('mailSecret', sec.mailSecret)) { out.DIALDESK_MAIL_URL = sec.mailUrl; out.DIALDESK_MAIL_SECRET = sec.mailSecret; }
  if (valid('postgridKey', sec.postgridKey) && !env.POSTGRID_API_KEY) out.POSTGRID_API_KEY = sec.postgridKey;
  if (valid('telnyxKey', sec.telnyxKey) && !env.TELNYX_API_KEY) out.TELNYX_API_KEY = sec.telnyxKey;
  return out;
}

module.exports = { applySecrets, valid };
