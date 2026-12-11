'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/lib/config');
const { selectTasks } = require('../src/lib/scheduler');
const { Publisher } = require('../src/lib/publisher');
const { validateArticle } = require('../src/lib/validator');

function makeConfig(dir) {
  return loadConfig({
    path: path.resolve(__dirname, '../config/example.json'),
    env: {},
    overrides: {
      paths: { dataDir: dir, articlesDir: path.join(dir, 'articles'), reportsDir: path.join(dir, 'reports') },
      publishing: { quietHours: [], minIntervalMinutes: 60, maxPerDay: 3 },
      goals: { postsPerDay: 2 },
    },
  });
}

const plan = {
  planId: 'test-plan',
  items: [
    { id: 'a', title: '选题 A', platform: 'wechat', priority: 0.9, tags: ['AI'], outline: ['1', '2', '3'], signals: [] },
    { id: 'b', title: '选题 B', platform: 'x', priority: 0.8, tags: ['架构'], outline: ['1', '2', '3'], signals: [] },
    { id: 'c', title: '选题 C', platform: 'zhihu', priority: 0.7, tags: ['AI'], outline: ['1', '2', '3'], signals: [] },
  ],
};

test('scheduler respects daily quota and spacing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-sched-'));
  const config = makeConfig(dir);
  const now = new Date('2026-12-10T10:00:00Z');
  const tasks = selectTasks({ plan, config, state: {}, daily: { postCount: 0 }, now });
  assert.equal(tasks.length, 2);
  const first = new Date(tasks[0].scheduledAt).getTime();
  const second = new Date(tasks[1].scheduledAt).getTime();
  assert.equal(second - first, 60 * 60000);
  assert.equal(selectTasks({ plan, config, state: {}, daily: { postCount: 2 }, now }).length, 0);
});

test('quiet hours follow the configured timezone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tz-'));
  const base = makeConfig(dir);
  const now = new Date('2026-12-11T05:46:00.000Z'); // 13:46 Asia/Shanghai

  const beijing = loadConfig({
    path: path.resolve(__dirname, '../config/example.json'),
    env: {},
    overrides: {
      paths: base.paths,
      publishing: {
        quietHours: [{ start: '23:00', end: '08:00' }],
        timezone: 'Asia/Shanghai',
        minIntervalMinutes: 60,
        maxPerDay: 3,
      },
      goals: { postsPerDay: 2 },
    },
  });
  const tasks = selectTasks({ plan, config: beijing, state: {}, daily: { postCount: 0 }, now });
  assert.equal(tasks[0].scheduledAt, now.toISOString());

  const utc = loadConfig({
    path: path.resolve(__dirname, '../config/example.json'),
    env: {},
    overrides: {
      paths: base.paths,
      publishing: {
        quietHours: [{ start: '23:00', end: '08:00' }],
        timezone: 'UTC',
        minIntervalMinutes: 60,
        maxPerDay: 3,
      },
      goals: { postsPerDay: 2 },
    },
  });
  const utcTasks = selectTasks({ plan, config: utc, state: {}, daily: { postCount: 0 }, now });
  assert.equal(utcTasks[0].scheduledAt, '2026-12-11T08:00:00.000Z');
});

test('generated article passes QA rules', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-article-'));
  const config = makeConfig(dir);
  const publisher = new Publisher(config, null, undefined, path.join(dir, 'articles'));
  const markdown = publisher.buildArticle(plan.items[0]);
  const qa = validateArticle(markdown, config);
  assert.deepEqual(qa.issues, []);
  assert.match(markdown, /^---\ntitle: "选题 A"/);
  assert.match(markdown, /!\[关注公众号\]/);
});

test('publisher calls content-publisher with --send', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-pub-'));
  const config = makeConfig(dir);
  let captured = null;
  const runner = async (command, args) => {
    captured = { command, args };
    return { code: 0, stdout: 'ok https://example.com/post/1', stderr: '' };
  };
  const publisher = new Publisher(config, null, runner, path.join(dir, 'articles'));
  const result = await publisher.publishTask({ ...plan.items[0], signals: [] });
  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://example.com/post/1');
  assert.equal(captured.command, 'content-publisher');
  assert.equal(captured.args[0], 'publish');
  assert.ok(captured.args.includes('--send'));
  assert.ok(captured.args.includes('wechat'));
});

test('dry-run never invokes the publisher', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-dry-'));
  const config = makeConfig(dir);
  const publisher = new Publisher(config, null, async () => { throw new Error('should not run'); }, path.join(dir, 'articles'));
  const result = await publisher.publishTask(plan.items[0], { dryRun: true });
  assert.equal(result.dryRun, true);
  assert.ok(fs.existsSync(result.article));
});
