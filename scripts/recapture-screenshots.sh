#!/usr/bin/env bash
set -euo pipefail

# Re-captures all landing page and /tutorial UI screenshots from Playwright E2E
# tests against the live ecad-web + ecad-worker binaries, resizes to 1600x1000
# (16:10 2x retina), encodes WebP alongside PNG fallbacks, and updates
# scripts/screenshots-manifest.json with full source provenance.
#
# Usage:
#   ./scripts/recapture-screenshots.sh
#   CAPTURE_LANDING_SCREENSHOTS=1 make e2e   (from parent ecad repo)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LANDING_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ECAD_ROOT="$(cd "${LANDING_DIR}/.." && pwd)"
PLAYWRIGHT_BIN="${ECAD_ROOT}/apps/ecad-web/e2e/node_modules/.bin/playwright"

if [[ ! -x "${PLAYWRIGHT_BIN}" ]]; then
  echo "error: Playwright binary not found at ${PLAYWRIGHT_BIN}" >&2
  echo "Run 'npm ci' inside ${ECAD_ROOT}/apps/ecad-web/e2e first." >&2
  exit 1
fi

cd "${LANDING_DIR}"
"${PLAYWRIGHT_BIN}" test --config scripts/playwright.config.mjs

optimize_png() {
  local png="$1"
  local webp="${png%.png}.webp"
  if command -v sips >/dev/null 2>&1; then
    sips -z 1000 1600 "${png}" >/dev/null
  elif command -v ffmpeg >/dev/null 2>&1; then
    local tmp="${png}.tmp.png"
    ffmpeg -y -loglevel error -i "${png}" -vf "scale=1600:1000" "${tmp}"
    mv "${tmp}" "${png}"
  fi
  if command -v cwebp >/dev/null 2>&1; then
    cwebp -quiet -q 86 -m 6 "${png}" -o "${webp}"
  fi
}

shopt -s nullglob
for img in public/images/preview-*.png public/images/tutorial-*.png public/images/tutorial/tut-*.png; do
  optimize_png "${img}"
done

rm -rf "${LANDING_DIR}/test-results"
echo "Recaptured and optimized screenshots. Provenance written to scripts/screenshots-manifest.json."
