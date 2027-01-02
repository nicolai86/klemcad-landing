#!/usr/bin/env bash
set -euo pipefail

# Re-captures landing page and /tutorial UI screenshots from Playwright E2E
# tests against the live ecad-web + ecad-worker binaries, resizes to 1600x1000
# (16:10 2x retina), encodes WebP alongside PNG fallbacks, and merges per-ID
# sidecars deterministically into scripts/screenshots-manifest.json.
#
# Usage:
#   ./scripts/recapture-screenshots.sh
#   ./scripts/recapture-screenshots.sh --filter "Tutorial 17"
#   CAPTURE_LANDING_SCREENSHOTS=1 make e2e   (from parent ecad repo)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LANDING_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ECAD_ROOT="$(cd "${LANDING_DIR}/.." && pwd)"
PLAYWRIGHT_BIN="${ECAD_ROOT}/apps/ecad-web/e2e/node_modules/.bin/playwright"
RESULTS_DIR="${LANDING_DIR}/test-results-screenshots"
JOBS_DIR="${RESULTS_DIR}/jobs"
MANIFEST_PATH="${SCRIPT_DIR}/screenshots-manifest.json"

FILTER=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --filter)
      FILTER="${2:-}"
      if [[ -z "${FILTER}" ]]; then
        echo "error: --filter requires a pattern" >&2
        exit 1
      fi
      shift 2
      ;;
    -h|--help)
      sed -n '4,12p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "error: unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

if [[ ! -x "${PLAYWRIGHT_BIN}" ]]; then
  echo "error: Playwright binary not found at ${PLAYWRIGHT_BIN}" >&2
  echo "Run 'npm ci' inside ${ECAD_ROOT}/apps/ecad-web/e2e first." >&2
  exit 1
fi

rm -rf "${RESULTS_DIR}"
mkdir -p "${JOBS_DIR}"

cd "${LANDING_DIR}"
PW_ARGS=(test --config scripts/playwright.config.mjs --project=screenshots)
if [[ -n "${FILTER}" ]]; then
  PW_ARGS+=(-g "${FILTER}")
fi
"${PLAYWRIGHT_BIN}" "${PW_ARGS[@]}"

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
JOB_FILES=("${JOBS_DIR}"/*.json)

if [[ -n "${FILTER}" ]]; then
  if [[ ${#JOB_FILES[@]} -gt 0 ]]; then
    while IFS= read -r png_rel; do
      if [[ -n "${png_rel}" && -f "${LANDING_DIR}/${png_rel}" ]]; then
        optimize_png "${LANDING_DIR}/${png_rel}"
      fi
    done < <(python3 - "${JOBS_DIR}" <<'PY'
import json, sys
from pathlib import Path
for jf in sorted(Path(sys.argv[1]).glob("*.json")):
    item = json.loads(jf.read_text(encoding="utf-8"))
    if item.get("png"):
        print(item["png"])
PY
)
  fi
else
  for img in public/images/preview-*.png public/images/tutorial-*.png public/images/tutorial/tut-*.png; do
    optimize_png "${img}"
  done
fi

if [[ ${#JOB_FILES[@]} -gt 0 ]]; then
  python3 - "${JOBS_DIR}" "${MANIFEST_PATH}" <<'PY'
import json
import os
import sys
from pathlib import Path

jobs_dir = Path(sys.argv[1])
manifest_path = Path(sys.argv[2])

manifest = {
    "generator": "scripts/recapture-screenshots.sh",
    "parent_e2e_trigger": "CAPTURE_LANDING_SCREENSHOTS=1 make e2e",
    "viewport": "1440x900@2x -> 1600x1000",
    "screenshots": [],
}
if manifest_path.exists():
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

by_id = {}
order = []
for item in manifest.get("screenshots", []):
    cid = item.get("id")
    if cid:
        by_id[cid] = item
        order.append(cid)

new_ids = []
for jf in sorted(jobs_dir.glob("*.json")):
    item = json.loads(jf.read_text(encoding="utf-8"))
    cid = item["id"]
    if cid not in by_id:
        new_ids.append(cid)
    by_id[cid] = item

manifest["screenshots"] = [by_id[cid] for cid in order + sorted(new_ids)]
tmp = manifest_path.with_suffix(".json.tmp")
tmp.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
os.replace(tmp, manifest_path)
print(f"Merged {len(list(jobs_dir.glob('*.json')))} screenshot sidecar(s) into {manifest_path.name}.")
PY
fi

rm -rf "${RESULTS_DIR}"
echo "Recaptured and optimized screenshots. Provenance written to scripts/screenshots-manifest.json."
