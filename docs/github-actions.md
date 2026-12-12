# 在 GitHub Actions 上自动发文

GitHub Pages 只能托管静态页面，不能运行这个 Node 智能体。真正的执行端是 **GitHub Actions**：你在 GitHub 上给任务，Actions 启动一台临时 Linux 机器，跑完整条流水线，并把状态保存回仓库的 `state` 分支。

## 一、先配 Secrets

进入仓库 **Settings → Secrets and variables → Actions → New repository secret**，按你要发的平台添加：

| Secret | 用途 | 必需 |
| --- | --- | --- |
| `WECHAT_APPID` / `WECHAT_APPSECRET` | 微信公众号草稿箱 API | 发公众号时必需 |
| `X_BEARER_TOKEN` | X 发帖（OAuth 2.0 用户令牌，需 `tweet.write` 等 scope） | 发 X 时必需 |
| `X_USERNAME` | 生成 X 帖子链接，可选 | 否 |
| `OPENAI_API_KEY` | 默认聊天模型与封面图像生成的密钥；不填也能跑，但文章是骨架 | 强烈建议 |
| `MODEL_BASE_URL` / `MODEL_NAME` / `MODEL_API_KEY` | 切换聊天模型提供商，例如 DeepSeek（`https://api.deepseek.com/v1` + `deepseek-chat`）或 Kimi；`MODEL_API_KEY` 留空则回退到 `OPENAI_API_KEY` | 否 |
| `COVER_BASE_URL` / `COVER_API_KEY` / `COVER_MODEL` | 封面图像生成的独立端点与密钥；聊天切到无图像 API 的厂商时仍可用 OpenAI 出封面 | 否 |
| `WECHAT_FOLLOW_PNG_BASE64` | 公众号引导图的 base64，必须是正文第一张图 | 发公众号时必需 |
| `COVER_JPG_B64` | 2.35:1 封面图 base64 | 否 |
| `ZHIHU_TOKEN` / `ZHIHU_COOKIES`、`WEIBO_UID` / `WEIBO_COOKIES`、`CSDN_COOKIE`、`YUQUE_TOKEN` | 其他平台凭证 | 按平台添加 |

生成图片 base64（macOS）：

```bash
base64 -i assets/wechat-follow.png | tr -d '\n' | pbcopy
# 粘贴到 WECHAT_FOLLOW_PNG_BASE64
```

Linux：`base64 -w0 assets/wechat-follow.png`。

注意：**公众号 API 有 IP 白名单**。GitHub 托管 runner 的出口 IP 不固定，需要在公众号后台把 Actions 的出口 IP 加进白名单，或改用自托管 runner / 云主机。微信公众号只会进**草稿箱**，群发仍需人工点确认；X 会真实发出。

## 二、三种给任务的方式

### 1. GitHub 网页（最直观）

**Actions → Auto Publish → Run workflow**，填写：

- `brief`：本轮任务，例如「围绕 MCP 安全边界写两条」。它会进入选题和正文开头；
- `posts`：本轮最多发几条；
- `platforms`：`wechat,x` 这类逗号分隔列表；
- `dry_run`：默认勾选 = 只生成文章不发布。确认文章质量后取消勾选再跑一次；
- `target_gain` / `deadline_days` / `interactions`：本轮目标。

### 2. 命令行

```bash
gh workflow run auto-publish.yml \
  -f brief="围绕 Agent 评测方法写一条" \
  -f posts=1 \
  -f platforms=wechat,x \
  -f dry_run=true
```

### 3. API / 你自己的系统调用

```bash
curl -X POST \
  -H "Authorization: Bearer $GH_TOKEN" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/riemann-chow-product/signal-twin/dispatches \
  -d '{"event_type":"signal-twin-task","client_payload":{"brief":"写清楚 MCP 的安全边界","posts":2,"platforms":"wechat,x","dry_run":true}}'
```

这样你可以把「给任务」这一步再接到别的地方（例如表单、聊天机器人、定时任务）。

## 三、定时自动跑

工作流已内置 `schedule`：`0 0 * * *`（UTC），即北京时间每天 08:00。要改时间直接编辑 `.github/workflows/auto-publish.yml` 里的 cron。

定时运行按 `config/example.json` 的默认值走：`posts=1`、`platforms=wechat,x`、`dry_run=false`。如需改默认，改 workflow 的映射步骤。

两个 GitHub 的现实限制：

- 定时任务在高峰期可能延迟几十分钟；
- 仓库连续 60 天无活动，GitHub 会自动禁用定时任务。

## 四、状态在哪里

`data/`（事件日志、文章、日报、目标进度、Web 定时任务）会由 `scripts/state-sync.sh` 同步到仓库的 `state` 分支，每次运行结束自动提交。想清零就删除 `state` 分支。

每次运行还会把 `data/reports`、`data/articles` 和 `data/events.jsonl` 上传为 Actions artifact，方便直接查看和下载。

## 五、切换模型提供商（v0.3.17 起）

切换聊天模型提供商：设置 `MODEL_BASE_URL` / `MODEL_NAME` / `MODEL_API_KEY` 三个 secret 即可，无需改代码；任务页顶部会显示「当前生效模型」（只显示模型名与 baseUrl，不显示密钥），改完 secret 后手动触发一次 `Deploy Task Page` workflow 刷新页面显示。页面「模型」框填写的值优先级高于 `MODEL_NAME`。dry-run 的规划/封面策略不变。

## 六、排错

- 看 Actions 日志里 `Task applied to ...` 那一步，确认 brief、条数、平台、dry-run 是否符合预期；
- 看 **Write run summary** 和 artifact，确认文章是否生成；
- 公众号报 `invalid ip`：说明没配 IP 白名单；
- 文章是骨架/任务直接失败：实时运行已禁止模型降级，说明 `OPENAI_API_KEY` 没配、失效或模型无响应；演练模式仍可预览兜底内容；
- 没有引导图：说明 `WECHAT_FOLLOW_PNG_BASE64` 没配，违反你的发布规范，务必补上。

## 七、任务幂等（v0.3.16 起）

`workflow_dispatch` 新增 `taskId` 输入：留空时 workflow 会按「brief + 条数 + 平台 + dry-run + UTC 日期」生成稳定 ID。同一天用相同参数重复提交，第二次会在研究阶段前直接跳过（事件 `duplicate-skipped`）；第二天同参数算新任务。显式传 `taskId` 可跨天强制去重。

## 八、按文章生成封面（v0.3.15 起）

微信公众号每篇文章发布前会调用图像模型（默认 `gpt-image-1`，可用 Actions secret `COVER_MODEL` 覆盖）按标题生成一张 1536×1024 插画，再用 macOS `sips` 裁成 1200×511（2.35:1）作为 `--cover`；失败时自动退回 `assets/cover.jpg` 或自动生成的占位封面。图像生成按张计费，dry-run 不调用。
