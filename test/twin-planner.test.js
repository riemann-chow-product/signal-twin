'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadConfig } = require('../src/lib/config');
const { scoreSignals } = require('../src/lib/twin');
const { heuristicPlan, validatePlan } = require('../src/lib/planner');

const example = path.resolve(__dirname, '../config/example.json');
const config = loadConfig({ path: example, env: {} });
const now = new Date();

const signals = [
  {
    id: 's1', source: 'x', title: 'Agent 上下文工程实践', summary: '用 MCP 和 tool use 搭一个多智能体工作流',
    url: 'https://x.com/i/web/status/1', author: ' your-favorite-account ', publishedAt: now.toISOString(),
    topics: ['Agentic AI'], trust: 1.15,
  },
  {
    id: 's2', source: 'rss', title: '某咖啡店开业', summary: '街角新店', url: 'https://feed.test/coffee',
    author: '', publishedAt: now.toISOString(), topics: [], trust: 1,
  },
];

test('twin scoring ranks persona-aligned signals higher', () => {
  const scored = scoreSignals(signals, config, {}, now);
  assert.equal(scored[0].id, 's1');
  assert.ok(scored[0].twinReasons.some((reason) => reason.includes('欣赏的账号')));
});

test('heuristic planner produces valid items', () => {
  const scored = scoreSignals(signals, config, {}, now);
  const plan = heuristicPlan({ scored, config, state: {}, count: 3, now });
  assert.ok(plan.items.length >= 1);
  for (const item of plan.items) {
    assert.ok(item.id && item.title && item.platform);
    assert.ok(['wechat', 'x', 'zhihu'].includes(item.platform));
    assert.ok(Array.isArray(item.outline) && item.outline.length >= 3);
    assert.ok(item.signalIds.every((id) => signals.some((signal) => signal.id === id)));
  }
});

test('validatePlan drops invalid platforms and empty titles', () => {
  const plan = validatePlan({
    items: [
      { title: '好选题', platform: 'wechat', signalIds: ['s1'], priority: 0.9 },
      { title: '', platform: 'x' },
      { title: '坏平台', platform: 'myspace' },
    ],
  }, new Set(['s1']));
  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].source, 'model');
  assert.deepEqual(plan.items[0].signalIds, ['s1']);
});
