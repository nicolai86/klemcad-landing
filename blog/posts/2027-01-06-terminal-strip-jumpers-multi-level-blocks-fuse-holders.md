---
title: "Terminal Strip Jumpers, Multi-Level Blocks, and Fuse Holders: Stopping Manual Clamp Math"
seo_title: "Control Panel Terminal Strips & Comb Jumpers | KlemCAD"
slug: "terminal-strip-jumpers-multi-level-blocks-fuse-holders"
date: "2027-01-06"
description: "Stop over-stuffed clamps, bogus jumper cut lengths, and accidental fuse shorts in Excel terminal schedules. Manage strips, comb jumpers, and printer labels."
category: "Bench Ergonomics"
standards: "CSA C22.2 No. 14 / No. 286, UL 508A, NFPA 79"
keywords: "control panel terminal strip software, Phoenix Contact FBS comb jumper, terminal block schedule Excel alternative, point to point wire chaining, Brady Weidmuller labels"
reading_time: "6 min read"
author: "Raphael Randschau"
explainer_image: "/images/blog/terminal-strip-comb-jumpers-explainer.jpg"
explainer_alt: "Technical blueprint diagram of a DIN-rail terminal strip separating internal panel wiring at the top from external field wiring at the bottom, showing feed-through blocks X1:1 to X1:3 linked by an amber center-shaft comb jumper using zero wire clamps, separated by an isolation barrier from a standalone fuse holder X1:4 and a green/yellow PE ground block."
explainer_title: "Terminal Strip Architecture: Internal vs. Field & Comb Jumpers"
explainer_caption: "**Center bridge shafts never consume wire clamps:** Comb jumpers bridge common potentials across terminal blocks, stay out of wire cut lists, and roll automatically onto the BOM with end clamps and end plates."
screenshot_image: "/images/tutorial/tut-04-terminal-strips.png"
screenshot_webp: "/images/tutorial/tut-04-terminal-strips.webp"
screenshot_alt: "KlemCAD full Terminal Strip Editor showing TB_CTRL with Feed-through, Multi-level, Fuse holder, and Ground PE positions, internal panel vs external field wiring, line-side comb jumper JMP 1-3 L1, and inline editable labels."
screenshot_title: "KlemCAD Terminal Strip Editor (/view/terminals)"
screenshot_caption: "**Internal panel vs. external field on one line:** Edit terminal labels inline, add side-aware comb jumpers, and chain shared nets without exceeding per-clamp conductor limits."
screenshot_source: 'scripts/capture_e2e_screenshots.spec.mjs :: "7. Tutorial 04: Full Terminal Strip Editor (/view/terminals)" :: fixtures/m3-terminal-strips/multi_level_tb.ecad'
live_editor_klem: "/samples/panels/terminal-strip-jumpers.klem"
live_editor_label: "Open Bridged Terminal Strip Panel in Live Editor"
live_editor_preview: "backplate"
live_editor_split: "36,48"
live_editor_note: "Opens in 2D Backplate view showing bridged +24VDC/0V terminal strips (bridge statements), zero double-landed clamps, and separated actuator terminals."
related_tutorial: "/tutorial/04-terminals-and-bench-mode/"
related_tutorial_title: "Walkthrough: Terminal Strips, Jumpers & Labels"
sample_url: "/samples/klemcad-sample-phoenix-labels.csv"
sample_label: "Download Sample Phoenix Labels CSV"
cta_heading: "Ditch manual Excel terminal schedules and clamp-count guesswork"
cta_body: "KlemCAD Pro Shop ($399 Founding Launch, reg. $499 at v1.0, or $1,999 Shop Team for 5+ seats with 1 year of updates and phone support) tracks multi-level blocks, side-aware comb jumpers, BOM accessories, and direct Brady, Phoenix Contact, and Weidmüller label exports."
cta_button: "Buy KlemCAD Pro Shop ($399 Founding Launch)"
cta_url: "https://klemcad.com/#buy-pro"
faq_1_q: "Do comb jumpers consume a terminal wire clamp or show up on the wire cut list?"
faq_1_a: "No. Plug-in comb jumpers (such as Phoenix Contact FBS bridge bars) sit in the terminal block's dedicated center bridge shaft. KlemCAD excludes them from per-clamp conductor limits and wire cut lists while rolling them onto the BOM alongside end clamps and end plates."
faq_2_q: "How does KlemCAD prevent a comb jumper from shorting across a fuse holder or disconnect block?"
faq_2_a: "Every terminal jumper records its exact position range, level, and side (Internal, External, or Common). On fuse holders and knife-disconnect blocks, line-side internal jumpers bridge only the supply side without bridging across the fuse or switch."
faq_3_q: "Can KlemCAD export terminal strip data to Phoenix Contact PROJECT complete and label printers?"
faq_3_a: "Yes. From the File / Export menu you can export terminal rail assemblies (positions, labels, and jumpers) for Phoenix Contact PROJECT complete alongside formatted wire and device label CSVs for Brady, Phoenix Contact, and Weidmüller printers."
draft: false
neon_reviewed: true
---

