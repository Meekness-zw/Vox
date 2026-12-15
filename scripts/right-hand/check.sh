#!/usr/bin/env bash
# Everything a change must pass before it can be saved.
set -uo pipefail
{ npx tsc --noEmit && npm test; } 2>&1 | tee "$RUNNER_TEMP/check.log"
exit "${PIPESTATUS[0]}"
