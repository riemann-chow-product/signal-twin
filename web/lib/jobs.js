'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cron = require('./cron');

class JobStore {
  constructor(file, logger = null) {
    this.file = path.resolve(file);
    this.logger = logger;
    this.timers = new Map();
    this.jobs = [];
  }

  init() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (!fs.existsSync(this.file)) this.write([]);
    this.jobs = this.read();
    return this.jobs;
  }

  read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  write(jobs) {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(jobs, null, 2)}\n`);
    fs.renameSync(tmp, this.file);
    this.jobs = jobs;
  }

  list() {
    return this.read().map((job) => ({ ...job, description: this.describe(job) }));
  }

  describe(job) {
    if (job.type === 'once') return `一次性：${new Date(job.value).toLocaleString('zh-CN')}`;
    return cron.describe(job.value);
  }

  validate(input) {
    const type = input.type === 'once' ? 'once' : 'cron';
    const value = String(input.value || '').trim();
    if (!value) throw new Error('value is required');
    if (type === 'once') {
      const time = new Date(value).getTime();
      if (!Number.isFinite(time)) throw new Error('invalid datetime');
      if (time <= Date.now()) throw new Error('datetime must be in the future');
      return { type, value: new Date(time).toISOString() };
    }
    cron.parse(value);
    cron.nextRun(value, new Date());
    return { type, value };
  }

  add(input) {
    const validated = this.validate(input);
    const job = {
      id: `job-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      label: String(input.label || validated.description || '未命名任务').slice(0, 80),
      dryRun: Boolean(input.dryRun),
      enabled: true,
      status: 'scheduled',
      createdAt: new Date().toISOString(),
      lastRun: null,
      nextRun: validated.type === 'once'
        ? validated.value
        : cron.nextRun(validated.value, new Date()).toISOString(),
      ...validated,
    };
    const jobs = this.read();
    jobs.push(job);
    this.write(jobs);
    return { ...job, description: this.describe(job) };
  }

  remove(id) {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    const jobs = this.read().filter((job) => job.id !== id);
    this.write(jobs);
    return jobs.length;
  }

  setState(id, patch) {
    const jobs = this.read();
    const index = jobs.findIndex((job) => job.id === id);
    if (index === -1) return null;
    jobs[index] = { ...jobs[index], ...patch };
    this.write(jobs);
    return jobs[index];
  }

  scheduleAll(onTrigger) {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const job of this.read()) this._schedule(job, onTrigger);
  }

  _schedule(job, onTrigger) {
    if (!job.enabled || job.status === 'done') return;
    const delay = Math.max(0, new Date(job.nextRun).getTime() - Date.now());
    const timer = setTimeout(async () => {
      this.timers.delete(job.id);
      this.logger?.info(`Scheduled job fired: ${job.label} (${job.id})`);
      try {
        await onTrigger(job);
        if (job.type === 'cron') {
          const next = cron.nextRun(job.value, new Date()).toISOString();
          this.setState(job.id, { lastRun: new Date().toISOString(), nextRun: next, status: 'scheduled' });
          this._schedule({ ...job, nextRun: next }, onTrigger);
        } else {
          this.setState(job.id, { lastRun: new Date().toISOString(), status: 'done', enabled: false });
        }
      } catch (error) {
        this.logger?.warn(`Scheduled job failed: ${job.id}: ${error.message}`);
        this.setState(job.id, { lastRun: new Date().toISOString(), lastError: error.message, status: 'failed' });
      }
    }, Math.min(delay, 2147483647));
    this.timers.set(job.id, timer);
  }

  stop() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}

module.exports = { JobStore };
