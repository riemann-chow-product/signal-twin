'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseIssueTask, envLines } = require('../scripts/parse-issue-task');

const body = [
  'SignalTwin task payload. Do not edit the JSON block.',
  '',
  '```json',
  JSON.stringify({
    brief: '  写一篇关于 MCP 安全边界的文章  ',
    posts: 2,
    platforms: ['wechat', 'x'],
    dry_run: true,
    target_gain: 800,
    deadline_days: 14,
    interactions: 3,
    model: 'gpt-4.1-mini',
  }, null, 2),
  '```',
].join('\n');

test('parseIssueTask extracts fenced JSON payload', () => {
  const task = parseIssueTask(body);
  assert.equal(task.brief, '写一篇关于 MCP 安全边界的文章');
  assert.equal(task.posts, 2);
  assert.equal(task.platforms, 'wechat,x');
  assert.equal(task.dry_run, 'true');
  assert.equal(task.target_gain, 800);
  assert.equal(task.deadline_days, 14);
  assert.equal(task.interactions, 3);
  assert.equal(task.model, 'gpt-4.1-mini');
});

test('parseIssueTask converts payload to safe GITHUB_ENV lines', () => {
  const lines = envLines(parseIssueTask(body));
  assert.ok(lines.includes('TASK_BRIEF=写一篇关于 MCP 安全边界的文章'));
  assert.ok(lines.includes('TASK_PLATFORMS=wechat,x'));
  assert.ok(lines.includes('TASK_DRY_RUN=true'));
  assert.ok(!lines.some((line) => line.includes('\n')));
});

test('parseIssueTask rejects malformed payloads', () => {
  assert.throws(() => parseIssueTask('no json here'), /No JSON task payload/);
  assert.throws(() => parseIssueTask('```json\n{"posts":1}\n```'), /non-empty "brief"/);
  assert.throws(() => parseIssueTask('```json\n{"brief":"x","posts":"many"}\n```'), /must be a number/);
});
