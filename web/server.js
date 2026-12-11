'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, validate } = require('../src/lib/config');
const Logger = require('../src/lib/logger');
const { Store } = require('../src/lib/store');
const { Pipeline } = require('../src/pipeline');
const { goalProgress } = require('../src/lib/validator');
const { dayKey } = require('../src/lib/utils');
const { JobStore } = require('./lib/jobs');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_CONFIG_PATH = path.join(ROOT, 'config/user.json');

const SENSITIVE_KEYS = new Set(['apiKey', 'bearerToken', 'token', 'appsecret', 'appSecret', 'cookie', 'bearer-token']);

function maskConfig(value) {
  if (Array.isArray(value)) return value.map(maskConfig);
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = SENSITIVE_KEYS.has(key) && item ? '******' : maskConfig(item);
    }
    return result;
  }
  return value;
}

function mergePreservingMask(current, incoming) {
  if (Array.isArray(incoming)) return incoming;
  if (incoming && typeof incoming === 'object') {
    const result = current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
    for (const [key, value] of Object.entries(incoming)) {
      if (value === '******' && current && current[key] !== undefined) result[key] = current[key];
      else result[key] = mergePreservingMask(current?.[key], value);
    }
    return result;
  }
  return incoming;
}

function safeBasename(name) {
  const base = path.basename(String(name || ''));
  if (!base || base === '.' || base === '..') throw new Error('invalid file name');
  return base;
}

function frontMatterTitle(content) {
  const match = /^title:\s*"?(.*?)"?\s*$/m.exec(String(content || ''));
  return match ? match[1] : '(untitled)';
}

