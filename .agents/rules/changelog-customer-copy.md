---
trigger: glob
globs:
  - "public/changelog.html"
  - "**/changelog.html"
  - "**/CHANGELOG.md"
description: "Customer-facing changelog copy discipline: include only changes external panel-shop customers care about; never bleed internal architecture, code symbols, CI/build plumbing, refactors, branding cleanups, or test metrics into public release notes."
---
# Public Changelog Customer-Copy Discipline

Whenever you create or edit `public/changelog.html` or any changelog copy on `klemcad.com`, write strictly for **external control-panel builders, controls engineers, and shop owners** — never as a developer git log.

## 1. Include Only External Customer Outcomes
Every bullet MUST pass the shop-floor test: *"Would a panel builder or controls engineer care about this, notice it in their workflow, or change a buying/upgrade decision because of it?"*
- **Keep:** New engineering checks & supported electrical standards, new exports/imports/machine formats, new 2D/3D/schematic/Bench Mode capabilities, pricing/tier/quota improvements, bug fixes users actually hit in the app or on exported drawings/CSVs/DXFs/PDFs, and meaningful user-visible speed/startup/reliability improvements phrased in plain user outcomes.
- **Cut or Omit Completely:**
  - Internal branding renames or copy cleanups (e.g., removing internal codename `"ECAD"`).
  - CI/CD, GitHub Actions, Bazel, S3, signing-script, cache, or release-pipeline plumbing (unless framed purely as a user-visible installer improvement like "Signed macOS and Windows installers").
  - Internal refactors, memory/string micro-optimizations, enum renames, Protobuf schema fields, crate/package names, or internal file paths (`crates/ecad-*`, `service_twin.rs`, `app.js`, `handlers_*.go`, `Mutate*Op`, `EXPORT_KIND_*`).
  - Internal QA/test metrics, E2E spec counts, blind-audit scores, benchmark gates, or internal diagnostic self-check counts unless a user-facing troubleshooting feature (like "Download diagnostics bundle from About dialog") is described in plain language.
  - Raw internal RPC/tool identifiers (`audit_conduit_fill`, `inspect_cad_drawing`), CSS IDs (`#cad-import-dialog`), HTTP routes (`/bench?mode=fat`), or internal milestone labels (`M6b`, `M8c`, `Pass 1-10`).

## 2. Plain Shop-Floor Language & Formatting
- Describe **what the user can now do** or **what bug stopped happening** in concrete shop language (e.g., *"Export a 1:1 CNC cutout DXF"* instead of *"Added `EXPORT_KIND_CUTOUTS_DXF` in `ecad-emit`"*).
- Never leak the internal codename `ECAD` as our product name (always `KlemCAD`; generic industry phrases like *"legacy electrical CAD"* are fine).
- Never use em-dashes (`—`) on `public/changelog.html`.
- Group multiple releases shipped within the same week into a **single weekly release card** on `public/changelog.html`.
