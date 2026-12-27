---
title: "Auto-Sizing Panel Conductors Without Blindly Over-Gauging Everything"
seo_title: "Auto-Size Panel Wire Gauges: Ampacity & V-Drop | KlemCAD"
slug: "auto-sizing-panel-conductors-ampacity-voltage-drop"
date: "2026-12-30"
description: "Stop guessing wire gauges or failing inspection on undersized VFD feeders. Size panel wires by 125% continuous load, derated ampacity, and 3D cut-length V-drop."
category: "CSA & UL 508A"
standards: "CSA C22.2 No. 286, UL 508A, NFPA 79, CEC / NEC"
keywords: "control panel wire sizing, UL 508A Table 28.1 ampacity, NFPA 79 wire gauge, 125 percent continuous load, panel voltage drop calculation, AMP-002"
reading_time: "7 min read"
author: "Raphael Randschau"
explainer_image: "/images/blog/auto-sizing-panel-conductors-explainer.jpg"
explainer_alt: "Technical blueprint pipeline showing load FLA times 125 percent, 75 C ampacity ambient and bundling derating, and 3D routed cut-length voltage drop feeding a deterministic gauge solver that outputs an auto-sized pass gauge alongside a manually locked gauge."
explainer_title: "Automatic Control Panel Wire-Gauge Sizing Pipeline"
explainer_caption: "**Right-size every conductor without fighting locked shop standards:** Combine 125% continuous load, 75 C terminal ampacity derating, real 3D cut length, and terminal clamp limits while locking critical gauges manually."
screenshot_image: "/images/tutorial/tut-03-ampacity-autosize.png"
screenshot_webp: "/images/tutorial/tut-03-ampacity-autosize.webp"
screenshot_alt: "KlemCAD highlighting undersized wire W006 carrying 17.5 A against a 15.0 A derated ampacity over 1252 mm, showing AMP-002 error, Recommended Gauge 8 AWG, locked 10 AWG wires, and one-click Auto-Size button."
screenshot_title: "Live Ampacity Fault (AMP-002), Locked Gauges & Auto-Size"
screenshot_caption: "**Pin the gauges you never want touched:** Locked 10 AWG feeders stay fixed while one-click Auto-Size resizes unlocked wires (upsizing undersized wire W006 and trimming over-gauged runs) to pass ampacity and voltage drop."
screenshot_source: 'scripts/capture_e2e_screenshots.spec.mjs :: "6. Tutorial 03: Ampacity Fault (AMP-002), Locked Gauges & Auto-Size" :: fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad'
live_editor_before_klem: "/samples/panels/auto-sizing-conductors-before.klem"
live_editor_before_label: "Before: Undersized 14 AWG VFD Feeder (6x AMP-002)"
live_editor_klem: "/samples/panels/auto-sizing-conductors.klem"
live_editor_label: "Fixed: Right-Sized 10 AWG Feeder (0 Errors)"
live_editor_split: "36,48"
live_editor_note: "4.0 kW / 5 HP PowerFlex 525 (13.8 A input, 48 C internal temp): compare undersized 14 AWG firing 6x AMP-002 against right-sized 10 AWG passing live."
related_tutorial: "/tutorial/03-3d-routing-and-wire-sizing/"
related_tutorial_title: "Walkthrough: 3D Routing & Auto Wire-Gauge Sizing"
sample_url: "/samples/klemcad-sample-wire-cut-list.csv"
sample_label: "Download Real Sample Cut List CSV"
cta_heading: "Eliminate undersized feeders and bloated ducts on every panel"
cta_body: "KlemCAD Pro Shop ($399 Founding Launch, reg. $499 at v1.0, or $1,999 Shop Team for 5+ seats with 1 year of updates and phone support) checks derated ampacity, real 3D voltage drop, and terminal clamp capacity live, then auto-sizes unlocked wires in one click."
cta_button: "Buy KlemCAD Pro Shop ($399 Founding Launch)"
cta_url: "https://klemcad.com/#buy-pro"
faq_1_q: "What basis temperature does KlemCAD use for internal control panel wire ampacity derating?"
faq_1_a: "KlemCAD computes per-enclosure basis temperature as the maximum of your project's max ambient temperature and the enclosure's predicted passive internal temperature from the IEC 60890 thermal check, then applies NEC Table 310.15(B)(1) ambient correction."
faq_2_q: "Will Auto-Size overwrite wire gauges that my shop standard locks to 14 AWG or 10 AWG?"
faq_2_a: "No. Clicking the padlock icon on any wire locks its gauge so Auto-Size only adjusts unlocked wires while keeping your manual gauge overrides untouched."
faq_3_q: "What if a motor or feeder load is missing its FLA or OCPD trip rating?"
faq_3_a: "KlemCAD fails closed with an AMP-001 diagnostic instead of assuming 0 A, so unrated power circuits cannot quietly pass ampacity checks."
draft: false
neon_reviewed: true
---

