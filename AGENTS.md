# KlemCAD Landing Site (`klemcad.com`) Copy & Engineering Rules

These rules apply permanently to every agent and contributor editing files inside `klemcad-landing`.

## 1. Target Audience

Write directly for real builders, not software executives:

- **Independent industrial control panel shops** (roughly 10 to 50 people) building to **CSA C22.2 No. 14 / No. 286**, **UL 508A**, **NFPA 79**, and **CEC/NEC** (plus **IEC 60890** for export panels).
- **Controls engineers and panel designers** tired of paying $2k to $10k per seat every year for AutoCAD Electrical or EPLAN.
- **Lead wiremen on the bench** who care about clear wire labels, accurate cut lists, terminal jumpers, and 1:1 CNC door cutouts that line up the first time.
- **Individual CNC, robotics, and garage automation builders** wiring a single control cabinet who want real electrical checks without buying shop software.

Lead with both **CSA C22.2 No. 14 / No. 286** and **UL 508A** (plus CEC/NEC and IEC 60890). That signals immediate credibility to Canadian and North American panel shops.

## 2. Mandatory Copywriting Rules

1. **Zero em-dashes anywhere.** Never use `—`, `&mdash;`, `&#8212;`, or `--` as an em-dash substitute in visible copy, `<title>`, meta descriptions, Open Graph tags, Twitter tags, JSON-LD, headings, or docs. Use periods, commas, colons, or parentheses instead. Verify programmatically before committing (`0` hits in `public/`).
2. **Human, plain-spoken voice.** Write the way an experienced controls engineer or shop owner talks at the bench. Never use marketing fluff or AI filler words: avoid "revolutionary", "next-gen", "seamlessly", "unleash", "empower", "delve", "elevate", "cutting-edge", "game-changing", "supercharge", "frictionless", or "robust".
3. **Brief and BLUF (Bottom Line Up Front).** Put the concrete payoff in the first sentence of every headline, card, and section. Keep sentences short and direct.
4. **Focus strictly on what KlemCAD unlocks for the user.** Talk about outcomes: hours saved on the bench, passing CSA/UL inspection on the first try, cut lists ready for Brady, Phoenix Contact, and Weidmüller printers, 1:1 CNC cutout DXFs, zero annual subscription lock-in, and a free browser builder for single-cabinet projects.
5. **Zero internal software jargon.** Never mention internal architecture terms in user-facing copy: no "IR", "DAG", "Protobuf", "PassManager", "WBOIT", "HTMX", "fixed-point integer", "zero-cgo", "canonical hash", "worker RPC", or "crate". You may mention WebAssembly briefly in plain words only to explain why the free single-cabinet builder runs fast right in the browser with no account and no server uploads.

## 3. Site & Technical Rules

- **Zero external CDNs, zero JS frameworks, zero bundlers, zero copyleft assets.** Everything under `public/` must load 100% locally on GitHub Pages + Cloudflare.
- **No fake CAD renders.** Until real Playwright E2E screenshots are dropped into the documented `<!-- E2E_SCREENSHOT_SLOT: ... -->` markers, preview frames must stay clearly labeled as schematic previews.
- **Follow modern web standards:** semantic HTML5 landmarks, single `<h1>`, `color-scheme: light dark`, WCAG AA contrast, responsive `@container` layouts, `clamp()` typography, and valid `SoftwareApplication` + `FAQPage` JSON-LD.
- **Hard 2,000-line limit per file.**
- **Publish only `public/`** via `.github/workflows/pages.yml`, keeping `public/CNAME` set to `klemcad.com`.
- **Blog rules:** All work on `blog/` or `klemcad.com/blog` must also follow [blog/AGENTS.md](blog/AGENTS.md) (cleanroom implementation emphasis, mandatory explainer image per post, and mandatory `Gemini Neon (High)` factual accuracy review before publishing).
