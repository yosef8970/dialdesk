'use strict';
// Moves "now" ahead by SHIFT_DAYS days for every Date read, to catch tests
// that only pass on the day they were written ("time bombs"). Used by CI:
//   SHIFT_DAYS=7 NODE_OPTIONS="--require ./scripts/shift-clock.js" npm test
const D = Number(process.env.SHIFT_DAYS || 0) * 86400000;
if (D) {
  const Real = Date;
  class Shifted extends Real {
    constructor(...a) { if (a.length === 0) super(Real.now() + D); else super(...a); }
    static now() { return Real.now() + D; }
  }
  globalThis.Date = Shifted;
}
