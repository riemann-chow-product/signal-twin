'use strict';

const { tokenSet, jaccard, clamp } = require('./utils');

/**
 * A lightweight "digital twin" of the user's taste: persona + focus areas +
 * admired accounts + feedback from what actually performed.
 */
function buildTasteProfile(config, state = {}) {
  const tokens = new Map();
  const add = (text, weight = 1) => {
    for (const token of tokenSet(text)) {
      tokens.set(token, (tokens.get(token) || 0) + weight);
    }
  };

  const persona = config.persona || {};
  add(persona.bio, 1.2);
  add(persona.voice, 0.8);
  add((persona.principles || []).join(' '), 0.5);
  for (const focus of config.focus || []) {
    add(focus.topic, (focus.weight || 1) * 1.4);
    add((focus.keywords || []).join(' '), focus.weight || 1);
  }
  for (const account of config.admiredAccounts || []) {
    add((account.topics || []).join(' '), 0.9);
    add(account.note || '', 0.2);
  }

  const feedback = state.feedback || {};
  for (const [topic, multiplier] of Object.entries(feedback.topics || {})) add(topic, multiplier || 1);

  const recent = (state.published || []).slice(-20);
  const recentTokens = recent.map((item) => tokenSet(`${item.title || ''} ${(item.topics || []).join(' ')}`));

  return {
    tokens,
    size: tokens.size,
    recentTokens,
    admired: new Set((config.admiredAccounts || []).map((a) => String(a.handle || a.name || '').toLowerCase().replace(/^@/, ''))),
    focusWeights: new Map((config.focus || []).map((f) => [f.topic, f.weight || 1])),
  };
}

function scoreSignal(signal, profile, state = {}, now = new Date()) {
  const text = `${signal.title || ''} ${signal.summary || ''} ${(signal.topics || []).join(' ')}`;
  const signalTokens = tokenSet(text);
  const matched = [];
  let weightSum = 0;
  for (const [token, weight] of profile.tokens) {
    if (signalTokens.has(token)) {
      matched.push(token);
      weightSum += weight;
    }
  }
  const coverage = clamp(weightSum / Math.max(3, Math.sqrt(profile.size || 1) * 1.4), 0, 1);

  let topicWeight = 0;
  for (const topic of signal.topics || []) topicWeight += profile.focusWeights.get(topic) || 0.5;
  topicWeight = clamp(topicWeight / 2, 0, 1);

  const ageHours = Math.max(0, (now.getTime() - new Date(signal.publishedAt || now).getTime()) / 3600000);
  const recency = Math.exp(-ageHours / 96);
  const trust = clamp((signal.trust || 1) / 1.2, 0, 1);

  let novelty = 1;
  for (const previous of profile.recentTokens) novelty = Math.min(novelty, 1 - jaccard(signalTokens, previous));

  const fromAdmired = profile.admired.has(String(signal.author || '').trim().toLowerCase().replace(/^@/, ''));
  const admiredBoost = fromAdmired ? 0.12 : 0;

  const score = clamp(0.34 * coverage + 0.18 * topicWeight + 0.12 * recency + 0.12 * trust + 0.16 * novelty + admiredBoost, 0, 1.4);

  const reasons = [];
  if (coverage > 0.35) reasons.push(`命中人设/关注方向（${matched.slice(0, 4).join('、')}）`);
  if (signal.topics?.length) reasons.push(`主题：${signal.topics.join('、')}`);
  if (fromAdmired) reasons.push('来自欣赏的账号');
  if (novelty > 0.7) reasons.push('与近期内容差异较大');
  if (!reasons.length) reasons.push('综合信号评分');

  return { ...signal, twinScore: Number(score.toFixed(4)), twinReasons: reasons };
}

function scoreSignals(signals, config, state = {}, now = new Date()) {
  const profile = buildTasteProfile(config, state);
  return signals.map((signal) => scoreSignal(signal, profile, state, now)).sort((a, b) => b.twinScore - a.twinScore);
}

module.exports = { buildTasteProfile, scoreSignal, scoreSignals };
