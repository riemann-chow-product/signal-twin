'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/lib/config');
const Logger = require('../src/lib/logger');
const { Pipeline } = require('../src/pipeline');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-pipeline-'));
  const config = loadConfig({
    path: path.resolve(__dirname, '../config/example.json'),
    env: {},
    overrides: {
      paths: {
        dataDir: dir,
        articlesDir: path.join(dir, 'articles'),
        stateFile: path.join(dir, 'state.json'),
        eventsFile: path.join(dir, 'events.jsonl'),
        reportsDir: path.join(dir, 'reports'),
      },
      publishing: { quietHours: [], minIntervalMinutes: 60, maxPerDay: 2, maxRetries: 0 },
      goals: { postsPerDay: 1, platforms: ['wechat', 'x'], followers: { targetGain: 100, deadlineDays: 30, startCount: 0, currentCount: 10 } },
      safety: { killSwitchFile: path.join(dir, 'STOP') },
      interaction: { enabled: false },
      research: { enabled: false },
    },
  });
  const signals = [
    { id: 'sig-1', source: 'x', title: 'Agent 上下文工程实践', summary: 'MCP 与 tool use 的落地细节', url: 'https://x.com/i/web/status/1', author: 'someone', publishedAt: new Date().toISOString(), topics: ['Agentic AI'], trust: 1.1 },
    { id: 'sig-2', source: 'rss', title: '架构复盘', summary: '分布式系统的一次故障复盘', url: 'https://feed.test/post', author: '', publishedAt: new Date().toISOString(), topics: ['架构与分布式系统'], trust: 1 },
  ];
  let calls = 0;
  const runner = async () => {
    calls += 1;
    return { code: 0, stdout: `ok https://example.com/published/${calls}`, stderr: '' };
  };
  const logger = new Logger({ silent: true });
  const pipeline = new Pipeline(config, logger, {
    fetchImpl: async () => { throw new Error('network disabled in test'); },
    runner,
    deps: {},
    researcher: { collect: async () => ({ signals, stats: { sources: 1, failed: [], raw: 2 } }) },
  });
  return { dir, config, pipeline, runner, getCalls: () => calls };
}

test('full pipeline publishes, validates and records state', async () => {
  const { dir, pipeline, getCalls } = setup();
  const now = new Date('2026-12-10T10:00:00Z');
  const summary = await pipeline.runOnce({ now });
  assert.equal(summary.ok, true);
  assert.equal(summary.published.length, 1);
  assert.equal(getCalls(), 1);
  assert.ok(summary.published[0].url);
  assert.ok(fs.existsSync(summary.published[0].article));
  assert.ok(fs.existsSync(summary.report));
  assert.equal(summary.progress.followers.status, 'on-track');

  const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf-8'));
  assert.equal(state.published.length, 1);
  const dailyKey = Object.keys(state.daily)[0];
  assert.equal(state.daily[dailyKey].posts.wechat, 1);
  const events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf-8');
  assert.match(events, /"stage":"pipeline","type":"complete"/);
});

test('dry-run generates articles without recording them as published', async () => {
  const { dir, pipeline } = setup();
  const summary = await pipeline.runOnce({ dryRun: true, now: new Date('2026-12-10T10:00:00Z') });
  assert.equal(summary.dryRun, true);
  assert.equal(summary.published[0].dryRun, true);
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf-8'));
  assert.equal(state.published.length, 0);
  assert.equal(state.daily['2026-12-10']?.postCount || 0, 0);
  assert.ok(fs.existsSync(summary.published[0].article));
});

test('human approval flag holds publishing', async () => {
  const { pipeline, getCalls } = setup();
  pipeline.config.safety.requireHumanApproval = true;
  const summary = await pipeline.runOnce({ now: new Date('2026-12-10T10:00:00Z') });
  assert.equal(summary.dryRun, true);
  assert.equal(getCalls(), 0);
});

test('kill switch prevents all actions', async () => {
  const { dir, pipeline, getCalls } = setup();
  fs.writeFileSync(path.join(dir, 'STOP'), 'pause');
  const summary = await pipeline.runOnce({ now: new Date() });
  assert.equal(summary.reason, 'kill-switch');
  assert.equal(getCalls(), 0);
});
