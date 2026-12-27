#!/usr/bin/env bash
# Upgrade check (Dialjet, Part 0): install the previous version, use it,
# then update to this one and check every call path and the private site
# with the data the previous version saved (test/upgrade.test.js).
# Usage: bash scripts/upgrade-check.sh [previous version: a folder, a git URL or a commit]
# With nothing given, the previous version is the public repository's main.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
FROM="${1:-https://github.com/yosef8970/dialdesk}"
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
if [ -d "$FROM" ]; then
  cp -r "$FROM" "$DIR/old"
  rm -rf "$DIR/old/node_modules"
elif printf '%s' "$FROM" | grep -Eq '^[0-9a-f]{7,40}$'; then
  # A commit of this repository (the deploy uses the one before the push).
  # A worktree works in the deploy's shallow checkout, where a clone does not.
  git -C "$HERE" worktree add -q --detach "$DIR/old" "$FROM"
  trap 'git -C "$HERE" worktree remove --force "$DIR/old" 2>/dev/null; rm -rf "$DIR"' EXIT
else
  git clone -q "$FROM" "$DIR/old"
fi
(cd "$DIR/old" && npm ci --no-audit --no-fund --loglevel=error)
cd "$HERE"
UPGRADE_FROM="$DIR/old" node --test test/upgrade.test.js
node -e "const n=require('./src/localdata').counts();if(n.shuls<3900||n.stores<700||n.shopItems<29000||n.brands<7900||n.firstNames<4000){console.log('upgrade check: data counts too low: '+JSON.stringify(n));process.exit(1)}console.log('upgrade check: data: '+n.shuls+' shuls, '+n.stores+' store names, '+n.shopItems+' shopping items, '+n.brands+' brands, '+n.firstNames+' first names')"
echo "upgrade check: ok"
