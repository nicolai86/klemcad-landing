# KlemCAD Blog (`blog/` & `klemcad.com/blog`) Rules

These rules apply permanently to every agent and contributor creating, editing, or reviewing blog content under `blog/`, `scripts/build-blog.py`, or `public/blog/`. All root rules in [../AGENTS.md](../AGENTS.md) also apply.

## 1. Original, Standalone Implementation Framing

KlemCAD is a ground-up cleanroom implementation built from first principles and published engineering standards (CSA C22.2 No. 14 / No. 286, UL 508A, NFPA 79, CEC/NEC, IEC 60890), with zero reverse-engineering, zero copied vendor databases, and zero copyleft dependencies.

- **Avoid the word "cleanroom" in customer-facing headlines, badges, and body copy.** In industrial automation, "cleanroom" signals ISO-classified pharma or semiconductor facilities. Use buyer-centric phrasing instead: *"native, standalone (no AutoCAD runtime required)"*, *"built from scratch for local shop LANs"*, or *"zero-dependency"*. Keep the word *"cleanroom"* strictly in the legal/trademark footer and internal engineering docs.
- Never imply KlemCAD wraps, forks, decompiles, or embeds proprietary legacy CAD engines.

## 2. Mandatory Explainer Image on Every Post

Every blog post MUST include a dedicated, crisp, technically accurate **explainer diagram** (stored under `public/images/blog/` and declared in frontmatter via `explainer_image`, `explainer_alt`, `explainer_title`, and `explainer_caption`):

- Label the explainer frame honestly as an **Engineering Explainer Diagram** (never disguise a generated diagram as a live CAD screenshot).
- Visually inspect every newly generated or edited explainer image before publishing to verify clear typography, accurate electrical/mechanical geometry, and clean alignment with the article's claims.
- When showing KlemCAD's actual software UI inside a post, use only real Playwright/Chrome E2E captures from `public/images/` (or unique Live Editor captures from `public/images/blog/screen-*.png` + `.webp`) with their provenance comment. Avoid reusing the same screenshot across multiple blog posts.

## 2b. Mandatory Live Editor Example (`.klem`) Where Features Fit

Whenever a blog post's topic fits within the free browser Live Editor's single-enclosure, single-sheet, up-to-48-parts scope (for example: SCCR weakest-link checks, closed-door collisions, wire color references, conductor ampacity, duct fill and bend radius, thermal/nameplate checks, terminal strip comb jumpers, fail-closed missing specs, multi-VFD single-cabinet feeders, or single-cabinet PLC I/O marshalling):

- **Author a unique `.klem` panel file** in `public/samples/panels/<slug>.klem` and verify it directly against `public/live-editor/ecad_wasm.wasm` (zero unintended `ERC`/`PHYS` noise; clean panels must report `0 errors`, and diagnostic demo panels must trigger strictly the intended diagnostic so readers can fix it live in one edit).
- **Deep-link the post to `/live-editor/`** via frontmatter (`live_editor_klem`, `live_editor_label`, and optional `live_editor_preview` / `live_editor_split`). `scripts/build-blog.py` compresses the `.klem` file automatically into `/live-editor/?z=...` so readers can inspect, edit, and export PNG/Bench HTML/STEP directly in their browser.
- **Capture a unique real screenshot** from the live browser editor (converted to `.webp` alongside `.png` under `public/images/blog/`) whenever a dedicated desktop E2E screenshot is not uniquely paired with that post.
- **Keep scope honest:** For inherently multi-enclosure or multi-sheet Pro Shop desktop topics (such as split cabinets or multi-sheet ANSI B schematics), do not attach a misleading single-cabinet deep link; use a unique desktop E2E screenshot instead.

## 3. Mandatory `Gemini Neon (High)` Factual Accuracy Review Gate

Before any blog post is built for publication or committed to Git, it MUST pass an independent review by a **`Gemini Neon (High)`** reviewer subagent (`Model: "Gemini Neon (High)"`) that researches and verifies the draft on both axes:

