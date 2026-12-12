'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { renderDiagnostics } = require('../scripts/print-run-summary');
const { buildMonitor } = require('../scripts/build-pages-monitor');

test('renderDiagnostics surfaces model state, failures, timings and covers', () => {
  const markdown = renderDiagnostics({
    lastDiagnostics: {
      runId: 'run-1',
      ok: false,
      reason: 'model-unavailable',
      model: { name: 'gpt-4o-mini', baseUrl: 'https://api.deepseek.com/v1', available: false, degraded: true, reason: 'no key' },
      stages: [{ name: 'publish', ms: 1200 }, { name: 'interact', ms: 30 }],
      covers: [{ id: 'it-a', cover: '/repo/data/articles/it-a-cover.png' }],
      errors: [{ stage: 'publish', message: 'invalid ip whitelist' }],
    },
  }, '/repo');
  assert.match(markdown, /Model: `gpt-4o-mini` at `https:\/\/api\.deepseek\.com\/v1` · available=false · degraded=true/);
  assert.match(markdown, /Model note: no key/);
  assert.match(markdown, /Block reason: model-unavailable/);
  assert.match(markdown, /publish 1200ms/);
  assert.match(markdown, /data\/articles\/it-a-cover\.png/);
  assert.match(markdown, /\*\*publish error:\*\* invalid ip whitelist/);
});

test('renderDiagnostics handles missing diagnostics', () => {
  assert.equal(renderDiagnostics({}), '');
});

test('Pages monitor exposes the latest diagnostics', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-diag-'));
  const stateRoot = path.join(dir, 'state-snapshot');
  const siteRoot = path.join(dir, '_site');
  const dataDir = path.join(stateRoot, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const diagnostics = { runId: 'run-7', ok: true, errors: [], stages: [], covers: [] };
  fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify({ lastDiagnostics: diagnostics }));
  const monitor = buildMonitor(stateRoot, siteRoot);
  assert.deepEqual(monitor.diagnostics, diagnostics);
  assert.match(fs.readFileSync(path.join(siteRoot, 'monitor-data.js'), 'utf8'), /"runId":"run-7"/);
});
