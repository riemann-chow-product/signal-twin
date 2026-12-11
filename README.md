# SignalTwin

[English](./README.md) | [简体中文](./README.zh-CN.md)

> A persona-driven platform agent that runs the full loop — research → planning → scheduling → publishing → validation → feedback — around who you are, what you follow, and whose work you admire.

It does not reinvent publishing: finished articles are handed to [`content-publisher`](https://github.com/riemann-chow-product/content-publisher) for WeChat Official Accounts, X, Zhihu, and other platforms.

## What it does

- **A digital twin for topic selection.** It combines your persona, focus areas, admired accounts, and past engagement into a "taste profile", then scores every signal against it instead of blindly chasing trends.
- **Goal-driven scheduling.** Targets such as "gain 500 followers in 30 days", "2 posts per day", or "interact with 5 big accounts daily" become daily quotas, with automatic pressure adjustment based on actual pace.
- **A fully automated pipeline.** One command runs the whole chain; `serve` mode keeps it running and publishes on time slots.
- **Built-in validation.** Before publishing, each article is checked against your rules (the WeChat follow image must be first, no H1 in the body, no source list, no repeated cover). URLs, results, and goal progress are recorded afterwards.
- **A feedback loop.** Import follower and engagement data and topic / angle / format weights are updated so the next plan favours what is actually working.
- **Safety rails.** Dry-run by default, a kill switch, daily action limits, quiet hours, interaction whitelists, and double confirmation for auto interaction.

## Architecture

```
   RSS / HN / GitHub / X  ──► Research (dedupe, freshness filter)
                                   │
   Persona + focus + admired accounts ──► Taste scoring (SignalTwin)
                                   │
   Goals + past performance ──────► Planning (LLM + deterministic fallback)
                                   │
   Daily quota + quiet hours ─────► Scheduling (time slots)
                                   │
   Markdown article ──────────────► content-publisher publish --send
                                   │
   URL / article QA / followers ──► Validation + feedback weights
```

## Quick start

```bash
git clone https://github.com/riemann-chow-product/signal-twin.git
cd signal-twin
node bin/signal-twin.js init          # write config/user.json
mkdir -p assets
# put your WeChat follow image (dark blue + QR code) at assets/wechat-follow.png
node bin/signal-twin.js doctor        # check environment and credentials

# dry-run first: generate articles without calling the publisher
node bin/signal-twin.js run --once --dry-run

# publish for real once everything looks right
node bin/signal-twin.js run --once
```

`content-publisher` must be installed separately with platform credentials configured (see its README). `doctor` checks whether the CLI is available. Without a model API key, planning falls back to a deterministic strategy and the pipeline still runs.

## Web console

Manage the whole flow in a browser instead of memorising commands:

```bash
node bin/signal-twin.js web --port 3000
# open http://127.0.0.1:3000
```

The console includes:

- **Overview**: follower / post / interaction progress, last run, pause switch, and data import;
- **Identity & Goals**: forms for persona, focus areas, admired accounts, follower goal, platforms, and quiet hours;
- **Pipeline**: visual status for research → planning → scheduling → publishing → validation → interaction, with manual dry-run / live run controls;
- **Scheduler**: cron or one-off jobs (for example `0 8 * * *` for 08:00 daily), persisted in `data/web/jobs.json`;
- **Content & Reports**: generated articles and daily Markdown reports;
- **Event Log**: JSONL events filtered by stage.

The server binds to `127.0.0.1` only and is not exposed publicly. Create `data/STOP` to pause everything, or toggle it in the console.

## Give it tasks on GitHub and publish automatically

Your computer does not need to stay on. GitHub Actions runs the pipeline; you submit a task, post count, platforms, and follower goal through the Actions form. State is saved to the repository's `state` branch.

```bash
# submit a task (dry_run=true generates articles without publishing)
gh workflow run auto-publish.yml \
  -f brief="Write one post about MCP security boundaries" \
  -f posts=1 -f platforms=wechat,x -f dry_run=true
```

The built-in schedule runs daily at 08:00 Beijing time. First-time setup requires platform credentials as Secrets. Note the WeChat API IP allowlist and its draft-only behaviour. Full setup is in [`docs/github-actions.md`](./docs/github-actions.md) (Chinese).

> GitHub Pages cannot run this Node application. Pages can only host static files; execution must happen in Actions, a self-hosted runner, or a cloud host.

## GitHub Pages homepage and task page

The repository root [`index.html`](./index.html) is the static dashboard-style homepage for `https://signal-twin.riemann-chow.cn/`. The static task page lives in [`site/`](./site/index.html) and offers two submission paths: the default one creates a prefilled GitHub Issue (no credentials needed), and the optional "直接运行" panel calls `workflow_dispatch` directly with a fine-grained PAT that only needs `Actions: read and write` on this repository. The PAT stays in the visitor's browser (`localStorage`) and is never uploaded. Set the `TASK_ALLOWED_USERS` secret to control who can actually submit tasks; unauthorized users get an automatic "ignored" comment on issues, and dispatched runs fail fast.

The homepage also renders a static publish monitor at `#pipeline`: it reads `monitor-data.js`, generated by `deploy-pages.yml` from the persisted `state` branch, and shows published posts, failures, goals, event history and article/report archives. `monitor.json` is still emitted for API-style consumers. The publish workflow refreshes Pages after each run via a `signal-twin-pages` repository dispatch. Monitoring is read-only on Pages; create or manage runs through the task page, GitHub Actions, or the local console.

Enable Pages with source **GitHub Actions** to deploy it. The task page has two tabs (Issue or `workflow_dispatch`), and scheduling lives on its own page at `site/schedule.html`. Full setup is in [`docs/task-page.md`](./docs/task-page.md) (Chinese). Existing manual, CLI, API, and scheduled triggers still work unchanged.

## Configuration

The full example is [`config/example.json`](./config/example.json). The three most important parts:

```json
{
  "persona": { "name": "RiemannChow", "voice": "…", "principles": ["…"], "forbidden": ["clickbait"] },
  "focus": [{ "topic": "Agentic AI", "keywords": ["agent", "MCP"], "weight": 1.4 }],
  "admiredAccounts": [{ "platform": "x", "handle": "your-favorite-account", "topics": ["architecture"] }],
  "goals": {
    "followers": { "targetGain": 500, "deadlineDays": 30, "startCount": 0 },
    "postsPerDay": 2,
    "interactionsPerDay": 5,
    "platforms": ["wechat", "x", "zhihu"]
  }
}
```

- **Follower goal**: `targetGain` is net growth and `deadlineDays` is the deadline. The start time is recorded automatically; use `metrics import` to update the current count and see required pace, actual pace, and projection.
- **Post volume**: the effective limit is the smaller of `postsPerDay` and `publishing.maxPerDay`. `minIntervalMinutes` and `quietHours` control the rhythm; `publishing.timezone` (default `Asia/Shanghai`) decides how the quiet-hour clock is interpreted, so hosted runners in UTC behave the same as your local machine.
- **Interactions**: `interaction.enabled=false` by default, and `mode=manual` only produces a Markdown checklist. Real X write actions require `enabled=true`, `mode=auto`, and `allowAutoInteract=true`, allow whitelisted accounts only, and never send DMs.

## Commands

| Command | Purpose |
| --- | --- |
| `init` | Generate `config/user.json` from the example |
| `doctor` | Check config, publisher, model, assets, and safety switches |
| `run --once [--dry-run] [--json]` | Run the full pipeline once |
| `run --serve --interval 60` | Run continuously, checking every 60 minutes |
| `research / plan / schedule [--json]` | Run only the first half of the pipeline for debugging |
| `interact [--dry-run] [--json]` | Run only the interaction stage |
| `validate [--days 7]` | Check recent article rules and goal progress |
| `metrics import --followers 1200 --platform x --likes 30` | Import data to drive the feedback loop |
| `report / status [--json]` | Show the daily report or machine-readable status |

## Deployment

- **Always on**: `node bin/signal-twin.js run --serve --interval 60`, managed by pm2 / systemd / launchd.
- **cron**: `*/30 * * * * cd /path/signal-twin && node bin/signal-twin.js run --once >> data/cron.log 2>&1`
- To pause, create a `data/STOP` file; delete it to resume.

## Article rules (validated before publish)

`src/lib/validator.js` checks that:

1. The WeChat follow image is the first image in the body (`publishing.wechatFollowImage`);
2. There is no `# H1` in the body (the title is passed only through `--title`);
3. There is no "sources / references / data sources" section at the end;
4. The cover image is not repeated in the body;
5. Sources are written into relevant sentences when needed, never as a standalone list.

## A few opinionated choices

- **Bridge topics**: two seemingly unrelated signals are combined into one judgement — the most shareable format.
- **Format rotation**: overused formats are down-weighted so the account does not become a template machine.
- **Goal pressure**: when follower growth lags, high-value topics get more weight, without breaking daily limits or quiet hours.
- **Deterministic fallback**: when the model is unavailable, keywords, topic weights, and templates still produce publishable content.
- **Event log**: `data/events.jsonl` records every action at every stage for audit and review.

## Development

```bash
npm test
node bin/signal-twin.js help
```

MIT © 2026 riemann-chow-product