1. **KlemCAD Feature Accuracy:** Verify every claim about KlemCAD's current capabilities, workflow steps, diagnostic codes, file formats, pricing, and shipped vs. upcoming roadmap status against the live KlemCAD docs and site pages. Never present a planned milestone feature as already shipped.
2. **Real-World Engineering & Standards Accuracy:** Independently research and verify every technical claim about CSA C22.2 No. 14 / No. 286, UL 508A (including Supplement SB / Table SB4.1), NFPA 79, CEC/NEC, IEC 60890, NEMA/IP enclosures, SCCR weakest-link and current-limiting feeder rules, wire ampacity, clearances, and shop-floor workflows. Correct every factual error, overstatement, or ambiguous clause reference before publishing.

Only set `neon_reviewed: true` in the post's frontmatter after the `Gemini Neon (High)` reviewer signs off and all reported corrections have been applied.

## 4. Tailored Buy CTA on Every Post

Every blog post MUST end with a specific, meaningful call-to-action linking directly to `https://klemcad.com/#buy-pro`, `https://klemcad.com/#buy-team`, `https://klemcad.com/#buy-maker`, or `https://klemcad.com/#pricing` (configured via frontmatter fields `cta_heading`, `cta_body`, `cta_button`, and `cta_url`):

- Tie the CTA directly to the exact pain point solved in that post (for example, auditing an existing BOM/wire list, generating traceable SCCR workbooks, catching closed-door clashes before cutting steel, or running `$0/station` tablet Bench Mode), include a brief Day-1 low-friction adoption transition (no full schematic rewrite required), and pair the buy button with a real downloadable KlemCAD sample output (`sample_url` / `sample_label` from `public/samples/`) whenever applicable.
- Use `https://klemcad.com/#buy-pro` for individual Pro Shop seats ($399 Founding Launch one-time, full $499 at v1.0), `https://klemcad.com/#buy-team` for 5+ seat shop teams ($1,999 one-time, 1 year updates + phone support), and `https://klemcad.com/#buy-maker` for single-cabinet maker/CNC builds ($49 Founding Launch one-time, full $99 at v1.0).
- Never reuse generic boilerplate CTA copy across posts.

## 5. SEO & Conversion Requirements

Because `klemcad.com/blog` is a search and conversion channel, every post MUST include:

- **SERP-tuned title & meta description:** `seo_title` under 65 characters (including `| KlemCAD`) and `description` between 120 and 160 characters with the primary search keyword up front.
- **Fast LCP WebP explainer:** Generate a `.webp` sibling alongside every `.jpg`/`.png` explainer in `public/images/blog/` (e.g., `cwebp -q 86 -m 6 input.jpg -o output.webp`).
- **Search-intent FAQs:** Add 2 to 3 concise, factually accurate `faq_N_q` / `faq_N_a` entries in frontmatter so the generator outputs both an accessible FAQ section and valid `FAQPage` JSON-LD.
- **Topic-cluster internal links:** Link naturally inside the article body to at least one sibling blog post, one matching `/tutorial/` lesson, and one relevant `/compare/` page.
- **Interactive Live Editor examples:** Whenever a post covers a concrete panel build, wiring topology, EMI separation, thermal budget, SCCR trace, or terminal strip, link to a verified interactive `/live-editor/?z=...` (or `?sample=...`) example following [../.agents/rules/blog-live-editor-examples.md](../.agents/rules/blog-live-editor-examples.md).

## 6. Future-Dated Publishing, Author & Verification

- Set `author: "Raphael Randschau"` in frontmatter for every blog post (also the default in `scripts/build-blog.py`).
- Store source posts as Markdown files in `blog/posts/YYYY-MM-DD-<slug>.md` with `date: YYYY-MM-DD`.
- Never manually hand-edit generated files in `public/blog/`; always regenerate via `python3 scripts/build-blog.py --verify`.
- Posts dated in the future (`date > today UTC`) or marked `draft: true` are automatically excluded from `public/blog/`, `public/blog/feed.xml`, and `public/sitemap.xml` until the daily scheduled GitHub Pages workflow publishes them on their release date.
