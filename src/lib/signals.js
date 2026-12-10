'use strict';

const { sha256, stripHtml, truncate, uniqueBy } = require('./utils');

function decodeXml(value) {
  return stripHtml(String(value || ''))
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .trim();
}

function tag(block, names) {
  for (const name of names) {
    const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i').exec(block);
    if (match) return decodeXml(match[1]);
  }
  return '';
}

function attribute(block, name) {
  const match = new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(block);
  return match ? match[1] : '';
}

class Researcher {
  constructor(config, logger, fetchImpl = global.fetch) {
    this.config = config;
    this.logger = logger;
    this.fetch = fetchImpl;
  }

  async _getJson(url, headers = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.research.requestTimeoutMs || 12000);
    try {
      const response = await this.fetch(url, {
        headers: { 'user-agent': 'signal-twin/0.1 (+https://github.com/riemann-chow-product/signal-twin)', ...headers },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async _getText(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.research.requestTimeoutMs || 12000);
    try {
      const response = await this.fetch(url, {
        headers: { 'user-agent': 'signal-twin/0.1 (+https://github.com/riemann-chow-product/signal-twin)' },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  _topicsFor(text) {
    const lower = String(text || '').toLowerCase();
    const topics = [];
    for (const focus of this.config.focus) {
      const tokens = [focus.topic, ...(focus.keywords || [])].filter(Boolean);
      if (tokens.some((token) => lower.includes(String(token).toLowerCase()))) topics.push(focus.topic);
    }
    return topics;
  }

  normalize(raw) {
    if (!raw || (!raw.title && !raw.summary)) return null;
    const title = truncate(stripHtml(raw.title), 160);
    const url = raw.url || '';
    const summary = truncate(stripHtml(raw.summary), 420);
    const id = sha256(`${url}|${title}`).slice(0, 16);
    const text = `${title} ${summary}`;
    return {
      id,
      source: raw.source || 'unknown',
      title,
      url,
      summary,
      author: raw.author || '',
      publishedAt: raw.publishedAt || new Date().toISOString(),
      topics: raw.topics && raw.topics.length ? raw.topics : this._topicsFor(text),
      metrics: raw.metrics || {},
      trust: raw.trust ?? 1,
    };
  }

  async _rss(feedUrl) {
    const xml = await this._getText(feedUrl);
    const blocks = xml.split(/<(?:item|entry)\b/i).slice(1);
    return blocks.slice(0, 20).map((block) => {
      const linkMatch = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block);
      const href = /<link\b[^>]*href\s*=\s*["']([^"']+)["']/i.exec(block);
      return this.normalize({
        source: `rss:${new URL(feedUrl).hostname}`,
        title: tag(block, ['title']),
        url: (linkMatch && decodeXml(linkMatch[1])) || (href && href[1]) || '',
        summary: tag(block, ['description', 'summary', 'content:encoded', 'content']),
        publishedAt: tag(block, ['pubDate', 'published', 'updated', 'dc:date']) || new Date().toISOString(),
        trust: 1,
      });
    });
  }

  async _hackerNews() {
    const settings = this.config.research.hackerNews;
    const results = [];
    for (const query of settings.queries || []) {
      const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${settings.hitsPerQuery || 5}`;
      const payload = await this._getJson(url);
      for (const hit of payload.hits || []) {
        results.push(this.normalize({
          source: 'hackernews',
          title: hit.title,
          url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
          summary: hit.story_text || '',
          author: hit.author,
          publishedAt: hit.created_at,
          metrics: { points: hit.points || 0, comments: hit.num_comments || 0 },
          trust: 1.05,
        }));
      }
    }
    return results;
  }

  async _github() {
    const settings = this.config.research.github;
    const results = [];
    for (const topic of settings.topics || []) {
      const url = `https://api.github.com/search/repositories?q=topic:${encodeURIComponent(topic)}&sort=updated&order=desc&per_page=${settings.perTopic || 5}`;
      const headers = settings.token ? { authorization: `Bearer ${settings.token}` } : {};
      const payload = await this._getJson(url, headers);
      for (const repo of payload.items || []) {
        results.push(this.normalize({
          source: 'github',
          title: `${repo.name}: ${repo.description || 'new repository'}`,
          url: repo.html_url,
          summary: repo.description || '',
          author: repo.owner?.login || '',
          publishedAt: repo.pushed_at,
          metrics: { stars: repo.stargazers_count || 0 },
          trust: 1.1,
        }));
      }
    }
    return results;
  }

  async _x() {
    const settings = this.config.research.x;
    const token = settings.bearerToken || process.env[settings.bearerTokenEnv] || '';
    if (!token) return [];
    const queries = [...(settings.queries || [])];
    for (const account of this.config.admiredAccounts) {
      if (account.platform === 'x' && account.handle && !account.handle.startsWith('your-')) {
        queries.push(`from:${account.handle.replace(/^@/, '')}`);
      }
    }
    const results = [];
    const max = settings.maxResultsPerQuery || 10;
    for (const query of queries) {
      const url = `https://api.x.com/2/tweets/search/recent?query=${encodeURIComponent(`${query} -is:retweet`)}&max_results=${Math.min(max, 100)}&tweet.fields=created_at,author_id,public_metrics&expansions=author_id&user.fields=username`;
      const payload = await this._getJson(url, { authorization: `Bearer ${token}` });
      const users = new Map((payload.includes?.users || []).map((user) => [user.id, user.username]));
      for (const tweet of payload.data || []) {
        results.push(this.normalize({
          source: 'x',
          title: truncate(tweet.text, 160),
          url: `https://x.com/i/web/status/${tweet.id}`,
          summary: tweet.text,
          author: users.get(tweet.author_id) || tweet.author_id || '',
          publishedAt: tweet.created_at,
          metrics: tweet.public_metrics || {},
          trust: 1.15,
        }));
      }
    }
    return results;
  }

  async collect({ now = new Date() } = {}) {
    const tasks = [];
    tasks.push(...(this.config.research.rssFeeds || []).map((feed) => ({
      name: `rss:${feed}`,
      run: () => this._rss(feed),
    })));
    if (this.config.research.hackerNews?.enabled) tasks.push({ name: 'hackernews', run: () => this._hackerNews() });
    if (this.config.research.github?.enabled) tasks.push({ name: 'github', run: () => this._github() });
    if (this.config.research.x?.enabled) tasks.push({ name: 'x', run: () => this._x() });

    const stats = { sources: 0, failed: [], raw: 0 };
    const results = await Promise.allSettled(tasks.map(async (task) => {
      try {
        const items = await task.run();
        stats.sources += 1;
        return items;
      } catch (error) {
        stats.failed.push(`${task.name}: ${error.message}`);
        this.logger?.warn(`Research source failed (${task.name}): ${error.message}`);
        return [];
      }
    }));

    const all = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    const cutoff = now.getTime() - (this.config.research.freshnessHours || 96) * 3600 * 1000;
    const fresh = all.filter((item) => item && new Date(item.publishedAt).getTime() >= cutoff);
    const unique = uniqueBy(fresh, (item) => item.url || item.id);
    const sorted = unique.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    stats.raw = all.length;
    return { signals: sorted.slice(0, this.config.research.maxItemsPerRun), stats };
  }
}

module.exports = { Researcher };
