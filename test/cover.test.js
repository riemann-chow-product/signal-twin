'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/lib/config');
const { CoverGenerator } = require('../src/lib/cover');
const { Publisher } = require('../src/lib/publisher');
const { renderCoverPNG } = require('../scripts/generate-fallback-cover');

function makeConfig(dir, overrides = {}) {
  return loadConfig({
    path: path.resolve(__dirname, '../config/example.json'),
    env: {},
    overrides: {
      paths: {
        dataDir: dir,
        articlesDir: path.join(dir, 'articles'),
        reportsDir: path.join(dir, 'reports'),
        stateFile: path.join(dir, 'state.json'),
        eventsFile: path.join(dir, 'events.jsonl'),
      },
      model: { apiKey: 'test-key', baseUrl: 'https://api.openai.com/v1', coverModel: 'gpt-image-1', ...overrides },
    },
  });
}

test('CoverGenerator produces a per-article file via the images API', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-cover-'));
  // Chat provider may be DeepSeek; covers stay on the configured cover endpoint.
  const config = makeConfig(dir, {
    baseUrl: 'https://api.deepseek.com/v1',
    coverBaseUrl: 'https://api.openai.com/v1/',
    coverApiKey: 'sk-cover',
  });
  let request = null;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ data: [{ b64_json: renderCoverPNG().toString('base64') }] }),
      text: async () => '',
    };
  };
  const generator = new CoverGenerator(config, null, fetchImpl, (src, dest) => {
    fs.copyFileSync(src, dest);
    return true;
  });

  const output = path.join(dir, 'articles', 'it-abc-cover.png');
  const result = await generator.generate({ title: 'Agent 落地难', tags: ['AI'], outputPath: output });

  assert.equal(result, output);
  assert.ok(fs.existsSync(output));
  assert.ok(fs.statSync(output).size > 10000);
  assert.equal(request.url, 'https://api.openai.com/v1/images/generations');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'gpt-image-1');
  assert.equal(body.size, '1536x1024');
  assert.match(body.prompt, /Agent 落地难/);
  assert.match(body.prompt, /No text, no letters/);
});

test('CoverGenerator fails soft when the API rejects the request', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-cover-'));
  const config = makeConfig(dir);
  const generator = new CoverGenerator(config, null, async () => ({
    ok: false,
    status: 429,
    text: async () => 'rate limited',
  }), () => false);
  const output = path.join(dir, 'articles', 'cover.png');
  assert.equal(await generator.generate({ title: 'x', outputPath: output }), null);
  assert.ok(!fs.existsSync(output), 'no partial file left behind');
});

test('Publisher passes the generated cover to content-publisher', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-cover-'));
  const config = makeConfig(dir);
  config.publishing.cover = path.join(dir, 'static-cover.png');
  fs.writeFileSync(config.publishing.cover, 'placeholder');
  const generatedCover = path.join(dir, 'it-abc-cover.png');
  fs.writeFileSync(generatedCover, 'generated');
  let seenArgs = null;
  const runner = async (command, args) => {
    seenArgs = args;
    return { code: 0, stdout: 'published https://example.com/p', stderr: '' };
  };
  const publisher = new Publisher(config, null, runner, path.join(dir, 'articles'), {
    available: true,
    generate: async () => generatedCover,
  });
  const result = await publisher.publishTask({ id: 'it-abc', platform: 'wechat', title: '一篇真文章', tags: [] });

  assert.equal(result.ok, true);
  assert.equal(result.cover, generatedCover);
  const index = seenArgs.indexOf('--cover');
  assert.ok(index >= 0);
  assert.equal(seenArgs[index + 1], generatedCover);
  assert.ok(!seenArgs.includes(config.publishing.cover), 'static cover must not win over generated one');
});
