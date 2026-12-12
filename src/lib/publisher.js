'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { firstUrl, truncate, sleep } = require('./utils');
const { cleanTitle } = require('./quality');

function defaultRunner(command, args, options = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, {
        cwd: options.cwd || process.cwd(),
        env: { ...process.env, ...(options.env || {}) },
        shell: false,
      });
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: error.message });
      return;
    }
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), options.timeoutMs || 300000);
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}\n${error.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

function yamlString(value) {
  return `"${String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;
}

class Publisher {
  constructor(config, logger, runner = defaultRunner, articlesDir = null, coverGenerator = null) {
    this.config = config;
    this.logger = logger;
    this.runner = runner;
    this.articlesDir = articlesDir || path.resolve(config.paths.articlesDir);
    this.coverGenerator = coverGenerator;
  }

  _relativeImage(imagePath) {
    const absolute = path.resolve(imagePath);
    const relative = path.relative(this.articlesDir, absolute);
    return relative.startsWith('..') || path.isAbsolute(relative)
      ? absolute
      : relative.split(path.sep).join('/');
  }

  buildArticle(item, { now = new Date() } = {}) {
    const persona = this.config.persona || {};
    const title = cleanTitle(item.title) || '未命名选题';
    const followImage = this._relativeImage(this.config.publishing.wechatFollowImage || './assets/wechat-follow.png');
    if (!fs.existsSync(path.resolve(this.config.publishing.wechatFollowImage || ''))) {
      this.logger?.warn(`WeChat follow image not found: ${this.config.publishing.wechatFollowImage}`);
    }

    const signals = item.signals || [];
    const links = signals
      .filter((signal) => signal.url)
      .map((signal) => `[${cleanTitle(signal.title, 26)}](${signal.url})`)
      .join('、');
    const hook = item.hook || `关于${item.tags?.[0] || '这个话题'}，我最近有一个判断。`;
    const outline = (item.outline || []).filter(Boolean);
    const sections = outline.length
      ? outline.map((line, index) => [
          `## ${['先看结论', '具体发生了什么', '我的判断', '留一个问题'][index] || `第 ${index + 1} 层`}`,
          '',
          String(line),
          '',
          '',
        ].join('\n')).join('\n')
      : '## 先看结论\n\n' + hook + '\n\n';

    const meta = [
      '---',
      `title: ${yamlString(title)}`,
      `author: ${yamlString(this.config.publishing.author || persona.name)}`,
      `platform: ${item.platform}`,
      `tags: ${JSON.stringify(item.tags || [])}`,
      `date: ${now.toISOString().slice(0, 10)}`,
      '---',
      '',
      `![关注公众号](${followImage})`,
      '',
      `> ${hook}`,
      '',
      '',
    ].join('\n');

    const context = links ? `我最近看到的背景材料是：${links}。下面只讲我自己的判断。\n\n` : '';
    const closing = [
      '## 写在最后',
      '',
      '如果这套判断在你的场景里不成立，我很想知道是哪一步失效了。欢迎在评论区补充你的案例。',
      '',
      `— ${persona.name || 'signal-twin'}`,
      '',
    ].join('\n');

    return `${meta}${context}${sections}${closing}`;
  }

  async publishTask(task, { dryRun = false, now = new Date() } = {}) {
    const safeId = String(task.id || `task-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const articlePath = path.join(this.articlesDir, `${safeId}.md`);
    fs.mkdirSync(this.articlesDir, { recursive: true });
    const content = this.buildArticle(task, { now });
    fs.writeFileSync(articlePath, content);

    if (dryRun || this.config.safety.dryRun) {
      return { ok: true, dryRun: true, article: articlePath, url: null, stdout: 'dry-run: article generated, publisher not invoked', attempts: 0 };
    }

    const args = [
      'publish', articlePath,
      '--platform', task.platform,
      '--title', cleanTitle(task.title),
      '--tags', (task.tags || []).join(','),
      '--author', this.config.publishing.author || this.config.persona.name,
    ];
    if (this.config.publishing.template) args.push('--template', this.config.publishing.template);
    if (this.config.publishing.account) args.push('--account', this.config.publishing.account);
    let cover = this.config.publishing.cover;
    if (task.platform === 'wechat' && this.coverGenerator?.available) {
      const generated = await this.coverGenerator.generate({
        title: task.title,
        tags: task.tags || [],
        persona: this.config.persona || {},
        outputPath: path.join(this.articlesDir, `${safeId}-cover.png`),
      });
      if (generated) {
        cover = generated;
        this.logger?.info(`Generated per-article cover: ${generated}`);
      }
    }
    if (cover && fs.existsSync(path.resolve(cover))) args.push('--cover', path.resolve(cover));
    const asDraft = this.config.publishing.defaultDraft || this.config.publishing.send === false;
    args.push(asDraft ? '--draft' : '--send');

    const command = this.config.publishing.command || 'content-publisher';
    const retries = Math.max(0, Number(this.config.publishing.maxRetries ?? 1));
    let result = null;
    let attempts = 0;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      attempts += 1;
      result = await this.runner(command, args, { cwd: process.cwd() });
      if (result.code === 0) break;
      this.logger?.warn(`Publish attempt ${attempt + 1}/${retries + 1} failed for ${task.id}: ${truncate(result.stderr || result.stdout, 160)}`);
      if (attempt < retries) await sleep(1000 * (attempt + 1));
    }

    const ok = result?.code === 0;
    return {
      ok,
      article: articlePath,
      cover: cover && fs.existsSync(path.resolve(cover)) ? path.resolve(cover) : null,
      url: ok ? firstUrl(`${result.stdout}\n${result.stderr}`) : null,
      stdout: (result?.stdout || '').slice(-4000),
      stderr: (result?.stderr || '').slice(-4000),
      attempts,
    };
  }
}

module.exports = { Publisher, defaultRunner, yamlString };
