#!/usr/bin/env bash
# Runs every test one after another and prints only the failures.
# Usage: scripts/check.sh [--node]   (--node skips the browser tests)
# The browser tests need Chrome and puppeteer-core (set PUPPETEER to its path).
set -u
cd "$(dirname "$0")/.."
[ -d server/node_modules ] || (cd server && npm ci --silent) || { echo "npm ci failed in server/"; exit 1; }
files=(tests/*.test.mjs)
if [ "${1:-}" != "--node" ]; then
  for f in tests/gui-*.mjs; do [ "$f" = tests/gui-static-server.mjs ] || files+=("$f"); done
fi
log=$(mktemp)
bad=0
for f in "${files[@]}"; do
  if ! node "$f" >"$log" 2>&1; then
    bad=$((bad + 1))
    echo "== $f failed"
    grep -E '^(FAIL|not ok)|Error|failed' "$log" | head -40
  fi
done
rm -f "$log"
echo "${#files[@]} test files, $bad failed"
[ "$bad" -eq 0 ]
