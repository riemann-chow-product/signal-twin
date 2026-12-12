'use strict';

const { sha256, truncate } = require('./utils');
const { cleanTitle } = require('./quality');
const { SUPPORTED_PLATFORMS } = require('./config');

const FORMATS = ['deep-dive', 'short', 'thread', 'opinion', 'checklist', 'teardown'];
const ANGLES = ['bridge', 'contrarian', 'checklist', 'teardown', 'field-notes'];

function itemId(parts) {
  return `it-${sha256(parts.join('|')).slice(0, 10)}`;
}

function heuristicPlan({ scored, config, state, count, now }) {
  const platforms = config.goals.platforms.filter((p) => SUPPORTED_PLATFORMS.has(p));
  const recentTopics = (state.recentPublished || []).map((item) => item.topic).filter(Boolean);
  const brief = String(config.runtime?.brief || '').trim();
  const items = [];

  for (let index = 0; index < Math.min(count, scored.length, platforms.length * 2); index += 1) {
    const signal = scored[index];
    const platform = platforms[index % platforms.length];
    const topic = signal.topics?.[0] || config.focus[0]?.topic || 'AI';
    const second = scored[index + 1];
    const angle = second && second !== signal && index % 3 === 0
      ? 'bridge'
      : ANGLES[index % ANGLES.length];
    const signalIds = angle === 'bridge' && second ? [signal.id, second.id] : [signal.id];

    const signalTitle = cleanTitle(signal.title, 60);
    const secondTitle = cleanTitle(second?.title || '另一个趋势', 60);
    const titles = {
      bridge: `${topic}的新变化：把两个信号放在一起看`,
      contrarian: `${topic}：大家都在说的一点，可能恰恰是误区`,
      checklist: `${topic}落地清单：4 个先于工具的问题`,
      teardown: `拆一个${topic}的真实案例，比看十篇综述有用`,
      'field-notes': `关于${topic}，我最近观察到的一件事`,
    };
    const hooks = {
      bridge: `「${truncate(signalTitle, 38)}」和「${truncate(secondTitle, 38)}」看起来无关，其实指向同一个判断。`,
      contrarian: `关于${topic}，流行的说法是「先上工具再说」。我想反过来讲。`,
      checklist: `每次讨论${topic}，大家最容易跳过的是下面这几步。`,
      teardown: `与其继续讨论概念，不如看一个具体场景里发生了什么。`,
      'field-notes': `这两天我看到一个细节，值得单独写下来。`,
    };

    const format = platform === 'x' ? 'thread' : (['checklist', 'teardown'].includes(angle) ? 'deep-dive' : 'opinion');
    const title = brief
      ? cleanTitle(`${brief}｜${topic}`, 60)
      : cleanTitle(titles[angle] || titles['field-notes'], 60);
    const hookText = brief
      ? `本轮任务：${brief}。结合「${cleanTitle(signal.title, 32)}」，我的判断是：`
      : (hooks[angle] || hooks['field-notes']);
    items.push({
      id: itemId([platform, signalIds.join(','), title]),
      signalIds,
      platform,
      title,
      angle,
      format,
      hook: hookText,
      outline: [
        brief
          ? `先给结论：围绕「${brief}」，${topic}里最值得关注的变化是什么`
          : `先用一句话给出判断：${topic}当前最值得关注的变化`,
        `用「${cleanTitle(signal.title, 42)}」作为具体证据`,
        '给出一个可执行的建议，以及它不适用的场景',
        '留一个开放问题，邀请同行补充',
      ],
      tags: [...new Set([topic, ...(config.publishing.tags || []).slice(0, 2)])],
      priority: Number((signal.twinScore || 0.5).toFixed(3)),
      reason: signal.twinReasons?.join('；') || '符合关注方向',
      source: 'heuristic',
      createdAt: now.toISOString(),
      noveltyTopic: recentTopics.includes(topic) ? 0 : 1,
    });
  }
  return { planId: `plan-${now.getTime()}`, source: 'heuristic', items };
}

