'use strict';

const crypto = require('node:crypto');

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function nowIso(date = new Date()) {
  return date.toISOString();
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/** Local calendar day key, e.g. 2026-12-10. */
function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function minutesOfDay(date = new Date(), timeZone = '') {
  const local = date.getHours() * 60 + date.getMinutes();
  if (!timeZone) return local;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return local;
    return (hour % 24) * 60 + minute;
  } catch (_) {
    return local;
  }
}

function parseHHMM(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Quiet ranges may wrap midnight, e.g. 23:00 -> 08:00. */
function isQuietHour(minutes, ranges = []) {
  return ranges.some((range) => {
    const start = parseHHMM(range.start);
    const end = parseHHMM(range.end);
    if (start === null || end === null) return false;
    if (start === end) return true;
    if (start < end) return minutes >= start && minutes < end;
    return minutes >= start || minutes < end;
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function stripHtml(input) {
  return String(input || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Dependency-free tokenizer: ASCII words plus CJK unigrams/bigrams.
 * Good enough for taste matching without shipping an NLP model.
 */
function tokenize(text) {
  const source = String(text || '').toLowerCase();
  const tokens = [];
  let ascii = '';
  let cjk = '';

  const flushAscii = () => {
    if (ascii.length >= 2) tokens.push(ascii);
    ascii = '';
  };
  const flushCjk = () => {
    if (cjk.length === 1) {
      tokens.push(cjk);
    } else if (cjk.length > 1) {
      tokens.push(cjk);
      for (let i = 0; i < cjk.length - 1; i += 1) tokens.push(cjk.slice(i, i + 2));
    }
    cjk = '';
  };

  for (const char of source) {
    if (/[a-z0-9]/.test(char)) {
      flushCjk();
      ascii += char;
    } else if (/[\u3400-\u9fff]/.test(char)) {
      flushAscii();
      cjk += char;
    } else {
      flushAscii();
      flushCjk();
    }
  }
  flushAscii();
  flushCjk();
  return tokens;
}

function tokenSet(text) {
  return new Set(tokenize(text));
}

function jaccard(a, b) {
  const setA = a instanceof Set ? a : tokenSet(a);
  const setB = b instanceof Set ? b : tokenSet(b);
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const token of setA) if (setB.has(token)) intersection += 1;
  return intersection / (setA.size + setB.size - intersection);
}

function truncate(text, length = 160) {
  const clean = String(text || '');
  return clean.length <= length ? clean : `${clean.slice(0, length - 1)}…`;
}

function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function extractJson(text) {
  if (typeof text !== 'string') return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  return safeJsonParse(candidate.slice(start, end + 1));
}

function firstUrl(text) {
  const match = String(text || '').match(/https?:\/\/[^\s<>"')]+/);
  return match ? match[0].replace(/[.,;:]+$/, '') : null;
}

function uniqueBy(items, keyFn) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const key = keyFn(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

function redact(text, secrets = []) {
  let output = String(text || '');
  for (const secret of secrets) {
    if (secret && secret.length >= 4) output = output.split(secret).join('***');
  }
  return output;
}

module.exports = {
  sha256,
  nowIso,
  dayKey,
  minutesOfDay,
  parseHHMM,
  isQuietHour,
  sleep,
  clamp,
  stripHtml,
  tokenize,
  tokenSet,
  jaccard,
  truncate,
  safeJsonParse,
  extractJson,
  firstUrl,
  uniqueBy,
  redact,
};
