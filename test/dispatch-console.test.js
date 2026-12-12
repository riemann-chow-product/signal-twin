'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dispatch = require('../site/dispatch');

const REPO = 'riemann-chow-product/signal-twin';

test('toInputs turns the console form into workflow_dispatch strings', () => {
  const inputs = dispatch.toInputs({
    brief: '  围绕 MCP 安全边界写一条  ',
    posts: 2,
    platforms: ['wechat', 'x'],
    dry_run: false,
    target_gain: 800,
    deadline_days: 14,
    interactions: 3,
    model: 'gpt-4.1-mini',
  });

  assert.deepStrictEqual(inputs, {
    brief: '围绕 MCP 安全边界写一条',
    posts: '2',
    platforms: 'wechat,x',
    dry_run: 'false',
    target_gain: '800',
    deadline_days: '14',
    interactions: '3',
    model: 'gpt-4.1-mini',
    runner: 'self-hosted',
  });
  for (const value of Object.values(inputs)) assert.strictEqual(typeof value, 'string');
});

test('toInputs falls back to safe defaults and keeps dry-run on by default', () => {
  const inputs = dispatch.toInputs({ brief: 'hi', platforms: [] });
  assert.strictEqual(inputs.dry_run, 'true');
  assert.strictEqual(inputs.platforms, 'x');
  assert.strictEqual(inputs.posts, '1');
  assert.strictEqual(inputs.deadline_days, '30');
  assert.strictEqual(inputs.model, '');
  assert.strictEqual(inputs.runner, undefined, 'x-only runs stay on the cloud runner');
});

test('toInputs routes wechat tasks to the self-hosted runner and honours explicit runner', () => {
  assert.strictEqual(dispatch.toInputs({ brief: 'a', platforms: ['wechat'] }).runner, 'self-hosted');
  assert.strictEqual(dispatch.toInputs({ brief: 'a', platforms: ['x'] }).runner, undefined);
  assert.strictEqual(
    dispatch.toInputs({ brief: 'a', platforms: ['x'], runner: 'ubuntu-latest' }).runner,
    'ubuntu-latest',
  );
});

test('toInputs truncates long briefs and drops empty platforms', () => {
  const inputs = dispatch.toInputs({ brief: 'x'.repeat(900), platforms: ['', 'x', null] });
  assert.strictEqual(inputs.brief.length, 500);
  assert.strictEqual(inputs.platforms, 'x');
});

test('dispatch endpoints target the auto-publish workflow', () => {
  assert.strictEqual(
    dispatch.dispatchUrl(REPO),
    `https://api.github.com/repos/${REPO}/actions/workflows/auto-publish.yml/dispatches`,
  );
  const runs = dispatch.runsUrl(REPO);
  assert.match(runs, /\/actions\/workflows\/auto-publish\.yml\/runs\?/);
  assert.match(runs, /event=workflow_dispatch/);
  assert.match(dispatch.dispatchUrl('/' + REPO + '/'), /repos\/riemann-chow-product\/signal-twin\//);
});

test('request headers carry a bearer token and the pinned API version', () => {
  const headers = dispatch.requestHeaders('  github_pat_abc  ');
  assert.strictEqual(headers.Authorization, 'Bearer github_pat_abc');
  assert.strictEqual(headers['X-GitHub-Api-Version'], '2022-11-28');
  assert.strictEqual(headers.Accept, 'application/vnd.github+json');
});

test('describeError explains the common PAT failures', () => {
  assert.match(dispatch.describeError(401), /无效|过期/);
  assert.match(dispatch.describeError(403), /Actions: read and write/);
  assert.match(dispatch.describeError(404), /auto-publish\.yml/);
  assert.match(dispatch.describeError(500), /500/);
});

test('pickRun only matches runs created after the dispatch and takes the newest', () => {
  const since = '2026-12-11T08:00:00.000Z';
  const runs = [
    { run_number: 1, created_at: '2026-12-11T07:10:00Z' },
    { run_number: 3, created_at: '2026-12-11T08:00:20Z' },
    { run_number: 2, created_at: '2026-12-11T07:59:50Z' },
  ];
  assert.strictEqual(dispatch.pickRun(runs, since).run_number, 3);
  assert.strictEqual(dispatch.pickRun([], since), null);
  assert.strictEqual(dispatch.pickRun(null, since), null);
});

test('the task console ships the dispatch helper and never embeds a token', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'site', 'index.html'), 'utf8');
  assert.match(html, /<script src="\.\/dispatch\.js"><\/script>/);
  assert.match(html, /id="runBtn"/);
  assert.match(html, /id="pat"/);
  assert.ok(!/github_pat_[A-Za-z0-9]{20,}/.test(html), 'no PAT may be committed into the page');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'site', 'dispatch.js')));
});

