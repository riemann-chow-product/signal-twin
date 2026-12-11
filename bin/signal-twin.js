#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const {
  createAgent,
  Store,
  Logger,
  loadConfig,
  writeExampleConfig,
  goalProgress,
} = require('../src/index');
const { Researcher } = require('../src/lib/signals');
const { Planner } = require('../src/lib/planner');
const { scoreSignals } = require('../src/lib/twin');
const { selectTasks } = require('../src/lib/scheduler');
const { InteractionAgent } = require('../src/lib/interactions');
const { validateArticle } = require('../src/lib/validator');
const { renderDailyReport } = require('../src/lib/report');
const { createApp } = require('../web/server');
const { dayKey, sleep } = require('../src/lib/utils');

const HELP = `
signal-twin — autonomous persona-driven publishing agent

Usage: signal-twin <command> [options]

Commands:
  web [--port 3000]            Start the local Web console
  init                         Write config/example.json to config/user.json
  doctor                       Check config, publisher CLI, model and paths
  run --once                   Run the full pipeline once
  run --serve [--interval 60]  Run continuously, every N minutes
  research [--json]            Research only
  plan [--json]                Research + plan only
  schedule [--json]            Research + plan + schedule only
  interact [--dry-run] [--json] Run the interaction stage
  validate [--days 7] [--json] Check generated articles and goal progress
  metrics import --followers N [--platform x] [--likes N] [--comments N]
  report [--date YYYY-MM-DD]   Render the daily report
  status [--json]              Show state and progress

Global options:
  --dry-run     Never invoke the publisher or X write APIs
  --json        Machine-readable output where supported
  --help        Show this help
`;

