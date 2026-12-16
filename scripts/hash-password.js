'use strict';
// Usage: node scripts/hash-password.js   (type the password; it is not shown)
// Prints DIALDESK_ADMIN_HASH for the settings website. Only the hash is stored.
const { hashPassword } = require('../src/admin');
const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl._writeToOutput = function () {};
process.stdout.write('New settings password (at least 10 characters): ');
rl.question('', (pw) => {
  rl.close();
  process.stdout.write('\n');
  if (pw.length < 10) { console.error('Use at least 10 characters.'); process.exit(1); }
  console.log('DIALDESK_ADMIN_HASH=' + hashPassword(pw));
});
