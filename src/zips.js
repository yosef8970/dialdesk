'use strict';
// Looks up a 5-digit US ZIP code typed on the keypad. Offline (see zipdata.js):
// the ZIP never leaves Dialdesk except as rounded coordinates sent to the
// National Weather Service.

const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'Washington D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  PR: 'Puerto Rico', VI: 'the Virgin Islands', GU: 'Guam', AS: 'American Samoa', MP: 'the Northern Mariana Islands',
};

let table = null;
function load() {
  if (table) return table;
  table = new Map();
  for (const line of require('./zipdata').split('\n')) {
    const [zip, lat, lon, city, st] = line.split('|');
    table.set(zip, { lat: Number(lat), lon: Number(lon), city, state: st });
  }
  return table;
}

function lookupZip(zip) {
  if (!/^\d{5}$/.test(String(zip || ''))) return null;
  const z = load().get(zip);
  if (!z) return null;
  return { zip, lat: z.lat, lon: z.lon, city: z.city, state: z.state, name: `${z.city}, ${STATES[z.state] || z.state}` };
}

// "11230" -> "1 1 2 3 0" so the voice reads digits, not a number.
function sayDigits(s) {
  return String(s).split('').join(' ');
}

module.exports = { lookupZip, sayDigits };
