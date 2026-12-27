/* KlemCAD Live Editor: Self-contained offline Assembly Bench HTML generator. */
(function () {
  "use strict";

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeJsonForScript(obj) {
    return JSON.stringify(obj)
      .replace(/</g, "\\u003c")
      .replace(/>/g, "\\u003e")
      .replace(/&/g, "\\u0026")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  }

  function wireColorName(hex) {
    const lc = String(hex || "").toLowerCase();
    switch (lc) {
      case "#1f2937": case "#111827": case "#000000": return "BLK";
      case "#dc2626": case "#ef4444": return "RED";
      case "#2563eb": case "#3b82f6": return "BLU";
      case "#f1f5f9": case "#ffffff": case "#e2e8f0": return "WHT";
      case "#60a5fa": return "WHT/BLU";
      case "#16a34a": case "#22c55e": return "GRN/YEL";
      case "#ea580c": case "#f97316": return "ORG";
      case "#64748b": case "#94a3b8": return "GRY";
      case "#eab308": case "#facc15": return "YEL";
      case "#92400e": return "BRN";
      default: return "BLK";
    }
  }

  function ferruleInfo(gauge, isTwin) {
    const g = String(gauge || "18 AWG").toUpperCase().replace(/\s+/g, "");
    let strip = "8 mm";
    let ferrule = "Insulated ferrule";
    if (g.includes("10")) { strip = "12 mm"; ferrule = "10 AWG / 6 mm² ferrule"; }
    else if (g.includes("12")) { strip = "12 mm"; ferrule = "12 AWG / 4 mm² ferrule"; }
    else if (g.includes("14")) { strip = "10 mm"; ferrule = "14 AWG / 2.5 mm² ferrule"; }
    else if (g.includes("16")) { strip = "10 mm"; ferrule = "16 AWG / 1.5 mm² ferrule"; }
    else if (g.includes("18")) { strip = "8 mm"; ferrule = "18 AWG / 1.0 mm² ferrule"; }
    else if (g.includes("20")) { strip = "8 mm"; ferrule = "20 AWG / 0.75 mm² ferrule"; }
    else if (g.includes("22")) { strip = "7 mm"; ferrule = "22 AWG / 0.5 mm² ferrule"; }
    else if (g.includes("24")) { strip = "6 mm"; ferrule = "24 AWG / 0.25 mm² ferrule"; }
    return {
      stripLen: strip,
      ferrule: isTwin ? ferrule + " (Twin ferrule)" : ferrule,
    };
  }

  function normalizeBenchData(evalResult) {
    const enc = (evalResult && evalResult.enclosure) || {
      id: "PANEL", w_mm: 600, h_mm: 800, d_mm: 260, standoff_mm: 0, nema: "NEMA 12", material: "Painted Steel",
    };
    const sch = (evalResult && evalResult.schematic) || {};
    const s3 = (evalResult && evalResult.scene3d) || {};
    const stats = (evalResult && evalResult.stats) || {};
    const diagnostics = Array.isArray(evalResult && evalResult.diagnostics) ? evalResult.diagnostics : [];

    const shieldMap = new Map();
    for (const cs of sch.cable_shields || []) {
      shieldMap.set(cs.cable_id, cs.pe_tag);
    }

    const cutoutMap = new Map();
    for (const c of s3.cutouts || []) {
      const desc = c.shape === "circle"
        ? "Ø" + c.w + " mm (" + c.surface + ")"
        : c.w + "×" + c.h + " mm (" + c.surface + ")";
      cutoutMap.set(c.tag, desc);
    }

    // Count shared device.pin terminations for automatic Twin Ferrule annotation.
    const pinCount = new Map();
    for (const rw of s3.wires || []) {
      const fp = (rw.from_tag || "") + "." + (rw.from_pin || "");
      const tp = (rw.to_tag || "") + "." + (rw.to_pin || "");
      if (rw.from_tag && rw.from_pin) pinCount.set(fp, (pinCount.get(fp) || 0) + 1);
      if (rw.to_tag && rw.to_pin) pinCount.set(tp, (pinCount.get(tp) || 0) + 1);
    }

    const wires = [];
    for (const rw of s3.wires || []) {
      const pts3 = Array.isArray(rw.points) ? rw.points : [];
      const fromTag = rw.from_tag || "";
      const fromPinRaw = rw.from_pin || "";
      const toTag = rw.to_tag || "";
      const toPinRaw = rw.to_pin || "";
      const fromPin = fromTag && fromPinRaw ? fromTag + "." + fromPinRaw : fromTag || fromPinRaw;
      const toPin = toTag && toPinRaw ? toTag + "." + toPinRaw : toTag || toPinRaw;
      const cabId = rw.cable_id || "";
      const cutMm = typeof rw.cut_length_mm === "number" ? Math.round(rw.cut_length_mm) : 0;
      const isTwin = (pinCount.get(fromPin) || 0) >= 2 || (pinCount.get(toPin) || 0) >= 2;
      const fInfo = ferruleInfo(rw.gauge, isTwin);

      wires.push({
        id: rw.id,
        net: rw.net || "",
        color: rw.color || "#1f2937",
        colorName: wireColorName(rw.color),
        gauge: rw.gauge || "",
        stripLen: fInfo.stripLen,
        ferrule: fInfo.ferrule,
        isTwin,
        voltage: typeof rw.voltage === "number" ? rw.voltage : 0,
        cutMm,
        fromTag,
        toTag,
        fromPin,
        toPin,
        mode: rw.mode || "front",
        cableId: cabId,
        shieldPe: cabId ? (shieldMap.get(cabId) || "") : "",
        points: pts3.map((p) => [p[0], p[1]]),
      });
    }

    const devices = (s3.devices || []).map((d) => ({
      tag: d.tag,
      label: d.label || d.tag,
      category: d.category || "",
      surface: d.surface || "backplate",
      watts: typeof d.watts === "number" ? d.watts : 0,
      cutout: cutoutMap.get(d.tag) || "-",
      box: d.box,
    }));

    return {
      fingerprint: String((evalResult && evalResult.fingerprint_hex) || "00000000"),
      date: new Date().toISOString().slice(0, 10),
      enclosure: enc,
      stats: {
        components: stats.components || devices.length,
        wires: wires.length,
        cables: stats.cables || shieldMap.size,
        totalWatts: stats.total_watts || 0,
        internalTempC: stats.internal_temp_c || 0,
        sccrKa: stats.panel_sccr_ka || 0,
        maxDuctFillPct: stats.max_duct_fill_pct || 0,
        errors: stats.errors || 0,
        warnings: stats.warnings || 0,
      },
      diagnostics: diagnostics.map((d) => ({
        code: d.code || "",
        severity: d.severity || "warning",
        title: d.title || d.code || "",
        detail: d.detail || "",
      })),
      rails: (s3.rails || []).map((r) => ({ id: r.id, box: r.box })),
      ducts: (s3.ducts || []).map((d) => ({ id: d.id, box: d.box, partitioned: !!d.partitioned, fillPct: d.fill_pct || 0 })),
      devices,
      wires,
    };
  }

  function buildBenchHtml(evalResult) {
    const data = normalizeBenchData(evalResult);
    const title = escHtml(data.enclosure.id + " Assembly Bench");
    const safeData = safeJsonForScript(data);

    const benchCss = [
      ":root{color-scheme:dark light;--bg:#0c1017;--surface:#141a23;--surface2:#1b2330;--border:#2b3648;--text:#eef2f6;--muted:#9fb0c4;--accent:#38bdf8;--ok:#16a34a;--warn:#f59e0b;--err:#ef4444;}",
      'body[data-theme="light"]{--bg:#f4f7fb;--surface:#ffffff;--surface2:#eef2f7;--border:#cbd5e1;--text:#0f172a;--muted:#475569;--accent:#0369a1;--ok:#15803d;--warn:#b45309;--err:#b91c1c;}',
      "*{box-sizing:border-box;}",
      "body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;}",
      ".mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}",
      ".topbar{position:sticky;top:0;z-index:20;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.65rem;padding:0.7rem 1rem;background:var(--surface);border-bottom:1px solid var(--border);}",
      ".brand h1{margin:0;font-size:16px;letter-spacing:-0.01em;}",
      ".brand .sub{font-size:12px;color:var(--muted);}",
      ".actions{display:flex;flex-wrap:wrap;align-items:center;gap:0.45rem;}",
      ".pill{display:inline-flex;align-items:center;padding:0.25rem 0.65rem;border-radius:999px;font-size:12px;font-weight:700;border:1px solid var(--ok);background:color-mix(in srgb,var(--ok) 18%,var(--surface2));}",
      ".btn{min-height:34px;padding:0.35rem 0.7rem;border-radius:6px;border:1px solid var(--border);background:var(--surface2);color:var(--text);font-size:12px;font-weight:600;cursor:pointer;}",
      ".btn:hover{border-color:var(--accent);}",
      ".btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}",
      ".progress-track{height:6px;background:var(--surface2);border-bottom:1px solid var(--border);}",
      ".progress-fill{height:100%;width:0%;background:var(--ok);transition:width 140ms ease;}",
      ".design-aid-banner{padding:0.5rem 1rem;background:#fef3c7;color:#451a03;border-bottom:2px solid #d97706;font-size:12px;line-height:1.4;}",
      'body:not([data-theme="light"]) .design-aid-banner{background:#2d2006;color:#fde68a;border-bottom-color:#f59e0b;}',
      ".bench-layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(320px,0.85fr);gap:1rem;padding:0.9rem 1rem 2rem;align-items:start;}",
      ".filters{display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-bottom:0.8rem;padding:0.65rem;border:1px solid var(--border);border-radius:8px;background:var(--surface);}",
      ".filter-group{display:inline-flex;gap:0.25rem;}",
      ".chip{min-height:32px;padding:0.25rem 0.6rem;border-radius:6px;border:1px solid var(--border);background:var(--surface2);color:var(--text);font-size:12px;font-weight:600;cursor:pointer;}",
      ".chip[aria-pressed='true']{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 20%,var(--surface2));color:var(--accent);}",
      ".field{min-height:32px;padding:0.25rem 0.5rem;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:12px;}",
      ".summary-row{display:flex;flex-wrap:wrap;gap:0.65rem;margin-bottom:0.75rem;font-size:12px;color:var(--muted);}",
      ".summary-row strong{color:var(--text);}",
      ".section-card{margin-top:1.1rem;border:1px solid var(--border);border-radius:10px;background:var(--surface);padding:0.85rem;}",
      ".section-card h2{margin:0 0 0.6rem;font-size:14px;}",
      ".data-table{width:100%;border-collapse:collapse;font-size:12px;}",
      ".data-table th,.data-table td{padding:0.4rem 0.5rem;border-bottom:1px solid var(--border);text-align:left;vertical-align:top;}",
      ".data-table th{color:var(--muted);font-weight:700;text-transform:uppercase;font-size:10.5px;letter-spacing:0.04em;}",
      ".diag-list{display:grid;gap:0.4rem;}",
      ".diag-row{padding:0.45rem 0.65rem;border-radius:6px;border:1px solid var(--border);border-left:3px solid var(--warn);background:var(--surface2);font-size:12px;}",
      ".diag-row.is-error{border-left-color:var(--err);}",
      ".diag-row strong{margin-right:0.4rem;}",
      ".wire-list{display:grid;gap:0.5rem;}",
      ".wire-card{display:flex;align-items:stretch;gap:0.4rem;border:1px solid var(--border);border-radius:8px;background:var(--surface);padding:0.25rem 0.45rem 0.25rem 0.15rem;}",
      ".wire-card.active{border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 32%,transparent);}",
      ".wire-card.done{opacity:0.62;border-color:color-mix(in srgb,var(--ok) 60%,var(--border));}",
      ".check-hit{flex:0 0 44px;min-width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:6px;}",
      ".check-hit input{width:22px;height:22px;accent-color:var(--ok);cursor:pointer;margin:0;}",
      ".wire-select{flex:1 1 auto;min-width:0;min-height:44px;border:0;background:transparent;color:inherit;text-align:left;padding:0.35rem 0.4rem;border-radius:6px;cursor:pointer;display:flex;flex-direction:column;gap:0.2rem;}",
      ".wire-select:hover{background:color-mix(in srgb,var(--accent) 10%,transparent);}",
      ".row-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.4rem;}",
      ".row-id{display:inline-flex;align-items:center;gap:0.45rem;font-weight:700;font-size:13px;}",
      ".swatch{display:inline-block;width:13px;height:13px;border-radius:3px;border:1px solid #64748b;flex-shrink:0;}",
      ".color-tag{font-size:10.5px;font-weight:700;padding:0.05rem 0.35rem;border-radius:4px;border:1px solid var(--border);background:var(--surface2);color:var(--text);}",
      ".cut-badge{font-weight:700;font-size:12px;padding:0.1rem 0.45rem;border-radius:4px;background:var(--surface2);border:1px solid var(--border);}",
      ".route-line{font-size:13px;color:var(--accent);font-weight:700;word-break:break-word;}",
      ".meta-line{display:flex;flex-wrap:wrap;gap:0.38rem;align-items:center;font-size:11.5px;color:var(--muted);}",
      ".badge{padding:0.08rem 0.4rem;border-radius:4px;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;border:1px solid var(--border);background:var(--surface2);}",
      ".badge-rear{border-color:#f59e0b;color:#f59e0b;}",
      ".badge-direct{border-color:#38bdf8;color:#38bdf8;}",
      ".badge-shield{border-color:#22c55e;color:#4ade80;}",
      ".badge-twin{border-color:#a855f7;color:#c084fc;}",
      ".map-col{position:sticky;top:4.8rem;align-self:start;}",
      ".map-panel{border:1px solid var(--border);border-radius:10px;background:var(--surface);padding:0.85rem;display:flex;flex-direction:column;gap:0.65rem;box-shadow:0 8px 24px rgba(0,0,0,0.22);}",
      ".map-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.4rem;}",
      ".map-head h2{margin:0;font-size:14px;}",
      ".legend{display:flex;flex-wrap:wrap;align-items:center;gap:0.6rem;font-size:11px;color:var(--muted);}",
      ".dot{display:inline-block;width:9px;height:9px;border-radius:999px;margin-right:3px;}",
      ".map-wrap{width:100%;aspect-ratio:4/5;max-height:58vh;border:1px solid var(--border);border-radius:8px;background:#0a0f18;overflow:hidden;display:flex;align-items:center;justify-content:center;}",
      'body[data-theme="light"] .map-wrap{background:#f8fafc;}',
      ".map-wrap svg{width:100%;height:100%;display:block;}",
      ".active-detail{padding:0.65rem;border-radius:8px;border:1px solid var(--border);background:var(--surface2);font-size:12px;}",
      ".active-detail strong{font-size:13px;}",
      ".empty-msg{padding:1.25rem;text-align:center;color:var(--muted);border:1px dashed var(--border);border-radius:8px;}",
      "@media (max-width:920px){.bench-layout{grid-template-columns:1fr;}.map-col{order:-1;position:sticky;top:4.4rem;z-index:15;}.map-wrap{aspect-ratio:16/9;max-height:32vh;}}",
      "@media print{body{background:#fff !important;color:#000 !important;}.topbar,.filters,.map-col,.progress-track{position:static !important;}.actions,.filters{display:none !important;}.design-aid-banner{background:#fef3c7 !important;color:#000 !important;border:2px solid #92400e !important;-webkit-print-color-adjust:exact;print-color-adjust:exact;display:block !important;margin-bottom:0.75rem;}.bench-layout{grid-template-columns:1fr !important;padding:0;}.wire-card,.section-card{break-inside:avoid;border-color:#94a3b8;background:#fff !important;color:#000 !important;}.map-panel{box-shadow:none;page-break-before:always;}}",
    ].join("\n");

    const benchJs = `(function(){
  "use strict";
  const DATA = JSON.parse(document.getElementById("bench-data").textContent);
  const STORE_KEY = "klemcad_bench_" + DATA.fingerprint;
  const THEME_KEY = "klemcad_bench_theme";

  const listEl = document.getElementById("wire-list");
  const bomBody = document.getElementById("bom-body");
  const diagEl = document.getElementById("diag-list");
  const svgEl = document.getElementById("route-map-svg");
  const activeCard = document.getElementById("active-detail");
  const progressBadge = document.getElementById("progress-badge");
  const progressFill = document.getElementById("progress-fill");
  const searchEl = document.getElementById("filter-search");
  const modeEl = document.getElementById("filter-mode");
  const cableEl = document.getElementById("filter-cable");
  const themeBtn = document.getElementById("btn-theme");

  let doneMap = {};
  let statusFilter = "all";
  let activeWireId = DATA.wires[0] ? DATA.wires[0].id : "";

  try { doneMap = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {}; } catch { doneMap = {}; }
  function saveDone() { try { localStorage.setItem(STORE_KEY, JSON.stringify(doneMap)); } catch {} }

  function setTheme(t) {
    const next = t === "light" ? "light" : "dark";
    document.body.dataset.theme = next;
    themeBtn.textContent = next === "light" ? "Dark Mode" : "Light Mode";
    renderMap();
  }
  try { setTheme(localStorage.getItem(THEME_KEY) || "dark"); } catch { setTheme("dark"); }
  themeBtn.addEventListener("click", () => {
    const next = document.body.dataset.theme === "light" ? "dark" : "light";
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    setTheme(next);
  });

  const cables = Array.from(new Set(DATA.wires.map(w => w.cableId).filter(Boolean))).sort();
  for (const c of cables) {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c;
    cableEl.appendChild(opt);
  }

  function updateProgress() {
    const total = DATA.wires.length;
    let done = 0;
    for (const w of DATA.wires) { if (doneMap[w.id]) done++; }
    progressBadge.textContent = done + " / " + total + " done";
    progressFill.style.width = total > 0 ? Math.round((done / total) * 100) + "%" : "0%";
  }

  function wireMapColor(rawHex, isLight) {
    const lc = String(rawHex || "").toLowerCase();
    // Keep black readable on dark background (#cbd5e1 light slate - never cyan #38bdf8!)
    if (!isLight && (lc === "#1f2937" || lc === "#111827" || lc === "#000000")) return "#cbd5e1";
    // Keep white readable on light print background (#475569 slate - never invisible white!)
    if (isLight && (lc === "#f1f5f9" || lc === "#ffffff" || lc === "#e2e8f0")) return "#475569";
    return rawHex || (isLight ? "#1e293b" : "#cbd5e1");
  }

  function svgNode(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
    return el;
  }

  function renderMap() {
    while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);
    const enc = DATA.enclosure;
    const W = Math.max(100, enc.w_mm || 600);
    const H = Math.max(100, enc.h_mm || 800);
    const pad = 28;
    const isLight = document.body.dataset.theme === "light";
    svgEl.setAttribute("viewBox", (-pad) + " " + (-pad) + " " + (W + pad * 2) + " " + (H + pad * 2));
    const sy = (y) => H - y;

    svgEl.appendChild(svgNode("rect", {
      x: 0, y: 0, width: W, height: H, rx: 4,
      fill: isLight ? "#ffffff" : "#131b29",
      stroke: isLight ? "#64748b" : "#3b4b63", "stroke-width": 2.5,
    }));

    for (const r of DATA.rails) {
      svgEl.appendChild(svgNode("rect", {
        x: r.box[0], y: sy(r.box[1] + r.box[4]), width: r.box[3], height: r.box[4],
        fill: isLight ? "#e2e8f0" : "#253145",
      }));
    }
    for (const d of DATA.ducts) {
      svgEl.appendChild(svgNode("rect", {
        x: d.box[0], y: sy(d.box[1] + d.box[4]), width: d.box[3], height: d.box[4],
        fill: isLight ? "rgba(203,213,225,0.65)" : "rgba(51,65,85,0.55)",
        stroke: isLight ? "#94a3b8" : "#475569", "stroke-width": 1,
      }));
    }

    // Backplate & wall devices first, then Door-mounted devices as clearly badged dashed outlines!
    for (const dev of DATA.devices) {
      if (dev.surface === "door") continue;
      const x = dev.box[0], y = sy(dev.box[1] + dev.box[4]), w = dev.box[3], h = dev.box[4];
      svgEl.appendChild(svgNode("rect", {
        x, y, width: w, height: h, rx: 2,
        fill: isLight ? "#f1f5f9" : "#1e293b",
        stroke: isLight ? "#475569" : "#64748b", "stroke-width": 1.2,
      }));
      if (w >= 26 && h >= 18) {
        const lbl = svgNode("text", {
          x: x + w / 2, y: y + h / 2 + 4, "text-anchor": "middle",
          "font-size": Math.max(8.5, Math.min(13, w * 0.22)),
          "font-family": "ui-monospace, monospace", "font-weight": "700",
          fill: isLight ? "#334155" : "#cbd5e1",
        });
        lbl.textContent = dev.tag;
        svgEl.appendChild(lbl);
      }
    }

    // Door-mounted devices rendered as dashed crimson/amber markers so door wires terminate visibly.
    for (const dev of DATA.devices) {
      if (dev.surface !== "door") continue;
      const x = dev.box[0], y = sy(dev.box[1] + dev.box[4]), w = Math.max(24, dev.box[3]), h = Math.max(20, dev.box[4]);
      svgEl.appendChild(svgNode("rect", {
        x, y, width: w, height: h, rx: 4,
        fill: isLight ? "rgba(220,38,38,0.08)" : "rgba(248,113,113,0.12)",
        stroke: "#ef4444", "stroke-width": 2, "stroke-dasharray": "7 4",
      }));
      const lbl = svgNode("text", {
        x: x + w / 2, y: y + h / 2 + 3, "text-anchor": "middle",
        "font-size": Math.max(8.5, Math.min(12, w * 0.2)),
        "font-family": "ui-monospace, monospace", "font-weight": "700",
        fill: isLight ? "#b91c1c" : "#fca5a5",
      });
      lbl.textContent = dev.tag + " (DOOR)";
      svgEl.appendChild(lbl);
    }

    for (const w of DATA.wires) {
      if (w.id === activeWireId || w.points.length < 2) continue;
      const pts = w.points.map(p => p[0] + "," + sy(p[1])).join(" ");
      svgEl.appendChild(svgNode("polyline", {
        points: pts, fill: "none",
        stroke: isLight ? "rgba(100,116,139,0.28)" : "rgba(148,163,184,0.2)",
        "stroke-width": 2,
      }));
    }

    const act = DATA.wires.find(w => w.id === activeWireId);
    if (act && act.points.length >= 2) {
      const pts = act.points.map(p => p[0] + "," + sy(p[1])).join(" ");
      const col = wireMapColor(act.color, isLight);
      svgEl.appendChild(svgNode("polyline", {
        points: pts, fill: "none",
        stroke: isLight ? "rgba(255,255,255,0.92)" : "rgba(12,16,23,0.92)",
        "stroke-width": 12, "stroke-linejoin": "round", "stroke-linecap": "round",
      }));
      const fg = svgNode("polyline", {
        points: pts, fill: "none", stroke: col,
        "stroke-width": 6, "stroke-linejoin": "round", "stroke-linecap": "round",
      });
      if (act.mode === "rear") fg.setAttribute("stroke-dasharray", "12 7");
      else if (act.mode === "direct") fg.setAttribute("stroke-dasharray", "4 5");
      svgEl.appendChild(fg);

      const s = act.points[0];
      const e = act.points[act.points.length - 1];
      svgEl.appendChild(svgNode("circle", { cx: s[0], cy: sy(s[1]), r: 10, fill: "#16a34a", stroke: "#fff", "stroke-width": 3 }));
      svgEl.appendChild(svgNode("circle", { cx: e[0], cy: sy(e[1]), r: 10, fill: "#2563eb", stroke: "#fff", "stroke-width": 3 }));
    }

    renderActiveDetail(act);
  }

  function renderActiveDetail(act) {
    while (activeCard.firstChild) activeCard.removeChild(activeCard.firstChild);
    if (!act) {
      const p = document.createElement("p");
      p.textContent = "Select any wire row to spotlight its route on the backplate.";
      activeCard.appendChild(p);
      return;
    }
    const top = document.createElement("div");
    top.className = "row-top";
    const strong = document.createElement("strong");
    strong.className = "mono";
    strong.textContent = act.id + " | " + act.net + " | " + act.colorName + (act.gauge ? " (" + act.gauge + ")" : "");
    const cut = document.createElement("span");
    cut.className = "cut-badge mono";
    cut.textContent = act.cutMm + " mm";
    top.append(strong, cut);

    const route = document.createElement("div");
    route.className = "route-line mono";
    route.textContent = act.fromPin + " -> " + act.toPin;

    const meta = document.createElement("div");
    meta.className = "meta-line mono";
    meta.textContent = "Strip: " + act.stripLen + " | " + act.ferrule + " | Mode: " + act.mode +
      (act.voltage ? " | " + act.voltage + "V" : "") +
      (act.cableId ? " | Cable: " + act.cableId + (act.shieldPe ? " (360 shield -> " + act.shieldPe + ")" : "") : "");
    activeCard.append(top, route, meta);
  }

  function renderList() {
    while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
    const q = (searchEl.value || "").trim().toLowerCase();
    const mode = modeEl.value;
    const cab = cableEl.value;
    const rows = DATA.wires.filter(w => {
      if (statusFilter === "remaining" && doneMap[w.id]) return false;
      if (statusFilter === "done" && !doneMap[w.id]) return false;
      if (mode !== "all" && w.mode !== mode) return false;
      if (cab !== "all" && w.cableId !== cab) return false;
      if (q) {
        const hay = (w.id + " " + w.net + " " + w.colorName + " " + w.fromPin + " " + w.toPin + " " + w.cableId + " " + w.gauge + " " + w.ferrule).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (rows.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-msg";
      empty.textContent = "No wires match the active filter.";
      listEl.appendChild(empty);
      return;
    }

    for (const w of rows) {
      const card = document.createElement("article");
      card.className = "wire-card" + (doneMap[w.id] ? " done" : "") + (w.id === activeWireId ? " active" : "");
      card.dataset.wireId = w.id;

      const lbl = document.createElement("label");
      lbl.className = "check-hit";
      lbl.setAttribute("aria-label", "Mark " + w.id + " complete");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!doneMap[w.id];
      cb.addEventListener("change", () => {
        doneMap[w.id] = cb.checked;
        saveDone();
        card.classList.toggle("done", cb.checked);
        updateProgress();
      });
      lbl.appendChild(cb);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wire-select";
      btn.addEventListener("click", () => {
        activeWireId = w.id;
        for (const el of listEl.querySelectorAll(".wire-card.active")) el.classList.remove("active");
        card.classList.add("active");
        renderMap();
      });

      const top = document.createElement("div");
      top.className = "row-top";
      const idSpan = document.createElement("span");
      idSpan.className = "row-id mono";
      const sw = document.createElement("span");
      sw.className = "swatch";
      sw.style.background = w.color;
      sw.setAttribute("aria-hidden", "true");
      const ctag = document.createElement("span");
      ctag.className = "color-tag";
      ctag.textContent = w.colorName;
      idSpan.append(sw, ctag, document.createTextNode(w.id + " " + w.net));

      const cut = document.createElement("span");
      cut.className = "cut-badge mono";
      cut.textContent = w.cutMm + " mm";
      top.append(idSpan, cut);

      const route = document.createElement("div");
      route.className = "route-line mono";
      route.textContent = w.fromPin + " -> " + w.toPin;

      const meta = document.createElement("div");
      meta.className = "meta-line mono";
      if (w.gauge) {
        const gb = document.createElement("span");
        gb.className = "badge";
        gb.textContent = w.gauge + " · " + w.stripLen + " strip";
        meta.appendChild(gb);
      }
      const fb = document.createElement("span");
      fb.className = "badge" + (w.isTwin ? " badge-twin" : "");
      fb.textContent = w.ferrule;
      meta.appendChild(fb);

      const mb = document.createElement("span");
      mb.className = "badge" + (w.mode === "rear" ? " badge-rear" : w.mode === "direct" ? " badge-direct" : "");
      mb.textContent = w.mode === "rear" ? "Rear Cavity" : w.mode === "direct" ? "Direct" : "Front Duct";
      meta.appendChild(mb);

      if (w.cableId) {
        const cbBadge = document.createElement("span");
        cbBadge.className = "badge badge-shield";
        cbBadge.textContent = w.cableId + (w.shieldPe ? " -> " + w.shieldPe : " Shield");
        meta.appendChild(cbBadge);
      }
      if (w.voltage) {
        const vb = document.createElement("span");
        vb.textContent = w.voltage + "V";
        meta.appendChild(vb);
      }

      btn.append(top, route, meta);
      card.append(lbl, btn);
      listEl.appendChild(card);
    }
  }

  function renderBom() {
    while (bomBody.firstChild) bomBody.removeChild(bomBody.firstChild);
    for (const dev of DATA.devices) {
      const tr = document.createElement("tr");
      const cells = [dev.tag, dev.label, dev.category || "-", dev.surface, dev.watts > 0 ? dev.watts + " W" : "0 W", dev.cutout];
      cells.forEach((val, idx) => {
        const td = document.createElement("td");
        if (idx === 0 || idx === 4) td.className = "mono";
        td.textContent = String(val);
        tr.appendChild(td);
      });
      bomBody.appendChild(tr);
    }
  }

  function renderDiagnostics() {
    while (diagEl.firstChild) diagEl.removeChild(diagEl.firstChild);
    if (!DATA.diagnostics || DATA.diagnostics.length === 0) {
      const ok = document.createElement("div");
      ok.className = "empty-msg";
      ok.textContent = "0 errors, 0 warnings.";
      diagEl.appendChild(ok);
      return;
    }
    for (const d of DATA.diagnostics) {
      const row = document.createElement("div");
      row.className = "diag-row" + (d.severity === "error" ? " is-error" : "");
      const st = document.createElement("strong");
      st.className = "mono";
      st.textContent = "[" + d.code + "]";
      row.append(st, document.createTextNode(d.title + (d.detail ? " - " + d.detail : "")));
      diagEl.appendChild(row);
    }
  }

  for (const chip of document.querySelectorAll("[data-status-filter]")) {
    chip.addEventListener("click", () => {
      statusFilter = chip.dataset.statusFilter;
      for (const c of document.querySelectorAll("[data-status-filter]")) {
        c.setAttribute("aria-pressed", c === chip ? "true" : "false");
      }
      renderList();
    });
  }
  searchEl.addEventListener("input", renderList);
  modeEl.addEventListener("change", renderList);
  cableEl.addEventListener("change", renderList);

  document.getElementById("btn-reset").addEventListener("click", () => {
    doneMap = {};
    saveDone();
    updateProgress();
    renderList();
  });
  document.getElementById("btn-print").addEventListener("click", () => window.print());

  updateProgress();
  renderList();
  renderBom();
  renderDiagnostics();
  renderMap();
})();`;

    const totalLenM = (data.wires.reduce((s, w) => s + w.cutMm, 0) / 1000).toFixed(2);

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>${benchCss}</style>
</head>
<body data-theme="dark">
  <header class="topbar">
    <div class="brand">
      <h1>${escHtml(data.enclosure.id)} Assembly Bench</h1>
      <div class="sub mono">${escHtml(data.enclosure.w_mm + "x" + data.enclosure.h_mm + "x" + data.enclosure.d_mm + " mm | " + data.enclosure.nema + " | Exported " + data.date)}</div>
    </div>
    <div class="actions">
      <span id="progress-badge" class="pill mono" aria-live="polite">0 / ${data.wires.length} done</span>
      <button type="button" id="btn-theme" class="btn">Light Mode</button>
      <button type="button" id="btn-reset" class="btn">Reset Checks</button>
      <button type="button" id="btn-print" class="btn">Print Sheet</button>
    </div>
  </header>
  <div class="progress-track"><div id="progress-fill" class="progress-fill"></div></div>
  <div class="design-aid-banner" role="note">
    <strong>ENGINEERING DESIGN AID ONLY</strong> - Not a UL/CSA certification or PE/P.Eng. stamp. Independent verification by a qualified engineer / licensed electrician is required prior to fabrication or energization.
  </div>

  <main class="bench-layout">
    <section>
      <div class="summary-row mono">
        <span><strong>${data.stats.components}</strong> parts</span>
        <span><strong>${data.wires.length}</strong> wires</span>
        <span><strong>${totalLenM} m</strong> total cut length</span>
        <span><strong>${data.stats.cables}</strong> cables</span>
        <span><strong>${data.stats.totalWatts} W</strong> heat</span>
        <span><strong>${data.stats.errors}</strong> errors, <strong>${data.stats.warnings}</strong> warnings</span>
      </div>
      <div class="filters">
        <div class="filter-group" role="group" aria-label="Completion filter">
          <button type="button" class="chip" data-status-filter="all" aria-pressed="true">All</button>
          <button type="button" class="chip" data-status-filter="remaining" aria-pressed="false">Remaining</button>
          <button type="button" class="chip" data-status-filter="done" aria-pressed="false">Done</button>
        </div>
        <select id="filter-mode" class="field" aria-label="Routing mode filter">
          <option value="all">All routes</option>
          <option value="front">Front duct</option>
          <option value="rear">Rear cavity</option>
          <option value="direct">Direct</option>
        </select>
        <select id="filter-cable" class="field" aria-label="Cable filter">
          <option value="all">All cables</option>
        </select>
        <input type="search" id="filter-search" class="field" placeholder="Search wire, net, color, ferrule..." aria-label="Search wires">
      </div>
      <div id="wire-list" class="wire-list"></div>

      <section class="section-card" aria-label="Parts / BOM Schedule">
        <h2>Parts &amp; BOM Schedule (${data.devices.length} items)</h2>
        <table class="data-table">
          <thead><tr><th>Tag</th><th>Description</th><th>Category</th><th>Surface</th><th>Heat</th><th>Cutout</th></tr></thead>
          <tbody id="bom-body"></tbody>
        </table>
      </section>

      <section class="section-card" aria-label="Checks & Warnings Summary">
        <h2>Checks &amp; Warnings (${data.stats.errors} errors, ${data.stats.warnings} warnings)</h2>
        <div id="diag-list" class="diag-list"></div>
      </section>
    </section>

    <aside class="map-col" aria-label="Wire Route Map">
      <div class="map-panel">
        <div class="map-head">
          <h2>Wire Route Map</h2>
          <div class="legend">
            <span><span class="dot" style="background:#16a34a"></span>From</span>
            <span><span class="dot" style="background:#2563eb"></span>To</span>
            <span><span class="dot" style="background:#ef4444"></span>Door</span>
          </div>
        </div>
        <div class="map-wrap">
          <svg id="route-map-svg" role="img" aria-label="Backplate wire route map"></svg>
        </div>
        <div id="active-detail" class="active-detail"></div>
      </div>
    </aside>
  </main>

  <script id="bench-data" type="application/json">${safeData}</script>
  <script>${benchJs}</script>
</body>
</html>`;
  }

  function downloadBenchHtml(evalResult, filename) {
    const html = buildBenchHtml(evalResult);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || "klemcad_assembly_bench.html";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return html;
  }

  window.KlemBenchExport = { buildBenchHtml, downloadBenchHtml };
})();
