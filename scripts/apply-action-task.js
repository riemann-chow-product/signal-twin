'use strict';

/**
 * Apply a GitHub Actions task payload to config/user.json.
 *
 * This keeps the agent core unchanged: Actions writes a normal user config,
 * then the regular CLI runs against it. Every variable is optional; unset
 * variables leave the example config default in place.
 */

const fs = require('node:fs');
const path = require('node:path');
const { SUPPORTED_PLATFORMS } = require('../src/lib/config');

function intEnv(env, name, { min = 0, max = 1000 } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number`);
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) throw new Error(`${name} must be between ${min} and ${max}`);
  return rounded;
}

function boolEnv(env, name) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function listEnv(env, name) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
  const values = String(raw).split(/[,\s]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (!values.length) return undefined;
  const unsupported = values.filter((item) => !SUPPORTED_PLATFORMS.has(item));
  if (unsupported.length) throw new Error(`Unsupported platform(s): ${unsupported.join(', ')}`);
  return [...new Set(values)];
}

function applyTask(config, env = process.env) {
  const next = structuredClone(config);
  next.runtime = next.runtime || {};

  const brief = String(env.TASK_BRIEF || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (brief) next.runtime.brief = brief;

  // Idempotency key supplied by the workflow (explicit or derived from params).
  const taskId = String(env.TASK_TASK_ID || '').trim().slice(0, 100);
  if (taskId) next.runtime.taskId = taskId;

  // "posts" is how many items THIS run may publish, not the daily budget.
  const posts = intEnv(env, 'TASK_POSTS', { min: 0, max: 50 });
  if (posts !== undefined) {
    next.runtime.maxPosts = posts;
  }

  const platforms = listEnv(env, 'TASK_PLATFORMS');
  if (platforms) next.goals.platforms = platforms;

  const targetGain = intEnv(env, 'TASK_TARGET_GAIN', { min: 0, max: 1000000 });
  if (targetGain !== undefined) next.goals.followers.targetGain = targetGain;

  const deadlineDays = intEnv(env, 'TASK_DEADLINE_DAYS', { min: 1, max: 3650 });
  if (deadlineDays !== undefined) next.goals.followers.deadlineDays = deadlineDays;

  const interactions = intEnv(env, 'TASK_INTERACTIONS', { min: 0, max: 200 });
  if (interactions !== undefined) {
    next.goals.interactionsPerDay = interactions;
    next.interaction.perDay = interactions;
  }

  const startCount = intEnv(env, 'TASK_START_COUNT', { min: 0, max: 100000000 });
  if (startCount !== undefined) next.goals.followers.startCount = startCount;

  const currentCount = intEnv(env, 'TASK_CURRENT_COUNT', { min: 0, max: 100000000 });
  if (currentCount !== undefined) next.goals.followers.currentCount = currentCount;

  const dryRun = boolEnv(env, 'TASK_DRY_RUN');
  if (dryRun !== undefined) next.safety.dryRun = dryRun;

  const model = String(env.TASK_MODEL || '').trim();
  if (model) next.model.model = model;

  // Secrets let the operator switch chat providers without touching code.
  // An explicit task-page model (TASK_MODEL) still wins over MODEL_NAME.
  const modelBaseUrl = String(env.MODEL_BASE_URL || '').trim();
  if (modelBaseUrl) next.model.baseUrl = modelBaseUrl;
  const secretModelName = String(env.MODEL_NAME || '').trim();
  if (secretModelName && !model) next.model.model = secretModelName;
  const modelApiKey = String(env.MODEL_API_KEY || '').trim();
  if (modelApiKey) next.model.apiKey = modelApiKey;
  // Cover generation can stay on OpenAI even when chat is switched to a
  // provider without an images API; otherwise it falls back to placeholder.
  const coverBaseUrl = String(env.COVER_BASE_URL || '').trim();
  if (coverBaseUrl) next.model.coverBaseUrl = coverBaseUrl;
  const coverApiKey = String(env.COVER_API_KEY || '').trim();
  if (coverApiKey) next.model.coverApiKey = coverApiKey;

  const author = String(env.TASK_AUTHOR || '').trim();
  if (author) next.publishing.author = author;

  const tags = String(env.TASK_TAGS || '').split(/[,\s]+/).map((tag) => tag.trim()).filter(Boolean);
  if (tags.length) next.publishing.tags = [...new Set(tags)].slice(0, 5);

  return next;
}

/**
 * Pick the first cover candidate that actually exists on disk. WeChat drafts
 * require a thumb_media_id, so a missing cover file would fail the whole run.
 */
function pickCoverPath(candidates, exists = fs.existsSync) {
  for (const candidate of candidates) {
    if (candidate && exists(candidate)) return candidate;
  }
  return null;
}

function main() {
  const configPath = path.resolve(process.env.TASK_CONFIG || './config/user.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const updated = applyTask(config, process.env);

  // Resolve a usable cover: configured file -> secret-decoded jpg -> png
  // fallback -> generated placeholder. Everything is relative to the repo cwd.
  let cover = pickCoverPath([
    updated.publishing?.cover,
    './assets/cover.jpg',
    './assets/cover.png',
  ]);
  let coverSource = cover ? 'existing' : 'generated';
  if (!cover) {
    const generated = require('./generate-fallback-cover')
      .writeFallbackCover(path.join('assets', 'cover.png'));
    cover = `./${path.relative(process.cwd(), generated)}`;
  }
  updated.publishing = updated.publishing || {};
  updated.publishing.cover = cover;

  fs.writeFileSync(configPath, `${JSON.stringify(updated, null, 2)}\n`);
  process.stdout.write([
    `Task applied to ${configPath}`,
    `brief=${updated.runtime.brief || '(none)'}`,
    `taskId=${updated.runtime.taskId || '(none)'}`,
    `posts=${updated.goals.postsPerDay} platforms=${updated.goals.platforms.join(',')}`,
    `dryRun=${updated.safety.dryRun} targetGain=${updated.goals.followers.targetGain}`,
    `cover=${cover} (${coverSource})`,
  ].join('\n') + '\n');
}

if (require.main === module) main();

module.exports = { applyTask, pickCoverPath };