function buildPrompt({ scored, config, state, count, now }) {
  const persona = config.persona || {};
  const brief = String(config.runtime?.brief || '').trim();
  return {
    system: [
      '你是一位中文技术内容策划。严格输出 JSON，不要输出解释。',
      brief ? `本轮任务要求（优先级高于默认偏好）：${brief}` : '',
      `人设：${persona.name}；声音：${persona.voice}；受众：${persona.audience}`,
      `必须遵守：${(persona.principles || []).join('；')}`,
      `禁止：${(persona.forbidden || []).join('；')}`,
      '选题要有观点、有因果、有可执行结论；不要空泛综述。',
      '信号标题可能来自 RSS，引用前必须清理乱码、空白和断裂英文；不要原样堆砌英文 slug，标题不超过 60 字。',
    ].filter(Boolean).join('\n'),
    prompt: JSON.stringify({
      task: '根据最新信号制定今天的发文计划',
      taskBrief: brief,
      today: now.toISOString().slice(0, 10),
      maxItems: count,
      allowedPlatforms: config.goals.platforms,
      allowedFormats: FORMATS,
      allowedAngles: ANGLES,
      goals: config.goals,
      feedback: state.feedback || {},
      recentPublished: (state.recentPublished || []).slice(-8).map((item) => ({ title: item.title, topic: item.topic, platform: item.platform })),
      admiredAccounts: config.admiredAccounts,
      signals: scored.slice(0, 16).map((signal) => ({
        id: signal.id,
        title: signal.title,
        summary: signal.summary,
        topics: signal.topics,
        source: signal.source,
        score: signal.twinScore,
        why: signal.twinReasons,
      })),
      outputSchema: {
        items: [{
          id: 'string (stable short id)',
          signalIds: ['signal id from input'],
          platform: 'one of allowedPlatforms',
          title: '<= 32 Chinese characters, no clickbait',
          angle: 'one of allowedAngles',
          format: 'one of allowedFormats',
          hook: 'first paragraph, specific and concrete',
          outline: ['3-4 steps'],
          tags: ['1-3 tags'],
          priority: 'number 0-1',
          reason: 'why this matches the persona and goal',
        }],
      },
    }),
  };
}

function validatePlan(plan, validSignalIds) {
  if (!plan || !Array.isArray(plan.items)) return null;
  const items = plan.items
    .filter((item) => item && typeof item.title === 'string' && item.title.trim())
    .filter((item) => SUPPORTED_PLATFORMS.has(item.platform))
    .map((item) => ({
      ...item,
      id: item.id || itemId([item.platform, item.title]),
      title: cleanTitle(item.title.trim(), 60),
      signalIds: (Array.isArray(item.signalIds) ? item.signalIds : []).filter((id) => validSignalIds.has(id)),
      angle: ANGLES.includes(item.angle) ? item.angle : 'field-notes',
      format: FORMATS.includes(item.format) ? item.format : 'opinion',
      outline: Array.isArray(item.outline) ? item.outline.slice(0, 5).map((line) => String(line)) : [],
      tags: Array.isArray(item.tags) ? item.tags.slice(0, 3).map((tag) => String(tag)) : [],
      priority: Number.isFinite(Number(item.priority)) ? Math.min(1, Math.max(0, Number(item.priority))) : 0.6,
      source: 'model',
      createdAt: new Date().toISOString(),
    }));
  if (!items.length) return null;
  return { planId: plan.planId || `plan-${Date.now()}`, source: 'model', items };
}

class Planner {
  constructor(config, logger, model) {
    this.config = config;
    this.logger = logger;
    this.model = model;
  }

  async plan({ scored, state, count = 3, now = new Date() }) {
    const validIds = new Set(scored.map((signal) => signal.id));
    const input = { scored, config: this.config, state, count, now };
    let plan = null;
    this.degradedReason = null;

    if (this.model?.available) {
      const { system, prompt } = buildPrompt(input);
      try {
        const raw = await this.model.completeJSON({ system, prompt, maxTokens: 2600 });
        if (raw) plan = validatePlan(raw, validIds);
        if (!plan) this.degradedReason = 'model returned no valid plan';
      } catch (error) {
        this.degradedReason = `model call failed: ${error.message}`;
      }
    } else {
      this.degradedReason = 'model is unavailable (check OPENAI_API_KEY and model.baseUrl)';
    }

    if (!plan) {
      this.logger?.info(`Using deterministic planning fallback: ${this.degradedReason}`);
      plan = heuristicPlan(input);
    }

    // Enrich items with the actual signal objects for later stages.
    const byId = new Map(scored.map((signal) => [signal.id, signal]));
    plan.items = plan.items.map((item) => ({
      ...item,
      signals: (item.signalIds || []).map((id) => byId.get(id)).filter(Boolean),
    }));
    return plan;
  }
}

module.exports = { Planner, heuristicPlan, validatePlan, buildPrompt, FORMATS, ANGLES };
