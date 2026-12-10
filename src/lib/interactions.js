'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { sha256, truncate, sleep } = require('./utils');

function tweetIdFromUrl(url) {
  const match = /\/status\/(\d+)/.exec(String(url || ''));
  return match ? match[1] : null;
}

class InteractionAgent {
  constructor(config, logger, fetchImpl = global.fetch, model = null) {
    this.config = config;
    this.logger = logger;
    this.fetch = fetchImpl;
    this.model = model;
    this.settings = config.interaction || {};
  }

  _whitelist() {
    const accounts = (this.config.admiredAccounts || [])
      .filter((account) => account.platform === 'x' && account.handle && !account.handle.startsWith('your-'))
      .map((account) => account.handle.replace(/^@/, '').toLowerCase());
    return new Set([...accounts, ...(this.settings.whitelist || []).map((handle) => String(handle).replace(/^@/, '').toLowerCase())]);
  }

  async _replyText(task) {
    if (this.model?.available) {
      const text = await this.model.complete({
        system: '你是一位中文技术作者，写一条真诚、具体、不奉承的回复，不超过 120 字。不要使用表情符号。',
        prompt: `对方观点标题：${task.title || ''}\n摘要：${truncate(task.summary || '', 240)}\n我的关注方向：${(this.config.focus || []).map((f) => f.topic).join('、')}`,
      });
      if (text) return truncate(text.replace(/^["“]|["”]$/g, ''), 200);
    }
    return truncate(`看到你关于「${task.title || '这个话题'}」的讨论，我补一个观察：${task.summary || '这个判断值得放到具体场景里再验证一次。'}`, 200);
  }

  async plan({ state = {}, signals = [], now = new Date() } = {}) {
    if (!this.settings.enabled) return [];
    const done = state.daily?.[now.toISOString().slice(0, 10)]?.interactions || 0;
    const remaining = Math.max(0, Number(this.settings.perDay || 0) - done);
    if (!remaining) return [];

    const whitelist = this._whitelist();
    const candidates = [];
    for (const signal of signals) {
      if (signal.source !== 'x' || !signal.url) continue;
      const handle = String(signal.author || '').toLowerCase().replace(/^@/, '');
      if (this.settings.whitelistOnly && handle && !whitelist.has(handle)) continue;
      candidates.push({
        id: `ix-${sha256(`${signal.id}|${signal.url}`).slice(0, 10)}`,
        target: handle || whitelist.values().next().value || 'unknown',
        tweetId: tweetIdFromUrl(signal.url),
        url: signal.url,
        title: signal.title,
        summary: signal.summary,
        kind: (this.settings.kinds || ['like'])[candidates.length % (this.settings.kinds || ['like']).length],
        reason: '近期信号 / 欣赏账号白名单',
      });
    }
    if (!this.settings.whitelistOnly) {
      for (const handle of whitelist) {
        if (candidates.length >= remaining) break;
        candidates.push({
          id: `ix-${sha256(handle).slice(0, 10)}`,
          target: handle,
          tweetId: null,
          url: `https://x.com/${handle}`,
          title: `${handle} 的最新动态`,
          summary: '',
          kind: 'like',
          reason: '白名单账号',
        });
      }
    }

    const already = new Set((state.interactions || []).map((item) => `${item.target}|${item.kind}|${now.toISOString().slice(0, 10)}`));
    const tasks = [];
    for (const candidate of candidates) {
      const key = `${candidate.target}|${candidate.kind}|${now.toISOString().slice(0, 10)}`;
      if (already.has(key)) continue;
      if (!['like', 'reply', 'repost'].includes(candidate.kind)) continue;
      tasks.push({ ...candidate, text: candidate.kind === 'reply' ? await this._replyText(candidate) : '' });
      if (tasks.length >= remaining) break;
    }
    return tasks;
  }

  async _request(url, options = {}) {
    const token = process.env[this.settings.bearerTokenEnv || 'X_BEARER_TOKEN'] || this.settings.bearerToken || '';
    if (!token) throw new Error('X bearer token missing');
    const response = await this.fetch(url, {
      method: options.method || 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`X API ${response.status}: ${truncate(text, 160)}`);
    return text ? JSON.parse(text) : {};
  }

  async _userId(handle) {
    if (/^\d+$/.test(handle)) return handle;
    const payload = await this._request(`https://api.x.com/2/users/by/username/${encodeURIComponent(handle)}`);
    return payload?.data?.id || null;
  }

  async _latestTweet(userId) {
    const payload = await this._request(`https://api.x.com/2/users/${userId}/tweets?max_results=5&exclude=retweets,replies`);
    return payload?.data?.[0]?.id || null;
  }

  async execute(tasks, { dryRun = false, now = new Date() } = {}) {
    if (!tasks.length) return [];
    if (dryRun || this.config.safety.dryRun) {
      return tasks.map((task) => ({ ...task, ok: true, status: 'dry-run' }));
    }

    if (this.settings.mode !== 'auto' || !this.settings.allowAutoInteract) {
      const file = path.resolve(this.config.paths.dataDir, `interactions-${now.toISOString().slice(0, 10)}.md`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const lines = ['# 今日互动清单', '', ...tasks.map((task, index) => [
        `${index + 1}. [${task.kind}] @${task.target} ${task.url}`,
        task.text ? `   > ${task.text}` : '',
      ].filter(Boolean).join('\n'))];
      fs.writeFileSync(file, `${lines.join('\n\n')}\n`);
      this.logger?.info(`Manual interaction checklist written to ${file}`);
      return tasks.map((task) => ({ ...task, ok: true, status: 'manual', file }));
    }

    const results = [];
    for (const [index, task] of tasks.entries()) {
      if (index > 0) {
        const min = Number(this.settings.minDelaySeconds || 30) * 1000;
        const max = Number(this.settings.maxDelaySeconds || 120) * 1000;
        await sleep(min + Math.random() * Math.max(0, max - min));
      }
      try {
        const userId = await this._userId(task.target);
        if (!userId) throw new Error(`cannot resolve user ${task.target}`);
        const tweetId = task.tweetId || await this._latestTweet(userId);
        if (!tweetId) throw new Error(`no tweet found for ${task.target}`);
        let payload = {};
        if (task.kind === 'like') {
          payload = await this._request(`https://api.x.com/2/users/${userId}/likes`, { method: 'POST', body: { tweet_id: tweetId } });
        } else if (task.kind === 'repost') {
          payload = await this._request(`https://api.x.com/2/users/${userId}/retweets`, { method: 'POST', body: { tweet_id: tweetId } });
        } else if (task.kind === 'reply') {
          payload = await this._request('https://api.x.com/2/tweets', { method: 'POST', body: { text: task.text, reply: { in_reply_to_tweet_id: tweetId } } });
        }
        results.push({ ...task, ok: true, status: 'sent', payload });
      } catch (error) {
        this.logger?.warn(`Interaction failed for ${task.target}: ${error.message}`);
        results.push({ ...task, ok: false, status: 'failed', error: error.message });
      }
    }
    return results;
  }
}

module.exports = { InteractionAgent, tweetIdFromUrl };
