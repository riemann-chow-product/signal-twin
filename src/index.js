'use strict';

const { Pipeline } = require('./pipeline');
const { loadConfig, writeExampleConfig } = require('./lib/config');
const Logger = require('./lib/logger');
const { Store } = require('./lib/store');
const { goalProgress } = require('./lib/validator');

function createAgent(options = {}) {
  const config = loadConfig(options);
  const logger = options.logger || new Logger({ json: Boolean(options.json), silent: Boolean(options.silent) });
  return { config, logger, pipeline: new Pipeline(config, logger, options.deps || {}) };
}

module.exports = {
  createAgent,
  Pipeline,
  Store,
  Logger,
  loadConfig,
  writeExampleConfig,
  goalProgress,
};
