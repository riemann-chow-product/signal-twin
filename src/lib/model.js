'use strict';

const { extractJson } = require('./utils');

class ModelClient {
  constructor(config, logger, fetchImpl = global.fetch) {
    this.config = config;
    this.logger = logger;
    this.fetch = fetchImpl;
    this.apiKey = config.model.apiKey || process.env[config.model.apiKeyEnv] || '';
    this.baseUrl = String(config.model.baseUrl || '').replace(/\/$/, '');
    this.model = config.model.model;
  }

  get available() {
    return Boolean(this.apiKey && this.baseUrl && this.config.model.provider !== 'heuristic');
  }

  async complete({ system = '', prompt = '', json = false, maxTokens = 2200 }) {
    if (!this.available) {
      this.logger?.debug('Model unavailable, caller should use heuristic fallback');
      return null;
    }
    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: prompt });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.model.timeoutMs || 60000);
    try {
      const response = await this.fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: this.config.model.temperature ?? 0.7,
          max_tokens: maxTokens,
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 300);
        throw new Error(`model API ${response.status}: ${detail}`);
      }
      const payload = await response.json();
      return payload?.choices?.[0]?.message?.content || null;
    } catch (error) {
      this.logger?.warn(`Model call failed: ${error.message}; using fallback`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async completeJSON({ system = '', prompt = '', maxTokens = 2200 }) {
    const text = await this.complete({ system, prompt, json: true, maxTokens });
    if (!text) return null;
    const parsed = extractJson(text);
    if (!parsed) {
      this.logger?.warn('Model returned invalid JSON; using fallback');
      return null;
    }
    return parsed;
  }
}

module.exports = { ModelClient };
