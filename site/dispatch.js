'use strict';

/* Shared helpers for the static task console.
   Kept dependency-free and UMD-ish so Node tests can require it directly. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SignalTwinDispatch = api;
})(typeof window !== 'undefined' ? window : null, function () {
  const WORKFLOW_FILE = 'auto-publish.yml';

  function asString(value, fallback = '') {
    if (value === undefined || value === null) return fallback;
    return String(value);
  }

  /** Wechat needs a fixed IP in the platform whitelist, so it must run on the local self-hosted runner. */
  function pickRunner(platforms) {
    const list = Array.isArray(platforms) ? platforms : [];
    return list.includes('wechat') ? 'self-hosted' : '';
  }

  /** GitHub's workflow_dispatch API accepts every input as a string. */
  function toInputs(task) {
    const platforms = Array.isArray(task.platforms) ? task.platforms.filter(Boolean) : [];
    const inputs = {
      brief: asString(task.brief).trim().slice(0, 500),
      posts: asString(task.posts, '1'),
      platforms: platforms.length ? platforms.join(',') : 'x',
      dry_run: task.dry_run === false ? 'false' : 'true',
      target_gain: asString(task.target_gain, '500'),
      deadline_days: asString(task.deadline_days, '30'),
      interactions: asString(task.interactions, '0'),
      model: asString(task.model).trim(),
    };
    const runner = asString(task.runner).trim() || pickRunner(platforms);
    if (runner) inputs.runner = runner;
    const taskId = asString(task.taskId).trim().slice(0, 100);
    if (taskId) inputs.taskId = taskId;
    return inputs;
  }

  function workflowApi(repo, suffix) {
    const safeRepo = asString(repo).replace(/^\/+|\/+$/g, '');
    return `https://api.github.com/repos/${safeRepo}/actions/workflows/${WORKFLOW_FILE}/${suffix}`;
  }

  function dispatchUrl(repo) {
    return workflowApi(repo, 'dispatches');
  }

  function runsUrl(repo) {
    return `${workflowApi(repo, 'runs')}?event=workflow_dispatch&per_page=10`;
  }

  function requestHeaders(token) {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${asString(token).trim()}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
  }

  function describeError(status) {
    switch (Number(status)) {
      case 401:
        return 'Token 无效或已过期，请重新生成 fine-grained PAT。';
      case 403:
        return 'Token 权限不足：需要该仓库的 Actions: read and write。';
      case 404:
        return '找不到仓库或 workflow：确认 token 已授权该仓库，且 auto-publish.yml 在默认分支上。';
      case 422:
        return '参数不被接受：检查 ref 是否存在、inputs 是否都为字符串。';
      default:
        return `GitHub API 返回 ${status}，请稍后重试。`;
    }
  }

  /** GitHub may take a few seconds before the queued run shows up. */
  function pickRun(runs, sinceIso, slackMs = 15000) {
    const since = new Date(sinceIso).getTime() - slackMs;
    const list = Array.isArray(runs) ? runs : [];
    const matches = list
      .filter((run) => new Date(run.created_at || run.run_started_at || 0).getTime() >= since)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return matches[0] || null;
  }

  return { WORKFLOW_FILE, toInputs, dispatchUrl, runsUrl, requestHeaders, describeError, pickRun };
});
