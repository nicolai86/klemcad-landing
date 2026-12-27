/* KlemCAD Live Editor: HiDPI 2D schematic canvas renderer and PNG exporter. */
(function () {
  "use strict";

  const ROLE_COLORS = {
    PowerIn: "#ef4444",
    PowerOut: "#f59e0b",
    Power: "#ef4444",
    Safety: "#eab308",
    Analog: "#fb923c",
    Comm: "#38bdf8",
    ProtectiveEarth: "#22c55e",
    Ground: "#22c55e",
    Control: "#60a5fa",
    Io: "#93c5fd",
    PassThrough: "#cbd5e1",
  };

  function createSchematicRenderer(canvas, tooltipEl, callbacks) {
    const cb = callbacks || {};
    const ctx = canvas.getContext("2d");
    let data = null;
    let view = { scale: 2.2, tx: 20, ty: 20 };
    let cssW = 800;
    let cssH = 420;
    let rafId = 0;
    let hovered = null;
    let selected = null;
    let dragState = null;

    function getBounds() {
      const sch = data && data.schematic;
      if (!sch || !sch.symbols || sch.symbols.length === 0) {
        return { minX: 0, minY: 0, maxX: 431.8, maxY: 279.4 };
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const s of sch.symbols) {
        const hw = Math.max(18, (s.w || 32) / 2);
        const hh = Math.max(14, (s.h || 20) / 2);
        minX = Math.min(minX, s.x - hw - 16);
        maxX = Math.max(maxX, s.x + hw + 16);
        minY = Math.min(minY, s.y - hh - 16);
        maxY = Math.max(maxY, s.y + hh + 20);
      }
      for (const w of sch.wires || []) {
        for (const pt of w.points || []) {
          minX = Math.min(minX, pt[0] - 8);
          maxX = Math.max(maxX, pt[0] + 8);
          minY = Math.min(minY, pt[1] - 8);
          maxY = Math.max(maxY, pt[1] + 8);
        }
      }
      for (const f of sch.rail_flags || []) {
        minX = Math.min(minX, f.x - 16);
        maxX = Math.max(maxX, f.x + 28);
        minY = Math.min(minY, f.y - 10);
        maxY = Math.max(maxY, f.y + 10);
      }
      if (!isFinite(minX)) {
        return { minX: 0, minY: 0, maxX: sch.sheet_w || 431.8, maxY: sch.sheet_h || 279.4 };
      }
      return { minX, minY, maxX, maxY };
    }

    function fit() {
      const b = getBounds();
      const bw = Math.max(40, b.maxX - b.minX);
      const bh = Math.max(30, b.maxY - b.minY);
      const pad = 28;
      const sx = (cssW - pad * 2) / bw;
      const sy = (cssH - pad * 2) / bh;
      view.scale = Math.max(0.25, Math.min(14, Math.min(sx, sy)));
      view.tx = (cssW - bw * view.scale) / 2 - b.minX * view.scale;
      // Y-up world coordinates mapped to Y-down canvas coordinates.
      view.ty = (cssH + bh * view.scale) / 2 + b.minY * view.scale;
      scheduleDraw();
    }

    function zoomBy(factor, cx, cy) {
      const px = cx == null ? cssW / 2 : cx;
      const py = cy == null ? cssH / 2 : cy;
      const wx = (px - view.tx) / view.scale;
      const wy = (view.ty - py) / view.scale;
      view.scale = Math.max(0.25, Math.min(20, view.scale * factor));
      view.tx = px - wx * view.scale;
      view.ty = py + wy * view.scale;
      scheduleDraw();
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      cssW = rect.width;
      cssH = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scheduleDraw();
    }

    function sx(x) { return x * view.scale + view.tx; }
    function sy(y) { return view.ty - y * view.scale; }

    function isWireHighlighted(w) {
      if (selected && selected.type === "wire") return w.id === selected.id;
      if (selected && selected.type === "device") return w.from_tag === selected.tag || w.to_tag === selected.tag;
      if (hovered && hovered.type === "wire") return w.id === hovered.id;
      return false;
    }

    function isDeviceHighlighted(s) {
      if (selected && selected.type === "device") return s.tag === selected.tag;
      if (selected && selected.type === "wire") return s.tag === selected.from_tag || s.tag === selected.to_tag;
      if (hovered && hovered.type === "device") return s.tag === hovered.tag;
      return false;
    }

    function wireStrokeForTheme(hex, printMode) {
      const lc = (hex || "#60a5fa").toLowerCase();
      if (!printMode && (lc === "#1f2937" || lc === "#111827" || lc === "#000000")) {
        return "#94a3b8";
      }
      if (printMode && (lc === "#f1f5f9" || lc === "#ffffff")) {
        return "#475569";
      }
      return hex || (printMode ? "#1e293b" : "#60a5fa");
    }

    function drawScene(c, width, height, v, printMode) {
      const tx = (x) => x * v.scale + v.tx;
      const ty = (y) => v.ty - y * v.scale;
      const sch = data && data.schematic;

      // Background
      c.fillStyle = printMode ? "#ffffff" : "#0b111c";
      c.fillRect(0, 0, width, height);

      // Drafting grid
      const stepMm = v.scale < 1.2 ? 40 : v.scale < 2.8 ? 20 : 10;
      const stepPx = stepMm * v.scale;
      if (stepPx >= 10) {
        c.strokeStyle = printMode ? "#e2e8f0" : "#152033";
        c.lineWidth = 1;
        c.beginPath();
        const startX = ((v.tx % stepPx) + stepPx) % stepPx;
        for (let x = startX; x < width; x += stepPx) {
          c.moveTo(x, 0);
          c.lineTo(x, height);
        }
        const startY = ((v.ty % stepPx) + stepPx) % stepPx;
        for (let y = startY; y < height; y += stepPx) {
          c.moveTo(0, y);
          c.lineTo(width, y);
        }
        c.stroke();
      }

      if (!sch) return;

      const hasSel = !printMode && selected != null;

      // Sheet frame for non-empty schematic
      if (sch.sheet_w && sch.sheet_h && !printMode) {
        c.save();
        c.strokeStyle = "#26354d";
        c.setLineDash([6, 4]);
        c.lineWidth = 1;
        c.strokeRect(tx(0), ty(sch.sheet_h), sch.sheet_w * v.scale, sch.sheet_h * v.scale);
        c.restore();
      }

      // Rail flags at top
      const flags = sch.rail_flags || [];
      for (const f of flags) {
        const fx = tx(f.x);
        const fy = ty(f.y);
        const isPe = String(f.net || "").toUpperCase().includes("PE") || String(f.net || "").toUpperCase().includes("GND");
        const badgeColor = isPe ? "#16a34a" : printMode ? "#0369a1" : "#38bdf8";
        c.save();
        c.font = "bold " + Math.max(8, Math.min(12, 3.2 * v.scale)).toFixed(1) + "px ui-monospace, monospace";
        const label = String(f.net || "");
        const tw = c.measureText(label).width;
        const bw = tw + 12;
        const bh = 16;
        c.fillStyle = printMode ? "#f1f5f9" : "#111c2d";
        c.strokeStyle = badgeColor;
        c.lineWidth = 1.3;
        c.beginPath();
        c.roundRect(fx - 4, fy - bh / 2, bw, bh, 3);
        c.fill();
        c.stroke();
        c.fillStyle = isPe ? (printMode ? "#15803d" : "#4ade80") : badgeColor;
        c.textBaseline = "middle";
        c.fillText(label, fx + 2, fy + 0.5);
        c.restore();
      }

      // Double-shielded cable ellipses grouped around wires sharing cable_id
      const cableGroups = new Map();
      for (const w of sch.wires || []) {
        if (!w.cable_id || !w.points || w.points.length < 2) continue;
        if (!cableGroups.has(w.cable_id)) cableGroups.set(w.cable_id, []);
        cableGroups.get(w.cable_id).push(w);
      }
      const shieldBonds = new Map();
      for (const cs of sch.cable_shields || []) {
        shieldBonds.set(cs.cable_id, cs.pe_tag);
      }
      const symMap = new Map();
      for (const s of sch.symbols || []) symMap.set(s.tag, s);

      for (const [cid, wires] of cableGroups.entries()) {
        let sumX = 0;
        let minY = Infinity;
        let maxY = -Infinity;
        let cnt = 0;
        for (const w of wires) {
          const mid = w.points[1] || w.points[0];
          const mid2 = w.points[2] || w.points[w.points.length - 1];
          sumX += (mid[0] + mid2[0]) / 2;
          minY = Math.min(minY, mid[1], mid2[1]);
          maxY = Math.max(maxY, mid[1], mid2[1]);
          cnt += 1;
        }
        if (cnt === 0) continue;
        const mx = tx(sumX / cnt);
        const cy = ty((minY + maxY) / 2);
        const ry = Math.max(12, ((maxY - minY) / 2) * v.scale + 7);
        const rx = Math.max(7, Math.min(18, 4.2 * v.scale));
        c.save();
        c.strokeStyle = printMode ? "#047857" : "#34d399";
        c.lineWidth = 1.4;
        c.setLineDash([4, 3]);
        c.beginPath();
        c.ellipse(mx, cy, rx, ry, 0, 0, Math.PI * 2);
        c.stroke();

        // Drain tag and dashed tie to PE star ground
        const peTag = shieldBonds.get(cid);
        c.font = "bold 9px ui-monospace, monospace";
        c.fillStyle = printMode ? "#047857" : "#34d399";
        c.textAlign = "center";
        c.fillText(cid, mx, cy - ry - 5);
        if (peTag && symMap.has(peTag)) {
          const pe = symMap.get(peTag);
          c.strokeStyle = printMode ? "rgba(4,120,87,0.45)" : "rgba(52,211,153,0.45)";
          c.lineWidth = 1;
          c.setLineDash([3, 4]);
          c.beginPath();
          c.moveTo(mx, cy - ry);
          c.lineTo(tx(pe.x), ty(pe.y));
          c.stroke();
        }
        c.restore();
      }

      // Orthogonal routed wires
      const wires = sch.wires || [];
      for (const pass of [0, 1]) {
        for (const w of wires) {
          const hl = !printMode && isWireHighlighted(w);
          if ((pass === 0 && hl) || (pass === 1 && !hl)) continue;
          const pts = w.points || [];
          if (pts.length < 2) continue;

          c.save();
          const stroke = wireStrokeForTheme(w.color, printMode);
          c.lineJoin = "round";
          c.lineCap = "round";
          c.globalAlpha = hasSel && !hl ? 0.2 : 1;

          c.beginPath();
          c.moveTo(tx(pts[0][0]), ty(pts[0][1]));
          for (let i = 1; i < pts.length; i++) {
            c.lineTo(tx(pts[i][0]), ty(pts[i][1]));
          }

          if (hl) {
            c.strokeStyle = "rgba(56,189,248,0.42)";
            c.lineWidth = 6.5;
            c.stroke();
          }
          c.strokeStyle = stroke;
          c.lineWidth = hl ? 2.8 : printMode ? 1.65 : Math.max(1.35, Math.min(2.3, 0.72 * v.scale));
          if (w.shielded) c.setLineDash([7, 2.5]);
          c.stroke();
          c.restore();
        }
      }

      // Terminal strip jumper bars
      for (const j of sch.jumpers || []) {
        const sym = symMap.get(j.strip);
        if (!sym) continue;
        const pFrom = (sym.pins || []).find((p) => p.name.startsWith(String(j.from)));
        const pTo = (sym.pins || []).find((p) => p.name.startsWith(String(j.to)));
        if (!pFrom || !pTo) continue;
        c.save();
        c.strokeStyle = "#f59e0b";
        c.lineWidth = 3;
        c.beginPath();
        const offset = (j.level || 0) * 3;
        c.moveTo(tx(pFrom.x) + offset, ty(pFrom.y));
        c.lineTo(tx(pTo.x) + offset, ty(pTo.y));
        c.stroke();
        c.restore();
      }

      // Device symbol cards
      for (const s of sch.symbols || []) {
        const wMm = Math.max(26, (s.w || 32));
        const hMm = Math.max(18, (s.h || 20));
        const x = tx(s.x - wMm / 2);
        const y = ty(s.y + hMm / 2);
        const pw = wMm * v.scale;
        const ph = hMm * v.scale;
        const accentH = Math.max(4, Math.min(6, 1.8 * v.scale));
        const hl = !printMode && isDeviceHighlighted(s);

        c.save();
        c.globalAlpha = hasSel && !hl ? 0.42 : 1;

        // Card body
        c.fillStyle = printMode ? "#f8fafc" : "#131c2b";
        c.strokeStyle = hl ? "#38bdf8" : printMode ? "#334155" : "#40516b";
        c.lineWidth = hl ? 2.4 : 1.25;
        c.beginPath();
        c.roundRect(x, y, pw, ph, 4);
        c.fill();
        c.stroke();

        // Thin colored category stripe along left edge so top/bottom pins stay unobstructed
        c.fillStyle = s.color || "#334155";
        c.beginPath();
        c.roundRect(x + 0.5, y + 0.5, Math.min(accentH, pw), Math.max(0, ph - 1), [3.5, 0, 0, 3.5]);
        c.fill();

        // Centered tag and label inside card body (away from edge pins)
        const tagSize = Math.max(8, Math.min(13, 3.8 * v.scale));
        const cx = x + pw / 2 + accentH * 0.25;
        const cy = y + ph / 2;
        const showSub = ph >= 38 && pw >= 50 && (s.label || s.category);
        c.font = "700 " + tagSize.toFixed(1) + "px ui-monospace, monospace";
        c.fillStyle = printMode ? "#0f172a" : "#f1f5f9";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(s.tag, cx, showSub ? cy - 7 : cy, Math.max(16, pw - 16));

        if (showSub) {
          c.font = "500 " + Math.max(7.5, Math.min(10.5, 2.8 * v.scale)).toFixed(1) + "px ui-sans-serif, system-ui, sans-serif";
          c.fillStyle = printMode ? "#475569" : "#94a3b8";
          c.fillText(s.label || s.category || "", cx, cy + 8, Math.max(16, pw - 16));
        }

        // Pins & collision-free pin labels
        const pinR = Math.max(2.2, Math.min(4.2, 1.15 * v.scale));
        const showPinText = v.scale >= 1.5;
        const pinFontPx = Math.max(7, Math.min(9.5, 2.4 * v.scale));
        c.font = "600 " + pinFontPx.toFixed(1) + "px ui-monospace, monospace";
        const sideLast = { left: -Infinity, right: -Infinity };
        const tierLastTop = [-Infinity, -Infinity, -Infinity];
        const tierLastBot = [-Infinity, -Infinity, -Infinity];
        const sortedPins = (s.pins || []).slice().sort((a, b) => {
          if (a.side !== b.side) return String(a.side).localeCompare(String(b.side));
          if (a.side === "top" || a.side === "bottom") return a.x - b.x;
          return a.y - b.y;
        });

        for (const p of sortedPins) {
          const px = tx(p.x);
          const py = ty(p.y);
          c.fillStyle = ROLE_COLORS[p.role] || "#cbd5e1";
          c.strokeStyle = printMode ? "#0f172a" : "#0b111c";
          c.lineWidth = 1;
          c.beginPath();
          c.arc(px, py, pinR, 0, Math.PI * 2);
          c.fill();
          c.stroke();

          if (showPinText && p.name) {
            c.fillStyle = printMode ? "#1e293b" : "#cbd5e1";
            if (p.side === "left") {
              if (Math.abs(py - sideLast.left) >= pinFontPx + 2) {
                sideLast.left = py;
                c.textAlign = "right";
                c.textBaseline = "middle";
                c.fillText(p.name, px - pinR - 3, py);
              }
            } else if (p.side === "right") {
              if (Math.abs(py - sideLast.right) >= pinFontPx + 2) {
                sideLast.right = py;
                c.textAlign = "left";
                c.textBaseline = "middle";
                c.fillText(p.name, px + pinR + 3, py);
              }
            } else if (p.side === "top" || p.side === "bottom") {
              const isTop = p.side === "top";
              const tiers = isTop ? tierLastTop : tierLastBot;
              const tw = Math.max(14, c.measureText(p.name).width + 4);
              let chosen = -1;
              for (let t = 0; t < tiers.length; t++) {
                if (px - tw / 2 >= tiers[t] + 2) {
                  chosen = t;
                  break;
                }
              }
              if (chosen >= 0) {
                tiers[chosen] = px + tw / 2;
                const dy = chosen * (pinFontPx + 3.5);
                const ly = isTop ? py - pinR - 2 - dy : py + pinR + 2 + dy;
                if (chosen > 0) {
                  c.save();
                  c.strokeStyle = printMode ? "rgba(51,65,85,0.45)" : "rgba(148,163,184,0.4)";
                  c.lineWidth = 0.75;
                  c.beginPath();
                  c.moveTo(px, isTop ? py - pinR : py + pinR);
                  c.lineTo(px, ly);
                  c.stroke();
                  c.restore();
                }
                c.textAlign = "center";
                c.textBaseline = isTop ? "bottom" : "top";
                c.fillText(p.name, px, ly);
              }
            }
          }
        }
        c.restore();
      }
    }

    function draw() {
      rafId = 0;
      drawScene(ctx, cssW, cssH, view, false);
    }

    function scheduleDraw() {
      if (!rafId) rafId = requestAnimationFrame(draw);
    }

    function distToSegment(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      if (lenSq === 0) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function hitTest(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const sch = data && data.schematic;
      if (!sch) return null;

      // Device cards first
      for (let i = (sch.symbols || []).length - 1; i >= 0; i--) {
        const s = sch.symbols[i];
        const wMm = Math.max(26, s.w || 32);
        const hMm = Math.max(18, s.h || 20);
        const x = sx(s.x - wMm / 2);
        const y = sy(s.y + hMm / 2);
        if (px >= x && px <= x + wMm * view.scale && py >= y && py <= y + hMm * view.scale) {
          return { type: "device", tag: s.tag, label: s.label, category: s.category, line: s.line };
        }
      }

      // Wires next
      let best = null;
      let bestDist = 7;
      for (const w of sch.wires || []) {
        const pts = w.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const d = distToSegment(px, py, sx(pts[i][0]), sy(pts[i][1]), sx(pts[i + 1][0]), sy(pts[i + 1][1]));
          if (d < bestDist) {
            bestDist = d;
            best = {
              type: "wire", id: w.id, net: w.net, gauge: w.gauge,
              voltage: w.voltage, cable_id: w.cable_id, from_tag: w.from_tag,
              to_tag: w.to_tag, line: w.line,
            };
          }
        }
      }
      return best;
    }

    function updateTooltip(hit, clientX, clientY) {
      if (!tooltipEl) return;
      if (!hit) {
        tooltipEl.hidden = true;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const x = Math.min(rect.width - 180, Math.max(8, clientX - rect.left + 12));
      const y = Math.min(rect.height - 44, Math.max(8, clientY - rect.top + 12));
      let text = "";
      if (hit.type === "device") {
        text = hit.tag + " (" + (hit.label || hit.category) + ")";
      } else {
        text = hit.id + " · " + hit.net + " · " + hit.gauge + (hit.voltage ? " · " + hit.voltage + "V" : "") + (hit.cable_id ? " [" + hit.cable_id + "]" : "");
      }
      tooltipEl.textContent = text;
      tooltipEl.style.left = x + "px";
      tooltipEl.style.top = y + "px";
      tooltipEl.hidden = false;
    }

    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      dragState = { id: e.pointerId, startX: e.clientX, startY: e.clientY, tx: view.tx, ty: view.ty, moved: false };
    });

    canvas.addEventListener("pointermove", (e) => {
      if (dragState && dragState.id === e.pointerId) {
        const dx = e.clientX - dragState.startX;
        const dy = e.clientY - dragState.startY;
        if (Math.abs(dx) + Math.abs(dy) > 3) dragState.moved = true;
        view.tx = dragState.tx + dx;
        view.ty = dragState.ty + dy;
        scheduleDraw();
        return;
      }
      const hit = hitTest(e.clientX, e.clientY);
      hovered = hit;
      canvas.style.cursor = hit ? "pointer" : "grab";
      updateTooltip(hit, e.clientX, e.clientY);
      scheduleDraw();
    });

    canvas.addEventListener("pointerup", (e) => {
      const wasClick = dragState && !dragState.moved;
      dragState = null;
      if (wasClick) {
        const hit = hitTest(e.clientX, e.clientY);
        selected = hit;
        if (cb.onSelect) cb.onSelect(hit);
        scheduleDraw();
      }
    });

    canvas.addEventListener("pointerleave", () => {
      hovered = null;
      if (tooltipEl) tooltipEl.hidden = true;
      scheduleDraw();
    });

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      zoomBy(factor, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    function setData(nextData, shouldFit) {
      data = nextData;
      const st = (nextData && nextData.stats) || {};
      canvas.setAttribute(
        "aria-label",
        "2D electrical schematic with " + (st.components || 0) + " components and " + (st.wires || 0) + " wires"
      );
      if (shouldFit) fit();
      else scheduleDraw();
    }

    function setSelection(sel) {
      selected = sel || null;
      scheduleDraw();
    }

    function renderPngCanvas() {
      const outW = 2400;
      const outH = 1600;
      const titleH = 156;
      const margin = 40;
      const off = document.createElement("canvas");
      off.width = outW;
      off.height = outH;
      const oc = off.getContext("2d");

      const b = getBounds();
      const bw = Math.max(40, b.maxX - b.minX);
      const bh = Math.max(30, b.maxY - b.minY);
      const areaW = outW - margin * 2;
      const areaH = outH - margin * 2 - titleH;
      const sc = Math.min(areaW / bw, areaH / bh);
      const pv = {
        scale: sc,
        tx: margin + (areaW - bw * sc) / 2 - b.minX * sc,
        ty: margin + (areaH + bh * sc) / 2 + b.minY * sc,
      };

      drawScene(oc, outW, outH, pv, true);

      // Outer drafting sheet border
      oc.strokeStyle = "#0f172a";
      oc.lineWidth = 4;
      oc.strokeRect(20, 20, outW - 40, outH - 40);

      // Title block strip at bottom
      const tbY = outH - 20 - titleH;
      oc.fillStyle = "#f1f5f9";
      oc.fillRect(22, tbY, outW - 44, titleH - 2);
      oc.strokeStyle = "#0f172a";
      oc.lineWidth = 2.5;
      oc.beginPath();
      oc.moveTo(20, tbY);
      oc.lineTo(outW - 20, tbY);
      oc.stroke();

      const enc = (data && data.enclosure) || {};
      const st = (data && data.stats) || {};
      const dateStr = new Date().toISOString().slice(0, 10);

      // Left cell: title & enclosure info
      oc.fillStyle = "#0f172a";
      oc.font = "800 34px ui-sans-serif, system-ui, sans-serif";
      oc.textAlign = "left";
      oc.textBaseline = "top";
      oc.fillText((enc.id || "PANEL") + " SCHEMATIC", 48, tbY + 26);

      oc.fillStyle = "#334155";
      oc.font = "600 21px ui-monospace, monospace";
      oc.fillText(
        (enc.w_mm || 0) + " x " + (enc.h_mm || 0) + " x " + (enc.d_mm || 0) + " mm | " + (enc.nema || "NEMA 12") + " | " + (enc.material || "Steel"),
        48, tbY + 74
      );
      oc.fillStyle = "#475569";
      oc.font = "500 18px ui-sans-serif, system-ui, sans-serif";
      oc.fillText("Generated locally with KlemCAD Live Editor (" + dateStr + ") | Not stamped for field certification", 48, tbY + 112);

      // Divider
      const midX = 1180;
      oc.beginPath();
      oc.moveTo(midX, tbY);
      oc.lineTo(midX, outH - 20);
      oc.stroke();

      // Middle cell: Stats
      oc.fillStyle = "#0f172a";
      oc.font = "700 19px ui-monospace, monospace";
      oc.fillText("PARTS: " + (st.components || 0) + "   WIRES: " + (st.wires || 0) + "   CABLES: " + (st.cables || 0), midX + 32, tbY + 30);
      oc.fillText("HEAT: " + (st.total_watts || 0) + " W   TEMP: " + (st.internal_temp_c || 0) + " C   SCCR: " + (st.panel_sccr_ka || 0) + " kA", midX + 32, tbY + 66);
      oc.fillStyle = (st.errors || 0) > 0 ? "#b91c1c" : "#047857";
      oc.fillText("CHECKS: " + (st.errors || 0) + " ERRORS, " + (st.warnings || 0) + " WARNINGS | MAX DUCT: " + (st.max_duct_fill_pct || 0) + "%", midX + 32, tbY + 104);

      // Divider
      const legX = 1880;
      oc.strokeStyle = "#0f172a";
      oc.beginPath();
      oc.moveTo(legX, tbY);
      oc.lineTo(legX, outH - 20);
      oc.stroke();

      // Right cell: Legend
      oc.fillStyle = "#0f172a";
      oc.font = "700 17px ui-sans-serif, system-ui, sans-serif";
      oc.fillText("LEGEND", legX + 26, tbY + 20);
      const legendItems = [
        ["#dc2626", "AC Power"],
        ["#2563eb", "24V Control"],
        ["#eab308", "Safety"],
        ["#16a34a", "PE / Shield"],
      ];
      oc.font = "600 16px ui-monospace, monospace";
      legendItems.forEach((item, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const lx = legX + 26 + col * 235;
        const ly = tbY + 62 + row * 38;
        oc.strokeStyle = item[0];
        oc.lineWidth = 5;
        oc.beginPath();
        oc.moveTo(lx, ly);
        oc.lineTo(lx + 34, ly);
        oc.stroke();
        oc.fillStyle = "#1e293b";
        oc.fillText(item[1], lx + 44, ly - 8);
      });

      return off;
    }

    function exportSchematicPng(filename) {
      const off = renderPngCanvas();
      return new Promise((resolve, reject) => {
        off.toBlob((blob) => {
          if (!blob) {
            reject(new Error("PNG encoding failed."));
            return;
          }
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = filename || "klemcad_schematic.png";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          resolve(blob);
        }, "image/png");
      });
    }

    if ("ResizeObserver" in window) {
      new ResizeObserver(resize).observe(canvas);
    }
    window.addEventListener("resize", resize);
    resize();

    return { setData, setSelection, fit, zoomIn: () => zoomBy(1.2), zoomOut: () => zoomBy(0.82), exportSchematicPng, resize };
  }

  window.KlemSchematicRenderer = { create: createSchematicRenderer };
})();