test('the task console shows the effective model without exposing keys', () => {
  const root = path.join(__dirname, '..');
  const task = fs.readFileSync(path.join(root, 'site', 'index.html'), 'utf8');
  const defaults = fs.readFileSync(path.join(root, 'site', 'effective-model.js'), 'utf8');
  const deploy = fs.readFileSync(path.join(root, '.github', 'workflows', 'deploy-pages.yml'), 'utf8');

  assert.match(task, /<script src="\.\/effective-model\.js"><\/script>/);
  assert.match(task, /id="effectiveModelBar"/);
  assert.match(task, /当前生效模型/);
  assert.match(defaults, /gpt-4o-mini/);
  assert.ok(!/apiKey|MODEL_API_KEY|sk-/.test(defaults), 'the public file carries no credentials');
  assert.match(deploy, /MODEL_NAME: \$\{\{ secrets\.MODEL_NAME \}\}/);
  assert.match(deploy, /MODEL_BASE_URL: \$\{\{ secrets\.MODEL_BASE_URL \}\}/);
  assert.match(deploy, /_site\/site\/effective-model\.js/);
  assert.ok(!/MODEL_API_KEY/.test(deploy), 'the deploy job never reads the model key secret');
});

test('the workflow hardens self-hosted dependencies', () => {
  const root = path.join(__dirname, '..');
  const yml = fs.readFileSync(path.join(root, '.github', 'workflows', 'auto-publish.yml'), 'utf8');
  assert.match(yml, /name: Verify Node/);
  assert.match(yml, /name: Install content-publisher/);
  assert.match(yml, /TASK_TASK_ID/);
  assert.match(yml, /Node >= 18 is required/);
  assert.match(yml, /Reusing preinstalled content-publisher/);
  assert.match(yml, /\$HOME\/\.local\/bin\/content-publisher/);
  assert.ok(fs.existsSync(path.join(root, 'scripts', 'check-self-hosted.sh')));
});

test('the console splits task submission and scheduling into separate pages', () => {
  const root = path.join(__dirname, '..', 'site');
  const task = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const schedule = fs.readFileSync(path.join(root, 'schedule.html'), 'utf8');

  // two submission modes live as tabs on the task page
  assert.match(task, /class="mode-tab active"[^>]*data-mode="issue"/);
  assert.match(task, /data-mode="dispatch"/);
  assert.match(task, /id="panel-issue"/);
  assert.match(task, /id="panel-dispatch"/);
  // scheduling is its own page, no longer a section of the task page
  assert.ok(!/id="schedule"/.test(task), 'schedule must not be a section of the task page');
  assert.match(schedule, /class="nav-item active" href="\.\/schedule\.html"/);
  assert.match(schedule, /href="\.\/">[\s\S]*提交任务/);
  // legacy #schedule links still land on the new page
  assert.match(task, /window\.location\.replace\('\.\/schedule\.html'\)/);

  const home = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(home, /href="\.\/site\/schedule\.html"/);
});

test('the publish workflow authorizes dispatched runs', () => {
  const yml = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'auto-publish.yml'),
    'utf8',
  );
  // dispatch events must be checked against github.actor, not skipped
  assert.match(yml, /workflow_dispatch\|repository_dispatch\) actor="\$DISPATCH_ACTOR"/);
  // an empty TASK_ALLOWED_USERS must not abort the step under `set -e`
  assert.match(yml, /if \[ -n "\$\{ALLOWED_USERS:-\}" \]; then/);
  assert.match(yml, /Fail when a dispatched task is unauthorized/);
});

test('the publish workflow supports a self-hosted runner for wechat', () => {
  const yml = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'auto-publish.yml'),
    'utf8',
  );
  // the runner input defaults to the cloud runner but can target the local machine
  assert.match(yml, /runner:\s*$/m);
  assert.match(yml, /default: "ubuntu-latest"/);
  assert.match(yml, /runs-on: \$\{\{ inputs\.runner \|\| github\.event\.client_payload\.runner \|\| 'ubuntu-latest' \}\}/);
  // macOS compatibility: no BSD-hostile jq/base64 -d in the mapping steps
  assert.match(yml, /Extend PATH \(self-hosted macOS\)/);
  assert.match(yml, /Decode with node instead of `base64 -d`/);
  assert.match(yml, /Parse with node instead of jq/);
});
