'use strict';

(function () {
  const $ = (id) => document.getElementById(id);

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function safeUrl(value) {
    const text = String(value || '').trim();
    return /^(https?:\/\/|\.\/|\/)/i.test(text) ? text : '';
  }

  function fmt(iso, withTime = true) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso);
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
    }).format(date);
  }

  function setText(id, value) {
    const node = $(id);
    if (node) node.textContent = String(value ?? '');
  }

  function setHtml(id, value) {
    const node = $(id);
    if (node) node.innerHTML = value;
  }

  function renderStats(monitor) {
    const goals = monitor.goals?.followers || {};
    const posts = monitor.goals?.posts || {};
    const interactions = monitor.goals?.interactions || {};
    const gained = Number(goals.gained || 0);
    const target = Number(goals.targetGain || 0);
    const ratio = Math.max(0, Math.min(1, Number(goals.ratio || 0)));

    setHtml('statFollowers', `${escapeHtml(gained)}<small> / ${escapeHtml(target)}</small>`);
    setText('statFollowersSub', `${String(goals.status || 'unknown').toUpperCase()} · 还需 ${Math.max(0, target - gained)}`);
    const bar = $('statFollowersBar');
    if (bar) bar.style.width = `${Math.round(ratio * 100)}%`;
    $('statFollowersCard')?.classList.toggle('bad', goals.status === 'off-track');

    setHtml('statPosts', `${escapeHtml(posts.today || 0)}<small> / ${escapeHtml(posts.goal || 0)}</small>`);
    setText('statPostsSub', `累计发布 ${monitor.totals?.published || 0} 篇`);
    setHtml('statInteractions', `${escapeHtml(interactions.today || 0)}<small> / ${escapeHtml(interactions.goal || 0)}</small>`);
    setText('statInteractionsSub', `最近运行 ${fmt(monitor.lastRun)}`);

    const ok = monitor.latestRun?.ok;
    setText('statAgent', ok === true ? 'HEALTHY' : ok === false ? 'DEGRADED' : 'IDLE');
    setText('statAgentSub', monitor.latestRun?.ts ? `LAST RUN ${fmt(monitor.latestRun.ts)}` : 'NO RUN YET');

    setText('goalStatus', String(goals.status || 'idle').toUpperCase());
    setText('goalTarget', `+${target} / ${goals.deadlineDays || 0}d`);
    setText('goalRequired', goals.requiredPerDay ?? '—');
    setText('goalActual', goals.actualPerDay ?? '—');
    setText('goalProjected', `${goals.projected ?? 0} (${Math.round((goals.ratio || 0) * 100)}%)`);
  }

  function renderLastRun(monitor) {
    setText('lastRunTime', fmt(monitor.lastRun));
    const run = monitor.latestRun;
    if (!run) {
      setHtml('lastRunCard', '<div class="empty">NO RUN RECORDED</div>');
      return;
    }
    const status = run.ok ? 'ok' : 'bad';
    const totals = monitor.totals || {};
    setHtml('lastRunCard', [
      `<div class="monitor-item-head"><span class="monitor-item-title">${escapeHtml(run.runId || 'unknown run')}</span>`,
      `<span class="pill ${status}">${run.ok ? 'SUCCESS' : 'FAILED'}</span></div>`,
      `<div class="monitor-excerpt">发布 ${escapeHtml(run.published ?? 0)} 条 · ${fmt(run.ts)} · dryRun=${run.dryRun ? 'true' : 'false'}</div>`,
      '<div style="margin-top:12px">',
      `<div class="goal-line"><span class="key">TOTAL RUNS</span><span class="val">${escapeHtml(totals.runs ?? 0)}</span></div>`,
      `<div class="goal-line"><span class="key">PUBLISHED</span><span class="val">${escapeHtml(totals.published ?? 0)}</span></div>`,
      `<div class="goal-line"><span class="key">FAILURES</span><span class="val">${escapeHtml(totals.publishFailure ?? 0)}</span></div>`,
      `<div class="goal-line"><span class="key">ARTICLES</span><span class="val">${escapeHtml(totals.articles ?? 0)}</span></div>`,
      '</div>',
    ].join(''));
    const diagnostics = monitor.diagnostics;
    if (!diagnostics || diagnostics.runId !== run.runId) return;
    const parts = [
      ...(diagnostics.errors || []).map((error) => `${error.stage || 'run'}: ${error.message || ''}`),
      ...((diagnostics.stages || []).length
        ? [`阶段耗时 ${diagnostics.stages.map((stage) => `${stage.name} ${stage.ms}ms`).join(' · ')}`]
        : []),
      ...(diagnostics.covers || []).map((cover) => `封面 ${cover.id}: ${cover.cover}`),
    ];
    if (parts.length) {
      setHtml('lastRunCard', $('lastRunCard').innerHTML
        + `<div class="monitor-excerpt" style="margin-top:12px;border-left:3px solid var(--accent);padding-left:10px">${parts.map((part) => escapeHtml(part)).join('<br>')}</div>`);
    }
  }

  function stageState(event) {
    if (!event) return 'idle';
    const type = String(event.type || '').toLowerCase();
    if (event.error || type === 'failure' || type === 'failed' || type === 'error') return 'failed';
    if (type === 'start' || type === 'running' || type === 'begin') return 'active';
    if (type === 'success' || type === 'complete' || type === 'done' || type === 'ok') return 'done';
    return 'idle';
  }

  function renderStages(monitor) {
    const map = { research: 'stageResearch', plan: 'stagePlan', schedule: 'stageSchedule', publish: 'stagePublish', validate: 'stageValidate', feedback: 'stageFeedback' };
    const latestByStage = {};
    for (const event of monitor.events || []) {
      if (event.stage && map[event.stage] && !latestByStage[event.stage]) latestByStage[event.stage] = event;
    }
    for (const [stage, id] of Object.entries(map)) {
      const event = latestByStage[stage];
      let detail = 'IDLE';
      if (event) {
        detail = String(event.type || '').toUpperCase();
        if (event.count !== undefined) detail = `${detail} ${event.count}`;
        if (event.error) detail = 'FAILED';
      }
      const node = $(id);
      setText(id, detail.slice(0, 24));
      const card = node?.closest('.signal-node');
      if (card) {
        card.classList.remove('done', 'active', 'failed');
        const state = stageState(event);
        if (state !== 'idle') card.classList.add(state);
      }
    }
    setText('monitorMeta', `SNAPSHOT ${fmt(monitor.generatedAt)} · ${monitor.totals?.runs || 0} RUNS`);
  }

  function renderSummary(monitor) {
    const totals = monitor.totals || {};
    const tiles = [
      ['TOTAL RUNS', totals.runs ?? 0],
      ['PUBLISHED', totals.published ?? 0],
      ['FAILURES', totals.publishFailure ?? 0],
      ['ARTICLES', totals.articles ?? 0],
    ];
    setHtml('monitorSummary', tiles.map(([label, value]) => (
      `<div class="monitor-tile"><div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(value)}</div></div>`
    )).join(''));
    setText('publishedCount', `${totals.published || 0} ITEMS`);
  }

  function renderPublications(monitor) {
    const items = monitor.publications || [];
    if (!items.length) {
      setHtml('publicationList', '<div class="empty">NO PUBLICATION RECORDED</div>');
      return;
    }
    setHtml('publicationList', items.slice(0, 12).map((item) => {
      const status = item.ok ? 'ok' : 'bad';
      const url = safeUrl(item.url);
      const articleUrl = safeUrl(item.articleUrl);
      const title = url
        ? `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(item.title)}</a>`
        : escapeHtml(item.title);
      const article = articleUrl
        ? `<a class="footer-link" href="${escapeHtml(articleUrl)}">查看原文</a>`
        : '';
      return [
        '<div class="monitor-item">',
        '<div class="monitor-item-head">',
        `<span class="monitor-item-title">${title}</span>`,
        `<span class="pill ${status}">${escapeHtml((item.platform || 'unknown').toUpperCase())} · ${item.ok ? 'PUBLISHED' : 'FAILED'}</span>`,
        '</div>',
        `<div class="monitor-meta"><span>${fmt(item.ts)}</span><span>SCORE ${item.twinScore ?? '—'}</span><span>${escapeHtml(item.topic || '—')}</span>${article}</div>`,
        `<div class="monitor-excerpt">${escapeHtml(item.excerpt || '暂无正文预览')}</div>`,
        '</div>',
      ].join('');
    }).join(''));
  }

  function renderEvents(monitor) {
    const events = (monitor.events || []).slice(0, 12);
    if (!events.length) {
      setHtml('eventList', '<div class="empty">NO EVENTS</div>');
      return;
    }
    setHtml('eventList', events.map((event) => {
      const cls = event.type === 'failure' ? 'error' : event.type === 'success' ? 'success' : '';
      return [
        `<div class="event-row ${cls}">`,
        `<span>${fmt(event.ts)}</span>`,
        `<span class="stage">${escapeHtml(String(event.stage || '').toUpperCase())}</span>`,
        `<span>${escapeHtml(String(event.type || '').toUpperCase())}</span>`,
        `<span>${escapeHtml(event.error || event.url || event.id || '')}</span>`,
        '</div>',
      ].join('');
    }).join(''));
  }

  function render(monitor) {
    renderStats(monitor);
    renderLastRun(monitor);
    renderStages(monitor);
    renderSummary(monitor);
    renderPublications(monitor);
    renderEvents(monitor);
  }

  async function loadMonitor() {
    if (window.__SIGNAL_TWIN_MONITOR__) return window.__SIGNAL_TWIN_MONITOR__;
    for (const path of ['./monitor.json', './api/monitor.json']) {
      const response = await fetch(path, { cache: 'no-store' });
      if (response.ok) return response.json();
    }
    throw new Error('monitor data not found');
  }

  async function init() {
    try {
      render(await loadMonitor());
    } catch (error) {
      setText('statAgent', 'STATIC');
      setText('statAgentSub', 'MONITOR SNAPSHOT UNAVAILABLE');
      setHtml('publicationList', `<div class="empty">无法读取监控数据：${escapeHtml(error.message)}</div>`);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
