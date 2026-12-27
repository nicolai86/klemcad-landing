---
title: "The Weakest-Link SCCR Trap in UL 508A and CSA C22.2 No. 286 Panels"
seo_title: "UL 508A & CSA C22.2 No. 286 Weakest-Link SCCR Guide | KlemCAD"
slug: "weakest-link-sccr-ul-508a-csa-c22-2-no-286"
date: "2026-12-24"
description: "See how one 5 kA or unverified power component caps a 65 kA panel nameplate under UL 508A Supplement SB and CSA C22.2 No. 286, and how to fix it early."
category: "CSA & UL 508A"
standards: "CSA C22.2 No. 286, CSA C22.2 No. 14, UL 508A Supplement SB"
keywords: "UL 508A SCCR calculation, CSA C22.2 No. 286 SCCR, Table SB4.1 default SCCR, UL 508A Supplement SB, SB4.3.1 transformer, control panel nameplate SCCR"
reading_time: "7 min read"
author: "Raphael Randschau"
explainer_image: "/images/blog/weakest-link-sccr-explainer.jpg"
explainer_alt: "Technical circuit tree diagram showing a 65 kA main feeder supplying three branch circuits where one unverified 5 kA auxiliary component drags the overall control panel SCCR nameplate down to 5 kA, alongside a protected branch showing upstream current-limiting protection."
explainer_title: "Weakest-Link SCCR Propagation in a Control Panel"
explainer_caption: "**One weak power component sets the ceiling:** Without an evaluated upstream current-limiting device or tested series combination, a single 5 kA power-circuit component pulls the entire panel SCCR down to 5 kA."
screenshot_image: "/images/blog/screen-weakest-link-sccr.png"
screenshot_webp: "/images/blog/screen-weakest-link-sccr.webp"
screenshot_alt: "KlemCAD Live Editor flagging a weakest-link SCCR fault (1 error, SCCR 5 kA) where a single 5 kA legacy manual starter caps a 65 kA 480Y/277V control panel, alongside live 2D schematic and 3D enclosure views."
screenshot_title: "Live Weakest-Link SCCR Fault (SCCR-002) in the Browser"
screenshot_caption: "**One 5 kA starter caps a 65 kA cabinet:** Even with an ABB OS60GJ03 UL 98 Class J main disconnect, 65 kA Type F main starter, and UL 508A SB4.3.1 control transformer, one 5 kA auxiliary starter pulls the panel down to 5 kA until upgraded."
screenshot_source: 'KlemCAD Live Editor headless capture :: public/samples/panels/weakest-link-sccr-before.klem'
live_editor_before_klem: "/samples/panels/weakest-link-sccr-before.klem"
live_editor_before_label: "Before: 5 kA Weakest-Link Fault (SCCR-002)"
live_editor_klem: "/samples/panels/weakest-link-sccr.klem"
live_editor_label: "Fixed: Verified 65 kA @ 480Y/277V Panel"
live_editor_split: "36,48"
live_editor_note: "Compare the 5 kA legacy starter fault against the 65 kA Siemens Type E MSP upgrade live in your browser."
related_tutorial: "/tutorial/07-pdf-packages-and-safety-gate/"
related_tutorial_title: "Walkthrough: Inspector PDF Packages & Safety Gate"
sample_url: "/samples/klemcad-sample-inspector-package.pdf"
sample_label: "Download Real Sample Inspector PDF"
cta_heading: "Generate traceable SCCR workbooks before your next UL 508A or CSA inspection"
cta_body: "Own KlemCAD Pro Shop ($399 Founding Launch, reg. $499 at v1.0, or $1,999 Shop Team for 5+ seats with 1 year of updates and direct phone support) to catch orphaned power devices and 5 kA bottlenecks live, then export English or French PDF compliance workbooks straight from your local .ecad file."
cta_button: "Buy KlemCAD Pro Shop ($399 Founding Launch)"
cta_url: "https://klemcad.com/#buy-pro"
faq_1_q: "Why does one 5 kA component lower an entire UL 508A control panel's SCCR?"
faq_1_a: "Under UL 508A Supplement SB and CSA C22.2 No. 286, the overall panel SCCR is limited by the lowest-rated component in the power circuit unless that branch is protected by a qualifying current-limiting feeder device (SB4.3.2 or SB4.3.3), a tested series combination, or an isolating transformer (SB4.3.1)."
faq_2_q: "Can a UL 1077 supplementary protector be used for branch-circuit SCCR protection?"
faq_2_a: "No. UL 1077 supplementary protectors are not rated for feeder or branch-circuit overcurrent protection. Branch and feeder protection require qualifying UL 489 circuit breakers or branch-rated fuses such as Class J or Class CC."
faq_3_q: "Does KlemCAD certify my panel for UL 508A or CSA C22.2 No. 286 automatically?"
faq_3_a: "No. KlemCAD generates traceable engineering calculation workbooks (weakest-link SCCR trace, IEC 60890 thermal budget, duct fill, and nameplate summary) to speed up engineer and AHJ inspection review, while formal certification remains with the certifying body and AHJ."
draft: false
neon_reviewed: true
---

