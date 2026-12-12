#!/bin/bash
# Preflight for the self-hosted macOS runner. Run it once after installing the
# runner; every check is read-only and safe to rerun.
set -uo pipefail
# The runner PATH extends with ~/.local/bin; check the same location first.
export PATH="$HOME/.local/bin:$PATH"

fail=0
check_cmd() {
  local name="$1"
  if command -v "$name" >/dev/null 2>&1; then
    printf 'OK   %-18s %s\n' "$name" "$(command -v "$name")"
  else
    printf 'MISS %-18s install it in /usr/local/bin or /opt/homebrew/bin\n' "$name"
    fail=1
  fi
}

check_cmd git
check_cmd node
check_cmd npm
check_cmd gh
check_cmd content-publisher

if command -v node >/dev/null 2>&1; then
  major=$(node -p 'process.versions.node.split(".")[0]')
  if [ "$major" -ge 18 ]; then
    printf 'OK   node version      %s (>= 18)\n' "$(node --version)"
  else
    printf 'MISS node version      %s is too old, need >= 18\n' "$(node --version)"
    fail=1
  fi
fi

if [ "$fail" -ne 0 ]; then
  echo ""
  echo "Fix the missing tools above before dispatching WeChat tasks to this runner."
  echo "content-publisher: clone https://github.com/riemann-chow-product/content-publisher.git and symlink bin/cli.js to ~/.local/bin/content-publisher"
  exit 1
fi

echo ""
echo "Self-hosted runner dependencies look good."
