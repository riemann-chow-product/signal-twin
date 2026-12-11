'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { buildMonitor, toPlain } = require('../scripts/build-pages-monitor');

test('buildMonitor writes a static Pages snapshot and copies content', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-pages-monitor-'));
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(data, 'articles'), { recursive: true });
  fs.mkdirSync(path.join(data, 'reports'), { recursive: true });

  fs.writeFileSync(path.join(data, 'state.json'), JSON.stringify({
    lastRun: '2026-12-11T06:57:03.888Z',
    published: [{
      ts: '2026-12-11T06:57:03.886Z',
      id: 'it-test',
      title: 'Test post',
      platform: 'x',
      url: 'https://x.com/i/web/status/1',
      ok: true,
      dryRun: false,
      article: '/tmp/articles/it-test.md',
    }],
    daily: { '2026-12-11': { posts: { x: 1 }, interactions: 0 } },
  }));
  fs.writeFileSync(path.join(data, 'events.jsonl'), [
    JSON.stringify({ ts: '2026-12-11T06:57:00Z', runId: 'run-1', stage: 'pipeline', type: 'start', dryRun: false }),
    JSON.stringify({ ts: '2026-12-11T06:57:03Z', runId: 'run-1', stage: 'publish', type: 'success', platform: 'x', url: 'https://x.com/i/web/status/1' }),
    JSON.stringify({ ts: '2026-12-11T06:57:04Z', runId: 'run-1', stage: 'pipeline', type: 'complete', ok: true, published: 1 }),
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(data, 'articles', 'it-test.md'), '---\ntitle: "Test post"\n---\n\n![关注公众号](a.png)\n\n> 判断\n\n## 结论\n\n这是正文。\n');
  fs.writeFileSync(path.join(data, 'reports', '2026-12-11.md'), '# Daily\n');

  const out = path.join(root, '_site');
  const config = { goals: { followers: { targetGain: 500, deadlineDays: 30, startCount: 0 }, postsPerDay: 2, interactionsPerDay: 5 } };
  const monitor = buildMonitor(root, out, config);

  assert.equal(monitor.totals.published, 1);
  assert.equal(monitor.totals.publishSuccess, 1);
  assert.equal(monitor.totals.publishFailure, 0);
  assert.equal(monitor.publications[0].url, 'https://x.com/i/web/status/1');
  assert.match(monitor.publications[0].excerpt, /这是正文/);
  assert.match(monitor.publications[0].articleUrl, /github\.com\/.+\/blob\/state\/data\/articles\/it-test\.md/);
  assert.ok(fs.existsSync(path.join(out, 'monitor.json')));
  assert.ok(fs.existsSync(path.join(out, 'api', 'monitor.json')));
  assert.match(fs.readFileSync(path.join(out, 'monitor-data.js'), 'utf8'), /__SIGNAL_TWIN_MONITOR__/);
  assert.ok(fs.existsSync(path.join(out, 'data', 'articles', 'it-test.md')));
  assert.ok(fs.existsSync(path.join(out, 'data', 'reports', '2026-12-11.md')));
});

test('toPlain strips markdown images and links', () => {
  const text = toPlain('![img](a.png)\n\n[标题](https://example.com)\n\n## 小节\n\n**重点**');
  assert.ok(!text.includes('!['));
  assert.ok(text.includes('标题'));
  assert.ok(text.includes('重点'));
});
