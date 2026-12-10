'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadConfig, writeExampleConfig } = require('../src/lib/config');

const example = path.resolve(__dirname, '../config/example.json');

test('loads example config and applies overrides', () => {
  const config = loadConfig({ path: example, env: {}, overrides: { goals: { postsPerDay: 4 } } });
  assert.equal(config.persona.name, 'RiemannChow');
  assert.equal(config.goals.postsPerDay, 4);
  assert.equal(config.goals.platforms[0], 'wechat');
  assert.equal(config._meta.configPath, example);
});

test('env can force dry-run and model key', () => {
  const config = loadConfig({
    path: example,
    env: { SIGNAL_TWIN_DRY_RUN: 'true', OPENAI_API_KEY: 'test-key' },
  });
  assert.equal(config.safety.dryRun, true);
  assert.equal(config.model.apiKey, 'test-key');
});

test('rejects unsupported platforms', () => {
  assert.throws(
    () => loadConfig({ path: example, env: {}, overrides: { goals: { platforms: ['myspace'] } } }),
    /unsupported platform/,
  );
});

test('rejects auto interaction without explicit opt-in', () => {
  assert.throws(
    () => loadConfig({
      path: example,
      env: {},
      overrides: { interaction: { enabled: true, mode: 'auto' } },
    }),
    /allowAutoInteract/,
  );
});

test('writeExampleConfig creates a user config', (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = writeExampleConfig(path.join(dir, 'nested', 'user.json'));
  assert.equal(JSON.parse(fs.readFileSync(target, 'utf-8')).persona.name, 'RiemannChow');
});