function createApp(options = {}) {
  const logger = options.logger || new Logger();
  const configPath = options.configPath || DEFAULT_CONFIG_PATH;
  const jobStore = new JobStore(options.jobsPath || path.join(ROOT, 'data/web/jobs.json'), logger);
  jobStore.init();
  const runs = new Map();
  let server = null;

  function freshConfig() {
    return loadConfig({ path: configPath });
  }

  function storeFor(config) {
    const store = new Store(config, logger);
    store.init();
    return store;
  }

  function newRunId() {
    return `web-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function triggerRun({ dryRun = false, source = 'manual' } = {}) {
    const id = newRunId();
    runs.set(id, { id, source, dryRun, status: 'running', startedAt: new Date().toISOString() });
    const promise = (async () => {
      try {
        const config = freshConfig();
        const pipeline = new Pipeline(config, logger);
        const summary = await pipeline.runOnce({ dryRun });
        runs.set(id, { ...runs.get(id), status: summary.ok ? 'ok' : 'partial', finishedAt: new Date().toISOString(), summary });
        return summary;
      } catch (error) {
        runs.set(id, { ...runs.get(id), status: 'error', finishedAt: new Date().toISOString(), error: error.message });
        throw error;
      }
    })();
    return { id, promise };
  }

  function overview() {
    const config = freshConfig();
    const store = storeFor(config);
    const state = store.read();
    const latest = [...runs.values()].reverse()[0] || null;
    const daily = store.daily();
    return {
      configPath: config._meta.configPath,
      paused: fs.existsSync(path.resolve(config.safety.killSwitchFile)),
      lastRun: state.lastRun,
      daily,
      progress: goalProgress(config, state, new Date()),
      totalPublished: state.published.length,
      totalInteractions: state.interactions.length,
      jobs: jobStore.list(),
      latestRun: latest && {
        id: latest.id,
        status: latest.status,
        source: latest.source,
        dryRun: latest.dryRun,
        startedAt: latest.startedAt,
        finishedAt: latest.finishedAt,
        error: latest.error,
        research: latest.summary?.research?.signals?.length,
        plan: latest.summary?.plan?.items,
        scheduled: latest.summary?.scheduled?.length,
        published: latest.summary?.published?.length,
        interactions: latest.summary?.interactions?.length,
        report: latest.summary?.report,
      },
      today: dayKey(),
    };
  }

  function listArticles(config) {
    const dir = path.resolve(config.paths.articlesDir);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .map((name) => {
        const file = path.join(dir, name);
        const content = fs.readFileSync(file, 'utf-8');
        return { name, title: frontMatterTitle(content), updatedAt: fs.statSync(file).mtime.toISOString() };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  function listReports(config) {
    const dir = path.resolve(config.paths.reportsDir);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .map((name) => ({ name, updatedAt: fs.statSync(path.join(dir, name)).mtime.toISOString() }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 2_000_000) reject(new Error('request body too large'));
      });
      req.on('end', () => {
        if (!body) return resolve({});
        try { resolve(JSON.parse(body)); } catch { reject(new Error('invalid JSON body')); }
      });
      req.on('error', reject);
    });
  }

  function send(res, status, payload, type = 'application/json; charset=utf-8') {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    if (Buffer.isBuffer(payload)) return res.end(payload);
    res.end(typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2));
  }

  async function handleApi(req, res, url) {
    const { pathname, searchParams } = url;
    const method = req.method || 'GET';

    if (method === 'GET' && pathname === '/api/health') return send(res, 200, { ok: true, time: new Date().toISOString() });

    if (method === 'GET' && pathname === '/api/overview') return send(res, 200, overview());

    if (pathname === '/api/config') {
      if (method === 'GET') {
        const config = freshConfig();
        return send(res, 200, { config: maskConfig(config), configPath: config._meta.configPath });
      }
      if (method === 'PUT') {
        const body = await readBody(req);
        const current = freshConfig();
        if (body.rawConfig) {
          const candidate = typeof body.rawConfig === 'string' ? JSON.parse(body.rawConfig) : body.rawConfig;
          validate(candidate);
          const clean = { ...candidate };
          delete clean._meta;
          fs.mkdirSync(path.dirname(configPath), { recursive: true });
          fs.writeFileSync(configPath, `${JSON.stringify(clean, null, 2)}\n`);
          return send(res, 200, { ok: true, config: maskConfig(freshConfig()) });
        }
        const incoming = body.config || body;
        const merged = validate(mergePreservingMask(current, incoming));
        delete merged._meta;
        fs.mkdirSync(path.dirname(configPath), { recursive: true });
        fs.writeFileSync(configPath, `${JSON.stringify(merged, null, 2)}\n`);
        return send(res, 200, { ok: true, config: maskConfig(freshConfig()) });
      }
    }

    if (method === 'GET' && pathname === '/api/status') {
      const config = freshConfig();
      const store = storeFor(config);
      const state = store.read();
      return send(res, 200, {
        lastRun: state.lastRun,
        daily: store.daily(),
        progress: goalProgress(config, state),
        feedback: state.feedback,
        totalPublished: state.published.length,
        totalInteractions: state.interactions.length,
      });
    }

    if (method === 'GET' && pathname === '/api/events') {
      const config = freshConfig();
      const store = storeFor(config);
      const limit = Math.min(500, Number(searchParams.get('limit') || 150));
      const stage = searchParams.get('stage') || undefined;
      const events = store.readEvents({ limit, stage }).reverse();
      return send(res, 200, { events });
    }

    if (method === 'GET' && pathname === '/api/runs') return send(res, 200, { runs: [...runs.values()].reverse().slice(0, 30) });

    if (method === 'GET' && pathname.startsWith('/api/run/')) {
      const id = pathname.slice('/api/run/'.length);
      const run = runs.get(id);
      return run ? send(res, 200, run) : send(res, 404, { error: 'run not found' });
    }

    if (method === 'POST' && pathname === '/api/run') {
      const body = await readBody(req);
      const dryRun = Boolean(body.dryRun);
      const { id, promise } = triggerRun({ dryRun, source: 'web-manual' });
      promise.catch((error) => logger.warn(`Manual run failed: ${error.message}`));
      return send(res, 202, { accepted: true, runId: id, dryRun });
    }

    if (pathname === '/api/jobs') {
      if (method === 'GET') return send(res, 200, { jobs: jobStore.list() });
      if (method === 'POST') {
        const body = await readBody(req);
        const job = jobStore.add(body);
        jobStore.scheduleAll(async (triggered) => {
          const { promise } = triggerRun({ dryRun: triggered.dryRun, source: `job:${triggered.id}` });
          await promise;
        });
        return send(res, 201, { job });
      }
    }

    if (method === 'DELETE' && pathname.startsWith('/api/jobs/')) {
      const id = pathname.slice('/api/jobs/'.length);
      jobStore.remove(id);
      return send(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/articles') {
      return send(res, 200, { articles: listArticles(freshConfig()) });
    }

    if (method === 'GET' && pathname === '/api/article') {
      const config = freshConfig();
      const name = safeBasename(searchParams.get('name'));
      const file = path.join(path.resolve(config.paths.articlesDir), name);
      if (!fs.existsSync(file)) return send(res, 404, { error: 'article not found' });
      return send(res, 200, fs.readFileSync(file, 'utf-8'), 'text/markdown; charset=utf-8');
    }

    if (method === 'GET' && pathname === '/api/reports') {
      return send(res, 200, { reports: listReports(freshConfig()) });
    }

    if (method === 'GET' && pathname === '/api/report') {
      const config = freshConfig();
      const name = safeBasename(searchParams.get('name'));
      const file = path.join(path.resolve(config.paths.reportsDir), name);
      if (!fs.existsSync(file)) return send(res, 404, { error: 'report not found' });
      return send(res, 200, fs.readFileSync(file, 'utf-8'), 'text/markdown; charset=utf-8');
    }

    if (method === 'POST' && pathname === '/api/metrics') {
      const body = await readBody(req);
      const followers = Number(body.followers);
      if (!Number.isFinite(followers)) return send(res, 400, { error: 'followers is required' });
      const config = freshConfig();
      const store = storeFor(config);
      const platform = String(body.platform || 'x');
      store.recordFollowers(platform, followers);
      const likes = Number(body.likes || 0);
      const comments = Number(body.comments || 0);
      if (likes || comments) {
        store.update((state) => {
          const last = state.published[state.published.length - 1];
          if (last) last.engagement = likes + comments;
        });
      }
      return send(res, 200, { ok: true, progress: goalProgress(config, store.read()) });
    }

    if (method === 'POST' && pathname === '/api/pause') {
      const body = await readBody(req);
      const config = freshConfig();
      const flag = path.resolve(config.safety.killSwitchFile);
      fs.mkdirSync(path.dirname(flag), { recursive: true });
      if (body.paused) fs.writeFileSync(flag, 'paused from web console\n');
      else if (fs.existsSync(flag)) fs.unlinkSync(flag);
      return send(res, 200, { ok: true, paused: fs.existsSync(flag) });
    }

    return send(res, 404, { error: 'not found' });
  }

  function serveStatic(res, pathname) {
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = path.resolve(PUBLIC_DIR, relative);
    if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'forbidden', 'text/plain; charset=utf-8');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    const ext = path.extname(file);
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.ico': 'image/x-icon',
    };
    return send(res, 200, fs.readFileSync(file), types[ext] || 'application/octet-stream');
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain; charset=utf-8');
      return serveStatic(res, url.pathname);
    } catch (error) {
      logger.error(`Web request failed: ${error.message}`);
      return send(res, 400, { error: error.message });
    }
  };

  function start(port = 3000, host = '127.0.0.1') {
    if (server) return server;
    server = http.createServer(handler);
    jobStore.scheduleAll(async (job) => {
      const { promise } = triggerRun({ dryRun: job.dryRun, source: `job:${job.id}` });
      await promise;
    });
    server.listen(port, host, () => {
      logger.success(`signal-twin console: http://${host}:${port}`);
    });
    return server;
  }

  function stop() {
    jobStore.stop();
    if (server) server.close();
    server = null;
  }

  return { start, stop, handler, triggerRun, overview, jobStore, runs };
}

module.exports = { createApp, maskConfig, mergePreservingMask };
