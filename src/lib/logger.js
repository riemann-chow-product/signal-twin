'use strict';

const { redact } = require('./utils');

class Logger {
  constructor(options = {}) {
    this.silent = Boolean(options.silent);
    this.json = Boolean(options.json);
    this.secrets = Array.isArray(options.secrets) ? options.secrets.filter(Boolean) : [];
  }

  _emit(level, message, data) {
    if (this.silent) return;
    const safe = redact(message, this.secrets);
    const stream = this.json ? process.stderr : process.stdout;
    if (this.json) {
      stream.write(`${JSON.stringify({ level, message: safe, ...(data || {}) })}\n`);
      return;
    }
    const prefix = {
      info: '·',
      success: '✓',
      warn: '!',
      error: '×',
      debug: '…',
      stage: '»',
    }[level] || '·';
    const suffix = data && Object.keys(data).length ? ` ${JSON.stringify(data)}` : '';
    process.stdout.write(`[signal-twin] ${prefix} ${safe}${suffix}\n`);
  }

  info(message, data) { this._emit('info', message, data); }
  success(message, data) { this._emit('success', message, data); }
  warn(message, data) { this._emit('warn', message, data); }
  error(message, data) { this._emit('error', message, data); }
  debug(message, data) { if (process.env.DEBUG) this._emit('debug', message, data); }
  stage(name, data) { this._emit('stage', name, data); }
}

module.exports = Logger;
