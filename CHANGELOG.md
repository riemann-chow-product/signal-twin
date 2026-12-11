# Changelog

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
