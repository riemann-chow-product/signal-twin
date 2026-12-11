# 本地跑微信公众号发布

微信公众号 API 有 **IP 白名单**限制，GitHub Actions 的 runner IP 每次都变，永远过不了白名单（报 `invalid ip ... not in whitelist`）。所以本仓库的分工是：

- **X**：GitHub Actions（定时 / 页面直接运行），无 IP 限制
- **微信公众号**：本地执行（家庭/办公网络 IP 固定，白名单加一次即可）

## 一、一次性配置

1. **本地凭证**（已配置过可跳过）：

   ```bash
   content-publisher config set wechat.appid <你的AppID>
   content-publisher config set wechat.appsecret <你的AppSecret>
   ```

   凭证存在 `~/.content-publisher/config.json`，不出本机。

2. **查本机出口 IP 并加入白名单**：

   ```bash
   curl --noproxy '*' -4 -s ifconfig.me   # IPv4
   curl --noproxy '*' -6 -s ifconfig.me   # IPv6（如果本机走 IPv6）
   ```

   公众号后台 → 设置与开发 → 基本配置 → **IP白名单**，把两个 IP 都加上。
   注意：家庭宽带 IP 重启光猫/路由器后可能变化，变了要回这里重新加。

3. **确认本地配置**：`config/user.json`（不入库）里 `goals.platforms` 为 `["wechat"]`，
   `runtime.maxPosts` 为 `1`，这样本地每轮只产出 1 篇公众号草稿。

## 二、手动跑一次

```bash
cd <signal-twin 仓库目录>
scripts/run-local.sh              # 真实发布到草稿箱
scripts/run-local.sh --dry-run    # 只生成文章，不调用发布器
```

跑完看输出最后一行 `Published: 1/1` 即成功；文章在公众号后台「草稿箱」里。

## 三、每天自动跑（launchd）

`~/Library/LaunchAgents/com.riemannchow.signal-twin-wechat.plist` 已提供，
每天 **08:05**（本地时间）执行一次 `scripts/run-local.sh`。启用：

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.riemannchow.signal-twin-wechat.plist
# 旧系统或 bootstrap 报错时用：
launchctl load ~/Library/LaunchAgents/com.riemannchow.signal-twin-wechat.plist
```

验证：`launchctl list | grep signal-twin`。

日志写入 `data/launchd.log` 与 `data/launchd.err.log`。停用：

```bash
launchctl bootout gui/$(id -u)/com.riemannchow.signal-twin-wechat
# 或 launchctl unload ~/Library/LaunchAgents/com.riemannchow.signal-twin-wechat.plist
```

## 四、与 Actions 的边界

- Actions 的 `auto-publish.yml` 默认平台已改为 `x`：runner IP 进不了微信白名单，
  让定时任务在微信上白白失败没有意义。页面「直接运行」里手动勾选 wechat 也一样会被
  白名单拦下，属预期行为。
- 如果以后换了固定出口 IP 的执行环境（自托管 runner、VPS），再把 wechat 加回
  任务参数即可，代码无需改动。
- 本地与 Actions 各自维护一份 `data/` 状态（本地的不推 `state` 分支），互不干扰；
  Pages 监控读取的是 Actions 侧的 `state` 分支，因此公众号草稿暂不会出现在监控里。
