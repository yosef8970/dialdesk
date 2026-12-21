'use strict';
// Tier 2 "blind worker": this registry stub stays off. The working login
// helper, approved by the owner on Dec 21, 2026, is src/sites.js with
// runner/login-runner.js (a GitHub Action in the owner's private repo).
//
// It would log into a non-financial website for the owner with a password
// from the vault and read back one fact. It stays off: the registry loads it
// only with DIALDESK_TIER2=on, and this stub refuses to run at all.
// Turning it on reverses the owner's earlier "no robot logins" rule, so it
// needs the owner's written approval first. Hard limits if it ever runs:
//   - non-financial sites only, opt-in per site;
//   - never solves or bypasses a CAPTCHA; stops at any 2FA code request;
//   - the password is opened only inside the worker, never logged, spoken,
//     or sent to an AI;
//   - fails by voice, never hands off to a person;
//   - needs its own small server (Twilio Functions cannot run a browser).

module.exports = {
  id: 'worker.blind',
  tier: '2',
  title: 'Website check',
  scopes: ['read'],
  sensitive: true,
  needsSetup: true,
  async list() {
    throw Object.assign(new Error('Tier 2 is not approved'), { kind: 'not-approved' });
  },
};
