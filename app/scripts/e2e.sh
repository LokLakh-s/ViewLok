#!/usr/bin/env bash
# Smoke test of the web app: exports it (dist/), then runs Playwright (e2e/) in a
# throwaway container of the Playwright image, without network - every call to
# the provider, the gateway and Jellyfin is mocked inside the browser. The container is
# named lv-app-e2e-<pid>, publishes no port, and is removed at the end.
#
#   npm run test:e2e                 # export, then all tests
#   SKIP_EXPORT=1 npm run test:e2e   # reuse dist/ as it is
#   npm run test:e2e -- -g "series"  # Playwright's own arguments pass through
#   GUIDE_SHOTS=1 npm run test:e2e -- guide-shots.spec.ts   # the guide's pictures (npm run guide:shots)
#
# Screenshots: e2e/screenshots/. On failure, traces in test-results/.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=mcr.microsoft.com/playwright:v1.63.0-noble
NAME="lv-app-e2e-$$"
# The folder Docker mounts, where it runs elsewhere.
HOST_APP_DIR="${HOST_APP_DIR:-$PWD}"

if [ "${SKIP_EXPORT:-}" != 1 ]; then
  CI=1 EXPO_NO_TELEMETRY=1 npx expo export --platform web --output-dir dist
fi
mkdir -p e2e/screenshots

# Tests run only when asked: the layout measured at every size (e2e/layout-measure.spec.ts), the guide's pictures
# (guide-shots.spec.ts, the core's and the private bricks').
EXTRA_ARGS=()
if [ -n "${LAYOUT_MEASURE:-}" ]; then EXTRA_ARGS+=(-e LAYOUT_MEASURE=1); fi
if [ -n "${GUIDE_SHOTS:-}" ]; then EXTRA_ARGS+=(-e GUIDE_SHOTS=1); fi

trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
docker run --rm --name "$NAME" --network none --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e CI=1 -v "$HOST_APP_DIR:/app" -w /app ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"} \
  "$IMAGE" npx playwright test "$@"
