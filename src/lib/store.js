'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { nowIso, dayKey } = require('./utils');

const LOCK_STALE_MS = 10 * 60 * 1000;
const MAX_SEEN = 5000;

function defaultState() {
  return {
    version: 1,
    createdAt: nowIso(),
    lastRun: null,
    seen: {},
    published: [],
    interactions: [],
    daily: {},
    followers: [],
    currentFollowers: {},
    feedback: { topics: {}, angles: {}, formats: {} },
  };
}

class Store {
  constructor(config, logger) {
    this.config = config;
    this.logger = logger;
    this.dataDir = path.resolve(config.paths.dataDir);
    this.articlesDir = path.resolve(config.paths.articlesDir);
    this.reportsDir = path.resolve(config.paths.reportsDir);
    this.stateFile = path.resolve(config.paths.stateFile);
    this.eventsFile = path.resolve(config.paths.eventsFile);
    this.lockFile = path.join(this.dataDir, '.lock');
  }

  init() {
    for (const dir of [this.dataDir, this.articlesDir, this.reportsDir]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(this.stateFile)) this.write(defaultState());
    if (!fs.existsSync(this.eventsFile)) fs.writeFileSync(this.eventsFile, '');
  }

  read() {
    if (!fs.existsSync(this.stateFile)) return defaultState();
    try {
      return JSON.parse(fs.readFileSync(this.stateFile, 'utf-8'));
    } catch (error) {
      const backup = `${this.stateFile}.corrupt-${Date.now()}`;
      fs.copyFileSync(this.stateFile, backup);
      if (this.logger) this.logger.warn(`State file corrupted, backed up to ${backup}; starting fresh`);
      return defaultState();
    }
  }

  write(state) {
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    const tmp = `${this.stateFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
    fs.renameSync(tmp, this.stateFile);
    return state;
  }

  update(mutator) {
    const state = this.read();
    const result = mutator(state);
    this.write(state);
    return result === undefined ? state : result;
  }

  appendEvent(event) {
    fs.mkdirSync(path.dirname(this.eventsFile), { recursive: true });
    const record = { ts: nowIso(), ...event };
    fs.appendFileSync(this.eventsFile, `${JSON.stringify(record)}\n`);
    return record;
  }

  readEvents(filters = {}) {
    if (!fs.existsSync(this.eventsFile)) return [];
    const events = [];
    for (const line of fs.readFileSync(this.eventsFile, 'utf-8').split('\n')) {
      if (!line.trim()) continue;
      try {
        events.push(JSON.parse(line));
      } catch {
        // Skip malformed lines: an event log must never block the pipeline.
      }
    }
    return events
      .filter((event) => (!filters.since || event.ts >= filters.since))
      .filter((event) => (!filters.stage || event.stage === filters.stage))
      .filter((event) => (!filters.type || event.type === filters.type))
      .slice(-(filters.limit || Infinity));
  }

  /** Serialize pipeline runs across processes. */
  async withLock(fn) {
    let created = false;
    fs.mkdirSync(this.dataDir, { recursive: true });
    try {
      try {
        fs.writeFileSync(this.lockFile, JSON.stringify({ pid: process.pid, ts: nowIso() }), { flag: 'wx' });
        created = true;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const age = Date.now() - fs.statSync(this.lockFile).mtimeMs;
        if (age < LOCK_STALE_MS) throw new Error('Another signal-twin run is in progress');
        fs.unlinkSync(this.lockFile);
        fs.writeFileSync(this.lockFile, JSON.stringify({ pid: process.pid, ts: nowIso() }), { flag: 'wx' });
        created = true;
      }
      return await fn();
    } finally {
      if (created && fs.existsSync(this.lockFile)) fs.unlinkSync(this.lockFile);
    }
  }

  hasSeen(id) {
    return Boolean(this.read().seen[id]);
  }

  markSeen(id) {
    return this.update((state) => {
      if (!id || state.seen[id]) return;
      state.seen[id] = nowIso();
      const keys = Object.keys(state.seen);
      if (keys.length > MAX_SEEN) {
        for (const key of keys.slice(0, keys.length - MAX_SEEN)) delete state.seen[key];
      }
    });
  }

  alreadyPublished(id) {
    return this.read().published.some((item) => item.id === id);
  }

  recordPublished(record) {
    return this.update((state) => {
      if (state.published.some((item) => item.id === record.id)) return;
      state.published.push({ ts: nowIso(), ...record });
      const key = dayKey(new Date(record.ts || Date.now()));
      state.daily[key] = state.daily[key] || { posts: {}, interactions: 0, actions: 0 };
      state.daily[key].posts[record.platform] = (state.daily[key].posts[record.platform] || 0) + 1;
      state.daily[key].actions = (state.daily[key].actions || 0) + 1;
    });
  }

  recordInteraction(record) {
    return this.update((state) => {
      state.interactions.push({ ts: nowIso(), ...record });
      const key = dayKey(new Date(record.ts || Date.now()));
      state.daily[key] = state.daily[key] || { posts: {}, interactions: 0, actions: 0 };
      state.daily[key].interactions = (state.daily[key].interactions || 0) + 1;
      state.daily[key].actions = (state.daily[key].actions || 0) + 1;
    });
  }

  daily(key = dayKey()) {
    const state = this.read();
    const entry = state.daily[key] || { posts: {}, interactions: 0, actions: 0 };
    return {
      posts: { ...entry.posts },
      postCount: Object.values(entry.posts || {}).reduce((sum, n) => sum + n, 0),
      interactions: entry.interactions || 0,
      actions: entry.actions || 0,
    };
  }

  recordFollowers(platform, count, at = nowIso()) {
    return this.update((state) => {
      state.followers.push({ ts: at, platform, count: Number(count) });
      state.currentFollowers = state.currentFollowers || {};
      state.currentFollowers[platform] = Number(count);
      if (state.followers.length > 2000) state.followers = state.followers.slice(-2000);
    });
  }

  setFeedback(patch) {
    return this.update((state) => {
      for (const dimension of ['topics', 'angles', 'formats']) {
        if (!patch[dimension]) continue;
        state.feedback[dimension] = state.feedback[dimension] || {};
        for (const [key, value] of Object.entries(patch[dimension])) {
          const previous = state.feedback[dimension][key] || 1;
          state.feedback[dimension][key] = Math.max(0.25, Math.min(4, previous * value));
        }
      }
    });
  }

  recentPublished(days = 7, now = new Date()) {
    const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
    return this.read().published.filter((item) => new Date(item.ts).getTime() >= cutoff);
  }
}

module.exports = { Store, defaultState };
