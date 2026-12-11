'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  overview: null,
  config: null,
  rawDirty: false,
  pollTimer: null,
  currentRunId: null,
};

async function api(path, options = {}) {
  const opts = { ...options };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
    opts.headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  }
  const response = await fetch(path, opts);
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('json') ? await response.json() : await response.text();
  if (!response.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
  return payload;
}

function toast(message, kind = 'ok') {
  const element = $('#toast');
  element.textContent = message;
  element.style.borderLeftColor = kind === 'bad' ? 'var(--bad)' : (kind === 'warn' ? 'var(--warn)' : 'var(--accent)');
  element.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.add('hidden'), 4000);
}

function showModal(title, text) {
  $('#modalTitle').textContent = title;
  $('#modalBody').textContent = text;
  $('#modal').classList.remove('hidden');
}

const VIEW_TITLES = {
  overview: ['OVERVIEW', '总览', '一眼看清智能体在做什么'],
  pipeline: ['PIPELINE', '编排流水线', '从研究到反馈的完整链路'],
  settings: ['IDENTITY & GOALS', '人设与目标', '告诉它你是谁、关注什么、要达成什么'],
  schedule: ['SCHEDULER', '定时调度', '让它在你指定的时间自己运行'],
  content: ['ARCHIVE', '内容与日报', '查看生成的文章和每日报告'],
  logs: ['EVENT LOG', '运行日志', '每一步都留痕'],
};

