#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORKER_DIR="$REPO_ROOT/license-worker"

if [[ ! -d "$WORKER_DIR" ]]; then
  echo "Error: license-worker directory not found at $WORKER_DIR" >&2
  exit 1
fi

cd "$WORKER_DIR"
exec node scripts/provision.mjs "$@"
