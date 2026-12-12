'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_CONFIG = {
  runtime: { brief: '' },
  persona: {
    name: 'RiemannChow',
    voice: '中文技术写作，直接、有判断、少套话。',
    bio: '',
    audience: '技术从业者',
    principles: [],
    forbidden: [],
  },
  focus: [{ topic: 'AI', keywords: ['AI'], weight: 1 }],
  admiredAccounts: [],
  goals: {
    followers: { targetGain: 0, deadlineDays: 30, startCount: 0, currentCount: 0 },
    postsPerDay: 1,
    interactionsPerDay: 0,
    platforms: ['wechat'],
  },
  research: {
    rssFeeds: [],
    hackerNews: { enabled: false, queries: [], hitsPerQuery: 5 },
    github: { enabled: false, topics: [], perTopic: 5 },
    x: { enabled: false, queries: [], maxResultsPerQuery: 10, bearerTokenEnv: 'X_BEARER_TOKEN' },
    maxItemsPerRun: 30,
    freshnessHours: 96,
    minSignalScore: 0.2,
    titleDenylist: [],
    requestTimeoutMs: 12000,
  },
  model: {
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKeyEnv: 'OPENAI_API_KEY',
    coverModel: '',
    coverBaseUrl: 'https://api.openai.com/v1',
    coverApiKeyEnv: 'OPENAI_API_KEY',
    temperature: 0.7,
    timeoutMs: 60000,
    fallback: 'heuristic',
  },
  publishing: {
    command: 'content-publisher',
    send: true,
    defaultDraft: false,
    author: 'RiemannChow',
    cover: './assets/cover.jpg',
    wechatFollowImage: './assets/wechat-follow.png',
    template: 'tech-essay',
    tags: [],
    maxPerDay: 3,
    minIntervalMinutes: 90,
    timezone: 'Asia/Shanghai',
    quietHours: [{ start: '23:00', end: '08:00' }],
    maxRetries: 2,
  },
  interaction: {
    enabled: false,
    mode: 'manual',
    allowAutoInteract: false,
    perDay: 0,
    whitelistOnly: true,
    kinds: ['like'],
    minDelaySeconds: 45,
    maxDelaySeconds: 180,
    bearerTokenEnv: 'X_BEARER_TOKEN',
    xUserId: '',
    silentReplies: false,
  },
  paths: {
    dataDir: './data',
    articlesDir: './data/articles',
    stateFile: './data/state.json',
    eventsFile: './data/events.jsonl',
    reportsDir: './data/reports',
  },
  safety: {
    dryRun: false,
    killSwitchFile: './data/STOP',
    maxActionsPerDay: 20,
    requireHumanApproval: false,
  },
};

const SUPPORTED_PLATFORMS = new Set([
  'wechat', 'zhihu', 'weibo', 'csdn', 'juejin', 'jianshu', 'toutiao',
  'yuque', '51cto', 'sifou', 'oschina', 'x',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, override) {
  if (!isPlainObject(override)) return structuredClone(base);
  const result = structuredClone(base);
  for (const [key, value] of Object.entries(override)) {
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = deepMerge(result[key], value);
    } else {
      result[key] = structuredClone(value);
    }
  }
  return result;
}

function expandEnv(value, env) {
  if (typeof value === 'string') {
    return value.replace(/\$\{([A-Z0-9_]+)\}/g, (match, name) => env[name] || '');
  }
  if (Array.isArray(value)) return value.map((item) => expandEnv(item, env));
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = expandEnv(item, env);
    return out;
  }
  return value;
}

function resolveConfigPath(explicitPath, env) {
  const candidates = [
    explicitPath,
    env.SIGNAL_TWIN_CONFIG,
    './config/user.json',
    './config/example.json',
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) return resolved;
  }
  return null;
}

function truthy(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').toLowerCase());
}

function validate(config) {
  const errors = [];
  if (!config.persona || !config.persona.name) errors.push('persona.name is required');
  if (!Array.isArray(config.focus) || !config.focus.length) errors.push('focus must contain at least one topic');
  const platforms = config.goals.platforms;
  if (!Array.isArray(platforms) || !platforms.length) {
    errors.push('goals.platforms must contain at least one platform');
  } else {
    for (const platform of platforms) {
      if (!SUPPORTED_PLATFORMS.has(platform)) errors.push(`unsupported platform: ${platform}`);
    }
  }
  for (const key of ['postsPerDay', 'interactionsPerDay']) {
    if (!Number.isFinite(config.goals[key]) || config.goals[key] < 0) errors.push(`goals.${key} must be >= 0`);
  }
  if (!Number.isFinite(config.publishing.maxPerDay) || config.publishing.maxPerDay < 1) {
    errors.push('publishing.maxPerDay must be >= 1');
  }
  if (!Number.isFinite(config.research.maxItemsPerRun) || config.research.maxItemsPerRun < 1) {
    errors.push('research.maxItemsPerRun must be >= 1');
  }
  if (config.interaction.mode === 'auto' && config.interaction.enabled && !config.interaction.allowAutoInteract) {
    errors.push('interaction.allowAutoInteract must be true for auto mode (safety rail)');
  }
  if (errors.length) throw new Error(`Invalid configuration:\n- ${errors.join('\n- ')}`);
  return config;
}

function loadConfig(options = {}) {
  const env = options.env || process.env;
  const configPath = resolveConfigPath(options.path, env);
  let fileConfig = {};
  if (configPath) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch (error) {
      throw new Error(`Cannot read config ${configPath}: ${error.message}`);
    }
  }

  let config = deepMerge(DEFAULT_CONFIG, expandEnv(fileConfig, env));

  if (env.SIGNAL_TWIN_DRY_RUN !== undefined) config.safety.dryRun = truthy(env.SIGNAL_TWIN_DRY_RUN);
  if (env.SIGNAL_TWIN_MODEL_API_KEY || env.OPENAI_API_KEY) {
    config.model.apiKey = env.SIGNAL_TWIN_MODEL_API_KEY || env.OPENAI_API_KEY;
  }
  if (env.SIGNAL_TWIN_MODEL_BASE_URL || env.OPENAI_BASE_URL) {
    config.model.baseUrl = env.SIGNAL_TWIN_MODEL_BASE_URL || env.OPENAI_BASE_URL;
  }
  if (env.SIGNAL_TWIN_MODEL_NAME || env.OPENAI_MODEL) {
    config.model.model = env.SIGNAL_TWIN_MODEL_NAME || env.OPENAI_MODEL;
  }
  if (env.X_BEARER_TOKEN) {
    config.interaction.bearerToken = env.X_BEARER_TOKEN;
    config.research.x.bearerToken = env.X_BEARER_TOKEN;
  }
  if (env.GITHUB_TOKEN) config.research.github.token = env.GITHUB_TOKEN;
  config = deepMerge(config, options.overrides || {});

  config._meta = { configPath: configPath ? path.resolve(configPath) : null, cwd: process.cwd() };
  return validate(config);
}

function writeExampleConfig(outPath) {
  const source = path.resolve(__dirname, '../../config/example.json');
  const target = path.resolve(outPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
  return target;
}

module.exports = {
  DEFAULT_CONFIG,
  SUPPORTED_PLATFORMS,
  loadConfig,
  validate,
  writeExampleConfig,
  deepMerge,
};
