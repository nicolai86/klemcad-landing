# KlemCAD Blog Post Ideas (`klemcad.com/blog`)

Editorial backlog derived from the v1.0 industrial control panel roadmap and written for independent panel shops (10 to 50 people), controls engineers, lead wiremen, and CNC/automation builders working to CSA C22.2 No. 14 / No. 286, UL 508A, NFPA 79, CEC/NEC, and IEC 60890.

## Editorial Rules

- **Zero em-dashes anywhere.** Use periods, commas, colons, or parentheses.
- **Plain-spoken shop-floor voice.** Write like an experienced controls engineer talking at the bench. Avoid marketing fluff or hype words.
- **BLUF (Bottom Line Up Front).** Put the concrete payoff in the first sentence of every post, heading, and section.
- **Zero internal software jargon.** Talk about shop outcomes (passing inspection, saving wiring hours, clean cutouts, zero annual seat lock-in), never internal implementation names.
- **Future-dated publishing:** Save posts as Markdown files in `blog/posts/YYYY-MM-DD-<slug>.md` with a `date: YYYY-MM-DD` frontmatter field. The generator (`scripts/build-blog.py`) only publishes posts whose `date` is on or before today (UTC) and `draft: false`. GitHub Actions rebuilds and deploys `public/` automatically once per day.

---

## Launch Batch (Drafted & Dated 2026-12-23 to 2026-12-27)

1. **Audit Your Next Control Panel Without Switching ECAD Software**
   - **Status:** Drafted (`2026-12-23`)
   - **Slug:** `audit-control-panel-without-switching-ecad`
   - **Audience:** Panel shop owners and controls leads using AutoCAD Electrical, EPLAN, or Excel.
   - **Payoff:** Export a BOM and From/To wire list CSV from an existing build, catch missing SCCR and watt-loss ratings immediately, check clearances, and generate 1:1 CNC cutouts and printer labels without changing your drafting workflow on Day 1.

2. **The Weakest-Link SCCR Trap in UL 508A and CSA C22.2 No. 286 Panels**
   - **Status:** Drafted (`2026-12-24`)
   - **Slug:** `weakest-link-sccr-ul-508a-csa-c22-2-no-286`
   - **Audience:** Controls engineers and inspectors preparing CSA C22.2 No. 286 and UL 508A submittals.
   - **Payoff:** Explain how one unverified power component or unmarked branch feeder drops a whole panel nameplate to 5 kA, why silent defaults fail in the field, and how a traceable SCCR trace gets AHJ sign-off on the first visit.

3. **Why Closed-Door Interference Still Ruins Finished Control Panels**
   - **Status:** Drafted (`2026-12-26`)
   - **Slug:** `closed-door-interference-control-panels`
   - **Audience:** Panel designers and CNC/fabrication leads punching NEMA 12 and 4X stainless doors.
   - **Payoff:** Catch HMI bezels, deep selector switches, wire ducts, and VFD front airflow zones crashing when the door latches shut, and export 1:1 layer-separated CNC cutout DXFs directly from placed parts.

4. **Tablet Bench Mode for $0 per Station: Ditching Highlighted Paper Wire Lists**
   - **Status:** Drafted (`2026-12-27`)
   - **Slug:** `tablet-bench-mode-zero-dollar-station`
   - **Audience:** Lead wiremen and shop floor supervisors.
   - **Payoff:** Replace highlighter pens and expensive per-station wiring licenses with a read-only shop tablet view (`/bench`) showing grouped gauge/color batches, exact cut lengths, ferrule specs, highlighted 3D/2D paths, and live multi-wireman checkoffs.

---

## Track 1: Passing CSA, UL 508A, NFPA 79 & IEC 60890 Inspection (Scheduled Dec 2026 to Jan 2027)

5. **NFPA 79 vs. CSA C22.2 No. 286 Wire Colors: Avoiding Rework on Cross-Border Builds**
   - **Status:** Scheduled (`2026-12-28`, Mon)
   - **Slug:** `nfpa-79-vs-csa-c22-2-no-286-wire-colors`
   - **Audience:** Canadian and US panel shops shipping cabinets across the border.
   - **Angle:** Practical bench reference on hot, neutral, `+24VDC`, `0V`, PE, and foreign-voltage interlock color rules, plus blocking label exports when conductor colors disagree with the active job standard.

6. **Auto-Sizing Panel Conductors Without Blindly Over-Gauging Everything**
   - **Status:** Scheduled (`2026-12-30`, Wed)
   - **Slug:** `auto-sizing-panel-conductors-ampacity-voltage-drop`
   - **Audience:** Controls engineers sizing motor feeders and control branches.
   - **Angle:** Combine 125% continuous load factors, 75 C / 90 C ampacity tables, ambient/bundling derating, and real 3D cut-length voltage drop while locking critical gauges manually.

