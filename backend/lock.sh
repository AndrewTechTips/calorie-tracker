#!/usr/bin/env bash
# Regenerates requirements.txt from requirements.in (needs uv).
#   ./lock.sh             keep the versions already locked, add what is missing
#   ./lock.sh --upgrade   move everything to the newest allowed version
# Releases younger than a week are ignored: most malicious ones are caught and
# pulled within days. For an urgent security fix, name a later cut-off:
#   LOCK_CUTOFF=2026-12-22 ./lock.sh --upgrade-package pillow
set -euo pipefail
cd "$(dirname "$0")"
cutoff="${LOCK_CUTOFF:-$(python3 -c 'import datetime as d; print(d.date.today() - d.timedelta(days=7))')}"
uv pip compile requirements.in --universal --python-version 3.14 --generate-hashes \
  --exclude-newer "$cutoff" --quiet -o requirements.txt "$@"
