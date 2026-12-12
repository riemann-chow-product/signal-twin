# Changelog

## 0.3.17

- Chat model is now configurable through repository secrets: `MODEL_BASE_URL`, `MODEL_NAME` and `MODEL_API_KEY` are mapped into the run config (task-page `TASK_MODEL` still takes precedence), so DeepSeek/Kimi can be used without code changes.
- Cover generation keeps a separate endpoint/credentials (`COVER_BASE_URL`, `COVER_API_KEY`, `COVER_MODEL`), so providers without an images API still get per-article covers from OpenAI; diagnostics now show the effective chat base URL.
- The task console displays the effective model name and base URL via a public, credential-free `effective-model.js` generated during Pages deploy; secrets are never exposed to the browser.

## 0.3.16

- Run diagnostics are now persisted in `state.lastDiagnostics` (model state, stage timings, cover paths and errors), printed into the Actions step summary via `scripts/print-run-summary.js` and shown on the Pages monitor's last-run card.
- Self-hosted hardening: the workflow verifies Node >= 18, reuses `~/.local/bin/content-publisher` on macOS instead of cloning/npm-installing over slow networks, and ships `scripts/check-self-hosted.sh` for a one-shot local preflight.
- Added idempotency: `workflow_dispatch` accepts a `taskId` (auto-derived from parameters + UTC day when blank), completed ids are stored in state, and a repeated task is skipped before research with a `duplicate-skipped` event.

## 0.3.15

- Live runs now refuse to publish heuristic fallback plans: when the model is unavailable or fails to return a usable plan, the pipeline fails fast with a `degraded-blocked` event, an explanatory Actions summary note and a task-page warning. Dry-run still previews deterministic content.
- WeChat posts get a title-specific cover: `CoverGenerator` calls the images API (`gpt-image-1` by default, `COVER_MODEL` secret to override), crops to 2.35:1 with `sips` on the self-hosted Mac and passes it as `--cover`; failures fall back to the static placeholder. Cover paths are recorded in publish results.
- Added title/signal quality controls: `cleanTitle` repairs split words ("Ag entic" -> "Agentic"), normalizes whitespace and truncates on word boundaries; `filterSignals` drops junk, short, low-score and duplicate signals using `research.minSignalScore` and `research.titleDenylist`.

## 0.3.14

