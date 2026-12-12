'use strict';

/** Print a compact diagnostic block for the GitHub Actions run summary. */

const fs = require('node:fs');
const path = require('node:path');

function renderDiagnostics(state, baseDir = process.cwd()) {
  const diagnostics = state?.lastDiagnostics;
  if (!diagnostics) return '';
  const lines = ['', '### Run diagnostics', ''];
  const model = diagnostics.model || {};
  lines.push(`- Model: \`${model.name || '(unknown)'}\` at \`${model.baseUrl || '(default)'}\` · available=${Boolean(model.available)} · degraded=${Boolean(model.degraded)}`);
  if (model.reason) lines.push(`- Model note: ${model.reason}`);
  if (diagnostics.reason) lines.push(`- Block reason: ${diagnostics.reason}`);
  if (Array.isArray(diagnostics.stages) && diagnostics.stages.length) {
    lines.push(`- Stages: ${diagnostics.stages.map((stage) => `${stage.name} ${stage.ms}ms`).join(' · ')}`);
  }
  for (const cover of diagnostics.covers || []) {
    lines.push(`- Cover ${cover.id}: \`${path.relative(baseDir, cover.cover) || cover.cover}\``);
  }
  for (const error of diagnostics.errors || []) {
    lines.push(`- **${error.stage || 'run'} error:** ${String(error.message || '').slice(0, 400)}`);
  }
  return `${lines.join('\n')}\n`;
}

function main() {
  const stateFile = path.resolve(process.env.STATE_FILE || path.join('data', 'state.json'));
  let state = null;
  try {
    state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch (error) {
    process.stdout.write(`- No run diagnostics available (${error.message})\n`);
    return;
  }
  process.stdout.write(renderDiagnostics(state, process.cwd()));
}

if (require.main === module) main();

module.exports = { renderDiagnostics };