function setView(name) {
  $$('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.view === name));
  $$('.view').forEach((view) => view.classList.toggle('active', view.id === `view-${name}`));
  const [crumb, title, subtitle] = VIEW_TITLES[name] || ['', '', ''];
  $('#viewCrumb').textContent = crumb;
  $('#viewTitle').textContent = title;
  $('#viewSubtitle').textContent = subtitle;
  if (name === 'logs') loadEvents();
  if (name === 'content') loadFiles();
  if (name === 'schedule') loadJobs();
}

function renderFlow(target, run, compact = false) {
  const stages = ['research', 'plan', 'schedule', 'publish', 'validate', 'interact'];
  const labels = { research: '研究', plan: '规划', schedule: '调度', publish: '发布', validate: '验证', interact: '互动' };
  const codes = { research: 'RESEARCH', plan: 'PLAN', schedule: 'SCHEDULE', publish: 'PUBLISH', validate: 'VALIDATE', interact: 'FEEDBACK' };
  target.innerHTML = stages.map((stage, index) => {
    const hasValue = run && run[stage] !== undefined && run[stage] !== null;
    const cls = hasValue ? (index === 0 && run.status === 'error' ? 'active' : 'done') : '';
    const detail = hasValue ? `${run[stage]} ${stage === 'research' ? '条' : stage === 'plan' ? '个' : '项'}` : 'IDLE';
    if (compact) {
      return `<div class="signal-node ${cls}"><div class="dot"></div><div class="name">${codes[stage]}</div><div class="detail">${detail}</div></div>`;
    }
    return `<div class="stage ${cls}"><div class="dot"></div><div class="name">${labels[stage]}</div><div class="detail">${detail}</div></div>`;
  }).join('');
}

function renderOverview(data) {
  const p = data.progress;
  const f = p.followers;
  const ratio = Math.min(100, Math.max(0, f.ratio * 100));
  const statusClass = f.status === 'on-track' ? 'ok' : f.status === 'off-track' ? 'bad' : 'warn';
  const statusText = { 'on-track': 'ON TRACK', 'at-risk': 'AT RISK', 'off-track': 'OFF TRACK' }[f.status] || 'ON TRACK';

  const heroDot = $('#heroStatusDot');
  $('#heroStatus').textContent = data.paused ? 'PAUSED' : 'ONLINE';
  heroDot.classList.toggle('warn', Boolean(data.paused));

  $('#statCards').innerHTML = [
    `<div class="stat ${statusClass}"><div class="label">FOLLOWERS</div><div class="value">${esc(f.current)}<small> / ${esc(f.targetCount)}</small></div><div class="sub">${statusText} · 还需 ${Math.max(0, f.targetCount - f.current)}</div><div class="bar"><i style="width:${ratio}%"></i></div></div>`,
    `<div class="stat"><div class="label">POSTS TODAY</div><div class="value">${esc(p.posts.today)}<small> / ${esc(p.posts.goal)}</small></div><div class="sub">累计 ${esc(data.totalPublished)} 篇已生成</div></div>`,
    `<div class="stat"><div class="label">INTERACTIONS</div><div class="value">${esc(p.interactions.today)}<small> / ${esc(p.interactions.goal)}</small></div><div class="sub">累计 ${esc(data.totalInteractions)} 次</div></div>`,
    `<div class="stat ${data.paused ? 'warn' : ''}"><div class="label">AGENT STATE</div><div class="value" style="font-size:17px">${data.paused ? 'PAUSED' : 'RUNNING'}</div><div class="sub">${data.lastRun ? `LAST RUN ${esc(String(data.lastRun).slice(5, 16).replace('T', ' '))}` : 'NO RUN YET'}</div></div>`,
  ].join('');

  $('#goalStatus').textContent = statusText;
  $('#goalPanel').innerHTML = [
    `<div class="goal-line"><span class="key">TARGET GAIN</span><span class="val">+${esc(f.targetGain)} / ${esc(f.deadlineDays)}d</span></div>`,
    `<div class="goal-line"><span class="key">REQUIRED / DAY</span><span class="val">${esc(f.requiredPerDay)}</span></div>`,
    `<div class="goal-line"><span class="key">ACTUAL / DAY</span><span class="val">${esc(f.actualPerDay)}</span></div>`,
    `<div class="goal-line"><span class="key">PROJECTED</span><span class="val">${esc(f.projected)} (${Math.round(ratio)}%)</span></div>`,
  ].join('');

  const run = data.latestRun;
  renderFlow($('#overviewFlow'), run, true);
  renderFlow($('#pipelineFlow'), run, false);

  $('#chkPause').checked = Boolean(data.paused);
  $('#configPath').textContent = data.configPath || '';
  const health = $('#healthText');
  health.textContent = data.paused ? 'PAUSED' : 'ONLINE';
  $('#healthDot').classList.toggle('warn', Boolean(data.paused));

  $('#lastRunTime').textContent = run ? String(run.startedAt).slice(11, 19) : '—';
  $('#lastRunPanel').innerHTML = run
    ? `<div class="run-summary">
        <div>ID <b>${esc(run.id)}</b> · ${esc(run.status)} · ${esc(run.source)}</div>
        <div>SIGNALS <b>${esc(run.research ?? 0)}</b> · TOPICS <b>${esc(run.plan ?? 0)}</b> · POSTS <b>${esc(run.published ?? 0)}</b></div>
        ${run.error ? `<div class="err">ERR ${esc(run.error)}</div>` : ''}
        ${run.report ? `<div>REPORT <b>${esc(String(run.report).split('/').pop())}</b></div>` : ''}
      </div>`
    : '<div class="empty">NO RUN RECORDED</div>';

  if (run) {
    $('#runProgress').innerHTML = [
      `<div>最近一次：<b>${esc(run.id)}</b> · ${esc(run.status)} · ${esc(run.source)}</div>`,
      `<div>${run.research !== undefined ? `研究 ${run.research} 条 · ` : ''}${run.plan !== undefined ? `规划 ${run.plan} 个 · ` : ''}${run.published !== undefined ? `发布 ${run.published} 篇` : ''}</div>`,
      run.error ? `<div class="err">${esc(run.error)}</div>` : '',
      run.report ? `<div>报告：<code>${esc(run.report.split('/').pop())}</code></div>` : '',
    ].join('');
  }
}

function lines(value) {
  return Array.isArray(value) ? value.join('\n') : String(value || '');
}

function splitLines(value) {
  return String(value || '').split('\n').map((line) => line.trim()).filter(Boolean);
}

function renderFocusRows(focus) {
  const container = $('#focusRows');
  container.innerHTML = (focus || []).map((item, index) => `
    <div class="row-item" data-index="${index}">
      <label>主题<input class="f-topic" value="${esc(item.topic)}"></label>
      <label>关键词（逗号分隔）<input class="f-keywords" value="${esc((item.keywords || []).join(', '))}"></label>
      <label>权重<input class="f-weight" type="number" step="0.1" min="0" value="${esc(item.weight ?? 1)}"></label>
      <button class="btn small danger" type="button" data-remove="focus">删除</button>
    </div>`).join('') || '<div class="empty">还没有关注方向，添加一个吧</div>';
}

function renderAccountRows(accounts) {
  const container = $('#accountRows');
  container.innerHTML = (accounts || []).map((item, index) => `
    <div class="row-item" data-index="${index}">
      <label>平台<select class="a-platform"><option value="x" ${item.platform === 'x' ? 'selected' : ''}>X</option><option value="wechat" ${item.platform === 'wechat' ? 'selected' : ''}>公众号</option></select></label>
      <label>账号名 / handle<input class="a-handle" value="${esc(item.handle || item.name || '')}"></label>
      <label>关注主题（逗号分隔）<input class="a-topics" value="${esc((item.topics || []).join(', '))}"></label>
      <button class="btn small danger" type="button" data-remove="account">删除</button>
    </div>`).join('') || '<div class="empty">还没有欣赏的账号</div>';
}

function fillConfig(config) {
  const p = config.persona || {};
  $('#personaVoice').value = p.voice || '';
  $('#personaBio').value = p.bio || '';
  $('#personaAudience').value = p.audience || '';
  $('#personaPrinciples').value = lines(p.principles);
  $('#personaForbidden').value = lines(p.forbidden);
  renderFocusRows(config.focus);
  renderAccountRows(config.admiredAccounts);

  const g = config.goals || {};
  $('#goalGain').value = g.followers?.targetGain ?? 0;
  $('#goalDays').value = g.followers?.deadlineDays ?? 30;
  $('#goalStart').value = g.followers?.startCount ?? 0;
  $('#goalPosts').value = g.postsPerDay ?? 1;
  $('#goalInteractions').value = g.interactionsPerDay ?? 0;
  $('#maxPerDay').value = config.publishing?.maxPerDay ?? 3;
  $('#minInterval').value = config.publishing?.minIntervalMinutes ?? 90;
  const quiet = (config.publishing?.quietHours || []).map((r) => `${r.start}-${r.end}`).join(', ');
  $('#quietHours').value = quiet;
  $('#publishTimezone').value = config.publishing?.timezone || 'Asia/Shanghai';
  $$('.platforms input').forEach((box) => { box.checked = (g.platforms || []).includes(box.value); });

  const i = config.interaction || {};
  $('#interactionEnabled').checked = Boolean(i.enabled);
  $('#interactionMode').value = i.mode || 'manual';
  $('#interactionPerDay').value = i.perDay ?? 0;
  $('#allowAutoInteract').checked = Boolean(i.allowAutoInteract);
  $('#sendEnabled').checked = config.publishing?.send !== false;

  state.rawDirty = false;
  $('#rawConfig').value = JSON.stringify(config, null, 2);
  $('#saveHint').textContent = `配置文件：${config._meta?.configPath || '默认'}`;
}

function collectFocus() {
  return $$('#focusRows .row-item').map((row) => ({
    topic: $('.f-topic', row).value.trim(),
    keywords: $('.f-keywords', row).value.split(',').map((v) => v.trim()).filter(Boolean),
    weight: Number($('.f-weight', row).value) || 1,
  })).filter((item) => item.topic);
}

function collectAccounts() {
  return $$('#accountRows .row-item').map((row) => {
    const platform = $('.a-platform', row).value;
    const handle = $('.a-handle', row).value.trim();
    return {
      platform,
      ...(platform === 'x' ? { handle } : { name: handle }),
      topics: $('.a-topics', row).value.split(',').map((v) => v.trim()).filter(Boolean),
    };
  }).filter((item) => item.handle || item.name);
}

function parseQuiet(value) {
  return String(value || '').split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
    const [start, end] = part.split('-').map((v) => v.trim());
    return start && end ? { start, end } : null;
  }).filter(Boolean);
}

