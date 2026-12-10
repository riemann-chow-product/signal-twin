'use strict';

const path = require('node:path');
const { clamp } = require('./utils');

const SOURCE_HEADING = /^#{1,6}\s*(本文数据与事实来源|数据与事实来源|数据来源|引用|参考资料|references|sources)\s*$/im;

function validateArticle(content, config = {}) {
  const text = String(content || '');
  const issues = [];
  const warnings = [];
  if (!/^---\n[\s\S]*?\n---\n/.test(text)) issues.push('missing YAML front matter');

  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const images = [...body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]);
  const follow = path.basename(config.publishing?.wechatFollowImage || 'wechat-follow.png');
  if (!images.length) {
    issues.push('no image in body');
  } else if (path.basename(images[0].split('?')[0]) !== follow) {
    issues.push(`first image must be the WeChat follow image (${follow})`);
  }

  if (/^#\s/m.test(body)) issues.push('H1 title is not allowed in body');
  if (SOURCE_HEADING.test(body)) issues.push('source-list section is not allowed');
  const cover = config.publishing?.cover ? path.basename(config.publishing.cover) : null;
  if (cover && images.slice(1).some((image) => path.basename(image.split('?')[0]) === cover)) {
    issues.push('cover image must not be repeated in body');
  }
  if (body.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '').length < 120) warnings.push('body is quite short');

  return { ok: issues.length === 0, issues, warnings };
}

function goalProgress(config, state = {}, now = new Date()) {
  const goal = config.goals.followers || {};
  const target = Number(goal.targetGain || 0);
  const start = Number(goal.startCount || 0);
  const tracked = state.currentFollowers && Object.values(state.currentFollowers)[0];
  const current = Number.isFinite(Number(tracked)) ? Number(tracked) : Number(goal.currentCount || start);
  const deadline = Math.max(1, Number(goal.deadlineDays || 30));
  const startedAt = state.goalStartedAt ? new Date(state.goalStartedAt) : now;
  const elapsed = Math.max(1 / 24, (now.getTime() - startedAt.getTime()) / 86400000);
  const gained = current - start;
  const actualPerDay = gained / elapsed;
  const requiredPerDay = target / deadline;
  const projected = current + actualPerDay * deadline;
  const targetCount = start + target;
  const ratio = target > 0 ? gained / target : 1;
  const paceRatio = requiredPerDay > 0 ? actualPerDay / requiredPerDay : 1;
  let status = 'on-track';
  if (paceRatio < 0.5) status = 'off-track';
  else if (paceRatio < 1) status = 'at-risk';
  const daily = state.daily?.[now.toISOString().slice(0, 10)] || {};
  const posts = Object.values(daily.posts || {}).reduce((sum, n) => sum + n, 0);

  return {
    followers: {
      targetGain: target,
      targetCount,
      current,
      gained,
      elapsedDays: Number(elapsed.toFixed(2)),
      deadlineDays: deadline,
      requiredPerDay: Number(requiredPerDay.toFixed(2)),
      actualPerDay: Number(actualPerDay.toFixed(2)),
      projected: Number(projected.toFixed(0)),
      ratio: Number(ratio.toFixed(3)),
      status,
    },
    posts: { today: posts, goal: config.goals.postsPerDay || 0 },
    interactions: { today: daily.interactions || 0, goal: config.goals.interactionsPerDay || 0 },
    overall: status,
  };
}

function computeFeedback(records = []) {
  const patch = { topics: {}, angles: {}, formats: {} };
  for (const record of records) {
    if (!Number.isFinite(record.engagement)) continue;
    const multiplier = 1 + clamp(record.engagement / 200, -0.3, 0.5);
    for (const dimension of ['topics', 'angles', 'formats']) {
      const value = record[dimension];
      const key = Array.isArray(value) ? value[0] : value;
      if (key) patch[dimension][key] = (patch[dimension][key] || 1) * multiplier;
    }
  }
  return patch;
}

async function checkUrl(url, fetchImpl = global.fetch) {
  if (!url) return { ok: false, reason: 'no url' };
  try {
    const response = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
    return { ok: response.ok, status: response.status };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

module.exports = { validateArticle, goalProgress, computeFeedback, checkUrl };
