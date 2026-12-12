'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./lib/store');
const { ModelClient } = require('./lib/model');
const { Researcher } = require('./lib/signals');
const { Planner } = require('./lib/planner');
const { Publisher } = require('./lib/publisher');
const { CoverGenerator } = require('./lib/cover');
const { InteractionAgent } = require('./lib/interactions');
const { scoreSignals } = require('./lib/twin');
const { filterSignals } = require('./lib/quality');
const { selectTasks, isDue } = require('./lib/scheduler');
const { validateArticle, goalProgress, computeFeedback } = require('./lib/validator');
const { writeReport } = require('./lib/report');
const { nowIso, sha256 } = require('./lib/utils');

class Pipeline {
  constructor(config, logger, deps = {}) {
    this.config = config;
    this.logger = logger;
    this.store = deps.store || new Store(config, logger);
    const fetchImpl = deps.fetchImpl || global.fetch;
    this.model = deps.model || new ModelClient(config, logger, fetchImpl);
    this.researcher = deps.researcher || new Researcher(config, logger, fetchImpl);
    this.planner = deps.planner || new Planner(config, logger, this.model);
    this.coverGenerator = deps.coverGenerator || new CoverGenerator(config, logger, fetchImpl);
    this.publisher = deps.publisher || new Publisher(config, logger, deps.runner, null, this.coverGenerator);
    this.interactionAgent = deps.interactionAgent || new InteractionAgent(config, logger, fetchImpl, this.model);
  }

  async runOnce({ dryRun = false, now = new Date() } = {}) {
    const killSwitch = path.resolve(this.config.safety.killSwitchFile || './data/STOP');
    if (fs.existsSync(killSwitch)) {
      this.logger?.warn(`Kill switch present at ${killSwitch}, aborting`);
      return { ok: false, reason: 'kill-switch', killSwitch };
    }
    return this.store.withLock(() => this._run({ dryRun, now }));
  }

