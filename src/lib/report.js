'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dayKey, truncate } = require('./utils');
const { goalProgress } = require('./validator');

function renderDailyReport({ config, state, summary = {}, now = new Date() }) {
  const progress = goalProgress(config, state, now);
  const published = summary.published || [];
  const interactions = summary.interactions || [];
  const lines = [
    `# signal-twin 日报 · ${dayKey(now)}`,
    '',
    `> 人设：${config.persona.name} ｜ 模式：${summary.dryRun ? '演练' : '实发'} ｜ 运行 ID：${summary.runId || '-'}`,
    '',
    '## 管道执行',
    '',
    `| 阶段 | 结果 |`,
    `| --- | --- |`,
    `| 研究 | ${summary.research?.signals?.length || 0} 条信号，${summary.research?.stats?.sources || 0} 个来源成功${summary.research?.stats?.failed?.length ? `，${summary.research.stats.failed.length} 个失败` : ''} |`,
    `| 规划 | ${Array.isArray(summary.plan?.items) ? summary.plan.items.length : (summary.plan?.items || 0)} 个候选选题（${summary.plan?.source || '-'}） |`,
    `| 调度 | ${summary.scheduled?.length || 0} 条待发 |`,
    `| 发布 | ${published.filter((item) => item.ok).length}/${published.length} 成功 |`,
    `| 互动 | ${interactions.filter((item) => item.ok).length}/${interactions.length} 完成 |`,
    '',
    '## 今日内容',
    '',
  ];

  if (!published.length) lines.push('今天没有发布任务。');
  for (const item of published) {
    lines.push(`- **${item.title}** → ${item.platform} ${item.ok ? '✅' : '❌'}${item.url ? ` · [查看](${item.url})` : ''}`);
    if (!item.ok && item.error) lines.push(`  - 失败原因：${truncate(item.error, 160)}`);
  }

  lines.push('', '## 目标进度', '', [
    `- 涨粉：${progress.followers.current} / ${progress.followers.targetCount}（还差 ${Math.max(0, progress.followers.targetCount - progress.followers.current)}，状态 **${progress.followers.status}**）`,
    `- 当前速度：${progress.followers.actualPerDay}/天，需要 ${progress.followers.requiredPerDay}/天，按当前速度预计到期 ${progress.followers.projected}`,
    `- 发文：${progress.posts.today}/${progress.posts.goal}；互动：${progress.interactions.today}/${progress.interactions.goal}`,
  ].join('\n'), '');

  lines.push('## 反馈权重（Top 5）', '');
  const topics = Object.entries(state.feedback?.topics || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
  lines.push(topics.length ? topics.map(([topic, weight]) => `- ${topic}: ${Number(weight).toFixed(2)}`).join('\n') : '- 暂无反馈数据');
  lines.push('', '## 下一步', '', '- 用 `signal-twin status` 查看机器可读状态', '- 用 `signal-twin metrics import --followers <N>` 录入最新粉丝数，闭环会据此调整节奏', '');
  return lines.join('\n');
}

function writeReport(config, state, summary, now = new Date()) {
  const dir = path.resolve(config.paths.reportsDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${dayKey(now)}.md`);
  fs.writeFileSync(file, renderDailyReport({ config, state, summary, now }));
  return file;
}

module.exports = { renderDailyReport, writeReport };