Most 10-to-50-person panel shops still maintain terminal strip schedules in Excel or hand-edited CAD tables. Every time a customer adds two proximity sensors or a fused solenoid output, somebody inserts a row, renumbers positions 14 through 42 by hand, forgets to add an extra 3-pole comb jumper to the BOM, and accidentally leaves three 16 AWG wires assigned to a clamp rated for two.

Those small mistakes do not look dramatic in the drawing office, yet they show up as slow, frustrating pauses on the bench: missing end plates, wrong terminal marker strips, unrated double-landed or over-stuffed clamps that fail UL 508A / CSA C22.2 No. 14 pull inspection, and bogus 40 mm "jumper wires" cluttering the wire cut list.

## Three terminal-block headaches spreadsheets cannot model properly

A modern industrial terminal rail is rarely just a row of single-level feed-through blocks:

1. **Comb jumpers live in center bridge shafts, not wire clamps:** A plug-in bridge bar (such as a Phoenix Contact `FBS 3-5`) connects positions 1 through 3 electrically without occupying a single wire clamp and without needing any cut wire. Modeling a jumper as a fake wire pollutes cut lists and triggers false clamp-capacity errors.
2. **Fuse holders and knife disconnects are directional:** Putting a comb jumper on the supply (line) side of a bank of fused terminal blocks distributes `+24VDC` cleanly to four field loads. Putting a jumper across the wrong side bridges straight past the fuse and defeats overcurrent protection.
3. **Multi-level blocks and field separation:** A 2-level or 3-level sensor block carries `+24V`, `0V`, and signal on separate decks. Keeping **Internal (Panel)** connections cleanly separated from **External (Field)** connections is what stops wiremen from landing a field cable on the PLC side of the strip.

## How KlemCAD models terminal strips, jumpers, and wire chaining

KlemCAD is a **native, standalone desktop ECAD app (no AutoCAD runtime required)** with a dedicated Terminal Strip Editor (`/view/terminals`) wired straight into electrical checks, BOM roll-up, and label exports:

- **Typed terminal blocks:** Model `Feed-through`, `Multi-level`, `Ground (PE)`, `Fuse holder`, and `Knife disconnect` blocks with explicit `Internal (Panel)` and `External (Field)` pin sides tied directly to each device's Panel vs. Field location.
- **Side-aware comb jumpers (`ERC-007` + electrical checks):** Define multi-pole comb jumpers by start position, end position, level, side (`Internal`, `External`, or `Common`), and part number. KlemCAD propagates electrical continuity across feed-through blocks and jumpers (keeping fuse/disconnect sides isolated!), catches shorts between distinct nets or PE-to-non-PE (`ERC-002`), and flags invalid jumper ranges (`ERC-007`).
- **Automatic accessory BOM roll-up:** Comb jumpers, end clamps, and end plates roll straight onto the purchasing BOM under their real part numbers without ever appearing in the wire cut list.
- **Point-to-point wire chaining:** Shared `+24VDC` or `0V` nets often fan out to ten devices. Clicking **Chain Net** converts a logical net into clean point-to-point wire connections respecting each terminal's maximum conductor clamp count (`ERC-004`), prompting for a bridged terminal strip when fanout exceeds clamp capacity.

[[SCREENSHOT]]

## Direct printer exports without re-keying terminal tags

Once your terminal labels are numbered inline (edit a tag and press `Tab` with full `Ctrl+Z` undo), export straight from the **File / Export** menu in KlemCAD to your shop hardware:

- **Label printer CSVs (wire-end and device tags)** formatted for **Brady**, **Phoenix Contact**, and **Weidmüller** marking systems (test-import a real [sample Phoenix Contact CSV](/samples/klemcad-sample-phoenix-labels.csv) or [sample Brady CSV](/samples/klemcad-sample-brady-labels.csv) right now).
- **Phoenix Contact PROJECT complete** rail assembly handoff exports (positions, strip labels, and comb jumpers).
- **Graphical Terminal Strip Diagrams** embedded automatically inside your multi-page Vector PDF drawing package.

## Payback math and Day-1 adoption

Eliminating 1.5 to 2 hours of manual Excel terminal numbering, label re-typing, and missing-jumper BOM fixes per cabinet saves $150 to $200 per build, paying back **KlemCAD Pro Shop ($399 Founding Launch, reg. $499 at v1.0)** in 3 panels (or equip 5+ engineers with **Shop Team at $1,999** including 1 year of updates and phone support).

To try it without migrating your existing schematics, import a recent job's BOM and wire list CSV via the [sidecar CSV workflow](/blog/audit-control-panel-without-switching-ecad/), organize your terminal rail in [Lesson 04: Terminals & Bench Mode](/tutorial/04-terminals-and-bench-mode/), and pair it with our [$0/station tablet Bench Mode](/blog/tablet-bench-mode-zero-dollar-station/) (or compare [KlemCAD vs. SEE Electrical](/compare/see-electrical/)).
