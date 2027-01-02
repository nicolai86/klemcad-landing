#!/usr/bin/env bash
set -euo pipefail

# Records silent Playwright E2E tutorial UI videos (1440x900@1x -> 1280x800 24fps),
# trims Chromium startup delay backwards from the end, transcodes dual-format
# BT.709 MP4 (H.264 High L4.1) + WebM (VP9) with zero audio track, extracts a
# t=0 WebP poster frame from the final MP4, enforces ffprobe & byte budgets, and
# merges per-ID sidecars into scripts/videos-manifest.json deterministically.
#
# Usage:
#   ./scripts/recapture-videos.sh
#   ./scripts/recapture-videos.sh --filter tut-02-layout-and-door-check

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LANDING_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ECAD_ROOT="$(cd "${LANDING_DIR}/.." && pwd)"
PLAYWRIGHT_BIN="${ECAD_ROOT}/apps/ecad-web/e2e/node_modules/.bin/playwright"
VIDEO_OUT_DIR="${LANDING_DIR}/public/videos/tutorial"
RESULTS_DIR="${LANDING_DIR}/test-results-videos"
JOBS_DIR="${RESULTS_DIR}/jobs"
MANIFEST_PATH="${SCRIPT_DIR}/videos-manifest.json"

FILTER=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --filter)
      FILTER="${2:-}"
      if [[ -z "${FILTER}" ]]; then
        echo "error: --filter requires a clip id or pattern" >&2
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

for tool in ffmpeg ffprobe cwebp python3; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "error: required tool not found on PATH: ${tool}" >&2
    exit 1
  fi
done

if [[ ! -x "${PLAYWRIGHT_BIN}" ]]; then
  echo "error: Playwright binary not found at ${PLAYWRIGHT_BIN}" >&2
  echo "Run 'npm ci' inside ${ECAD_ROOT}/apps/ecad-web/e2e first." >&2
  exit 1
fi

rm -rf "${RESULTS_DIR}"
mkdir -p "${VIDEO_OUT_DIR}" "${JOBS_DIR}" "${RESULTS_DIR}/raw"

cd "${LANDING_DIR}"
PW_ARGS=(test --config scripts/playwright.config.mjs --project=videos)
if [[ -n "${FILTER}" ]]; then
  PW_ARGS+=(-g "${FILTER}")
fi

"${PLAYWRIGHT_BIN}" "${PW_ARGS[@]}"

python3 - "${JOBS_DIR}" "${VIDEO_OUT_DIR}" "${MANIFEST_PATH}" "${LANDING_DIR}" <<'PY'
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

jobs_dir = Path(sys.argv[1])
out_dir = Path(sys.argv[2])
manifest_path = Path(sys.argv[3])
landing_dir = Path(sys.argv[4])

MAX_MP4_BYTES = int(2.5 * 1024 * 1024)
MAX_WEBM_BYTES = int(1.8 * 1024 * 1024)
MAX_TOTAL_BYTES = int(40 * 1024 * 1024)
MIN_DUR = 3.0
MAX_DUR = 20.0

job_files = sorted(jobs_dir.glob("*.json"))
if not job_files:
    print("error: no video job sidecars were produced in " + str(jobs_dir), file=sys.stderr)
    sys.exit(1)

