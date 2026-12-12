'use strict';

/**
 * Build a static monitor snapshot for GitHub Pages from the persisted state
 * branch. The output is deliberately credential-free so it can be published.
 */

const fs = require('node:fs');
const path = require('node:path');
const { goalProgress } = require('../src/lib/validator');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function readJsonl(file) {
  try {
    return fs.readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch (_) {
    return [];
  }
}

function listFiles(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch (_) {
    return [];
  }
}

function toPlain(markdown) {
  return String(markdown || '')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_`]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function copyFiles(sourceDir, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const name of listFiles(sourceDir)) {
    fs.copyFileSync(path.join(sourceDir, name), path.join(targetDir, name));
  }
}

function stateFileUrl(relativePath) {
  const repo = process.env.GITHUB_REPOSITORY || 'riemann-chow-product/signal-twin';
  const ref = process.env.STATE_REF || 'state';
  return `https://github.com/${repo}/blob/${ref}/data/${relativePath}`;
}

function buildMonitor(stateRoot = 'state-snapshot', siteRoot = '_site', configOverride = null) {
  const dataDir = path.join(stateRoot, 'data');
  const articlesDir = path.join(dataDir, 'articles');
  const reportsDir = path.join(dataDir, 'reports');
  const state = readJson(path.join(dataDir, 'state.json'), {});
  const events = readJsonl(path.join(dataDir, 'events.jsonl'));
  const config = configOverride
    || readJson(path.join(__dirname, '..', 'config', 'example.json'), {});

  const articleFiles = listFiles(articlesDir);
  const reportFiles = listFiles(reportsDir);
  const publishEvents = events.filter((event) => event.stage === 'publish');
  const pipelineEvents = events.filter((event) => event.stage === 'pipeline' && event.type === 'complete');
  const lastPipeline = pipelineEvents[pipelineEvents.length - 1] || null;

  const publications = (Array.isArray(state.published) ? state.published : [])
    .slice()
    .reverse()
    .map((item) => {
      const articleName = path.basename(String(item.article || `${item.id || 'article'}.md`));
      const articleFile = articleFiles.includes(articleName) ? articleName : null;
      const articlePath = articleFile ? path.join(articlesDir, articleFile) : null;
      const body = articlePath ? fs.readFileSync(articlePath, 'utf8') : '';
      return {
        ts: item.ts || null,
        id: item.id || null,
        title: item.title || '未命名内容',
        platform: item.platform || 'unknown',
        url: item.url || null,
        ok: Boolean(item.ok),
        dryRun: Boolean(item.dryRun),
        topic: item.topic || null,
        angle: item.angle || null,
        format: item.format || null,
        twinScore: item.twinScore ?? null,
        validation: item.validation || null,
        articleUrl: articleFile ? stateFileUrl(`articles/${articleFile}`) : null,
        excerpt: toPlain(body).replace(/\s+/g, ' ').trim().slice(0, 200),
      };
    });

  const reports = reportFiles.map((name) => ({
    date: path.basename(name, path.extname(name)),
    url: stateFileUrl(`reports/${name}`),
  }));
  const latestReportName = reportFiles[reportFiles.length - 1] || null;
  const latestReport = latestReportName
    ? {
        date: path.basename(latestReportName, path.extname(latestReportName)),
        url: stateFileUrl(`reports/${latestReportName}`),
        content: fs.readFileSync(path.join(reportsDir, latestReportName), 'utf8').slice(0, 4000),
      }
    : null;

  const monitor = {
    generatedAt: new Date().toISOString(),
    lastRun: state.lastRun || lastPipeline?.ts || null,
    latestRun: lastPipeline,
    goals: goalProgress(config, state, new Date(state.lastRun || Date.now())),
    diagnostics: state.lastDiagnostics || null,
    totals: {
      runs: new Set(events.map((event) => event.runId).filter(Boolean)).size,
      published: publications.length,
      publishSuccess: publishEvents.filter((event) => event.type === 'success').length,
      publishFailure: publishEvents.filter((event) => event.type === 'failure').length,
      deferred: publishEvents.filter((event) => event.type === 'deferred').length,
      articles: articleFiles.length,
      reports: reportFiles.length,
    },
    daily: state.daily || {},
    publications,
    reports,
    latestReport,
    events: events.slice(-60).reverse(),
  };

  const serialized = `${JSON.stringify(monitor, null, 2)}\n`;
  const apiDir = path.join(siteRoot, 'api');
  fs.mkdirSync(apiDir, { recursive: true });
  fs.writeFileSync(path.join(siteRoot, 'monitor.json'), serialized);
  fs.writeFileSync(path.join(apiDir, 'monitor.json'), serialized);
  fs.writeFileSync(
    path.join(siteRoot, 'monitor-data.js'),
    `window.__SIGNAL_TWIN_MONITOR__ = ${JSON.stringify(monitor)};\n`,
  );
  copyFiles(articlesDir, path.join(siteRoot, 'data', 'articles'));
  copyFiles(reportsDir, path.join(siteRoot, 'data', 'reports'));

  return monitor;
}

if (require.main === module) {
  const stateRoot = process.argv[2] || 'state-snapshot';
  const siteRoot = process.argv[3] || '_site';
  const monitor = buildMonitor(stateRoot, siteRoot);
  process.stdout.write(
    `Pages monitor written: ${path.join(siteRoot, 'monitor.json')} ` +
    `(${monitor.totals.published} published, ${monitor.totals.publishFailure} failures)\n`,
  );
}

module.exports = { buildMonitor, toPlain };