7. **Stopping Duct-Fill and Bend-Radius Failures Before the Wireman Opens a Spool**
   - **Status:** Scheduled (`2027-01-01`, Fri)
   - **Slug:** `stopping-duct-fill-and-bend-radius-failures`
   - **Audience:** Panel designers and wiremen fighting crowded slotted ducts.
   - **Angle:** Why straight-line Manhattan estimates miss real wire length and hide jammed ducts, and how real lane packing and minimum bend-radius checks keep ducts under 40% fill.

8. **How to Pass a Technical Safety BC or CSA SPE-1000 Field Inspection Without Paperwork Panic**
   - **Status:** Scheduled (`2027-01-04`, Mon)
   - **Slug:** `pass-technical-safety-bc-csa-spe-1000-inspection`
   - **Audience:** Independent Canadian builders and OEM machinery exporters.
   - **Angle:** Exactly what field inspectors ask for at the enclosure door: nameplate FLA/SCCR math, IEC 60890 thermal proof, terminal strip documentation, and a single traceable PDF workbook where missing nameplate fields never get silently guessed.

---

## Track 2: Shop-Floor Productivity & Panel Architecture (Scheduled Jan 2027)

9. **Terminal Strip Jumpers, Multi-Level Blocks, and Fuse Holders: Stopping Manual Clamp Math**
   - **Status:** Scheduled (`2027-01-06`, Wed)
   - **Slug:** `terminal-strip-jumpers-multi-level-blocks-fuse-holders`
   - **Audience:** Panel designers and wiremen building dense control terminal rails.
   - **Angle:** Why spreadsheet terminal lists cause unrated double-landed clamps and accidental shorts across fused disconnects. Cover comb jumpers in center bridge shafts, point-to-point wire chaining, and direct exports for Brady, Phoenix Contact, and Weidmuller printers.

10. **Split-Cabinet Design: Keeping 480V VFD Noise Out of Your 24V PLC Cabinet**
    - **Status:** Scheduled (`2027-01-08`, Fri)
    - **Slug:** `split-cabinet-design-480v-vfd-noise-24v-plc`
    - **Audience:** Controls engineers building drive-and-PLC automation systems.
    - **Angle:** Separate dirty power bays from clean control enclosures with EMI-segregated interconnect conduits, cross-cabinet PE bonding, per-enclosure thermal budgets, separate CNC DXFs, and an inter-panel cable pull schedule.

11. **Why Your Panel Layout Software Should Never Guess Missing Datasheet Specs**
    - **Status:** Scheduled (`2027-01-11`, Mon)
    - **Slug:** `why-panel-software-should-never-guess-datasheet-specs`
    - **Audience:** Engineering leads evaluating CAD tools for compliance work.
    - **Angle:** Silent defaults (treating missing watt loss as 0 W or unknown SCCR as passing) hide liabilities until field inspection. Explain fail-closed verification badges and automatic `DRAFT / NOT FOR PRODUCTION` watermarks on unverified prints.

12. **Clean Schematics Without Modal Hell: Practical Habits for 11x17 Ladder Diagrams**
    - **Status:** Scheduled (`2027-01-13`, Wed)
    - **Slug:** `clean-11x17-ladder-schematics-without-modal-hell`
    - **Audience:** Controls engineers tired of clunky legacy drafting tools.
    - **Angle:** Automatic relay coil-to-contact maps, 1-to-many `+24VDC` off-page arrows, collapsible sheet groups, field boundary boxes, and revision clouds that stay in sync when a relay moves rungs.

---

## Track 3: Parametric Macros, PLC Sync & Upcoming Deep Dives

13. **Stop Redrawing the Same 480V VFD Feeder Eight Times**
    - **Status:** Scheduled (`2027-01-15`, Fri)
    - **Slug:** `parametric-circuit-macros-480v-vfd-feeders`
    - **Angle:** Parametric circuit macros that stamp a complete motor feeder from a power/voltage table while picking the matching breaker, contactor, VFD, and wire gauge plus SCCR feeder connection automatically.

14. **Ending Spreadsheet Drift Between Control Schematics and TIA Portal / Studio 5000**
    - **Status:** Scheduled (`2027-01-18`, Mon)
    - **Slug:** `sync-control-schematics-tia-portal-studio-5000`
    - **Angle:** Split PLC schematic blocks paired with bidirectional AutomationML (`.aml`) and Rockwell `.L5X` diff sync so panel drawings and PLC tag tables match through commissioning.