Many panel shops swing between two costly habits when picking conductor gauges: either they eyeball wire sizes off an old print and get caught at FAT with an undersized VFD feeder, or they blindly bump every branch circuit up two AWG sizes "just to be safe."

Blindly over-gauging is not free. Jumping from 14 AWG to 10 AWG across 25 branch leads buys noticeably more copper, forces larger ferrules and terminal blocks, eats up wire duct cross-section fast, and makes tight bend radii inside compact enclosures much harder for the wireman to land cleanly.

## Four real-world factors that decide the right panel wire gauge

Sizing a control panel conductor accurately under **UL 508A Table 28.1**, **NFPA 79-2024 Table 12.5.1**, **CSA C22.2 No. 286**, and **CEC / NEC** is not just looking up one column of 75 C copper ampacity:

1. **Design current and 125% continuous load:** Motor branch circuits and continuous loads apply a `125%` sizing factor (alongside upstream overcurrent protective device ratings), so a 14 A motor load demands a conductor rated for at least 17.5 A after derating.
2. **Real internal enclosure temperature, not shop-floor ambient:** NEC Table 310.16 and NFPA 79-2024 Table 12.5.1 assume a 30 C ambient baseline (and UL 508A Table 28.1 assumes up to 40 C ambient). A NEMA 12 cabinet sitting in a 35 C plant with two VFDs inside easily reaches 45 C to 50 C internal air temperature, exceeding both baselines and requiring ambient derating (NEC Table 310.15(B)(1) / CEC equivalent).
3. **Wireway and conduit bundling derating:** Packing more than 30 current-carrying conductors in a wireway (NEC 376.22(B) for metal wireways, which KlemCAD applies to panel wire ducts) or more than 3 current-carrying conductors in an inter-panel conduit (NEC Table 310.15(C)(1)) cuts allowable ampacity sharply.
4. **Voltage drop and physical terminal clamp limits:** A long 24VDC control run or multi-cabinet analog feed can pass ampacity yet fail a 3% branch voltage-drop target over its real 3D routed path. Conversely, upsizing a wire too far can exceed the device terminal clamp's maximum accepted wire gauge.

## How KlemCAD sizes wires deterministically (and respects manual locks)

KlemCAD is a **native, standalone ECAD tool (no AutoCAD runtime required)** that ties thermal calculations, 3D wire routing, and ampacity checks together in one loop:

- **Coupled enclosure basis temperature:** After computing your enclosure's predicted internal temperature under IEC 60890, KlemCAD sets the wire sizing basis temperature to the higher of your specified max ambient and the cabinet's predicted internal temperature.
- **Real 3D routed length for voltage drop:** Instead of guessing cable lengths, KlemCAD evaluates DC / single-phase and three-phase voltage drop (default 3% branch limit) using the actual 3D duct-routed cut length and 75 C stranded copper DC resistance (NEC Chapter 9 Table 8).
- **Fail-closed on missing load data (`AMP-001`):** If a power load is missing its rated FLA or upstream OCPD rating, KlemCAD flags `AMP-001` instead of silently assuming `0 A`.
- **Undersized wire detection (`AMP-002`) + one-click Auto-Size:** Every undersized wire is highlighted in 2D, 3D, and the Wire List with its exact design current, derated ampacity, and recommended gauge. Clicking **Auto-Size** resizes every unlocked wire (upsizing undersized leads and trimming over-gauged runs) to the smallest gauge that satisfies ampacity, voltage drop, and both endpoint terminal clamp min/max ranges.
- **Per-wire manual locks:** Click the padlock icon beside any wire you want fixed (for example, keeping main distribution feeds at 10 AWG per shop standard). Auto-Size leaves locked gauges untouched, and full `Ctrl+Z` undo lets you compare before and after immediately.

[[SCREENSHOT]]

## Payback math: avoiding one feeder re-pull and saving copper every build

Re-pulling undersized 3-phase motor feeders on a wired cabinet after an inspector or engineer catches the derating mistake easily eats 3 to 5 hours of bench rework ($300 to $500 in labor plus scrapped copper and lugs). Catching that mistake on even one job pays back **KlemCAD Pro Shop ($399 Founding Launch, reg. $499 at v1.0)** while keeping duct fill lower on every panel that follows.

## Try wire sizing on a finished job without switching CAD suites

Compare how KlemCAD's live ampacity checks stack up against 2D-only drafting in [KlemCAD vs. AutoCAD Electrical](/compare/autocad-electrical/). To test it on one of your own builds in 15 minutes, import your existing BOM and wire list CSV via the [sidecar CSV workflow](/blog/audit-control-panel-without-switching-ecad/), run [Lesson 03: 3D Routing & Wire Sizing](/tutorial/03-3d-routing-and-wire-sizing/), and inspect a real exported [millimeter wire cut list CSV](/samples/klemcad-sample-wire-cut-list.csv) straight from KlemCAD.
