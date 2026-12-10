'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadConfig } = require('../src/lib/config');
const { Researcher } = require('../src/lib/signals');

const example = path.resolve(__dirname, '../config/example.json');

function makeConfig() {
  return loadConfig({
    path: example,
    env: {},
    overrides: {
      research: {
        rssFeeds: ['https://feed.test/rss'],
        hackerNews: { enabled: true, queries: ['agent'], hitsPerQuery: 2 },
        github: { enabled: false },
        x: { enabled: false },
        maxItemsPerRun: 10,
      },
    },
  });
}

function mockFetch(url) {
  const now = new Date().toUTCString();
  if (url.includes('feed.test')) {
    const xml = `<?xml version="1.0"?><rss><channel>
      <item><title>Agent 护栏实践</title><link>https://feed.test/a</link><description>一个关于 agent 的落地案例</description><pubDate>${now}</pubDate></item>
      <item><title>旧闻</title><link>https://feed.test/old</link><description>过期内容</description><pubDate>Mon, 01 Jan 2001 00:00:00 GMT</pubDate></item>
    </channel></rss>`;
    return Promise.resolve({ ok: true, text: async () => xml, json: async () => ({}) });
  }
  if (url.includes('hn.algolia')) {
    return Promise.resolve({
      ok: true,
      text: async () => '',
      json: async () => ({
        hits: [
          { title: 'Agent 护栏实践', url: 'https://feed.test/a', story_text: '', created_at: new Date().toISOString(), author: 'hn-user', points: 99 },
          { title: 'MCP tools in practice', url: 'https://news.ycombinator.com/item?id=2', created_at: new Date().toISOString(), author: 'other', points: 42 },
        ],
      }),
    });
  }
  return Promise.resolve({ ok: false, status: 404, text: async () => '', json: async () => ({}) });
}

test('research collects, filters stale, and deduplicates signals', async () => {
  const config = makeConfig();
  const researcher = new Researcher(config, null, mockFetch);
  const { signals, stats } = await researcher.collect({ now: new Date() });
  assert.equal(stats.sources, 2);
  assert.deepEqual(stats.failed, []);
  assert.equal(signals.length, 2);
  assert.ok(signals.some((signal) => signal.title.includes('MCP')));
  assert.ok(!signals.some((signal) => signal.title === '旧闻'));
  assert.ok(signals[0].topics.length > 0);
});

test('research survives a failing source', async () => {
  const config = makeConfig();
  config.research.rssFeeds = ['https://broken.test/rss'];
  const researcher = new Researcher(config, null, mockFetch);
  const { signals, stats } = await researcher.collect({ now: new Date() });
  assert.equal(signals.length, 2);
  assert.equal(stats.failed.length, 1);
});