15. **Swapping an Out-of-Stock Contactor or VFD Without Rewiring Half Your Drawing** *(Target: M5b)*
    - **Angle:** Guided part replacement with pin-by-pin reassignment (`L1/L2/L3` to `R/S/T`) that keeps every wire, net, terminal strip link, and schematic symbol intact in one undoable step.

16. **Rear-of-Backplate Wiring for Compact CNC and OEM Cabinets (With Auto CNC Grommet Cutouts)** *(Target: M6a)*
    - **Angle:** Using a standoff subpanel as a steel EMI shield, routing 480V motor feeders behind the plate while keeping 24V control wires in front ducts, and exporting automatic CNC pass-through hole/slot cutouts plus bulkhead connector patterns (AMP CPC, Harting, M12).

17. **Beyond "Throw a Bigger Fan on It": Sizing Cabinet Cooling, Thermal Plumes, and PSU Derating** *(Target: M6b)*
    - **Angle:** Why a single average cabinet temperature misses the hot plume rising from a VFD into a PLC or power supply. Cover intake/exhaust cutout placement, filter fouling, PSU high-temp/altitude derating, and capacitor service life.

18. **Why We Charge One-Time Offline Licensing Instead of a $5,000/Year Seat Tax** *(Target: M6d + M7)*
    - **Angle:** Break down what independent panel shops actually spend over five years on per-seat subscriptions vs. offline perpetual licensing with zero cloud lock-in.

---

## Track 4: v1.1 Industrial OT Networks, Bayed MCC Lineups & Marshalling Cabinets

19. **Stop Tracking Panel IP Addresses, PoE Budgets, and RS-485 Termination in Three Different Spreadsheets** *(Target: v1.1)*
    - **Slug:** `industrial-ot-network-ip-poe-iolink-rs485-panel-audit`
    - **Audience:** Controls engineers and commissioning techs building EtherNet/IP, PROFINET, Modbus TCP/RTU, IO-Link, and BACnet MS/TP cabinets.
    - **Angle:** Catch duplicate VLAN IPs, subnet/gateway typos, switch port over-subscription, IEEE 802.3af/at/bt PoE overloads, IO-Link Class A vs. Class B auxiliary power limits (20 m cap), and missing RS-485 120 ohm end-of-line resistors directly from your panel design, and export an OT topology diagram (SVG, DXF, PDF) plus a clean IP/port CSV for FAT handover.

20. **Bayed Multi-Section MCC Lineups: Shared Busbars, Wall Cutouts, and IEC 60890 Thermal Reality** *(Target: v1.1)*
    - **Slug:** `bayed-mcc-enclosures-ul508a-busbars-iec60890-thermal`
    - **Audience:** Panel shops fabricating 2-bay to 6-bay industrial control suites and motor control centers.
    - **Angle:** Why treating two bolted-together enclosures as standalone cabinets overstates passive cooling capacity under IEC 60890 (joined side walls dissipate zero heat), how UL 508A section 28.3.2 caps uninsulated copper busbars at 1,000 A/sq in (1.55 A/mm2), and how synchronized left/right wall pass-through cutouts stop CNC sheet-metal mismatches before cutting steel.

21. **Marshalling Cabinets Without Tedious Terminal Math: Auto-Laying Out Field and PLC Strips With 20% Spare Capacity** *(Target: v1.1)*
    - **Slug:** `marshalling-cabinet-field-plc-terminal-layout-spare-capacity`
    - **Audience:** System integrators and water/oil-and-gas panel builders separating field cables from PLC racks.
    - **Angle:** How to size paired field (`XF`) and PLC (`XP`) marshalling rails with guaranteed spare terminal capacity, verify DIN rail space before ordering hardware, and print matched terminal strip schedules and wire labels directly from the enclosure model.

---

## Track 5: v1.2 Process Instrumentation (ISA-5.4) & Hazardous Locations (HazLoc)

22. **4-20 mA Loop Voltage Budgets: Why Zener Diode Drops and Active Isolators Break Field Loops** *(Target: v1.2)*
    - **Slug:** `4-20ma-loop-voltage-budgets-zener-diode-active-isolators`
    - **Audience:** I&C engineers and panel shops building water, wastewater, and chemical process skids.
    - **Angle:** Walk through the exact 21.5 mA NAMUR NE43 burnout math for 2-wire passive diode-return Zener barriers (like the MTL7787+ 0.9 V drop), active galvanic isolators (using loaded field output voltage, never open-circuit Uo), and 4-wire transmitters, plus HART 250 ohm minimums and single-ended shield grounding so loops commission on the first power-up.

