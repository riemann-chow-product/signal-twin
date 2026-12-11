# SignalTwin

[English](./README.md) | [简体中文](./README.zh-CN.md)

> 一个以「你」为中心的平台智能体：按人设、关注方向和欣赏的账号，自动完成 研究 → 规划 → 调度 → 发布 → 验证 → 反馈 闭环。

它本身不重复造发布轮子：成稿交给 [`content-publisher`](https://github.com/riemann-chow-product/content-publisher) 发布到微信公众号、X、知乎等平台。

## 它能做什么

- **数字孪生选题脑子**：把人设、关注方向、欣赏账号、历史互动反馈合成一份「品味画像」，对每条信号打分，而不是简单地追热点。
- **目标驱动的排期**：把「30 天涨粉 500」「每天 2 条」「每天和 5 个大 V 互动」拆成日配额，并根据实际速度自动加压或降速。
- **全自动管道**：一条命令跑完整链路；`serve` 模式常驻后按时间槽自动发布。
- **可验证**：每篇文章在交给发布器前做规范检查（公众号引导图必须是第一张图、正文不要 H1、不要来源清单、封面不重复）；发布后记录 URL、结果与目标进度。
- **反馈闭环**：录入粉丝数/互动数据后，主题、角度、体裁权重会被更新，下一次规划自动偏向被验证有效的内容。
- **安全护栏**：默认 dry-run 可用、停止开关、日行动上限、静默时段、互动白名单、自动互动需要双重确认。

## 架构

```
   RSS / HN / GitHub / X  ──► 研究（去重、时效过滤）
                                   │
   人设 + 关注方向 + 欣赏账号 ──► 品味打分（SignalTwin）
                                   │
   目标 + 历史表现 ──────────► 规划（LLM + 确定性兜底）
                                   │
   日配额 + 静默时段 + 间隔 ──► 调度（时间槽）
                                   │
   Markdown 成稿 ────────────► content-publisher publish --send
                                   │
   URL / 文章规范 / 粉丝数 ────► 验证 + 反馈权重
```

## 快速开始

```bash
git clone https://github.com/riemann-chow-product/signal-twin.git
cd signal-twin
node bin/signal-twin.js init          # 生成 config/user.json
mkdir -p assets
# 把你的公众号引导图（深蓝底 + 二维码）放到 assets/wechat-follow.png
node bin/signal-twin.js doctor        # 检查环境与凭证

# 先演练：只生成文章，不调用发布器
node bin/signal-twin.js run --once --dry-run

# 确认无误后实发
node bin/signal-twin.js run --once
```

`content-publisher` 需要另行安装并配置好平台凭证（见其 README）。`doctor` 会检查 CLI 是否可用。若没有配置模型 API Key，规划阶段会使用确定性兜底策略，管道依然可运行。

## Web 控制台

不用记命令，在浏览器里管理全部流程：

```bash
node bin/signal-twin.js web --port 3000
# 打开 http://127.0.0.1:3000
```

控制台包含：

- **总览**：粉丝/发文/互动进度、最近一次运行、暂停开关、数据回填；
- **人设与目标**：表单编辑人设、关注方向、欣赏账号、涨粉目标、平台、静默时段；
- **编排流水线**：研究 → 规划 → 调度 → 发布 → 验证 → 互动的可视化状态，手动触发演练/正式运行；
- **定时调度**：添加 cron 或一次性任务（例如 `0 8 * * *` 每天 08:00），任务持久化在 `data/web/jobs.json`；
- **内容与日报**：浏览生成的文章和每日 Markdown 报告；
- **运行日志**：按阶段过滤 JSONL 事件。

服务默认只监听 `127.0.0.1`，不暴露到公网；暂停时新建 `data/STOP`，控制台里也能一键切换。

## 在 GitHub 上给任务并自动发文

不需要自己的电脑开机：GitHub Actions 负责执行整条流水线，你把任务、条数、平台、涨粉目标填进 Actions 表单即可；状态自动保存在仓库的 `state` 分支。

```bash
# 给一条任务（dry_run=true 先演练）
gh workflow run auto-publish.yml \
  -f brief="围绕 MCP 安全边界写一条" \
  -f posts=1 -f platforms=wechat,x -f dry_run=true
```

内置定时为北京时间每天 08:00。首次使用需配置平台凭证等 Secrets，并注意公众号 API 的 IP 白名单与「只进草稿箱」限制。完整步骤见 [`docs/github-actions.md`](./docs/github-actions.md)。

> GitHub Pages 不能运行这个 Node 应用；Pages 只适合托管静态页面，执行必须放在 Actions（或自托管 runner / 云主机）。

## Pages 首页与任务页

仓库根目录的 [`index.html`](./index.html) 是 `https://signal-twin.riemann-chow.cn/` 的静态控制台风格首页；[`site/`](./site/index.html) 里是静态任务页，提供两种提交方式：默认生成预填好的 GitHub Issue（不需要任何凭证）；可选的「直接运行」区块则用 fine-grained PAT 直接调 `workflow_dispatch`，token 只需要本仓库的 `Actions: read and write`。PAT 只存在访客自己的浏览器（`localStorage`）里，不会上传到任何服务器。配置 `TASK_ALLOWED_USERS` secret 即可控制谁能真正发起任务；Issue 方式下未授权用户会自动收到忽略评论，dispatch 方式下未授权的运行会直接失败。

首页的 `#pipeline` 区域现在会展示静态发布监控：它读取由 `deploy-pages.yml` 从 `state` 分支生成的 `monitor-data.js`，展示已发布内容、失败记录、目标进度、事件历史以及文章/日报归档。`monitor.json` 仍会生成，供 API 方式读取。发布工作流会在每次运行后通过 `signal-twin-pages` repository dispatch 自动刷新 Pages。Pages 上只能查看，不能执行管理动作；提交或管理运行请走任务页、GitHub Actions 或本地控制台。

在仓库设置里把 Pages 的 Source 选为 **GitHub Actions** 即可部署。任务页用两个 tab 区分「填参数模式」和「直接运行」，定时调度则是独立页面 `site/schedule.html`。完整步骤见 [`docs/task-page.md`](./docs/task-page.md)。原有的手动、命令行、API 和定时触发方式保持不变。

## 配置

完整示例在 [`config/example.json`](./config/example.json)。最关键的三块：

```json
{
  "persona": { "name": "RiemannChow", "voice": "…", "principles": ["…"], "forbidden": ["标题党"] },
  "focus": [{ "topic": "Agentic AI", "keywords": ["agent", "MCP"], "weight": 1.4 }],
  "admiredAccounts": [{ "platform": "x", "handle": "your-favorite-account", "topics": ["架构"] }],
  "goals": {
    "followers": { "targetGain": 500, "deadlineDays": 30, "startCount": 0 },
    "postsPerDay": 2,
    "interactionsPerDay": 5,
    "platforms": ["wechat", "x", "zhihu"]
  }
}
```

- **涨粉目标**：`targetGain` 是净增，`deadlineDays` 是期限。运行后会自动记录起始时间，用 `metrics import` 更新当前粉丝数即可看到「需要速度 / 实际速度 / 预计达成」。
- **发文量**：`postsPerDay` 与 `publishing.maxPerDay` 取较小值，避免突发刷屏；`minIntervalMinutes` 和 `quietHours` 控制节奏。`publishing.timezone`（默认 `Asia/Shanghai`）决定静默时段按哪个时区解释，因此 UTC 的托管 runner 与你本机的行为一致。
- **大 V 互动**：默认 `interaction.enabled=false`，且 `mode=manual` 只生成 Markdown 清单；要真调 X 写接口必须同时设置 `enabled=true`、`mode=auto`、`allowAutoInteract=true`，并只允许白名单账号，且不会发私信。

## 命令

| 命令 | 作用 |
| --- | --- |
| `init` | 从示例配置生成 `config/user.json` |
| `doctor` | 检查配置、发布器、模型、素材与安全开关 |
| `run --once [--dry-run] [--json]` | 跑一次完整管道 |
| `run --serve --interval 60` | 常驻运行，每 60 分钟检查一次 |
| `research / plan / schedule [--json]` | 只跑前半段，便于调试 |
| `interact [--dry-run] [--json]` | 只跑互动阶段 |
| `validate [--days 7]` | 检查近期文章规范与目标进度 |
| `metrics import --followers 1200 --platform x --likes 30` | 录入数据，驱动反馈闭环 |
| `report / status [--json]` | 查看日报或机器可读状态 |

## 自动化部署

- **常驻**：`node bin/signal-twin.js run --serve --interval 60`，用 pm2 / systemd / launchd 托管。
- **cron**：`*/30 * * * * cd /path/signal-twin && node bin/signal-twin.js run --once >> data/cron.log 2>&1`
- 需要暂停时，新建 `data/STOP` 文件即可；删除后恢复。

## 文章规范（内置校验）

`src/lib/validator.js` 会在发布前检查：

1. 公众号引导图必须是正文第一张图（素材路径 `publishing.wechatFollowImage`）；
2. 正文不出现 `# 一级标题`（标题只通过 `--title` 传给平台）；
3. 不出现「本文数据与事实来源 / 引用 / 参考资料」等来源清单段落；
4. 封面图不在正文重复出现；
5. 来源只在必要处写进正文句子里，不单独成节。

## 我加的一些「私心」设计

- **桥接型选题**：优先把两条看似无关的信号拼成一个判断，这是最容易被转发的内容形态。
- **体裁轮转**：最近写得多的体裁会被降权，避免账号变成单一模板机。
- **目标压力系数**：涨粉落后时提高高价值选题权重，但不突破日上限和静默时段。
- **确定性兜底**：模型不可用时仍能用关键词、主题权重和模板生成可发布内容，不会让管道停摆。
- **事件日志**：`data/events.jsonl` 记录每阶段每个动作，可审计、可复盘。

## 开发

```bash
npm test
node bin/signal-twin.js help
```

MIT © 2026 riemann-chow-product
