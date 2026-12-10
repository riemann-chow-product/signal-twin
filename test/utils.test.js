'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  tokenize, isQuietHour, parseHHMM, extractJson, firstUrl, stripHtml, sha256,
} = require('../src/lib/utils');

test('tokenizer handles English and Chinese bigrams', () => {
  const tokens = tokenize('Agent 架构与MCP');
  assert.ok(tokens.includes('agent'));
  assert.ok(tokens.includes('架构'));
  assert.ok(tokens.includes('mcp'));
  assert.ok(tokens.includes('构与'));
});

test('quiet hours wrap around midnight', () => {
  const ranges = [{ start: '23:00', end: '08:00' }];
  assert.equal(isQuietHour(parseHHMM('23:30'), ranges), true);
  assert.equal(isQuietHour(parseHHMM('03:00'), ranges), true);
  assert.equal(isQuietHour(parseHHMM('12:00'), ranges), false);
});

test('extractJson tolerates fenced markdown', () => {
  const parsed = extractJson('思考如下：\n```json\n{"items":[{"title":"A"}]}\n```\n完成');
  assert.equal(parsed.items[0].title, 'A');
});

test('firstUrl trims trailing punctuation', () => {
  assert.equal(firstUrl('发布成功 https://example.com/a.'), 'https://example.com/a');
});

test('stripHtml removes tags and decodes basics', () => {
  assert.equal(stripHtml('<p>A &amp; B</p>'), 'A & B');
});

test('sha256 is deterministic', () => {
  assert.equal(sha256('abc'), sha256('abc'));
  assert.notEqual(sha256('abc'), sha256('abd'));
});
