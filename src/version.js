'use strict';
// Which Dialdesk this is (tester list 6, item 7). scripts/build-twilio.js
// replaces this module in the deployed bundle with the build's commit and
// date and the What's new list (whatsnew.json) as it was then. Here, from the
// source folder (tests and the local server), it reads whatsnew.json.
let news = [];
try { news = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'whatsnew.json'), 'utf8')); } catch { news = []; }
module.exports = { commit: '', built: '', news };