You can spec a 65 kA main disconnect, 65 kA Class J fuses, and a 65 kA motor starter, and still walk away with a **5 kA control panel**. Under UL 508A Supplement SB and CSA C22.2 No. 286, the overall Short-Circuit Current Rating (SCCR) marked on your panel nameplate is governed by the lowest-rated component in the power circuit unless specific mitigation rules apply.

Inspectors know where to look first. When a panel arrives on site where available fault current is 22 kA or 35 kA and the panel nameplate reads 5 kA (or lacks supporting math altogether), the job stops cold until engineering reworks the feeder or proves a higher rating.

## How the weakest-link rule actually catches panel shops

In plain terms, determining panel SCCR follows a strict hierarchy across the power circuit (and any control circuits that are not isolated or limited per the standard):

1. **Every power-circuit component needs a documented SCCR.** That includes disconnects, circuit breakers, fuse holders, distribution blocks, busbars, contactors, overload relays, VFDs, soft starters, and power terminal blocks.
2. **Missing ratings default to low Table SB4.1 values, not to "pass".** Under UL 508A Table SB4.1 (and parallel CSA C22.2 No. 286 guidance), unmarked or generic power components fall back to low default ratings such as 5 kA (for example, generic motor controllers rated up to 50 hp or unmarked auxiliary devices such as overload relays and switches) or 10 kA for common power terminal blocks and distribution blocks unless listed with a higher rating.
3. **The lowest branch sets the overall panel rating.** If Branch A is 65 kA, Branch B is 65 kA, and Branch C feeds a small 24VDC power supply or supplementary heater contactor rated at 5 kA without qualifying upstream current-limiting protection, the panel's weakest link is 5 kA.

> **Note:** Automated tools assist engineering review and never replace formal UL 508A MTR/listing or CSA certification. Always confirm final ratings against the published standard editions and manufacturer combination-rating tables accepted by your authority having jurisdiction (AHJ).

## The four mistakes that trigger red tags at FAT and field inspection

Across small and mid-size panel shops, SCCR rejections almost always come from four preventable gaps:

| Common mistake | Why it happens on the floor | How to catch it early |
| --- | --- | --- |
| **Forgotten power distribution blocks or terminal blocks** | Engineer verifies the breaker and VFD, but misses a feeder distribution block rated 10 kA. | Require every power-circuit device in the BOM to carry a verified SCCR or explicit standard-table default. |
| **Orphaned power devices left out of the feeder tree** | A heater contactor, convenience transformer, or auxiliary tap gets added late and never linked back to the main feeder. | Flag any internal power-circuit device unreachable from the main feeder as an immediate error (`SCCR-001`). |
| **Misapplying supplementary protectors as branch protection** | A UL 1077 supplementary protector is placed where a UL 489 branch-circuit breaker or Class J/CC fuse is required for feeder or branch-circuit protection. | Distinguish branch-circuit OCPD ratings from supplementary protectors and verify feeder-circuit rules explicitly. |
| **Untraceable spreadsheets at inspection** | The nameplate says "65 kA", but nobody can show which datasheet, Class J fuse peak let-through (`Ip`), or tested combination justifies the number. | Export a single traceable SCCR workbook listing every component, its rating source, and the exact weakest link. |

