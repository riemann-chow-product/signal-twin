'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/** Crop the square-ish API image to WeChat's 2.35:1 cover ratio. */
function sipsCrop(source, destination) {
  if (process.platform !== 'darwin') return false;
  const result = spawnSync('sips', [
    '-c', '511', '1200', '--cropOffset', '220', '168', source, '--out', destination,
  ], { encoding: 'utf8', timeout: 20000 });
  return result.status === 0 && fs.existsSync(destination);
}

class CoverGenerator {
  constructor(config, logger, fetchImpl = global.fetch, cropImpl = sipsCrop) {
    this.config = config;
    this.logger = logger;
    this.fetch = fetchImpl;
    this.crop = cropImpl;
    this.coverModel = config.model?.coverModel || process.env.COVER_MODEL || 'gpt-image-1';
    this.apiKey = config.model?.coverApiKey
      || process.env[config.model?.coverApiKeyEnv || 'OPENAI_API_KEY']
      || '';
    this.baseUrl = String(config.model?.coverBaseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  }

  get available() {
    return Boolean(this.apiKey && this.baseUrl && this.config.model?.provider !== 'heuristic');
  }

  buildPrompt({ title, tags = [], persona = {} }) {
    return [
      'Create a premium editorial cover illustration for a Chinese technology essay.',
      `Article topic: ${title}.`,
      tags.length ? `Themes: ${tags.slice(0, 3).join(', ')}.` : '',
      'Visual direction: deep navy background, subtle grid, one cyan signal wave, a small violet accent, minimal geometric forms, elegant negative space.',
      'No text, no letters, no logos, no people, no watermark.',
      'Compose for a wide 2.35:1 banner with the focal point in the upper middle.',
      `Tone: ${persona.voice || 'direct, technical, restrained'}.`,
    ].filter(Boolean).join(' ');
  }

  /**
   * Generate a per-article cover. Returns the local path, or null when the
   * model is unavailable/fails — callers then fall back to the static cover.
   */
  async generate({ title, tags = [], persona = {}, outputPath }) {
    if (!this.available || !outputPath) return null;
    const target = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.model?.timeoutMs || 60000);
    try {
      const response = await this.fetch(`${this.baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.coverModel,
          prompt: this.buildPrompt({ title, tags, persona }),
          size: '1536x1024',
          n: 1,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 200);
        throw new Error(`images API ${response.status}: ${detail}`);
      }
      const payload = await response.json();
      const encoded = payload?.data?.[0]?.b64_json || payload?.data?.[0]?.url;
      if (!encoded) throw new Error('images API returned no image data');
      const raw = encoded.startsWith('data:')
        ? Buffer.from(encoded.split(',')[1] || '', 'base64')
        : Buffer.from(encoded, 'base64');
      if (!raw.length) throw new Error('images API returned an empty image');

      const isJpeg = raw[0] === 0xff && raw[1] === 0xd8;
      const ext = isJpeg ? '.jpg' : '.png';
      const source = target.replace(/\.(png|jpg|jpeg)$/i, ext);
      fs.writeFileSync(source, raw);

      const cropped = target.replace(/\.(png|jpg|jpeg)$/i, ext);
      if (source !== cropped && this.crop(source, cropped)) {
        fs.rmSync(source, { force: true });
        return cropped;
      }
      return source;
    } catch (error) {
      this.logger?.warn(`Cover generation failed for "${title}": ${error.message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

module.exports = { CoverGenerator, sipsCrop };