def ffprobe_json(path: Path) -> dict:
    proc = subprocess.run(
        [
            "ffprobe",
            "-v", "error",
            "-show_entries", "format=duration:stream=codec_type,width,height,codec_name",
            "-of", "json",
            str(path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(proc.stdout)

existing_entries = {}
if manifest_path.exists():
    try:
        prev = json.loads(manifest_path.read_text(encoding="utf-8"))
        for item in prev.get("videos", []):
            if isinstance(item, dict) and item.get("id"):
                existing_entries[item["id"]] = item
    except json.JSONDecodeError as exc:
        print(f"error: failed parsing existing {manifest_path}: {exc}", file=sys.stderr)
        sys.exit(1)

vf = "fps=24,scale=1280:800:flags=lanczos:out_color_matrix=bt709,format=yuv420p"

for jf in job_files:
    job = json.loads(jf.read_text(encoding="utf-8"))
    cid = job["id"]
    raw = Path(job["rawPath"])
    if not raw.exists():
        print(f"error: raw recording missing for {cid}: {raw}", file=sys.stderr)
        sys.exit(1)

    raw_probe = ffprobe_json(raw)
    probed_dur = float(raw_probe["format"]["duration"])
    action_dur = float(job["actionDurationSec"])
    trim_start = max(0.0, probed_dur - action_dur - 0.1)

    out_mp4 = out_dir / f"{cid}.mp4"
    out_webm = out_dir / f"{cid}.webm"
    out_webp = out_dir / f"{cid}.webp"

    print(f"[transcode] {cid}: raw={probed_dur:.2f}s action={action_dur:.2f}s trim_start={trim_start:.2f}s")

    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(raw),
            "-ss", f"{trim_start:.3f}",
            "-an",
            "-vf", vf,
            "-c:v", "libx264",
            "-profile:v", "high",
            "-level", "4.1",
            "-crf", "25",
            "-preset", "slow",
            "-g", "48",
            "-colorspace", "bt709",
            "-color_primaries", "bt709",
            "-color_trc", "bt709",
            "-movflags", "+faststart",
            str(out_mp4),
        ],
        check=True,
    )

    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(raw),
            "-ss", f"{trim_start:.3f}",
            "-an",
            "-vf", vf,
            "-c:v", "libvpx-vp9",
            "-b:v", "0",
            "-crf", "36",
            "-g", "48",
            "-row-mt", "1",
            "-deadline", "good",
            "-cpu-used", "2",
            "-colorspace", "bt709",
            "-color_primaries", "bt709",
            "-color_trc", "bt709",
            str(out_webm),
        ],
        check=True,
    )

    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
        tmp_png = Path(tf.name)
    try:
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-ss", "0",
                "-i", str(out_mp4),
                "-frames:v", "1",
                str(tmp_png),
            ],
            check=True,
        )
        subprocess.run(
            ["cwebp", "-quiet", "-q", "86", "-m", "6", str(tmp_png), "-o", str(out_webp)],
            check=True,
        )
    finally:
        tmp_png.unlink(missing_ok=True)

    # Fail-closed ffprobe validation on both MP4 and WebM.
    for label, target, max_bytes in (("mp4", out_mp4, MAX_MP4_BYTES), ("webm", out_webm, MAX_WEBM_BYTES)):
        info = ffprobe_json(target)
        streams = info.get("streams", [])
        audio_streams = [s for s in streams if s.get("codec_type") == "audio"]
        video_streams = [s for s in streams if s.get("codec_type") == "video"]
        if audio_streams:
            print(f"error: {target.name} contains {len(audio_streams)} audio stream(s) (must be 0)", file=sys.stderr)
            sys.exit(1)
        if len(video_streams) != 1:
            print(f"error: {target.name} expected 1 video stream, got {len(video_streams)}", file=sys.stderr)
            sys.exit(1)
        vs = video_streams[0]
        w, h = int(vs.get("width", 0)), int(vs.get("height", 0))
        if w != 1280 or h != 800:
            print(f"error: {target.name} dimensions {w}x{h} != 1280x800", file=sys.stderr)
            sys.exit(1)
        dur = float(info["format"]["duration"])
        if not (MIN_DUR <= dur <= MAX_DUR):
            print(f"error: {target.name} duration {dur:.2f}s outside [{MIN_DUR}, {MAX_DUR}]", file=sys.stderr)
            sys.exit(1)
        size = target.stat().st_size
        if size > max_bytes:
            print(f"error: {target.name} size {size} bytes exceeds ceiling {max_bytes}", file=sys.stderr)
            sys.exit(1)

    mp4_probe = ffprobe_json(out_mp4)
    final_dur = round(float(mp4_probe["format"]["duration"]), 2)
    mp4_bytes = out_mp4.stat().st_size
    webm_bytes = out_webm.stat().st_size
    webp_bytes = out_webp.stat().st_size

    existing_entries[cid] = {
        "id": cid,
        "mp4": str(out_mp4.relative_to(landing_dir)),
        "webm": str(out_webm.relative_to(landing_dir)),
        "poster": str(out_webp.relative_to(landing_dir)),
        "width": 1280,
        "height": 800,
        "fps": 24,
        "duration_sec": final_dur,
        "mp4_bytes": mp4_bytes,
        "webm_bytes": webm_bytes,
        "poster_bytes": webp_bytes,
        "test_file": job.get("testFile", ""),
        "test_name": job.get("title", ""),
        "fixture": job.get("fixture", ""),
        "route": job.get("route", "/"),
        "used_in": job.get("usedIn", []),
    }
    print(f"  [ok] {cid}: {final_dur:.2f}s | mp4={mp4_bytes} B | webm={webm_bytes} B | poster={webp_bytes} B")

total_bytes = sum(p.stat().st_size for p in out_dir.iterdir() if p.is_file())
if total_bytes > MAX_TOTAL_BYTES:
    print(f"error: total public/videos/tutorial/ size {total_bytes} exceeds {MAX_TOTAL_BYTES} bytes", file=sys.stderr)
    sys.exit(1)

merged = {
    "generator": "scripts/recapture-videos.sh",
    "capture_viewport": "1440x900@1x -> 1280x800@24fps (BT.709, -an)",
    "total_bytes": total_bytes,
    "videos": [existing_entries[k] for k in sorted(existing_entries.keys())],
}
tmp_manifest = manifest_path.with_suffix(".json.tmp")
tmp_manifest.write_text(json.dumps(merged, indent=2) + "\n", encoding="utf-8")
os.replace(tmp_manifest, manifest_path)
print(f"Merged {len(job_files)} clip(s) into {manifest_path.relative_to(landing_dir)} (total {total_bytes / (1024*1024):.2f} MB / 40.00 MB limit).")
PY

rm -rf "${RESULTS_DIR}"
