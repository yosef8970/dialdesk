'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { rankChat, companyOf, findChatPage } = require('../src/ask');

test('website chat: the spoken company name is cleaned up', () => {
  assert.equal(companyOf('I want to chat with Verizon customer service'), 'verizon');
  assert.equal(companyOf('Chase'), 'chase');
  assert.equal(companyOf('talk to a live agent at Home Depot'), 'home depot');
  assert.equal(companyOf('Bank of America'), 'bank of america');
});

test('website chat: the company\'s own chat page first; middleman and social sites never', () => {
  const links = ['https://gethuman.com/chat/Verizon', 'https://www.reddit.com/r/verizon/chat', 'https://www.verizon.com/support/contact-us/', 'https://www.verizon.com/support/chat-with-us/'];
  assert.equal(rankChat(links, 'Verizon'), 'https://www.verizon.com/support/chat-with-us/');
  assert.equal(rankChat(['https://gethuman.com/chat/Verizon', 'https://www.facebook.com/verizon'], 'Verizon'), '');
  assert.equal(rankChat(['https://www.bestbuy.com/site/help-topics/contact-us/pcmcat'], 'Best Buy'), 'https://www.bestbuy.com/site/help-topics/contact-us/pcmcat');
  assert.equal(rankChat(['https://help.snapfish.com/'], 'snapfish'), 'https://help.snapfish.com/');
});

test('website chat: Google results through SerpApi pick the official page', async () => {
  const fake = async (url) => {
    assert.match(url, /serpapi\.com/);
    assert.equal(new URL(url).searchParams.get('q'), 'verizon live chat customer service');
    return { ok: true, json: async () => ({ organic_results: [{ link: 'https://gethuman.com/chat/Verizon' }, { link: 'https://www.verizon.com/support/chat-with-us/' }] }) };
  };
  assert.equal(await findChatPage('I want to chat with Verizon', { serpKey: 'k', fetchImpl: fake }), 'https://www.verizon.com/support/chat-with-us/');
});