23. **Intrinsic Safety Entity Checks Without Spreadsheet Roulette (Including the 50% Simultaneous Limit)** *(Target: v1.2)*
    - **Slug:** `intrinsic-safety-entity-checks-50mm-separation-light-blue`
    - **Audience:** Controls engineers and inspectors signing off UL 698A, CSA C22.2 No. 213, and IEC 60079-14 panels.
    - **Angle:** Show why verifying all five entity inequalities (Uo/Io/Po/Co/Lo vs. Ui/Ii/Pi/Ci/Li) is only half the job: cover the IEC 60079-14 section 16.2.4.2 simultaneous Ci/Li 50% rule, mandatory less-than-1-ohm passive Zener grounds (NEC 504.50), 50 mm 3D separation between IS and non-IS terminals, dedicated light-blue wire identification (NEC 504.80(C)), and why defaulting missing cable pF/m hides real ignition risk.

24. **NFPA 496 Purge and Pressurization Cabinets: Avoiding Red-Tag Findings on Class I and II Panels** *(Target: v1.2)*
    - **Slug:** `nfpa-496-purge-pressurization-type-x-y-z-enclosures`
    - **Audience:** Panel builders quoting oil-and-gas, paint-booth, and grain/metal-dust enclosures.
    - **Angle:** Explain Type Z vs. Type Y vs. Type X interlock rules in plain shop-floor terms, why the purge controller must always be rated for the unreduced outside area, why Class II Group E metal dust requires 125 Pa instead of 25 Pa, how to verify 4x gross internal volume exchange time before cutting steel, and how to export an engraved HazLoc nameplate DXF alongside 1-loop-per-page ISA-5.4 loop sheets.

---

## Track 6: v1.3 Pneumatic & Fluid-Power Hybrid Panels

25. **Hybrid Electro-Pneumatic Panels: Stopping Valve Islands and PLC I/O Lists From Drifting Apart** *(Target: v1.3)*
    - **Slug:** `hybrid-electro-pneumatic-valve-islands-plc-io-sync`
    - **Audience:** Controls engineers and packaging/machine builders integrating Festo, SMC, or Parker manifolds with PLC cabinets.
    - **Angle:** Walk through tying every solenoid station, double-solenoid A/B coil, cylinder reed switch, and IO-Link master port directly to the panel wire list and coil voltage check, catching mismatched 24 VDC vs. 120 VAC coils, duplicate DO channels, and un-plugged spare stations before build day, and printing one ISO 1219 manifold sheet (SVG, DXF, PDF) plus schedule CSV from the same project file.

26. **ISO 13849-1 Cat 3 Safe-Exhaust Dump Valves: Why Single-Channel Wiring Fails Safety Sign-Off** *(Target: v1.3)*
    - **Slug:** `iso-13849-1-cat-3-safe-exhaust-dump-valve-edm-wiring`
    - **Audience:** Machine safety engineers, packaging OEMs, and commissioning leads.
    - **Angle:** Explain in plain bench language why a Cat 3 / PLd-e safe-exhaust dump valve needs dual independent safety-class output wires to separate terminals, a safety-rated EDM spool feedback device (not a standard PLC input), and real continuity verification before shipping a press, palletizer, or pick-and-place cell.

27. **Bolted Bulkhead Air Manifolds: Keeping Push-to-Connect Tubing Clear of DIN Rails and CNC Cutouts** *(Target: v1.3)*
    - **Slug:** `bolted-bulkhead-air-manifolds-cnc-cutouts-bend-radius`
    - **Audience:** Mechanical/controls designers and sheet-metal fabrication leads cutting hybrid cabinets.
    - **Angle:** Show why drilling individual tube ports in thin enclosure air fails on the shop floor compared to one bolted manifold plate (inset pass-through plus four M5 corner mounting holes), how a 4x tube OD inward keep-out prism stops kinked polyurethane bundles from crashing into DIN rails or ducts, and how blocking door-mounted bulkheads avoids hinge-fatigue leaks.

28. **FRL Condensate Zones and Coil Heat Inside Sealed Cabinets** *(Target: v1.3)*
    - **Slug:** `frl-condensate-splash-zones-solenoid-coil-thermal-budget`
    - **Audience:** Automation builders sealing valve islands and air-prep units inside NEMA 12 or 4X enclosures.
    - **Angle:** Cover why mounting a filter-regulator-lubricator directly above a VFD, power supply, or PLC creates avoidable moisture failures, how simultaneous energized solenoid coil wattage eats into sealed-cabinet thermal headroom (default 25 W budget warning), and how pressure-band plus diversity-factored air flow math prevents starved actuators on peak machine cycles.
