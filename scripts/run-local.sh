#!/usr/bin/env bash
# Run SignalTwin locally so WeChat drafts go out from a fixed home IP.
# WeChat's API only accepts IPs on the account whitelist, which hosted GitHub
# Actions runners can never satisfy. X keeps running on Actions.
#
# Usage: scripts/run-local.sh [--dry-run]
#   (any extra flags are forwarded to `signal-twin run --once`)
set -euo pipefail
cd "$(dirname "$0")/.."

# launchd provides a minimal PATH; make sure node and the publisher CLI resolve.
export PATH="/usr/local/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin${PATH:+:$PATH}"

exec node bin/signal-twin.js run --once "$@"
