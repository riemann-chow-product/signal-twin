# Changelog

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
