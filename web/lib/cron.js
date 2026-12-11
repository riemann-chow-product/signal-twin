'use strict';

/**
 * Minimal 5-field cron matcher (minute hour day-of-month month day-of-week).
 * Supports *, step values like asterisk-slash-n, lists (a,b), and ranges (a-b). No dependency.
 */

function parseField(field, min, max) {
  const value = String(field ?? '').trim();
  if (!value || value === '*') return null; // null means "any"
  const values = new Set();
  for (const part of value.split(',')) {
    const stepMatch = /^(\*|\d+-\d+|\d+)\/(\d+)$/.exec(part);
    if (stepMatch) {
      const range = stepMatch[1];
      const step = Number(stepMatch[2]);
      if (!Number.isFinite(step) || step < 1) throw new Error(`invalid cron step: ${part}`);
      let start = min;
      let end = max;
      if (range !== '*') {
        const bounds = range.split('-').map(Number);
        start = bounds[0];
        end = bounds.length > 1 ? bounds[1] : bounds[0];
      }
      for (let i = start; i <= end; i += step) values.add(i);
      continue;
    }
    const rangeMatch = /^(\d+)-(\d+)$/.exec(part);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      for (let i = start; i <= end; i += 1) values.add(i);
      continue;
    }
    if (/^\d+$/.test(part)) {
      values.add(Number(part));
      continue;
    }
    throw new Error(`invalid cron field: ${part}`);
  }
  for (const value of values) {
    if (value < min || value > max) throw new Error(`cron value out of range: ${value}`);
  }
  return values;
}

function parse(expression) {
  const fields = String(expression || '').trim().split(/\s+/);
  if (fields.length !== 5) throw new Error('cron expression must have 5 fields');
  return {
    minute: parseField(fields[0], 0, 59),
    hour: parseField(fields[1], 0, 23),
    dom: parseField(fields[2], 1, 31),
    month: parseField(fields[3], 1, 12),
    dow: parseField(fields[4], 0, 6),
  };
}

function has(set, value) {
  return set === null || set.has(value);
}

function matches(expression, date = new Date()) {
  const rules = parse(expression);
  const domRestricted = rules.dom !== null;
  const dowRestricted = rules.dow !== null;
  const dayMatch = domRestricted && dowRestricted
    ? has(rules.dom, date.getDate()) || has(rules.dow, date.getDay())
    : has(rules.dom, date.getDate()) && has(rules.dow, date.getDay());
  return has(rules.minute, date.getMinutes())
    && has(rules.hour, date.getHours())
    && has(rules.month, date.getMonth() + 1)
    && dayMatch;
}

function nextRun(expression, from = new Date(), maxDays = 60) {
  parse(expression); // validate early
  const cursor = new Date(from);
  cursor.setSeconds(0, 0);
  cursor.setTime(cursor.getTime() + 60000);
  const limit = from.getTime() + maxDays * 86400000;
  while (cursor.getTime() <= limit) {
    if (matches(expression, cursor)) return cursor;
    cursor.setTime(cursor.getTime() + 60000);
  }
  throw new Error(`no cron match within ${maxDays} days`);
}

function describe(expression) {
  const parts = String(expression || '').trim().split(/\s+/);
  if (parts.length !== 5) return expression;
  const [minute, hour, dom, , dow] = parts;
  const step = /^\*\/(\d+)$/.exec(minute);
  if (step && hour === '*' && dom === '*' && dow === '*') return `每 ${step[1]} 分钟`;
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && dom === '*' && dow === '*') {
    return `每天 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && dom === '*' && dow === '1-5') {
    return `工作日 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
  return expression;
}

module.exports = { parse, matches, nextRun, describe };
