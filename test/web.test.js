'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const cron = require('../web/lib/cron');
const { JobStore } = require('../web/lib/jobs');
const { createApp, maskConfig, mergePreservingMask } = require('../web/server');
const Logger = require('../src/lib/logger');

const examplePath = path.resolve(__dirname, '../config/example.json');

test('cron matcher and next run', () => {
  const date = new Date('2026-12-11T08:30:00');
  assert.equal(cron.matches('30 8 * * *', date), true);
  assert.equal(cron.matches('0 8 * * *', date), false);
  assert.equal(cron.matches('*/15 * * * *', new Date('2026-12-11T08:45:00')), true);
  const next = cron.nextRun('0 9 * * *', new Date('2026-12-11T08:30:00'));
  assert.equal(next.getHours(), 9);
  assert.equal(next.getMinutes(), 0);
  assert.equal(cron.describe('*/30 * * * *'), '每 30 分钟');
  assert.equal(cron.describe('0 8 * * *'), '每天 08:00');
});

test('job store persists, lists and removes jobs', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-jobs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new JobStore(path.join(dir, 'jobs.json'));
  store.init();
  const job = store.add({ type: 'cron', value: '*/30 * * * *', label: '测试任务' });
  assert.equal(job.description, '每 30 分钟');
  assert.equal(store.list().length, 1);
  assert.ok(new Date(job.nextRun) > new Date());
  store.remove(job.id);
  assert.equal(store.list().length, 0);
});

test('config masking preserves existing secrets', () => {
  const masked = maskConfig({ model: { apiKey: 'secret', fallback: 'heuristic' } });
  assert.equal(masked.model.apiKey, '******');
  assert.equal(masked.model.fallback, 'heuristic');
  const merged = mergePreservingMask(
    { model: { apiKey: 'secret', fallback: 'heuristic' } },
    { model: { apiKey: '******', fallback: 'model' } },
  );
  assert.equal(merged.model.apiKey, 'secret');
  assert.equal(merged.model.fallback, 'model');
});

test('web server API serves console data and manages jobs', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-web-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const example = JSON.parse(fs.readFileSync(examplePath, 'utf-8'));
  example.paths = {
    dataDir: path.join(dir, 'data'),
    articlesDir: path.join(dir, 'data/articles'),
    stateFile: path.join(dir, 'data/state.json'),
    eventsFile: path.join(dir, 'data/events.jsonl'),
    reportsDir: path.join(dir, 'data/reports'),
  };
  example.research.rssFeeds = [];
  example.research.hackerNews.enabled = false;
  example.research.github.enabled = false;
  example.research.x.enabled = false;
  const configPath = path.join(dir, 'user.json');
  fs.writeFileSync(configPath, JSON.stringify(example, null, 2));

  const app = createApp({
    configPath,
    jobsPath: path.join(dir, 'jobs.json'),
    logger: new Logger({ silent: true }),
  });
  const server = http.createServer(app.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (url) => {
    const response = await fetch(`${base}${url}`);
    return { status: response.status, body: await response.json() };
  };

  assert.equal((await get('/api/health')).body.ok, true);
  const overview = await get('/api/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.body.paused, false);
  assert.ok(overview.body.progress.followers);
  assert.deepEqual((await get('/api/jobs')).body.jobs, []);
  assert.equal((await get('/api/articles')).body.articles.length, 0);

  const config = await get('/api/config');
  assert.equal(config.body.config.persona.name, 'RiemannChow');

  const created = await fetch(`${base}/api/jobs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'cron', value: '0 9 * * *', label: '早八运行' }),
  });
  assert.equal(created.status, 201);
  const job = (await created.json()).job;
  assert.equal(job.description, '每天 09:00');
  assert.equal((await get('/api/jobs')).body.jobs.length, 1);

  const deleted = await fetch(`${base}/api/jobs/${job.id}`, { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  assert.equal((await get('/api/jobs')).body.jobs.length, 0);

  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  assert.match(await html.text(), /signal-twin 控制台/);
});
