'use strict';
const { redactSecrets } = require('./connectors/redact');
// Turn an email body into plain text that is pleasant to hear on a phone.
// Removes HTML, tracking links, quoted replies, signatures and footers.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', copy: '(c)', reg: '(R)', trade: '(TM)' };

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => safeChar(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => safeChar(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? ' ');
}

function safeChar(code) {
  try {
    return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
  } catch {
    return ' ';
  }
}

function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|head|title)[\s\S]*?<\/\1>/gi, ' ')
      // Hidden preheaders and tracking pixels.
      .replace(/<[^>]+display\s*:\s*none[^>]*>[\s\S]*?<\/[^>]+>/gi, ' ')
      .replace(/<img[^>]*>/gi, ' ')
      .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<[^>]+>/g, ' ')
  );
}

const SIGNATURE_MARKERS = [
  /^--\s*$/,
  /^sent from my (iphone|ipad|android|phone|mobile|galaxy)/i,
  /^get outlook for/i,
];
const QUOTE_HEADERS = [
  /^on .{3,200}wrote:\s*$/i,
  /^-{2,}\s*original message\s*-{2,}/i,
  /^-{2,}\s*forwarded message\s*-{2,}/i,
  /^from:\s.+$/i, // Outlook-style quoted header block
  /^_{5,}$/,
];
const FOOTER_LINE = /(unsubscribe|manage (your )?preferences|view (this email )?in (your )?browser|privacy policy|you are receiving this|you received this|update your email preferences|all rights reserved)/i;

function cleanText(text) {
  const out = [];
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  for (let raw of lines) {
    const line = raw.trim();
    if (SIGNATURE_MARKERS.some((r) => r.test(line))) break;
    if (QUOTE_HEADERS.some((r) => r.test(line)) && out.join(' ').trim().length > 0) break;
    if (line.startsWith('>')) continue; // quoted reply
    if (FOOTER_LINE.test(line)) continue;
    out.push(line);
  }
  return out
    .join('\n')
    // Links: tracking URLs are noise on a phone.
    .replace(/https?:\/\/\S+/gi, ' (link) ')
    .replace(/\bwww\.\S+/gi, ' (link) ')
    .replace(/\S+@\S+\.\S+/g, (m) => m.replace(/@/, ' at ')) // speakable addresses
    .replace(/(\(link\)\s*){2,}/g, '(link) ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .replace(/[*_~|#=]{2,}/g, ' ')
    .trim();
}

// Numbers read the way a person would: a phone number, code, order or
// tracking number digit by digit ("7 4 0 1"), and an amount, a year or a
// count as a number ("7,401 dollars", "2026").
const spell = (x) => String(x).replace(/[^0-9A-Za-z]/g, '').toUpperCase().split('').join(' ');
const ID_WORDS = '(?:code|codes|otp|passcode|pin|verification|confirmation|confirm|order|orders|tracking|track|reference|ref|account|acct|invoice|receipt|ticket|case|claim|member|membership|policy|booking|reservation|flight|zip|zip code|extension|ext|serial|model|item|sku|id|number|no\\.|#|ending in|ends in|last 4|last four|digits)';
const ID_AFTER = new RegExp(`\\b(${ID_WORDS})(\\s*(?:number|no\\.?|#|is|:|-)?\\s*(?:is|:)?\\s*)(#?\\s?)([A-Za-z]{0,4}\\d[\\dA-Za-z-]{2,30})\\b`, 'gi');
// Security codes, passwords, SSNs and card numbers are never read out
// (src/connectors/redact.js): "Your code is 482913" is read as
// "Your code (not read)".
function speakNumbers(text, opts) {
  return redactSecrets(String(text), opts)
    .replace(/(^|\s)#\s?(?=[A-Za-z]{0,4}\d)/g, '$1number ')
    // Phone numbers: (732) 555-0101, 732-555-0101, 732.555.0101, +1 732 555 0101.
    .replace(/(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-](\d{4})\b/g, (m, a, b, c) => `${spell(a)}, ${spell(b)}, ${spell(c)}`)
    // A number after "code", "order", "tracking", "ending in"...: digit by digit.
    .replace(ID_AFTER, (m, w, mid, hash, id) => `${w}${mid}${hash ? '' : ''}${id.split('-').map(spell).join(', ')}`)
    // Letters and digits mixed, like a tracking number: each one.
    .replace(/\b(?=[A-Za-z0-9]*\d[A-Za-z0-9]*\d[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{6,30}\b/g, (m) => (/^\d+(st|nd|rd|th|am|pm|s|k|mb|gb|kg|lb|lbs|oz|ft|mph)$/i.test(m) ? m : spell(m)))
    // A long run of digits with no commas is an identifier, not an amount
    // (not after a dollar sign or before a decimal point).
    .replace(/(^|[^$\d.,])(\d{5,})(?![\d.,]\d)/g, (m, pre, d) => `${pre}${spell(d)}`);
}

function bodyToSpeech(body, isHtml) {
  return cleanText(isHtml ? htmlToText(body) : body);
}

// Split into chunks of roughly maxLen characters at sentence boundaries so
// the caller can pause, repeat or skip between parts.
function chunk(text, maxLen = 450) {
  const sentences = String(text)
    .replace(/([^.!?:;,\s])[ \t]*\n+/g, '$1. ')
    .replace(/\s*\n+\s*/g, ' ')
    .split(/(?<=[.!?])\s+/);
  const chunks = [];
  let cur = '';
  for (let s of sentences) {
    s = s.replace(/^\.\s*/, '').trim();
    if (!s || s === '.') continue;
    while (s.length > maxLen) {
      if (cur) { chunks.push(cur); cur = ''; }
      const cut = s.lastIndexOf(' ', maxLen) > maxLen / 2 ? s.lastIndexOf(' ', maxLen) : maxLen;
      chunks.push(s.slice(0, cut));
      s = s.slice(cut).trim();
    }
    if ((cur + ' ' + s).trim().length > maxLen) {
      chunks.push(cur);
      cur = s;
    } else {
      cur = (cur + ' ' + s).trim();
    }
  }
  if (cur) chunks.push(cur);
  return chunks.length ? chunks : ['This message has no readable text.'];
}

// Simple extractive summary used when no AI key is configured or the AI call
// fails: the first sentences, capped.
function extractiveSummary(text, maxLen = 300) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= maxLen) return t || 'This message has no readable text.';
  const cut = t.slice(0, maxLen);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return (end > 80 ? cut.slice(0, end + 1) : cut + '...').trim();
}

module.exports = { speakNumbers, htmlToText, cleanText, bodyToSpeech, chunk, extractiveSummary, decodeEntities };
