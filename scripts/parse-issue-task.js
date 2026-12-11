'use strict';

/**
 * Extract a SignalTwin task payload from a GitHub Issue body.
 * The task page writes a fenced JSON block; anything outside it is ignored.
 */

const fs = require('node:fs');

function parseIssueTask(body) {
  const text = String(body || '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('No JSON task payload found in issue body');

  const payload = JSON.parse(raw.slice(start, end + 1));
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Task payload must be a JSON object');
  }
  if (typeof payload.brief !== 'string' || !payload.brief.trim()) {
    throw new Error('Task payload requires a non-empty "brief"');
  }

  const task = { brief: payload.brief.trim().slice(0, 500) };
  const numbers = [
    ['posts', ['posts']],
    ['target_gain', ['target_gain', 'targetGain']],
    ['deadline_days', ['deadline_days', 'deadlineDays']],
    ['interactions', ['interactions']],
  ];
  for (const [field, sources] of numbers) {
    const source = sources.find((key) => payload[key] !== undefined && payload[key] !== null && payload[key] !== '');
    if (!source) continue;
    const number = Number(payload[source]);
    if (!Number.isFinite(number)) throw new Error(`${source} must be a number`);
    task[field] = Math.round(number);
  }
  if (Array.isArray(payload.platforms)) {
    task.platforms = payload.platforms.filter((item) => typeof item === 'string').join(',');
  } else if (typeof payload.platforms === 'string') {
    task.platforms = payload.platforms;
  }
  if (typeof payload.dry_run === 'boolean') task.dry_run = String(payload.dry_run);
  if (typeof payload.model === 'string') task.model = payload.model.trim();
  if (typeof payload.author === 'string') task.author = payload.author.trim();
  if (typeof payload.tags === 'string') task.tags = payload.tags;

  return task;
}

function envLines(task) {
  const mapping = {
    brief: 'TASK_BRIEF',
    posts: 'TASK_POSTS',
    platforms: 'TASK_PLATFORMS',
    dry_run: 'TASK_DRY_RUN',
    target_gain: 'TASK_TARGET_GAIN',
    deadline_days: 'TASK_DEADLINE_DAYS',
    interactions: 'TASK_INTERACTIONS',
    model: 'TASK_MODEL',
    author: 'TASK_AUTHOR',
    tags: 'TASK_TAGS',
  };
  return Object.entries(task)
    .filter(([key, value]) => mapping[key] && value !== undefined && value !== '')
    .map(([key, value]) => `${mapping[key]}=${String(value).replace(/[\r\n]+/g, ' ')}`);
}

function main() {
  const task = parseIssueTask(process.env.ISSUE_BODY || '');
  const target = process.env.GITHUB_ENV;
  if (!target) throw new Error('GITHUB_ENV is not set');
  fs.appendFileSync(target, `${envLines(task).join('\n')}\n`);
  process.stdout.write(`Parsed issue task: brief=${task.brief} posts=${task.posts ?? '(default)'} platforms=${task.platforms ?? '(default)'} dryRun=${task.dry_run ?? '(default)'}\n`);
}

if (require.main === module) main();

module.exports = { parseIssueTask, envLines };