function parse(argv) {
  const [command = 'help', ...rest] = argv;
  const parsed = parseArgs({
    args: rest,
    options: {
      json: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      once: { type: 'boolean', default: false },
      serve: { type: 'boolean', default: false },
      interval: { type: 'string', default: '60' },
      port: { type: 'string', default: '3000' },
      host: { type: 'string', default: '127.0.0.1' },
      days: { type: 'string', default: '7' },
      followers: { type: 'string' },
      platform: { type: 'string', default: 'x' },
      likes: { type: 'string', default: '0' },
      comments: { type: 'string', default: '0' },
      date: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  return { command, ...parsed };
}

function agentFrom(args) {
  return createAgent({
    json: args.values.json,
    overrides: args.values['dry-run'] ? { safety: { dryRun: true } } : {},
  });
}

function print(value, json) {
  process.stdout.write(`${json ? JSON.stringify(value, null, 2) : typeof value === 'string' ? value : JSON.stringify(value, null, 2)}\n`);
}

async function main() {
  const args = parse(process.argv.slice(2));
  const { command, values } = args;

  if (command === 'help' || values.help) {
    print(HELP, false);
    return;
  }

  if (command === 'init') {
    const target = path.resolve('config/user.json');
    if (fs.existsSync(target)) throw new Error(`${target} already exists`);
    print(`Created ${writeExampleConfig(target)}`, false);
    return;
  }

  if (command === 'doctor') {
    const { config, logger } = agentFrom(args);
    const checks = [];
    checks.push({ name: 'node >= 18', ok: Number(process.versions.node.split('.')[0]) >= 18, detail: process.versions.node });
    checks.push({ name: 'config loaded', ok: Boolean(config._meta.configPath), detail: config._meta.configPath || 'defaults only' });
    const publisher = spawnSync(config.publishing.command, ['--version'], { encoding: 'utf-8', shell: false });
    checks.push({
      name: 'content-publisher CLI',
      ok: publisher.status === 0,
      detail: publisher.status === 0 ? (publisher.stdout || '').trim() : (publisher.error?.message || publisher.stderr || 'not found').trim(),
    });
    const modelKey = config.model.apiKey || process.env[config.model.apiKeyEnv];
    checks.push({ name: 'model API key', ok: Boolean(modelKey), detail: modelKey ? 'configured' : 'missing — heuristic fallback will be used' });
    const store = new Store(config, logger);
    try {
      store.init();
      checks.push({ name: 'data directory writable', ok: true, detail: store.dataDir });
    } catch (error) {
      checks.push({ name: 'data directory writable', ok: false, detail: error.message });
    }
    checks.push({
      name: 'WeChat follow image',
      ok: fs.existsSync(path.resolve(config.publishing.wechatFollowImage)),
      detail: config.publishing.wechatFollowImage,
    });
    checks.push({ name: 'kill switch', ok: !fs.existsSync(path.resolve(config.safety.killSwitchFile)), detail: config.safety.killSwitchFile });
    print(checks.map((check) => `${check.ok ? '✓' : '×'} ${check.name}: ${check.detail}`).join('\n'), false);
    if (checks.some((check) => !check.ok)) process.exitCode = 1;
    return;
  }

  if (command === 'web') {
    const app = createApp({ logger: new Logger({ json: values.json }) });
    app.start(Number(values.port || 3000), values.host || '127.0.0.1');
    const shutdown = () => { app.stop(); process.exit(0); };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  if (command === 'run') {
    const { pipeline } = agentFrom(args);
    if (values.serve) {
      const minutes = Math.max(1, Number(values.interval || 60));
      process.stdout.write(`signal-twin serve: running every ${minutes} min. Ctrl+C to stop.\n`);
      for (;;) {
        try {
          const summary = await pipeline.runOnce({ dryRun: values['dry-run'] });
          process.stdout.write(`${new Date().toISOString()} published=${summary.published?.length || 0} interactions=${summary.interactions?.length || 0} ok=${summary.ok}\n`);
        } catch (error) {
          process.stderr.write(`${new Date().toISOString()} run failed: ${error.message}\n`);
        }
        await sleep(minutes * 60000);
      }
    }
    const summary = await pipeline.runOnce({ dryRun: values['dry-run'] });
    if (values.json) {
      print(summary, true);
    } else {
      print([
        `Run ${summary.runId} · ${summary.ok ? 'OK' : 'FAILED'}`,
        `Research: ${summary.research?.signals?.length || 0} signals`,
        `Plan: ${summary.plan?.items || 0} candidates (${summary.plan?.source || '-'})`,
        `Scheduled: ${summary.scheduled?.length || 0}`,
        `Published: ${summary.published?.filter((item) => item.ok).length || 0}/${summary.published?.length || 0}`,
        `Interactions: ${summary.interactions?.filter((item) => item.ok).length || 0}/${summary.interactions?.length || 0}`,
        `Followers: ${summary.progress.followers.current}/${summary.progress.followers.targetCount} (${summary.progress.followers.status})`,
        `Report: ${summary.report || '-'}`,
      ].join('\n'), false);
    }
    if (!summary.ok) process.exitCode = 1;
    return;
  }

  if (['research', 'plan', 'schedule'].includes(command)) {
    const { config, logger } = agentFrom(args);
    const store = new Store(config, logger);
    store.init();
    const now = new Date();
    const researcher = new Researcher(config, logger);
    const { signals, stats } = await researcher.collect({ now });
    const scored = scoreSignals(signals, config, store.read(), now);
    if (command === 'research') {
      print(values.json ? { stats, signals: scored } : scored.map((item) => `${item.twinScore.toFixed(3)}  ${item.source}  ${item.title}`).join('\n'), values.json);
      return;
    }
    const planner = new Planner(config, logger, null);
    const plan = await planner.plan({ scored, state: store.read(), count: config.goals.postsPerDay || 1, now });
    if (command === 'plan') {
      print(values.json ? plan : plan.items.map((item) => `${item.platform}  ${item.title}`).join('\n'), values.json);
      return;
    }
    const daily = store.daily(dayKey(now));
    const tasks = selectTasks({ plan, config, state: store.read(), daily, now });
    print(values.json ? tasks : tasks.map((task) => `${task.scheduledAt}  ${task.platform}  ${task.title}`).join('\n'), values.json);
    return;
  }

  if (command === 'interact') {
    const { config, logger } = agentFrom(args);
    const store = new Store(config, logger);
    store.init();
    const agent = new InteractionAgent(config, logger);
    const tasks = await agent.plan({ state: store.read(), signals: [], now: new Date() });
    const results = await agent.execute(tasks, { dryRun: values['dry-run'] });
    print(values.json ? results : results.map((item) => `${item.status} @${item.target} (${item.kind})`).join('\n'), values.json);
    return;
  }

  if (command === 'validate') {
    const { config } = agentFrom(args);
    const store = new Store(config);
    const state = store.read();
    const cutoff = Date.now() - Number(values.days || 7) * 86400000;
    const results = state.published
      .filter((item) => new Date(item.ts).getTime() >= cutoff)
      .map((item) => ({ id: item.id, title: item.title, platform: item.platform, ...validateArticle(fs.existsSync(item.article) ? fs.readFileSync(item.article, 'utf-8') : '', config) }));
    const progress = goalProgress(config, state);
    print(values.json ? { results, progress } : [
      ...results.map((item) => `${item.ok ? '✓' : '×'} ${item.title}${item.issues.length ? ` — ${item.issues.join('; ')}` : ''}`),
      `Goal: ${progress.followers.current}/${progress.followers.targetCount} (${progress.followers.status})`,
    ].join('\n'), values.json);
    return;
  }

  if (command === 'metrics' && args.positionals.includes('import')) {
    const { config } = agentFrom(args);
    const store = new Store(config);
    store.init();
    const followers = Number(values.followers);
    if (!Number.isFinite(followers)) throw new Error('--followers is required for metrics import');
    const at = new Date().toISOString();
    store.recordFollowers(values.platform, followers, at);
    store.update((state) => {
      const last = state.published[state.published.length - 1];
      if (last && (Number(values.likes) || Number(values.comments))) {
        last.engagement = Number(values.likes || 0) + Number(values.comments || 0);
      }
    });
    const progress = goalProgress(config, store.read());
    print(values.json ? progress : `Followers recorded: ${followers} · goal ${progress.followers.current}/${progress.followers.targetCount} · ${progress.followers.status}`, values.json);
    return;
  }

  if (command === 'report') {
    const { config } = agentFrom(args);
    const store = new Store(config);
    const state = store.read();
    const date = values.date ? new Date(values.date) : new Date();
    const events = store.readEvents({ since: new Date(date.getTime() - 86400000).toISOString() });
    const summary = {
      research: { signals: events.filter((e) => e.stage === 'research' && e.type === 'complete') },
      published: state.published.filter((item) => item.ts.slice(0, 10) === dayKey(date)),
      interactions: state.interactions.filter((item) => item.ts.slice(0, 10) === dayKey(date)),
    };
    print(renderDailyReport({ config, state, summary, now: date }), false);
    return;
  }

  if (command === 'status') {
    const { config } = agentFrom(args);
    const store = new Store(config);
    const state = store.read();
    const progress = goalProgress(config, state);
    print(values.json ? {
      lastRun: state.lastRun,
      daily: store.daily(),
      progress,
      totalPublished: state.published.length,
      totalInteractions: state.interactions.length,
      feedback: state.feedback,
    } : [
      `Last run: ${state.lastRun || 'never'}`,
      `Published total: ${state.published.length}`,
      `Today: ${store.daily().postCount} posts / ${store.daily().interactions} interactions`,
      `Followers: ${progress.followers.current}/${progress.followers.targetCount} (${progress.followers.status})`,
      `Need ${progress.followers.requiredPerDay}/day, actual ${progress.followers.actualPerDay}/day`,
    ].join('\n'), values.json);
    return;
  }

  throw new Error(`Unknown command: ${command}. Run 'signal-twin --help'.`);
}

main().catch((error) => {
  process.stderr.write(`signal-twin: ${error.message}\n`);
  process.exitCode = 1;
});