function collectPatch() {
  return {
    persona: {
      name: $('#personaName').value.trim() || state.config?.persona?.name || 'RiemannChow',
      voice: $('#personaVoice').value,
      bio: $('#personaBio').value,
      audience: $('#personaAudience').value,
      principles: splitLines($('#personaPrinciples').value),
      forbidden: splitLines($('#personaForbidden').value),
    },
    focus: collectFocus(),
    admiredAccounts: collectAccounts(),
    goals: {
      followers: {
        targetGain: Number($('#goalGain').value) || 0,
        deadlineDays: Number($('#goalDays').value) || 30,
        startCount: Number($('#goalStart').value) || 0,
      },
      postsPerDay: Number($('#goalPosts').value) || 0,
      interactionsPerDay: Number($('#interactionPerDay').value) || 0,
      platforms: $$('.platforms input:checked').map((box) => box.value),
    },
    publishing: {
      maxPerDay: Number($('#maxPerDay').value) || 1,
      minIntervalMinutes: Number($('#minInterval').value) || 1,
      quietHours: parseQuiet($('#quietHours').value),
      timezone: $('#publishTimezone').value.trim() || 'Asia/Shanghai',
      send: $('#sendEnabled').checked,
    },
    interaction: {
      enabled: $('#interactionEnabled').checked,
      mode: $('#interactionMode').value,
      perDay: Number($('#interactionPerDay').value) || 0,
      allowAutoInteract: $('#allowAutoInteract').checked,
    },
  };
}

