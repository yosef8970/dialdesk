'use strict';
// The website follows the phone: a section for each main-menu key (1 to
// 8), with a few tabs inside, then the account pages. Short menus: never
// more than 4 tabs in a section.
const SECTIONS = [
  { id: 'home', mi: 'home', name: 'Home', ic: '🏠', tabs: [['home', 'Home']] },
  { id: 'mail', mi: 'mail', key: '1', name: 'Email and packages', ic: '📧', tabs: [['email', 'Email folders'], ['alerts', 'Account alerts'], ['letters', 'Letters and fax']] },
  { id: 'travel', mi: 'directions_car', key: '2', name: 'Getting around', ic: '🚕', tabs: [['cars', 'Car services'], ['places', 'Saved places']] },
  { id: 'shop', mi: 'shopping_cart', key: '3', name: 'Shopping', ic: '🛒', tabs: [['list', 'Shopping list'], ['price', 'Best price'], ['orders', 'Orders and stores'], ['shopset', 'Limits']] },
  { id: 'calls', mi: 'call', key: '4', name: 'Calls and contacts', ic: '📞', tabs: [['book', 'Address book'], ['support', 'Companies'], ['gemachs', 'Gemachs and hotlines'], ['messages', 'Messages']] },
  { id: 'today', mi: 'partly_cloudy_day', key: '5', name: 'Today', ic: '☀️', tabs: [['today', 'Weather and markets']] },
  { id: 'minyan', mi: 'synagogue', key: '6', name: 'Minyan and zmanim', ic: '🕍', tabs: [['minyan', 'Minyan and zmanim']] },
  { id: 'money', mi: 'payments', key: '7', name: 'Money', ic: '💵', tabs: [['accounts', 'Banks and budget'], ['sites', 'Bills on websites'], ['money', 'Paying someone']] },
  { id: 'ask', mi: 'forum', key: '8', name: 'Assistant', ic: '💬', tabs: [['ask', 'Assistant']] },
  { id: 'apps', mi: 'smartphone', name: 'My phone', ic: '📱', tabs: [['apps', 'My phone']] },
  { id: 'features', mi: 'settings', group: 'Your account', name: 'Turn features on or off', ic: '🔘', tabs: [['features', 'Features and voice']] },
  { id: 'security', mi: 'security', name: 'Security', ic: '🔒', tabs: [['security', 'Security'], ['activity', 'Call log']] },
  { id: 'connect', mi: 'link', name: 'Connections', ic: '🔌', tabs: [['connect', 'Connections']] },
];
// The same names in one line, for llms.txt: "Shopping (Shopping list, Best
// price, ...)". Generated from SECTIONS so it never drifts from the menu.
const sectionNames = () => SECTIONS.map((x) => (x.tabs.length > 1 ? `${x.name} (${x.tabs.map(([, n]) => n).join(', ')})` : x.name)).join(', ');

module.exports = { SECTIONS, sectionNames };
