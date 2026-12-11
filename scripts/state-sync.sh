#!/usr/bin/env bash
# Restore/save signal-twin data on a dedicated git branch so hosted Actions
# runs keep their event log, schedules, articles and goal history.
set -euo pipefail

MODE="${1:?usage: state-sync.sh restore|save}"
BRANCH="${STATE_BRANCH:-state}"
REPO="${GITHUB_REPOSITORY:-riemann-chow-product/signal-twin}"
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"

if [ -n "${STATE_REMOTE:-}" ]; then
  REMOTE="$STATE_REMOTE"
elif [ -n "$TOKEN" ]; then
  REMOTE="https://x-access-token:${TOKEN}@github.com/${REPO}.git"
else
  REMOTE="https://github.com/${REPO}.git"
fi

if [ "$MODE" = "restore" ]; then
  if git ls-remote --exit-code --heads "$REMOTE" "$BRANCH" >/dev/null 2>&1; then
    git fetch --quiet --no-tags "$REMOTE" "$BRANCH"
    rm -rf data
    mkdir -p data
    if ! git archive FETCH_HEAD data 2>/dev/null | tar -x -f -; then
      echo "State branch exists but contains no data directory; starting fresh."
    fi
    echo "State restored from branch ${BRANCH}."
  else
    mkdir -p data
    echo "No state branch yet; starting fresh."
  fi
  exit 0
fi

if [ "$MODE" != "save" ]; then
  echo "Unknown mode: $MODE" >&2
  exit 2
fi

if [ ! -d data ]; then
  echo "No data directory to save." >&2
  exit 1
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if git ls-remote --exit-code --heads "$REMOTE" "$BRANCH" >/dev/null 2>&1; then
  git clone --quiet --depth 1 --branch "$BRANCH" "$REMOTE" "$TMP"
else
  git init --quiet -b "$BRANCH" "$TMP"
  git -C "$TMP" remote add origin "$REMOTE"
fi

rm -rf "$TMP/data"
cp -R data "$TMP/data"
git -C "$TMP" add -A

if git -C "$TMP" diff --cached --quiet; then
  echo "State unchanged; nothing to push."
  exit 0
fi

git -C "$TMP" -c user.name="signal-twin[bot]" -c user.email="signal-twin@users.noreply.github.com" \
  commit -q -m "chore: sync pipeline state from ${GITHUB_RUN_ID:-local}"
git -C "$TMP" push --quiet origin "HEAD:${BRANCH}"
echo "State saved to branch ${BRANCH}."