## Raising a weak branch without redesigning the whole cabinet

When a single branch drags down your panel SCCR, engineers typically have three standards-compliant ways to fix it during design instead of on the shipping dock:

- **Use a manufacturer-tested series combination.** Many contactors, manual motor protectors, and VFDs carry a 5 kA standalone rating but achieve 65 kA or 100 kA when paired with a specified Class J fuse or specific molded-case circuit breaker listed in the manufacturer's short-circuit test chart.
- **Apply current-limiting feeder protection where permitted.** Under UL 508A Supplement SB (`SB4.3.3` and `Table SB4.2` for current-limiting Class CC, G, J, L, RK1, RK5, or T fuses; `SB4.3.2` for UL-Listed circuit breakers marked "current limiting"), a qualifying upstream device in the feeder circuit can protect downstream components when its peak let-through current (`Ip`) at the required fault level does not exceed the downstream component's SCCR (keeping in mind that feeder overcurrent devices themselves and branch-circuit OCPDs still must meet the full available fault current).
- **Move low-SCCR loads behind a qualifying control or isolating transformer.** Pure control circuits derived from a properly protected control transformer do not dictate the main power-circuit SCCR under UL 508A Supplement SB, and for secondary power or branch circuits fed by a power transformer with an isolated secondary rated 10 kVA or less, **UL 508A SB4.3.1** (and parallel CSA C22.2 No. 286 rules) limits downstream fault current via transformer impedance, provided the primary OCPD meets the full available fault current and secondary components meet the limited secondary fault level.

## Why fail-closed software matters for SCCR math

Many legacy drafting tools ignore SCCR altogether (see how KlemCAD stacks up in [KlemCAD vs. AutoCAD Electrical](/compare/autocad-electrical/) and [KlemCAD vs. SkyCAD Electrical](/compare/skycad-electrical/)) or let you type a nameplate rating into a title block with zero connection to the BOM. Even worse, spreadsheet calculators often skip rows with blank ratings, quietly turning an unverified 5 kA part into an invisible pass. If you want to test SCCR tracing on a finished job before switching drafting software, start with the [BOM and wire list sidecar audit workflow](/blog/audit-control-panel-without-switching-ecad/).

KlemCAD is built from scratch as a **native, standalone desktop tool (no AutoCAD runtime or vendor cloud portal required)** around published electrical standards and enforces a strict fail-closed rule:

- Every unverified component without a confirmed datasheet SCCR raises `SCCR-001` instead of silently passing.
- Any panel-internal power-circuit device that is not connected into the feeder hierarchy is flagged as an orphaned power device (`SCCR-001`) so late BOM additions never bypass the calculation.
- Core UL 508A Table SB4.1 reference defaults carry explicit standard and clause citations, while any custom or unverified table rows stay clearly tagged until verified by an engineer.

[[SCREENSHOT]]

## Walk into inspection with the trace in hand

When your panel is ready for FAT, CSA SPE-1000 field evaluation, or UL 508A shop inspection, KlemCAD includes the full **SCCR Weakest-Link Trace** and **Panel Nameplate Data Summary** directly inside the multi-page Vector PDF package (in English or French; see [Lesson 07: PDF Packages & Safety Gate](/tutorial/07-pdf-packages-and-safety-gate/) or [download a real sample inspector PDF](/samples/klemcad-sample-inspector-package.pdf)). Every single component in the power circuit is accounted for, the weakest link is called out clearly, and any missing nameplate entry prints as `UNSPECIFIED / ENGINEER TO VERIFY` instead of a silent guess.

## Try it on one job without switching your schematic tool

You do not need to migrate your existing AutoCAD Electrical or EPLAN templates to run a fail-closed SCCR trace. Export your BOM CSV and From/To Wire List CSV from a recent cabinet, load them into KlemCAD in 15 minutes, verify any flagged ratings against datasheets, and export the full inspector PDF workbook to compare against your hand calculations.

> **Takeaway:** Never wait for a customer spec sheet or field inspector to expose a 5 kA bottleneck. Trace every power-circuit device back to the main feeder while the panel is still in design, and lock production prints behind a zero-error release gate.
