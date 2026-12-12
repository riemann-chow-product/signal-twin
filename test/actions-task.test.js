'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadConfig } = require('../src/lib/config');
const { heuristicPlan, buildPrompt } = require('../src/lib/planner');
const { applyTask } = require('../scripts/apply-action-task');

const example = path.resolve(__dirname, '../config/example.json');
const base = loadConfig({ path: example, env: {} });

test('applyTask maps task inputs onto config', () => {
  const config = applyTask(base, {
    TASK_BRIEF: '  用 3 篇讲清楚 MCP 的安全边界  ',
    TASK_POSTS: '3',
    TASK_PLATFORMS: 'wechat, x',
    TASK_TARGET_GAIN: '800',
    TASK_DEADLINE_DAYS: '14',
    TASK_INTERACTIONS: '6',
    TASK_DRY_RUN: 'true',
    TASK_MODEL: 'gpt-4.1-mini',
    TASK_TASK_ID: 't-abc123',
    TASK_TAGS: 'AI, MCP',
  });
  assert.equal(config.runtime.brief, '用 3 篇讲清楚 MCP 的安全边界');
  assert.equal(config.runtime.taskId, 't-abc123', 'dispatch idempotency key is applied');
  assert.equal(config.runtime.maxPosts, 3, 'posts is a per-run limit');
  assert.equal(config.goals.postsPerDay, 2, 'daily budget stays untouched');
  assert.equal(config.publishing.maxPerDay, 3, 'daily budget stays untouched');
  assert.deepEqual(config.goals.platforms, ['wechat', 'x']);
  assert.equal(config.goals.followers.targetGain, 800);
  assert.equal(config.goals.followers.deadlineDays, 14);
  assert.equal(config.goals.interactionsPerDay, 6);
  assert.equal(config.safety.dryRun, true);
  assert.equal(config.model.model, 'gpt-4.1-mini');
  assert.deepEqual(config.publishing.tags, ['AI', 'MCP']);
  assert.equal(base.goals.postsPerDay, 2, 'original config is not mutated');
});

test('model secrets can switch providers without code changes', () => {
  const switched = applyTask(base, {
    MODEL_BASE_URL: 'https://api.deepseek.com/v1',
    MODEL_NAME: 'deepseek-chat',
    MODEL_API_KEY: 'sk-secret',
    COVER_BASE_URL: 'https://api.openai.com/v1',
    COVER_API_KEY: 'sk-openai',
  });
  assert.equal(switched.model.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(switched.model.model, 'deepseek-chat');
  assert.equal(switched.model.apiKey, 'sk-secret');
  assert.equal(switched.model.coverBaseUrl, 'https://api.openai.com/v1');
  assert.equal(switched.model.coverApiKey, 'sk-openai');

  // An explicit task-page model overrides the configured secret model.
  const overridden = applyTask(switched, {
    MODEL_NAME: 'kimi-k2',
    TASK_MODEL: 'gpt-4.1-mini',
  });
  assert.equal(overridden.model.model, 'gpt-4.1-mini');
});

test('scheduler treats task posts as a per-run limit', () => {
  const { selectTasks } = require('../src/lib/scheduler');
  const config = loadConfig({
    path: example,
    env: {},
    overrides: {
      publishing: { quietHours: [], minIntervalMinutes: 60, maxPerDay: 3 },
      goals: { postsPerDay: 2 },
    },
  });
  const plan = { planId: 'p', items: [{ id: 'a', platform: 'wechat', title: 't', priority: 0.9, tags: [], outline: [], signals: [] }] };
  // One post earlier today would have zeroed the quota before; per-run limit wins.
  const tasks = selectTasks({ plan, config, state: {}, daily: { postCount: 1 }, now: new Date('2026-12-10T10:00:00Z'), maxPosts: 1 });
  assert.equal(tasks.length, 1);
  // no explicit limit falls back to the daily budget
  assert.equal(selectTasks({ plan, config, state: {}, daily: { postCount: 1 }, now: new Date('2026-12-10T10:00:00Z') }).length, 1);
  assert.equal(selectTasks({ plan, config, state: {}, daily: { postCount: 2 }, now: new Date('2026-12-10T10:00:00Z') }).length, 0);
});

test('applyTask rejects unsupported platforms and bad numbers', () => {
  assert.throws(() => applyTask(base, { TASK_PLATFORMS: 'wechat,myspace' }), /Unsupported platform/);
  assert.throws(() => applyTask(base, { TASK_POSTS: '-1' }), /between 0 and 50/);
  assert.throws(() => applyTask(base, { TASK_TARGET_GAIN: 'many' }), /must be a number/);
});

test('pickCoverPath resolves the first existing cover candidate', () => {
  const { pickCoverPath } = require('../scripts/apply-action-task');
  const exists = (candidate) => candidate === './assets/cover.png';
  assert.equal(
    pickCoverPath(['./assets/cover.jpg', './assets/cover.png'], exists),
    './assets/cover.png',
    'falls through to the png when the jpg is missing',
  );
  assert.equal(
    pickCoverPath(['./assets/cover.jpg'], exists),
    null,
    'returns null when nothing exists',
  );
});

test('the fallback cover is a real 1200x511 PNG for wechat thumbs', () => {
  const { renderCoverPNG } = require('../scripts/generate-fallback-cover');
  const png = renderCoverPNG();
  // PNG magic bytes
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // IHDR width/height right after the first chunk header (bytes 16..24)
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 511, 'wechat cover ratio 2.35:1');
  assert.ok(png.length > 10 * 1024, 'not an empty image');
});

test('task brief steers both model prompt and deterministic plan', () => {
  const config = applyTask(base, { TASK_BRIEF: '重点讨论 Agent 的评测方法' });
  const signals = [{
    id: 's1', source: 'rss', title: 'Agent 上下文工程实践', summary: '用 MCP 搭一个多智能体工作流',
    url: 'https://feed.test/agent', author: '', publishedAt: new Date().toISOString(),
    topics: ['Agentic AI'], trust: 1,
  }];
  const { system, prompt } = buildPrompt({ scored: signals, config, state: {}, count: 1, now: new Date() });
  assert.match(system, /本轮任务要求.*重点讨论 Agent 的评测方法/);
  assert.match(prompt, /"taskBrief":"重点讨论 Agent 的评测方法"/);

  const plan = heuristicPlan({ scored: signals, config, state: {}, count: 1, now: new Date() });
  assert.match(plan.items[0].title, /重点讨论 Agent 的评测方法/);
  assert.match(plan.items[0].hook, /本轮任务/);
});
