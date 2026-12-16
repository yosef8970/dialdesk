'use strict';
// X-Twilio-Signature validation for form-encoded POST webhooks.
// signature = base64(HMAC-SHA1(authToken, url + concat(sorted(key + value))))
const crypto = require('crypto');

function computeSignature(authToken, url, params) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + (params[k] ?? ''), url);
  return crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

function validate(authToken, signature, url, params) {
  if (!authToken || !signature) return false;
  const expected = Buffer.from(computeSignature(authToken, url, params));
  const got = Buffer.from(String(signature));
  return expected.length === got.length && crypto.timingSafeEqual(expected, got);
}

module.exports = { computeSignature, validate };
