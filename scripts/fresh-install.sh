#!/usr/bin/env bash
# Fresh install check, run before each deploy (LESSONS.md): a clean clone with
# no settings at all, then npm test, the Twilio build (and that the bundle
# loads), then the first call from the website's steps (PIN, 5, 1, ZIP) and
# every main-menu key with nothing connected, then, with the settings the
# setup prompt makes (and an older install's), one taxi call (2, 2, 1) and one
# speed dial (test/fresh.test.js).
# Usage: bash scripts/fresh-install.sh [repository path or URL]
# Only committed files are in the clone, so commit first.
set -euo pipefail
SRC="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
DIR="$(mktemp -d)"
trap 'rm -rf "$DIR"' EXIT
git clone -q "$SRC" "$DIR/dialdesk"
cd "$DIR/dialdesk"
# No settings from this computer: an empty environment, only the PATH (and the
# network proxy, if this computer needs one to reach npm).
NET=()
for v in HTTPS_PROXY HTTP_PROXY NO_PROXY https_proxy http_proxy no_proxy NODE_EXTRA_CA_CERTS; do
  [ -n "${!v:-}" ] && NET+=("$v=${!v}")
done
env -i PATH="$PATH" HOME="$DIR" "${NET[@]}" bash -c '
  set -euo pipefail
  npm ci --no-audit --no-fund --loglevel=error
  npm test
  node scripts/build-twilio.js
  node -e "require(\"./assets/dialdesk.private.js\")" && echo "bundle loads"
  node --test test/fresh.test.js
  node -e "const L=require(\"./src/localdata\");const n=L.counts();const ok=L.shulsNamed(\"Lutzk\",{town:\"Lakewood\"}).length&&L.storeIn(\"call Gourmet Glatt\")&&L.shopItem(\"Kedem grape juice\");const low=n.shuls<3900||n.stores<700||n.shopItems<29000||n.brands<7900||n.firstNames<4000||n.surnames<9500;if(low){console.log(\"fresh install: data counts too low: \"+JSON.stringify(n));process.exit(1)}if(!ok)process.exit(1);console.log(\"fresh install: data: \"+n.shuls+\" shuls, \"+n.stores+\" store names, \"+n.shopItems+\" shopping items, \"+n.brands+\" brands, \"+n.firstNames+\" first names, \"+n.surnames+\" surnames\")"
'
echo "fresh install: ok"
