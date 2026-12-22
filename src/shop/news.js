'use strict';
// What's new on mydialdesk.com (tester list 6, item 11): whatsnew.json,
// newest first, the newest 8, one plain line each. scripts/sync-guide.js puts
// it in place of <!--WHATSNEW--> in guide/index.html.
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const newsHtml = (list) => '<ul class="news">' + list.slice(0, 8).map((x) => `<li><b>${esc(x.date)}:</b> ${esc(x.text)}</li>`).join('') + '</ul>';
const fillNews = (html, list) => html.replace('<!--WHATSNEW-->', () => newsHtml(list));
module.exports = { newsHtml, fillNews };