async function loadConfig() {
  const data = await api('/api/config');
  state.config = data.config;
  $('#personaName').value = data.config.persona?.name || '';
  fillConfig(data.config);
}

async function loadOverview() {
  const data = await api('/api/overview');
  state.overview = data;
  renderOverview(data);
}

async function loadJobs() {
  const data = await api('/api/jobs');
  $('#jobList').innerHTML = data.jobs.length ? data.jobs.map((job) => `
    <div class="job">
      <div>
        <div class="title"><span class="badge ${job.status}">${esc(job.status)}</span>${job.dryRun ? '<span class="badge dry">演练</span>' : ''}${esc(job.label)}</div>
        <div class="meta">${esc(job.description)} · 下次 ${esc(job.nextRun ? new Date(job.nextRun).toLocaleString('zh-CN') : '—')}${job.lastRun ? ` · 上次 ${esc(new Date(job.lastRun).toLocaleString('zh-CN'))}` : ''}</div>
      </div>
      <button class="btn small danger" data-delete-job="${esc(job.id)}">删除</button>
    </div>`).join('') : '<div class="empty">还没有定时任务。添加一个，让它自己跑起来。</div>';
}

async function loadEvents() {
  const stage = $('#logStage').value;
  const data = await api(`/api/events?limit=200${stage ? `&stage=${encodeURIComponent(stage)}` : ''}`);
  $('#eventList').innerHTML = data.events.length ? `
    <table><thead><tr><th>时间</th><th>阶段</th><th>类型</th><th>详情</th></tr></thead><tbody>
    ${data.events.map((event) => `<tr>
      <td>${esc(new Date(event.ts).toLocaleString('zh-CN'))}</td>
      <td><code>${esc(event.stage)}</code></td>
      <td>${esc(event.type)}</td>
      <td>${esc(JSON.stringify(Object.fromEntries(Object.entries(event).filter(([key]) => !['ts', 'stage', 'type', 'runId'].includes(key)))).slice(0, 180))}</td>
    </tr>`).join('')}
    </tbody></table>` : '<div class="empty">暂无日志</div>';
}

