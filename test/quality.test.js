'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanTitle, filterSignals } = require('../src/lib/quality');

test('cleanTitle repairs split words without joining acronyms', () => {
  assert.equal(
    cleanTitle('Agent落地难，最后一公里到底卡在哪里 | Ag entic AI'),
    'Agent落地难，最后一公里到底卡在哪里 | Agentic AI',
  );
  assert.equal(cleanTitle('AI model with context'), 'AI model with context');
  assert.equal(cleanTitle('  多\u00a0个   空白\t标题  '), '多个空白标题');
});

test('cleanTitle truncates on a word boundary with an ellipsis', () => {
  const title = cleanTitle('理解 Agent 上下文工程的六个关键决策与常见误区', 20);
  assert.ok(title.length <= 20);
  assert.match(title, /…$/);
  assert.ok(!/…\S/.test(title));
});

test('filterSignals drops junk, low-score and duplicate signals', () => {
  const now = new Date().toISOString();
  const signal = (id, title, twinScore = 0.8) => ({
    id, title, twinScore, source: 'rss', summary: '', url: `https://x.test/${id}`, publishedAt: now, topics: [],
  });
  const input = [
    signal('s1', 'Agent 上下文工程实践'),
    signal('s2', 'Agent 上下文工程实践', 0.9), // duplicate
    signal('s3', '[removed]'), // junk title
    signal('s4', '短', 1.2), // too short
    signal('s5', '低分噪音标题', 0.05), // below threshold
    signal('s6', 'Show HN: 一个演示项目'), // denylisted
    signal('s7', '另一个有价值的技术信号', 1.1),
  ];
  const result = filterSignals(input, { research: { minSignalScore: 0.2 } });
  assert.deepEqual(result.map((item) => item.id), ['s1', 's7']);
});

test('filterSignals honours a custom denylist', () => {
  const input = [{ id: 'a', title: '每周广告汇总推送', twinScore: 0.9 }];
  assert.equal(filterSignals(input, { research: { titleDenylist: ['广告'] } }).length, 0);
  assert.equal(filterSignals(input, { research: {} }).length, 1);
});
