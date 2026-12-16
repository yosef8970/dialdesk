'use strict';
// Usage: node scripts/hash-pin.js   (type the PIN when asked; it is not shown)
// Prints DIALDESK_PIN_HASH. Only the hash is stored, never the PIN.
const { hashPin } = require('../src/session');
const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl.stdoutMuted = true;
rl._writeToOutput = function (s) { if (!rl.stdoutMuted) rl.output.write(s); };
process.stdout.write('New Dialdesk PIN (6-12 digits): ');
rl.question('', (pin) => {
  rl.close();
  process.stdout.write('\n');
  if (!/^\d{6,12}$/.test(pin)) { console.error('PIN must be 6 to 12 digits.'); process.exit(1); }
  console.log('DIALDESK_PIN_HASH=' + hashPin(pin));
});