  async _run({ dryRun, now }) {
    this.store.init();
    const effectiveDryRun = Boolean(dryRun || this.config.safety.dryRun || this.config.safety.requireHumanApproval);
    if (this.config.safety.requireHumanApproval && !dryRun) {
      this.logger?.info('Human approval required: generating articles without publishing');
    }
    const runId = `run-${sha256(`${nowIso(now)}|${Math.random()}`).slice(0, 8)}`;
    const state = this.store.read();
    if (!state.goalStartedAt) state.goalStartedAt = nowIso(now);
    this.store.write(state);
    this.store.appendEvent({ runId, stage: 'pipeline', type: 'start', dryRun: effectiveDryRun });

    const diagnostics = { runId, ok: false, reason: '', stages: [], errors: [], covers: [] };
    let stageStartedAt = Date.now();
    const markStage = (name) => {
      const ts = Date.now();
      diagnostics.stages.push({ name, ms: ts - stageStartedAt });
      stageStartedAt = ts;
      this.logger?.stage(name);
    };

    const modelInfo = {
      name: this.config.model?.model || '',
      baseUrl: this.config.model?.baseUrl || '',
      available: Boolean(this.model?.available),
      degraded: false,
      reason: '',
    };
    const blockDegraded = (reason) => {
      modelInfo.degraded = true;
      modelInfo.reason = reason;
      this.logger?.error(`Live run blocked: ${reason}`);
      diagnostics.reason = reason;
      diagnostics.model = { ...modelInfo };
      diagnostics.errors.push({ stage: 'plan', message: reason });
      this.store.appendEvent({ runId, stage: 'plan', type: 'degraded-blocked', reason, model: modelInfo.name });
      const blocked = {
        ok: false,
        reason: 'model-degraded',
        diagnostics,
        runId,
        dryRun: effectiveDryRun,
        model: { ...modelInfo },
        research: { signals: [], stats: { sources: 0, failed: [], raw: 0 } },
        plan: { source: 'blocked', planId: null, items: 0 },
        scheduled: [],
        published: [],
        interactions: [],
        progress: goalProgress(this.config, state, now),
      };
      blocked.report = writeReport(this.config, state, blocked, now);
      state.lastDiagnostics = diagnostics;
      this.store.write(state);
      this.store.appendEvent({ runId, stage: 'pipeline', type: 'complete', ok: false, published: 0 });
      return blocked;
    };

    // Idempotency: a completed task id is never published twice.
    const taskId = String(this.config.runtime?.taskId || '').trim();
    if (taskId && !effectiveDryRun && (state.processedTaskIds || []).includes(taskId)) {
      const reason = `Duplicate task ${taskId} already completed; skipping.`;
      this.logger?.info(reason);
      diagnostics.reason = 'duplicate-task';
      diagnostics.errors.push({ stage: 'pipeline', message: reason });
      this.store.appendEvent({ runId, stage: 'pipeline', type: 'duplicate-skipped', taskId });
      state.lastDiagnostics = diagnostics;
      this.store.write(state);
      const skipped = {
        ok: true,
        reason: 'duplicate-task',
        runId,
        dryRun: effectiveDryRun,
        diagnostics,
        research: { signals: [], stats: { sources: 0, failed: [], raw: 0 } },
        plan: { source: 'skipped', planId: null, items: 0 },
        scheduled: [],
        published: [],
        interactions: [],
        progress: goalProgress(this.config, state, now),
      };
      skipped.report = writeReport(this.config, state, skipped, now);
      return skipped;
    }

    // Dry runs may preview heuristic content; real posts must never be generated
    // from the deterministic fallback when the model is unavailable.
    if (!effectiveDryRun && !modelInfo.available) {
      return blockDegraded('Model unavailable (check OPENAI_API_KEY and model.baseUrl)');
    }

    markStage('research');

    let research = { signals: [], stats: { sources: 0, failed: [], raw: 0 } };
    try {
      research = await this.researcher.collect({ now });
    } catch (error) {
      this.logger?.error(`Research failed: ${error.message}`);
      research.stats.failed.push(error.message);
      diagnostics.errors.push({ stage: 'research', message: error.message });
    }
    this.store.appendEvent({ runId, stage: 'research', type: 'complete', count: research.signals.length, stats: research.stats });

    const scored = filterSignals(scoreSignals(research.signals, this.config, state, now), this.config);
    for (const signal of scored) this.store.markSeen(signal.id);

    markStage('plan');
    const stateForPlanning = { ...state, recentPublished: this.store.recentPublished(14, now) };
    const plan = await this.planner.plan({ scored, state: stateForPlanning, count: Math.max(this.config.goals.postsPerDay || 1, 1), now });
    this.store.appendEvent({ runId, stage: 'plan', type: 'complete', source: plan.source, count: plan.items.length, planId: plan.planId });
    if (!effectiveDryRun && plan.source === 'heuristic') {
      return blockDegraded(`Model returned no usable plan (${this.planner.degradedReason || 'unknown reason'})`);
    }

    markStage('schedule');
    const daily = this.store.daily(now.toISOString().slice(0, 10));
    const actionCap = Number(this.config.safety.maxActionsPerDay || 20);
    const scheduled = daily.actions >= actionCap
      ? []
      : selectTasks({
          plan,
          config: this.config,
          state: stateForPlanning,
          daily,
          now,
          maxPosts: Number(this.config.runtime?.maxPosts || 0),
        });
    this.store.appendEvent({ runId, stage: 'schedule', type: 'complete', count: scheduled.length, scheduledAt: scheduled.map((task) => task.scheduledAt) });

    markStage('publish');
    const published = [];
    for (const task of scheduled) {
      if (!isDue(task, now)) {
        this.store.appendEvent({ runId, stage: 'publish', type: 'deferred', id: task.id, scheduledAt: task.scheduledAt });
        continue;
      }
      try {
        const result = await this.publisher.publishTask(task, { dryRun: effectiveDryRun, now });
        const validation = validateArticle(fs.readFileSync(result.article, 'utf-8'), this.config);
        if (!validation.ok) this.logger?.warn(`Article QA issues for ${task.id}: ${validation.issues.join('; ')}`);
        const record = {
          id: task.id,
          title: task.title,
          platform: task.platform,
          angle: task.angle,
          format: task.format,
          topic: task.tags?.[0] || task.signals?.[0]?.topics?.[0] || '',
          twinScore: task.signals?.[0]?.twinScore || task.priority,
          url: result.url,
          article: result.article,
          cover: result.cover || null,
          ok: result.ok,
          dryRun: effectiveDryRun,
          validation,
          planId: plan.planId,
        };
        if (result.ok && !effectiveDryRun) this.store.recordPublished(record);
        this.store.appendEvent({ runId, stage: 'publish', type: result.ok ? 'success' : 'failure', id: task.id, platform: task.platform, url: result.url, error: result.ok ? null : result.stderr });
        if (!result.ok) diagnostics.errors.push({ stage: 'publish', id: task.id, message: String(result.stderr || result.stdout || 'publisher failed').slice(0, 400) });
        published.push({ ...record, ok: result.ok, attempts: result.attempts, error: result.ok ? null : result.stderr });
      } catch (error) {
        this.logger?.error(`Publish failed for ${task.id}: ${error.message}`);
        diagnostics.errors.push({ stage: 'publish', id: task.id, message: error.message });
        this.store.appendEvent({ runId, stage: 'publish', type: 'failure', id: task.id, error: error.message });
        published.push({ id: task.id, title: task.title, platform: task.platform, ok: false, error: error.message });
      }
    }

    markStage('interact');
    let interactions = [];
    try {
      const interactionTasks = await this.interactionAgent.plan({ state: this.store.read(), signals: scored, now });
      interactions = await this.interactionAgent.execute(interactionTasks, { dryRun: effectiveDryRun, now });
      for (const interaction of interactions) {
        if (interaction.status === 'manual' || effectiveDryRun) continue;
        if (interaction.ok) this.store.recordInteraction({ id: interaction.id, target: interaction.target, kind: interaction.kind, url: interaction.url, status: interaction.status });
        this.store.appendEvent({ runId, stage: 'interact', type: interaction.ok ? 'success' : 'failure', id: interaction.id, target: interaction.target, kind: interaction.kind });
      }
    } catch (error) {
      this.logger?.warn(`Interaction stage failed: ${error.message}`);
      diagnostics.errors.push({ stage: 'interact', message: error.message });
      this.store.appendEvent({ runId, stage: 'interact', type: 'failure', error: error.message });
    }

    markStage('finalize');
    diagnostics.ok = published.length > 0 && published.every((item) => item.ok);
    diagnostics.model = {
      ...modelInfo,
      degraded: plan.source === 'heuristic',
      reason: plan.source === 'heuristic' ? (this.planner.degradedReason || '') : '',
    };
    diagnostics.covers = published.filter((item) => item.cover).map((item) => ({ id: item.id, cover: item.cover }));

    const feedbackPatch = computeFeedback(published.filter((item) => Number.isFinite(item.engagement)));
    if (Object.values(feedbackPatch).some((group) => Object.keys(group).length)) this.store.setFeedback(feedbackPatch);

    const latest = this.store.read();
    latest.lastRun = nowIso(now);
    latest.lastDiagnostics = diagnostics;
    if (taskId && !effectiveDryRun && published.length && published.every((item) => item.ok)) {
      latest.processedTaskIds = [...new Set([...(latest.processedTaskIds || []), taskId])].slice(-200);
    }
    this.store.write(latest);
    const progress = goalProgress(this.config, latest, now);
    const summary = {
      ok: published.every((item) => item.ok),
      runId,
      dryRun: effectiveDryRun,
      diagnostics,
      model: { ...modelInfo, degraded: plan.source === 'heuristic', reason: plan.source === 'heuristic' ? (this.planner.degradedReason || '') : '' },
      research,
      plan: { source: plan.source, planId: plan.planId, items: plan.items.length },
      scheduled,
      published,
      interactions,
      progress,
    };
    summary.report = writeReport(this.config, latest, { ...summary, plan, research }, now);
    this.store.appendEvent({ runId, stage: 'pipeline', type: 'complete', ok: summary.ok, published: published.length });
    return summary;
  }
}

module.exports = { Pipeline };
