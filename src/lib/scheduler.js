'use strict';

const { clamp, minutesOfDay, isQuietHour } = require('./utils');

function goalUrgency(config, state = {}, now = new Date()) {
  const goal = config.goals.followers || {};
  const target = Number(goal.targetGain || 0);
  if (target <= 0) return 1;
  const deadline = Math.max(1, Number(goal.deadlineDays || 30));
  const start = Number(goal.startCount || 0);
  const tracked = state.currentFollowers && Object.values(state.currentFollowers)[0];
  const current = Number.isFinite(Number(tracked)) ? Number(tracked) : Number(goal.currentCount || start);
  const startedAt = state.goalStartedAt ? new Date(state.goalStartedAt) : now;
  const elapsed = Math.max(1, (now.getTime() - startedAt.getTime()) / 86400000);
  const actualPerDay = Math.max(0, (current - start) / elapsed);
  const requiredPerDay = target / deadline;
  return clamp(requiredPerDay / Math.max(actualPerDay, 0.05), 0.6, 2.5);
}

function nextOpenDate(date, quietHours = [], timeZone = '') {
  const result = new Date(date);
  result.setSeconds(0, 0);
  for (let minutes = 0; minutes < 48 * 60; minutes += 1) {
    if (!isQuietHour(minutesOfDay(result, timeZone), quietHours)) return result;
    result.setTime(result.getTime() + 60000);
  }
  return result;
}

function pushOutOfQuiet(date, quietHours, timeZone = '') {
  return nextOpenDate(date, quietHours, timeZone);
}

function selectTasks({ plan, config, state = {}, daily, now = new Date(), maxPosts = 0 }) {
  const cap = Math.min(
    Number(config.publishing.maxPerDay || 1),
    Number(config.goals.postsPerDay || 0),
  );
  const posted = daily?.postCount || 0;
  // `maxPosts` is the per-run "发几条" limit from the task payload. It overrides
  // the daily budget: without it, a morning post would eat the whole quota of an
  // afternoon dispatch (schedule count 0, nothing published).
  const perRun = Number(maxPosts || 0);
  const remaining = perRun > 0 ? perRun : Math.max(0, cap - posted);
  if (!remaining || !plan?.items?.length) return [];

  const urgency = goalUrgency(config, state, now);
  const recent = (state.recentPublished || []).slice(-30);
  const formatCounts = {};
  for (const item of recent) formatCounts[item.format || 'opinion'] = (formatCounts[item.format || 'opinion'] || 0) + 1;

  const scored = plan.items
    .filter((item) => !(state.published || []).some((published) => published.id === item.id))
    .map((item) => {
      const signals = item.signals || [];
      const avgScore = signals.length
        ? signals.reduce((sum, signal) => sum + (signal.twinScore || 0), 0) / signals.length
        : item.priority || 0.5;
      const balance = (formatCounts[item.format] || 0) <= 1 ? 0.08 : 0;
      const feedback = (state.feedback?.topics || {});
      const topic = item.tags?.[0] || item.signals?.[0]?.topics?.[0];
      const feedbackBonus = topic ? (clamp(feedback[topic] || 1, 0.5, 2) - 1) * 0.12 : 0;
      const value = (item.priority || 0.5) * 0.45 + avgScore * 0.3 + (urgency - 1) * 0.1 + balance + feedbackBonus;
      return { ...item, scheduleScore: Number(value.toFixed(4)) };
    })
    .sort((a, b) => b.scheduleScore - a.scheduleScore);

  const timeZone = config.publishing.timezone || '';
  let slot = pushOutOfQuiet(new Date(now.getTime()), config.publishing.quietHours, timeZone);
  const interval = Math.max(1, Number(config.publishing.minIntervalMinutes || 60));

  return scored.slice(0, remaining).map((item) => {
    const scheduledAt = slot.toISOString();
    slot = pushOutOfQuiet(new Date(slot.getTime() + interval * 60000), config.publishing.quietHours, timeZone);
    return { ...item, scheduledAt };
  });
}

function isDue(task, now = new Date(), graceMinutes = 2) {
  if (!task?.scheduledAt) return true;
  return new Date(task.scheduledAt).getTime() <= now.getTime() + graceMinutes * 60000;
}

module.exports = { goalUrgency, selectTasks, isDue, nextOpenDate };
