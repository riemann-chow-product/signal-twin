# GitHub Pages 任务页

静态任务页在 `site/`，部署后是纯前端页面，用来提交发文任务。它分两个页面：

- `site/index.html`（提交任务）：两个 tab —— **填参数模式**生成 GitHub Issue，**直接运行**用 PAT 触发 `workflow_dispatch`；
- `site/schedule.html`（定时调度）：独立页面，展示 cron、时区、静默时段和每日上限，并提供手动干预入口。

页面**不保存任何发布凭证**：Issue 模式不需要凭证，直接运行模式的 PAT 只存在访客自己的浏览器里。

## 一、启用 Pages

1. 进入仓库 **Settings → Pages**。
2. Build and deployment 的 Source 选择 **GitHub Actions**。
3. 推送到 `main` 后，`Deploy Task Page` 工作流会自动部署 `site/`。
4. 部署完成后，在 **Settings → Pages** 或部署日志中拿到 Pages 地址。

## 二、配置谁能真正发起任务

静态页不能安全存放发布凭证，所以任务通过 GitHub Issue 提交。工作流只允许指定用户执行：

1. 进入 **Settings → Secrets and variables → Actions**；
2. 新建 secret：`TASK_ALLOWED_USERS`；
3. 值为允许提交任务的 GitHub 用户名，逗号分隔，例如：`riemann-chow,friend-a,friend-b`。

仓库 owner 默认始终允许。未授权用户提交的 Issue 会被自动评论拒绝，不会执行流水线。

## 三、别人怎么用

填参数模式（默认 tab）：

1. 打开 Pages 地址的「提交任务」；
2. 填写任务描述、发文条数、平台、目标和 dry-run；
3. 点击 **在 GitHub 提交任务**；
4. 页面会打开预填好的 GitHub 新建 Issue 页面；
5. 登录 GitHub 并提交 Issue，任务即进入队列。

切到「直接运行」tab 时，参数会跟着一起带过去（两边的表单是同步的），不需要重填。

注意：**不要修改 Issue 标题的 `[signal-twin task]` 前缀**，否则工作流会忽略它。提交后 Actions 会解析 Issue 正文里的 JSON 块。

## 四、dry-run 与安全

- 页面默认勾选 **演练模式**，只生成文章，不调用发布器；
- 只有被授权用户在 JSON 里把 `dry_run` 设为 `false` 才会真实发布；
- 发布凭证、模型 Key、公众号引导图都只存在于 GitHub Secrets，不进入浏览器；
- 公众号 API 的 IP 白名单和「只进草稿箱」限制依然适用。

## 五、和已有触发方式的关系

Pages 任务页只是新增的入口，原有方式全部保留：

- GitHub Actions 页面的 `Run workflow`；
- `gh workflow run auto-publish.yml ...`；
- `repository_dispatch` API；
- 每天北京时间 08:00 的定时任务。

它们最终走同一条流水线、同一份 `state` 分支状态和同一套发布护栏。

## 五之二、直接运行（workflow_dispatch）

任务页的「直接运行」区块可以跳过 Issue，直接把参数发给 `auto-publish.yml`：

1. 生成一个 **fine-grained PAT**，只授权本仓库，权限只勾 `Actions: read and write`（不要用 classic token，它的 `workflow` scope 是全局的）；
2. 填进页面上的 Token 输入框，按需勾选「记住在本机浏览器」（存 `localStorage`，不会上传到任何服务器）；
3. 点「直接运行」→ 页面 `POST /repos/{owner}/{repo}/actions/workflows/auto-publish.yml/dispatches`，body 为 `{ ref: "main", inputs: {...} }`；
4. 接口返回 204 只代表「已排队」，页面会继续轮询 `runs?event=workflow_dispatch` 直到拿到状态，同时给出运行链接。

几个实现细节：

- `workflow_dispatch` 的 inputs 在 API 层**全部是字符串**，布尔值也要传 `"true"` / `"false"`（见 `site/dispatch.js` 的 `toInputs`）；
- 所需权限是 `Actions: write`，比 `repository_dispatch` 需要的 `Contents: write` 窄得多——后者泄露等于整个仓库可写；
- 授权判断现在覆盖了 dispatch：`workflow_dispatch` / `repository_dispatch` 会用 `github.actor` 去比 `TASK_ALLOWED_USERS`，未授权时 job 直接失败（不再静默成功）；定时任务没有人类 actor，保持放行；
- 如果浏览器报跨域错误，说明你的网络环境拦了 GitHub API，改用 Issue 方式提交即可。

## 六、发布监控

根首页 `https://signal-twin.riemann-chow.cn/#pipeline` 是静态发布监控面板。Pages 部署工作流会读取 `state` 分支，生成 `monitor-data.js`（同时保留 `monitor.json` 和 `api/monitor.json`），并把文章与日报复制到 `data/articles/`、`data/reports/`。面板展示：

- 已发布内容、平台、帖子链接和正文预览；
- 发布成功/失败统计与最近事件；
- 目标进度和当天发文/互动数；
- 文章与日报归档入口。

Pages 本身只做只读监控。要提交新任务、暂停或查看详细运行日志，请继续使用任务页、GitHub Actions 或本地控制台。发布工作流每次结束会自动触发一次 Pages 刷新。