- Skipped `actions/setup-node` on self-hosted macOS runners: the step hung 26+ minutes downloading Node from nodejs.org (China network) and the 30-min job timeout cancelled run #48784599988. Self-hosted macOS now uses the system Node (>= 18, resolved via the Extend PATH step); hosted Linux runners still pin Node 22.
- WeChat drafts no longer fail on a missing cover (`必须提供封面图 thumb_media_id`): `apply-action-task.js` now resolves the first existing cover among the configured path, `assets/cover.jpg` and `assets/cover.png`, and generates a dependency-free placeholder (`scripts/generate-fallback-cover.js`, 1200x511 = WeChat's 2.35:1 ratio) when none exists. A real cover can still be provided via the `COVER_JPG_B64` secret or a local `assets/cover.jpg`.

## 0.3.13

- `auto-publish.yml` now accepts a `runner` workflow_dispatch input (default `ubuntu-latest`) and computes `runs-on` from it (`inputs.runner || client_payload.runner || 'ubuntu-latest'`), so dispatched tasks can land on the local self-hosted runner whose IP is in WeChat's whitelist.
- The task console auto-routes any task with WeChat checked to the `self-hosted` runner via `site/dispatch.js` (`pickRunner`); X-only tasks stay on the cloud runner. Empty platforms now default to `x` instead of `wechat,x` to avoid dispatching WeChat onto a cloud runner by accident.
- macOS self-hosted compatibility: a PATH step registers `/usr/local/bin`, `/opt/homebrew/bin`, `/opt/anaconda3/bin`, `~/.local/bin`; the payload mapper and base64 asset decoding now use `node` instead of `jq` / `base64 -d` (BSD-hostile).
- Added `setup-runner.command`: a double-click installer that downloads the latest runner, registers it with labels `self-hosted,wechat` and installs it as a launchd service.

## 0.3.12

- Split publishing by platform: GitHub Actions keeps publishing X only (its default task platform is now `x`, since hosted runner IPs can never pass WeChat's IP whitelist), while WeChat drafts are produced by a local run with a fixed home IP.
- Added `scripts/run-local.sh` plus a `com.riemannchow.signal-twin-wechat` launchd template (daily 08:05) and documented the full local setup in `docs/local-wechat.md`.

## 0.3.11

- Fixed dispatched tasks publishing nothing: "发文条数" was mapped onto the daily posting budget (`goals.postsPerDay` / `publishing.maxPerDay`), so any post made earlier the same day consumed the quota and the scheduler returned zero tasks. It is now a per-run limit (`runtime.maxPosts`) and overrides the daily budget in `selectTasks`.
- The task form label now reads 发文条数（本轮最多发几条）to match the semantics.

## 0.3.10

- Split the task console into two tabs: `填参数模式` (GitHub Issue) and `直接运行` (workflow_dispatch). The two forms stay in sync, so switching tabs never loses what you typed.
- Moved scheduling onto its own page at `site/schedule.html` with its own sidebar entry, instead of a section inside the task page.
- The schedule page shows cron, timezone, quiet hours, daily caps and the manual-intervention paths.
- Legacy `#schedule` links redirect to the new page.
- Added a `mode-tabs` component to the shared stylesheet.

## 0.3.9

- Added a "直接运行" panel to the static task console that triggers `auto-publish.yml` through `workflow_dispatch`, so tasks no longer have to go through a GitHub Issue.
- Added `site/dispatch.js` with the shared dispatch helpers: stringified inputs, endpoint builders, error messages and run matching.
- The console stores the fine-grained PAT in `localStorage` only, offers a clear button and warns against saving it on shared machines.
- The console polls `runs?event=workflow_dispatch` after dispatching, because a 204 response only means the run was queued.
- Authorization now also covers dispatched runs: `workflow_dispatch` and `repository_dispatch` are checked against `TASK_ALLOWED_USERS` using `github.actor`, and unauthorized runs fail fast instead of silently succeeding.
- Documented the PAT scope (`Actions: read and write`), the string-typed inputs and the CORS fallback in `docs/task-page.md`.

## 0.3.8

- Rebuilt the console theme: layered indigo-navy surfaces instead of near-black panels, brighter borders, cyan/violet accent glow and larger type throughout.
- Refined the sidebar with grouped navigation, icon tiles, a gradient active state and a gradient top edge.
- Turned the pipeline stages into highlighted cards and wired `done` / `active` / `failed` states from monitor events so each stage is visually distinct.
- Moved the static task console onto the shared shell so the full sidebar stays visible when switching between task submission and scheduling.
- Shortened publication excerpts and clamped them to three lines.
- Fixed the brand subtitle wrapping and made anchor navigation scroll smoothly.

## 0.3.7

- Added a static publish monitor to the GitHub Pages homepage at `#pipeline`, showing publications, failures, goal progress, event history and article/report archives.
- Generated `monitor-data.js` (plus `monitor.json` and `api/monitor.json`) during Pages deployment from the persisted `state` branch, with copied article and report archives.
- Refreshed Pages automatically after each publish run via `signal-twin-pages` repository dispatch.
- Documented the Pages monitor in both READMEs.

## 0.3.6

- Generated a dependency-free fallback follow image in hosted runs when `WECHAT_FOLLOW_PNG_BASE64` is missing.
- Fixed X publishing failures caused by the required follow image pointing to a missing local file.
- Added tests for the fallback PNG generator.

## 0.3.5

- Fixed quiet-hour scheduling on UTC hosted runners by interpreting `publishing.quietHours` in the configured `publishing.timezone` (default `Asia/Shanghai`).
- Added a timezone field to the web console settings.
- Updated bilingual READMEs to document timezone-aware quiet hours.

## 0.3.4

- Added a root `index.html` so the custom domain shows a SignalTwin dashboard-style homepage instead of the rendered README.
- Kept the static task console available at `/site/` and linked it from the homepage.
- Updated the Pages deploy workflow to package the homepage, task console, docs and stylesheet together.

## 0.3.3

- Added a static GitHub Pages task console that submits tasks through prefilled GitHub Issues.
- Extended the publish workflow to accept issue tasks with a fenced JSON payload.
- Added `TASK_ALLOWED_USERS` authorization and automatic rejection comments for unauthorized users.
- Added an official Pages deployment workflow and setup documentation.

## 0.3.2

- Improved dashboard text contrast by brightening secondary and tertiary colors.
- Increased font sizes across navigation, labels, metrics, tables, forms and logs.
- Styled placeholders and select options for readability in the dark theme.

## 0.3.1

- Fixed dashboard navigation so each sidebar item shows only its own view.
- Reworked the overview into an abstract telemetry view with a signal-flow visualization.
- Restyled the console as a dark terminal-inspired geek dashboard, removed the narrow content cap and rebalanced spacing.
- Added a simple signal-twin logo and renamed the brand display to SignalTwin.

## 0.3.0

- Added a GitHub Actions workflow for hosted, scheduled and task-driven publishing.
- Added workflow inputs (`brief`, posts, platforms, goals, dry-run) that flow into planning and article generation.
- Added credential injection from GitHub Secrets and base64 asset restoration.
- Added git-branch based state persistence for hosted runs, plus run artifacts and summaries.
- Documented setup, triggers, IP whitelist and hosted-runner limitations.

## 0.2.0

- Added a local Web console (`signal-twin web`) for managing persona, goals, pipeline runs, cron/one-time schedules, content, reports and event logs.
- Added persistent cron scheduling with pause switch and run progress tracking.

## 0.1.0

- Initial autonomous pipeline: research → plan → schedule → publish → validate → feedback.
- Persona / focus / admired-account driven taste scoring with a deterministic fallback planner.
- `content-publisher` CLI integration with dry-run, retries, and article QA checks.
- Goal tracking (follower gain, daily posts, daily interactions) and adaptive feedback weights.
- Interaction planner with whitelist, manual checklist mode, and opt-in X write API mode.
- CLI, daily reports, JSONL event log, doctor command, and kill switch.