async function loadFiles() {
  const [articles, reports] = await Promise.all([api('/api/articles'), api('/api/reports')]);
  $('#articleList').innerHTML = articles.articles.length ? articles.articles.map((file) => `
    <div class="file-row"><div><strong>${esc(file.title)}</strong><div class="muted">${esc(file.name)} · ${esc(new Date(file.updatedAt).toLocaleString('zh-CN'))}</div></div>
    <button data-file="article" data-name="${esc(file.name)}">查看</button></div>`).join('') : '<div class="empty">还没有文章。先演练一次。</div>';
  $('#reportList').innerHTML = reports.reports.length ? reports.reports.map((file) => `
    <div class="file-row"><div><strong>${esc(file.name)}</strong><div class="muted">${esc(new Date(file.updatedAt).toLocaleString('zh-CN'))}</div></div>
    <button data-file="report" data-name="${esc(file.name)}">查看</button></div>`).join('') : '<div class="empty">还没有日报</div>';
}

async function watchRun(id) {
  state.currentRunId = id;
  clearInterval(state.pollTimer);
  const tick = async () => {
    try {
      const run = await api(`/api/run/${id}`);
      $('#runProgress').innerHTML = `<div><strong>${esc(run.id)}</strong> · ${esc(run.status)} · ${esc(run.startedAt.slice(11, 19))}</div>`;
      if (run.status !== 'running') {
        clearInterval(state.pollTimer);
        state.currentRunId = null;
        toast(run.status === 'ok' ? '运行完成' : `运行结束：${run.status}`, run.status === 'ok' ? 'ok' : 'warn');
        await Promise.all([loadOverview(), loadEvents()]);
      }
    } catch (error) {
      clearInterval(state.pollTimer);
      toast(`查询运行状态失败：${error.message}`, 'bad');
    }
  };
  await tick();
  state.pollTimer = setInterval(tick, 2500);
}

async function startRun(dryRun) {
  try {
    const result = await api('/api/run', { method: 'POST', body: { dryRun } });
    toast(`${dryRun ? '演练' : '正式运行'}已提交`);
    await watchRun(result.runId || 'latest');
  } catch (error) {
    toast(error.message, 'bad');
  }
}

function bindEvents() {
  $$('.nav-item').forEach((item) => item.addEventListener('click', () => setView(item.dataset.view)));

  $('#btnDryRun').addEventListener('click', () => startRun(true));
  $('#btnRun').addEventListener('click', () => startRun(false));
  $('#btnDryRun2').addEventListener('click', () => startRun(true));
  $('#btnRun2').addEventListener('click', () => startRun(false));

  $('#chkPause').addEventListener('change', async (event) => {
    try {
      const result = await api('/api/pause', { method: 'POST', body: { paused: event.target.checked } });
      toast(result.paused ? '已暂停' : '已恢复');
      await loadOverview();
    } catch (error) { toast(error.message, 'bad'); }
  });

  $('#metricsForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await api('/api/metrics', {
        method: 'POST',
        body: {
          followers: Number($('#metricFollowers').value),
          likes: Number($('#metricLikes').value) || 0,
          platform: 'x',
        },
      });
      toast('数据已录入，反馈权重已更新');
      await loadOverview();
    } catch (error) { toast(error.message, 'bad'); }
  });

  $('#addFocus').addEventListener('click', () => {
    const rows = $('#focusRows');
    const empty = $('.empty', rows);
    if (empty) empty.remove();
    rows.insertAdjacentHTML('beforeend', `
      <div class="row-item"><label>主题<input class="f-topic" value="新方向"></label>
      <label>关键词（逗号分隔）<input class="f-keywords" value="关键词"></label>
      <label>权重<input class="f-weight" type="number" value="1" step="0.1"></label>
      <button class="btn small danger" type="button" data-remove="focus">删除</button></div>`);
  });

  $('#addAccount').addEventListener('click', () => {
    const rows = $('#accountRows');
    const empty = $('.empty', rows);
    if (empty) empty.remove();
    rows.insertAdjacentHTML('beforeend', `
      <div class="row-item"><label>平台<select class="a-platform"><option value="x">X</option><option value="wechat">公众号</option></select></label>
      <label>账号名 / handle<input class="a-handle" value=""></label>
      <label>关注主题（逗号分隔）<input class="a-topics" value=""></label>
      <button class="btn small danger" type="button" data-remove="account">删除</button></div>`);
  });

  document.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (remove) remove.closest('.row-item').remove();
    const jobDelete = event.target.closest('[data-delete-job]');
    if (jobDelete) {
      api(`/api/jobs/${jobDelete.dataset.deleteJob}`, { method: 'DELETE' })
        .then(() => { toast('任务已删除'); loadJobs(); })
        .catch((error) => toast(error.message, 'bad'));
    }
    const fileButton = event.target.closest('[data-file]');
    if (fileButton) {
      const path = fileButton.dataset.file === 'article' ? '/api/article?name=' : '/api/report?name=';
      api(path + encodeURIComponent(fileButton.dataset.name))
        .then((text) => showModal(fileButton.dataset.name, text))
        .catch((error) => toast(error.message, 'bad'));
    }
    const chip = event.target.closest('[data-cron]');
    if (chip) $('#jobCron').value = chip.dataset.cron;
  });

  $('#rawConfig').addEventListener('input', () => { state.rawDirty = true; });

  $('#btnSaveConfig').addEventListener('click', async () => {
    try {
      const payload = state.rawDirty
        ? { rawConfig: $('#rawConfig').value }
        : { config: collectPatch() };
      const result = await api('/api/config', { method: 'PUT', body: payload });
      state.config = result.config;
      $('#personaName').value = result.config.persona?.name || '';
      fillConfig(result.config);
      toast('配置已保存');
    } catch (error) { toast(error.message, 'bad'); }
  });

  $('#jobType').addEventListener('change', (event) => {
    const once = event.target.value === 'once';
    $('#cronFields').classList.toggle('hidden', once);
    $('#onceFields').classList.toggle('hidden', !once);
  });

  $('#jobForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const type = $('#jobType').value;
    const value = type === 'once' ? $('#jobOnce').value : $('#jobCron').value;
    try {
      await api('/api/jobs', {
        method: 'POST',
        body: { label: $('#jobLabel').value.trim(), type, value, dryRun: $('#jobDryRun').checked },
      });
      toast('定时任务已添加');
      $('#jobLabel').value = '';
      await Promise.all([loadJobs(), loadOverview()]);
    } catch (error) { toast(error.message, 'bad'); }
  });

  $('#btnRefreshJobs').addEventListener('click', () => loadJobs().catch((e) => toast(e.message, 'bad')));
  $('#btnRefreshLogs').addEventListener('click', () => loadEvents().catch((e) => toast(e.message, 'bad')));
  $('#logStage').addEventListener('change', () => loadEvents().catch((e) => toast(e.message, 'bad')));

  $$('.tab').forEach((tab) => tab.addEventListener('click', () => {
    $$('.tab').forEach((item) => item.classList.toggle('active', item === tab));
    const articles = tab.dataset.tab === 'articles';
    $('#articleList').classList.toggle('hidden', !articles);
    $('#reportList').classList.toggle('hidden', articles);
  }));

  $('#modalClose').addEventListener('click', () => $('#modal').classList.add('hidden'));
  $('#modal').addEventListener('click', (event) => {
    if (event.target === $('#modal')) $('#modal').classList.add('hidden');
  });
}

async function init() {
  bindEvents();
  try {
    await Promise.all([loadOverview(), loadConfig()]);
  } catch (error) {
    toast(`加载失败：${error.message}`, 'bad');
  }
}

init();
