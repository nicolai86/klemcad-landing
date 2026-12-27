/* KlemCAD Live Editor: HiDPI 2D schematic canvas renderer and PNG exporter. */
(function () {
  "use strict";

  const ROLE_COLORS = {
    PowerIn: "#ef4444", PowerOut: "#f59e0b", Power: "#ef4444", Safety: "#eab308",
    Analog: "#fb923c", Comm: "#38bdf8", ProtectiveEarth: "#22c55e", Ground: "#22c55e",
    Control: "#60a5fa", Io: "#93c5fd", PassThrough: "#cbd5e1",
  };

  function createSchematicRenderer(canvas, tooltipEl, callbacks) {
    const cb = callbacks || {};
    const ctx = canvas.getContext("2d");
    let data = null;
    let view = { scale: 2.2, tx: 20, ty: 20 };
    let cssW = 800, cssH = 420, rafId = 0;
    let hovered = null, selected = null, dragState = null;

    const symW = (s) => (typeof s.w === "number" && s.w > 0 ? s.w : 32);
    const symH = (s) => (typeof s.h === "number" && s.h > 0 ? s.h : 20);
    const sx = (x) => x * view.scale + view.tx;
    const sy = (y) => view.ty - y * view.scale;

    function isPeOrGnd(name) {
      const u = String(name || "").toUpperCase();
      return u === "PE" || u.startsWith("PE_") || u.startsWith("PE0") || u.startsWith("PE1") ||
        u.includes("GND") || u === "0V" || u === "0VDC" || u === "COM" || u.endsWith("_COM") ||
        u.endsWith("_0V") || /^V\d+_N$/.test(u);
    }

    function getBounds() {
      const sch = data && data.schematic;
      if (!sch || !sch.symbols || sch.symbols.length === 0) {
        return { minX: 0, minY: 0, maxX: 431.8, maxY: 279.4 };
      }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const exp = (x, y, px, py) => {
        minX = Math.min(minX, x - (px || 0));
        maxX = Math.max(maxX, x + (px || 0));
        minY = Math.min(minY, y - (py || 0));
        maxY = Math.max(maxY, y + (py || 0));
      };
      for (const s of sch.symbols) {
        exp(s.x - symW(s) / 2, s.y - symH(s) / 2, 16, 14);
        exp(s.x + symW(s) / 2, s.y + symH(s) / 2, 16, 14);
      }
      for (const w of sch.wires || []) for (const pt of w.points || []) exp(pt[0], pt[1], 8, 8);
      for (const r of sch.power_rails || []) { exp(r.x0, r.y, 28, 10); exp(r.x1, r.y, 28, 10); }
      for (const b of sch.bus_trunks || []) {
        for (const pt of b.points || []) exp(pt[0], pt[1], 14, 12);
        for (const rip of b.rippers || []) { exp(rip.pin_x, rip.pin_y, 6, 6); exp(rip.tap_x, rip.tap_y, 6, 6); }
      }
      for (const f of sch.rail_flags || []) {
        if (typeof f.pin_x === "number") exp(f.pin_x, f.pin_y, 8, 8);
        const side = f.side || (f.is_top ? "top" : "bottom");
        exp(f.x, f.y, side === "left" || side === "right" ? 28 : 16, side === "top" || side === "bottom" ? 12 : 8);
      }
      return isFinite(minX) ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: sch.sheet_w || 431.8, maxY: sch.sheet_h || 279.4 };
    }

    function fit() {
      const b = getBounds();
      const bw = Math.max(40, b.maxX - b.minX);
      const bh = Math.max(30, b.maxY - b.minY);
      const pad = 28;
      view.scale = Math.max(0.25, Math.min(14, Math.min((cssW - pad * 2) / bw, (cssH - pad * 2) / bh)));
      view.tx = (cssW - bw * view.scale) / 2 - b.minX * view.scale;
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
      cssW = rect.width; cssH = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scheduleDraw();
    }

    function isWireHighlighted(w) {
      if (selected && selected.type === "wire") return w.id === selected.id;
      if (selected && selected.type === "device") return w.from_tag === selected.tag || w.to_tag === selected.tag;
      return Boolean(hovered && hovered.type === "wire" && w.id === hovered.id);
    }

    function isDeviceHighlighted(s) {
      if (selected && selected.type === "device") return s.tag === selected.tag;
      if (selected && selected.type === "wire") return s.tag === selected.from_tag || s.tag === selected.to_tag;
      return Boolean(hovered && hovered.type === "device" && s.tag === hovered.tag);
    }

    function wireStrokeForTheme(hex, printMode) {
      const lc = (hex || "#60a5fa").toLowerCase();
      if (!printMode && (lc === "#1f2937" || lc === "#111827" || lc === "#000000" || lc === "#334155")) return "#94a3b8";
      if (printMode && (lc === "#f1f5f9" || lc === "#ffffff" || lc === "#e2e8f0")) return "#475569";
      return hex || (printMode ? "#1e293b" : "#60a5fa");
    }

    function drawPillBadge(c, label, cx, cy, strokeColor, textColor, printMode, fontPx, alignMode) {
      if (!label) return;
      c.save();
      c.font = "700 " + fontPx.toFixed(1) + "px ui-monospace, monospace";
      const tw = c.measureText(label).width;
      const bw = tw + Math.max(5, fontPx * 0.6) * 2;
      const bh = Math.max(13, fontPx + 6);
      const bx = alignMode === "right" ? cx - bw : alignMode === "left" ? cx : cx - bw / 2;
      const by = cy - bh / 2;
      c.fillStyle = printMode ? "#f8fafc" : "#0f172a";
      c.strokeStyle = strokeColor;
      c.lineWidth = Math.max(1.1, Math.min(2.0, fontPx * 0.14));
      c.beginPath();
      c.roundRect(bx, by, bw, bh, Math.min(4, bh * 0.3));
      c.fill();
      c.stroke();
      c.fillStyle = textColor;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(label, bx + bw / 2, cy + 0.5);
      c.restore();
    }

    function drawPowerRails(c, sch, tx, ty, v, baseWireW, printMode) {
      const rails = sch.power_rails || [];
      const railW = baseWireW * 2.6;
      const dotR = Math.max(2.6, Math.min(6.0, 1.15 * v.scale));
      const fontPx = Math.max(8, Math.min(13, 3.0 * v.scale));
      const gap = Math.max(5, 1.8 * v.scale);
      for (const r of rails) {
        const y = ty(r.y), x0 = tx(r.x0), x1 = tx(r.x1), pe = isPeOrGnd(r.net);
        const stroke = r.color ? wireStrokeForTheme(r.color, printMode) : pe ? (printMode ? "#15803d" : "#22c55e") : (printMode ? "#b91c1c" : "#f87171");
        const textCol = pe ? (printMode ? "#15803d" : "#4ade80") : stroke;
        c.save();
        c.strokeStyle = stroke; c.lineWidth = railW; c.lineCap = "square";
        c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke();
        c.fillStyle = stroke;
        for (const tp of r.taps || []) {
          c.beginPath(); c.arc(tx(tp[0]), ty(tp[1]), dotR, 0, Math.PI * 2); c.fill();
        }
        c.restore();
        drawPillBadge(c, String(r.net || ""), x0 - gap, y, stroke, textCol, printMode, fontPx, "right");
        drawPillBadge(c, String(r.net || ""), x1 + gap, y, stroke, textCol, printMode, fontPx, "left");
      }
    }

    function busColor(b, printMode) {
      const lc = String(b.color || "").toLowerCase();
      const neutral = !lc || lc === "#1f2937" || lc === "#111827" || lc === "#334155" || lc === "#1e40af";
      return neutral ? (printMode ? "#0369a1" : "#38bdf8") : wireStrokeForTheme(b.color, printMode);
    }

    function drawBusTrunkLines(c, sch, tx, ty, v, baseWireW, printMode) {
      const trunkW = baseWireW * 2.6;
      const ripW = Math.max(1.1, baseWireW * 0.9);
      const tapR = Math.max(2.0, Math.min(4.2, 0.85 * v.scale));
      const labels = [];
      for (const b of sch.bus_trunks || []) {
        const pts = b.points || [];
        if (pts.length < 2) continue;
        const stroke = busColor(b, printMode);
        c.save();
        c.strokeStyle = stroke; c.lineWidth = ripW; c.lineJoin = "round"; c.lineCap = "round";
        for (const rip of b.rippers || []) {
          const dx = rip.tap_x - rip.pin_x, dy = rip.tap_y - rip.pin_y;
          const adx = Math.abs(dx), ady = Math.abs(dy);
          c.beginPath();
          c.moveTo(tx(rip.pin_x), ty(rip.pin_y));
          if (adx > 0.05 && ady > 0.05) {
            const ch = Math.min(adx, ady, 3.8);
            const sxD = dx > 0 ? 1 : -1, syD = dy > 0 ? 1 : -1;
            if (adx >= ady) {
              c.lineTo(tx(rip.tap_x - sxD * ch), ty(rip.pin_y));
              c.lineTo(tx(rip.tap_x), ty(rip.pin_y + syD * ch));
            } else {
              c.lineTo(tx(rip.pin_x), ty(rip.tap_y - syD * ch));
              c.lineTo(tx(rip.pin_x + sxD * ch), ty(rip.tap_y));
            }
          }
          c.lineTo(tx(rip.tap_x), ty(rip.tap_y));
          c.stroke();
          c.fillStyle = stroke;
          c.beginPath(); c.arc(tx(rip.tap_x), ty(rip.tap_y), tapR, 0, Math.PI * 2); c.fill();
        }
        c.lineWidth = trunkW;
        c.beginPath();
        c.moveTo(tx(pts[0][0]), ty(pts[0][1]));
        for (let i = 1; i < pts.length; i++) c.lineTo(tx(pts[i][0]), ty(pts[i][1]));
        c.stroke();
        c.restore();

        let bestLen = -1;
        let midX = tx((pts[0][0] + pts[pts.length - 1][0]) / 2);
        let midY = ty((pts[0][1] + pts[pts.length - 1][1]) / 2);
        for (let i = 1; i < pts.length; i++) {
          const segLen = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          if (segLen > bestLen) {
            bestLen = segLen;
            midX = tx((pts[i - 1][0] + pts[i][0]) / 2);
            midY = ty((pts[i - 1][1] + pts[i][1]) / 2);
          }
        }
        const label = String(b.label || b.id || "");
        if (label) labels.push({ label, midX, midY, stroke });
      }
      return labels;
    }

    function drawRailFlags(c, sch, tx, ty, v, bg, printMode) {
      const flags = sch.rail_flags || [];
      const fontPx = Math.max(7.2, Math.min(11.0, 2.4 * v.scale));
      const stemW = Math.max(1.2, Math.min(2.4, 0.65 * v.scale));
      const capHalf = Math.max(3.6, Math.min(7.8, 1.9 * v.scale));
      const placedLabels = [];

      for (const f of flags) {
        const fx = tx(f.x), fy = ty(f.y);
        const hasPin = typeof f.pin_x === "number" && typeof f.pin_y === "number";
        const px = hasPin ? tx(f.pin_x) : fx, py = hasPin ? ty(f.pin_y) : fy;
        const pe = isPeOrGnd(f.net);
        const side = f.side || (f.is_top ? "top" : "bottom");
        const color = pe ? (printMode ? "#15803d" : "#22c55e") : f.color ? wireStrokeForTheme(f.color, printMode) : (printMode ? "#0369a1" : "#38bdf8");
        const textCol = pe ? (printMode ? "#15803d" : "#4ade80") : color;
        const nx = side === "left" ? -1 : side === "right" ? 1 : 0;
        const ny = side === "top" ? -1 : side === "bottom" ? 1 : 0;
        const txv = -ny, tyv = nx;

        c.save();
        c.strokeStyle = color; c.fillStyle = color; c.lineWidth = stemW;
        c.lineCap = "round"; c.lineJoin = "round";
        if (hasPin) { c.beginPath(); c.moveTo(px, py); c.lineTo(fx, fy); c.stroke(); }

        if (pe) {
          const step = Math.max(2.2, capHalf * 0.48);
          for (let i = 0; i < 3; i++) {
            const half = capHalf * (1 - i * 0.32);
            const bx = fx + nx * (i * step), by = fy + ny * (i * step);
            c.beginPath(); c.moveTo(bx - txv * half, by - tyv * half); c.lineTo(bx + txv * half, by + tyv * half); c.stroke();
          }
        } else {
          const aw = capHalf * 0.62, ah = capHalf * 0.88;
          c.beginPath();
          c.moveTo(fx, fy);
          c.lineTo(fx - nx * ah + txv * aw, fy - ny * ah + tyv * aw);
          c.lineTo(fx - nx * ah - txv * aw, fy - ny * ah - tyv * aw);
          c.closePath();
          c.fill();
          c.beginPath();
          c.moveTo(fx - txv * capHalf * 0.8, fy - tyv * capHalf * 0.8);
          c.lineTo(fx + txv * capHalf * 0.8, fy + tyv * capHalf * 0.8);
          c.stroke();
        }

        const label = String(f.net || "");
        if (label) {
          c.font = "700 " + fontPx.toFixed(1) + "px ui-monospace, monospace";
          const tw = c.measureText(label).width;
          const th = fontPx + 2;
          const pad = pe ? capHalf * 1.45 + 3 : 3.5;
          let lx = fx, ly = fy;
          if (side === "top") { ly = fy - pad - th / 2; }
          else if (side === "bottom") { ly = fy + pad + th / 2; }
          else if (side === "left") { lx = fx - pad - tw / 2; }
          else { lx = fx + pad + tw / 2; }

          // Skip duplicate identical label if it would collide directly with an already-placed one
          const collides = placedLabels.some((pl) =>
            Math.abs(pl.lx - lx) < (pl.tw + tw) / 2 + 2 &&
            Math.abs(pl.ly - ly) < (pl.th + th) / 2 + 1
          );
          if (!collides) {
            placedLabels.push({ lx, ly, tw, th, label });
            c.fillStyle = bg;
            c.fillRect(lx - tw / 2 - 2, ly - th / 2, tw + 4, th);
            c.fillStyle = textCol;
            c.textAlign = "center";
            c.textBaseline = "middle";
            c.fillText(label, lx, ly + 0.5);
          }
        }
        c.restore();
      }
    }

    function findWireAt(wires, wx, wy, horizOnly) {
      for (const w of wires) {
        const pts = w.points || [];
        for (let i = 1; i < pts.length; i++) {
          const x1 = pts[i - 1][0], y1 = pts[i - 1][1], x2 = pts[i][0], y2 = pts[i][1];
          if (horizOnly) {
            if (Math.abs(y1 - y2) < 0.08 && Math.abs(wy - y1) < 0.25 && wx >= Math.min(x1, x2) - 0.1 && wx <= Math.max(x1, x2) + 0.1) return w;
          } else if (wx >= Math.min(x1, x2) - 0.2 && wx <= Math.max(x1, x2) + 0.2 && wy >= Math.min(y1, y2) - 0.2 && wy <= Math.max(y1, y2) + 0.2) {
            if (Math.abs(y1 - y2) < 0.1 || Math.abs(x1 - x2) < 0.1) return w;
          }
        }
      }
      return null;
    }

    function drawSymbolCard(c, s, tx, ty, v, printMode, hasSel) {
      const wMm = symW(s), hMm = symH(s);
      const x = tx(s.x - wMm / 2), y = ty(s.y + hMm / 2);
      const pw = wMm * v.scale, ph = hMm * v.scale;
      const accentW = Math.max(3.5, Math.min(6.5, 1.7 * v.scale));
      const hl = !printMode && isDeviceHighlighted(s);
      const cardBg = printMode ? "#f8fafc" : "#131c2b";

      c.save();
      c.globalAlpha = hasSel && !hl ? 0.42 : 1;
      c.fillStyle = cardBg;
      c.strokeStyle = hl ? "#38bdf8" : printMode ? "#334155" : "#40516b";
      c.lineWidth = hl ? 2.4 : 1.25;
      c.beginPath(); c.roundRect(x, y, pw, ph, 4); c.fill(); c.stroke();

      c.fillStyle = s.color || "#334155";
      c.beginPath(); c.roundRect(x + 0.5, y + 0.5, Math.min(accentW, pw), Math.max(0, ph - 1), [3.5, 0, 0, 3.5]); c.fill();

      const pinR = Math.max(2.0, Math.min(4.0, 1.0 * v.scale));
      const showPinText = v.scale >= 1.35 || printMode;
      const pinFontPx = Math.max(6.6, Math.min(9.8, 2.25 * v.scale));
      const inset = pinR + 3.2;

      // Measure left/right pin label widths so device tag/subtitle never collides
      c.font = "600 " + pinFontPx.toFixed(1) + "px ui-monospace, monospace";
      let maxLeftW = 0, maxRightW = 0, hasTopPins = false;
      for (const p of s.pins || []) {
        if (showPinText && p.name) {
          const tw = c.measureText(p.name).width;
          if (p.side === "left") maxLeftW = Math.max(maxLeftW, tw);
          else if (p.side === "right") maxRightW = Math.max(maxRightW, tw);
        }
        if (p.side === "top") hasTopPins = true;
      }

      // Draw pins & unobstructed edge labels
      for (const p of s.pins || []) {
        const px = tx(p.x), py = ty(p.y);
        c.fillStyle = ROLE_COLORS[p.role] || "#cbd5e1";
        c.strokeStyle = printMode ? "#0f172a" : "#0b111c";
        c.lineWidth = 0.9;
        c.beginPath(); c.arc(px, py, pinR, 0, Math.PI * 2); c.fill(); c.stroke();

        if (showPinText && p.name) {
          c.fillStyle = printMode ? "#1e293b" : "#cbd5e1";
          if (p.side === "left") {
            c.textAlign = "left"; c.textBaseline = "middle";
            c.fillText(p.name, px + inset + (px - x < accentW ? accentW * 0.55 : 0), py);
          } else if (p.side === "right") {
            c.textAlign = "right"; c.textBaseline = "middle";
            c.fillText(p.name, px - inset, py);
          } else if (p.side === "top") {
            c.textAlign = "center"; c.textBaseline = "top";
            c.fillText(p.name, px, py + inset);
          } else if (p.side === "bottom") {
            c.textAlign = "center"; c.textBaseline = "bottom";
            c.fillText(p.name, px, py - inset);
          }
        }
      }

      // Compute safe interior text column avoiding left/right pin text
      const padL = maxLeftW > 0 ? Math.min(pw * 0.44, accentW + inset + maxLeftW + 5) : accentW + 5;
      const padR = maxRightW > 0 ? Math.min(pw * 0.44, inset + maxRightW + 5) : 5;
      const safeW = pw - padL - padR;
      const tagSize = Math.max(7.8, Math.min(13.5, 3.4 * v.scale));
      const subSize = Math.max(6.8, Math.min(10.0, 2.35 * v.scale));
      const hasSub = ph >= tagSize + subSize + 18 && safeW >= 26 && (s.label || s.category);
      const tcx = safeW >= 18 ? x + padL + safeW / 2 : x + pw / 2 + accentW * 0.25;
      const maxTW = safeW >= 18 ? safeW : Math.max(14, pw - accentW - 8);
      const topClear = hasTopPins ? pinFontPx + inset + 6 : 8;
      const tcy = ph >= 52 ? y + Math.max(topClear + tagSize * 0.7, ph * 0.24) : y + ph / 2;

      // Halo behind tag/subtitle only when box is too narrow to clear side pin labels
      if (safeW < 24) {
        const hw = Math.min(pw - accentW - 4, Math.max(24, tagSize * String(s.tag).length * 0.65 + 6));
        const hh = hasSub ? tagSize + subSize + 8 : tagSize + 6;
        c.fillStyle = cardBg;
        c.fillRect(tcx - hw / 2, tcy - hh / 2, hw, hh);
      }

      c.font = "700 " + tagSize.toFixed(1) + "px ui-monospace, monospace";
      c.fillStyle = printMode ? "#0f172a" : "#f1f5f9";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(s.tag, tcx, hasSub ? tcy - subSize * 0.55 : tcy, maxTW);

      if (hasSub) {
        c.font = "500 " + subSize.toFixed(1) + "px ui-sans-serif, system-ui, sans-serif";
        c.fillStyle = printMode ? "#475569" : "#94a3b8";
        c.fillText(s.label || s.category || "", tcx, tcy + tagSize * 0.62, maxTW);
      }
      c.restore();
    }

    function drawScene(c, width, height, v, printMode) {
      const tx = (x) => x * v.scale + v.tx;
      const ty = (y) => v.ty - y * v.scale;
      const sch = data && data.schematic;
      const bg = printMode ? "#ffffff" : "#0b111c";

      c.fillStyle = bg;
      c.fillRect(0, 0, width, height);

      const stepMm = v.scale < 1.2 ? 40 : v.scale < 2.8 ? 20 : 10;
      const stepPx = stepMm * v.scale;
      if (stepPx >= 10) {
        c.strokeStyle = printMode ? "#e2e8f0" : "#152033";
        c.lineWidth = 1;
        c.beginPath();
        for (let x = ((v.tx % stepPx) + stepPx) % stepPx; x < width; x += stepPx) { c.moveTo(x, 0); c.lineTo(x, height); }
        for (let y = ((v.ty % stepPx) + stepPx) % stepPx; y < height; y += stepPx) { c.moveTo(0, y); c.lineTo(width, y); }
        c.stroke();
      }
      if (!sch) return;

      const hasSel = !printMode && selected != null;
      const baseWireW = printMode ? 1.65 : Math.max(1.35, Math.min(2.3, 0.72 * v.scale));
      const wires = sch.wires || [];
      const symMap = new Map();
      for (const s of sch.symbols || []) symMap.set(s.tag, s);

      if (sch.sheet_w && sch.sheet_h && !printMode) {
        c.save();
        c.strokeStyle = "#26354d"; c.setLineDash([6, 4]); c.lineWidth = 1;
        c.strokeRect(tx(0), ty(sch.sheet_h), sch.sheet_w * v.scale, sch.sheet_h * v.scale);
        c.restore();
      }

      // 1. Top/bottom horizontal power and return rails
      drawPowerRails(c, sch, tx, ty, v, baseWireW, printMode);

      // 2. Compact shielded cable ellipses
      const cableGroups = new Map();
      for (const w of wires) {
        if (!w.cable_id || !w.points || w.points.length < 2) continue;
        if (!cableGroups.has(w.cable_id)) cableGroups.set(w.cable_id, []);
        cableGroups.get(w.cable_id).push(w);
      }
      const shieldBonds = new Map();
      for (const cs of sch.cable_shields || []) shieldBonds.set(cs.cable_id, cs.pe_tag);
      for (const [cid, cwires] of cableGroups.entries()) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const w of cwires) {
          const p0 = w.points[0], p1 = w.points[w.points.length - 1];
          const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
          minX = Math.min(minX, mx); maxX = Math.max(maxX, mx);
          minY = Math.min(minY, my); maxY = Math.max(maxY, my);
        }
        if (maxX - minX > 45 || maxY - minY > 120) continue;
        const cx = tx((minX + maxX) / 2), cy = ty((minY + maxY) / 2);
        const rx = Math.max(8, ((maxX - minX) / 2) * v.scale + 6);
        const ry = Math.max(12, ((maxY - minY) / 2) * v.scale + 6);
        c.save();
        c.strokeStyle = printMode ? "#047857" : "#34d399";
        c.lineWidth = 1.3; c.setLineDash([4, 3]);
        c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.stroke();
        c.font = "700 9px ui-monospace, monospace";
        c.fillStyle = printMode ? "#047857" : "#34d399";
        c.textAlign = "center";
        c.fillText(cid, cx, cy - ry - 5);
        const peTag = shieldBonds.get(cid);
        if (peTag && symMap.has(peTag)) {
          const pe = symMap.get(peTag);
          c.strokeStyle = printMode ? "rgba(4,120,87,0.35)" : "rgba(52,211,153,0.35)";
          c.lineWidth = 0.9; c.setLineDash([3, 4]);
          c.beginPath(); c.moveTo(cx, cy - ry); c.lineTo(tx(pe.x), ty(pe.y)); c.stroke();
        }
        c.restore();
      }

      // 3. Bus trunk lines + 45-degree rippers (labels deferred over wires)
      const busLabels = drawBusTrunkLines(c, sch, tx, ty, v, baseWireW, printMode);

      // 4. Authoritative orthogonal wires (2-pass for selection glow)
      for (const pass of [0, 1]) {
        for (const w of wires) {
          const hl = !printMode && isWireHighlighted(w);
          if ((pass === 0 && hl) || (pass === 1 && !hl)) continue;
          const pts = w.points || [];
          if (pts.length < 2) continue;
          c.save();
          const stroke = wireStrokeForTheme(w.color, printMode);
          c.lineJoin = "round"; c.lineCap = "round";
          c.globalAlpha = hasSel && !hl ? 0.2 : 1;
          c.beginPath();
          c.moveTo(tx(pts[0][0]), ty(pts[0][1]));
          for (let i = 1; i < pts.length; i++) c.lineTo(tx(pts[i][0]), ty(pts[i][1]));
          if (hl) { c.strokeStyle = "rgba(56,189,248,0.42)"; c.lineWidth = 6.5; c.stroke(); }
          c.strokeStyle = stroke; c.lineWidth = hl ? 2.8 : baseWireW;
          if (w.shielded) c.setLineDash([7, 2.5]);
          c.stroke();
          c.restore();
        }
      }

      // 5. Semicircular bridge hops over non-connecting '+' crossings
      const crossings = sch.crossings || [];
      if (crossings.length > 0) {
        const hopR = Math.max(3.2, Math.min(8.0, 1.6 * v.scale));
        for (const cp of crossings) {
          const hw = findWireAt(wires, cp[0], cp[1], true);
          const hl = !printMode && hw != null && isWireHighlighted(hw);
          const stroke = hw ? wireStrokeForTheme(hw.color, printMode) : (printMode ? "#334155" : "#94a3b8");
          const cx = tx(cp[0]), cy = ty(cp[1]);
          c.save();
          c.globalAlpha = hasSel && !hl ? 0.25 : 1;
          c.strokeStyle = bg; c.lineWidth = Math.max(4.5, baseWireW * 2.5);
          c.beginPath(); c.moveTo(cx - hopR, cy); c.lineTo(cx + hopR, cy); c.stroke();
          c.strokeStyle = stroke; c.lineWidth = hl ? 2.8 : baseWireW;
          c.beginPath(); c.arc(cx, cy, hopR, Math.PI, 0, false); c.stroke();
          c.restore();
        }
      }

      // 6. Explicit T-junction solder dots
      const junctions = sch.junctions || [];
      if (junctions.length > 0) {
        const dotR = Math.max(2.4, Math.min(5.4, 1.1 * v.scale));
        for (const jp of junctions) {
          const w = findWireAt(wires, jp[0], jp[1], false);
          const hl = !printMode && w != null && isWireHighlighted(w);
          const fill = w ? wireStrokeForTheme(w.color, printMode) : (printMode ? "#0f172a" : "#e2e8f0");
          c.save();
          c.globalAlpha = hasSel && !hl ? 0.25 : 1;
          c.fillStyle = fill; c.strokeStyle = bg; c.lineWidth = 0.85;
          c.beginPath(); c.arc(tx(jp[0]), ty(jp[1]), dotR, 0, Math.PI * 2); c.fill(); c.stroke();
          c.restore();
        }
      }

      // 7. Bus trunk pill labels above wires so no wire slices across text
      const busFontPx = Math.max(8, Math.min(12.5, 2.75 * v.scale));
      for (const bl of busLabels) {
        drawPillBadge(c, bl.label, bl.midX, bl.midY, bl.stroke, printMode ? "#0c4a6e" : "#e0f2fe", printMode, busFontPx, "center");
      }

      // 8. Attached IEC rail stub flags with duplicate-overlap suppression
      drawRailFlags(c, sch, tx, ty, v, bg, printMode);

      // 9. Terminal strip jumper bars
      for (const j of sch.jumpers || []) {
        const sym = symMap.get(j.strip);
        if (!sym) continue;
        const pFrom = (sym.pins || []).find((p) => p.name.startsWith(String(j.from)));
        const pTo = (sym.pins || []).find((p) => p.name.startsWith(String(j.to)));
        if (!pFrom || !pTo) continue;
        const off = (j.level || 0) * 3;
        c.save();
        c.strokeStyle = "#f59e0b"; c.lineWidth = Math.max(2.5, 0.9 * v.scale);
        c.beginPath(); c.moveTo(tx(pFrom.x) + off, ty(pFrom.y)); c.lineTo(tx(pTo.x) + off, ty(pTo.y)); c.stroke();
        c.restore();
      }

      // 10. Authoritative unclamped device symbol cards
      for (const s of sch.symbols || []) drawSymbolCard(c, s, tx, ty, v, printMode, hasSel);
    }

    function draw() { rafId = 0; drawScene(ctx, cssW, cssH, view, false); }
    function scheduleDraw() { if (!rafId) rafId = requestAnimationFrame(draw); }

    function distToSegment(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1, dy = y2 - y1, lenSq = dx * dx + dy * dy;
      if (lenSq === 0) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function hitTest(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left, py = clientY - rect.top;
      const sch = data && data.schematic;
      if (!sch) return null;
      for (let i = (sch.symbols || []).length - 1; i >= 0; i--) {
        const s = sch.symbols[i], wMm = symW(s), hMm = symH(s);
        const x = sx(s.x - wMm / 2), y = sy(s.y + hMm / 2);
        if (px >= x && px <= x + wMm * view.scale && py >= y && py <= y + hMm * view.scale) {
          return { type: "device", tag: s.tag, label: s.label, category: s.category, line: s.line };
        }
      }
      let best = null, bestDist = 7;
      for (const w of sch.wires || []) {
        const pts = w.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const d = distToSegment(px, py, sx(pts[i][0]), sy(pts[i][1]), sx(pts[i + 1][0]), sy(pts[i + 1][1]));
          if (d < bestDist) {
            bestDist = d;
            best = { type: "wire", id: w.id, net: w.net, gauge: w.gauge, voltage: w.voltage, cable_id: w.cable_id, from_tag: w.from_tag, to_tag: w.to_tag, line: w.line };
          }
        }
      }
      return best;
    }

    function updateTooltip(hit, clientX, clientY) {
      if (!tooltipEl) return;
      if (!hit) { tooltipEl.hidden = true; return; }
      const rect = canvas.getBoundingClientRect();
      tooltipEl.textContent = hit.type === "device"
        ? hit.tag + " (" + (hit.label || hit.category) + ")"
        : hit.id + " · " + hit.net + " · " + hit.gauge + (hit.voltage ? " · " + hit.voltage + "V" : "") + (hit.cable_id ? " [" + hit.cable_id + "]" : "");
      tooltipEl.style.left = Math.min(rect.width - 180, Math.max(8, clientX - rect.left + 12)) + "px";
      tooltipEl.style.top = Math.min(rect.height - 44, Math.max(8, clientY - rect.top + 12)) + "px";
      tooltipEl.hidden = false;
    }

    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      dragState = { id: e.pointerId, startX: e.clientX, startY: e.clientY, tx: view.tx, ty: view.ty, moved: false };
    });
    canvas.addEventListener("pointermove", (e) => {
      if (dragState && dragState.id === e.pointerId) {
        const dx = e.clientX - dragState.startX, dy = e.clientY - dragState.startY;
        if (Math.abs(dx) + Math.abs(dy) > 3) dragState.moved = true;
        view.tx = dragState.tx + dx; view.ty = dragState.ty + dy;
        scheduleDraw(); return;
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
        selected = hitTest(e.clientX, e.clientY);
        if (cb.onSelect) cb.onSelect(selected);
        scheduleDraw();
      }
    });
    canvas.addEventListener("pointerleave", () => { hovered = null; if (tooltipEl) tooltipEl.hidden = true; scheduleDraw(); });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.14 : 0.88, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });

    function setData(nextData, shouldFit) {
      data = nextData;
      const st = (nextData && nextData.stats) || {};
      canvas.setAttribute("aria-label", "2D electrical schematic with " + (st.components || 0) + " components and " + (st.wires || 0) + " wires");
      if (shouldFit) fit(); else scheduleDraw();
    }

    function renderPngCanvas() {
      const outW = 2400, outH = 1600, titleH = 156, margin = 40;
      const off = document.createElement("canvas");
      off.width = outW; off.height = outH;
      const oc = off.getContext("2d");
      const b = getBounds();
      const bw = Math.max(40, b.maxX - b.minX), bh = Math.max(30, b.maxY - b.minY);
      const areaW = outW - margin * 2, areaH = outH - margin * 2 - titleH;
      const sc = Math.min(areaW / bw, areaH / bh);
      drawScene(oc, outW, outH, {
        scale: sc,
        tx: margin + (areaW - bw * sc) / 2 - b.minX * sc,
        ty: margin + (areaH + bh * sc) / 2 + b.minY * sc,
      }, true);

      oc.strokeStyle = "#0f172a"; oc.lineWidth = 4;
      oc.strokeRect(20, 20, outW - 40, outH - 40);
      const tbY = outH - 20 - titleH;
      oc.fillStyle = "#f1f5f9"; oc.fillRect(22, tbY, outW - 44, titleH - 2);
      oc.strokeStyle = "#0f172a"; oc.lineWidth = 2.5;
      oc.beginPath(); oc.moveTo(20, tbY); oc.lineTo(outW - 20, tbY); oc.stroke();

      const enc = (data && data.enclosure) || {}, st = (data && data.stats) || {};
      const dateStr = new Date().toISOString().slice(0, 10);
      oc.fillStyle = "#0f172a"; oc.font = "800 34px ui-sans-serif, system-ui, sans-serif";
      oc.textAlign = "left"; oc.textBaseline = "top";
      oc.fillText((enc.id || "PANEL") + " SCHEMATIC", 48, tbY + 26);
      oc.fillStyle = "#334155"; oc.font = "600 21px ui-monospace, monospace";
      oc.fillText((enc.w_mm || 0) + " x " + (enc.h_mm || 0) + " x " + (enc.d_mm || 0) + " mm | " + (enc.nema || "NEMA 12") + " | " + (enc.material || "Steel"), 48, tbY + 74);
      oc.fillStyle = "#475569"; oc.font = "500 18px ui-sans-serif, system-ui, sans-serif";
      oc.fillText("Generated locally with KlemCAD Live Editor (" + dateStr + ") | Not stamped for field certification", 48, tbY + 112);

      const midX = 1180, legX = 1880;
      oc.beginPath(); oc.moveTo(midX, tbY); oc.lineTo(midX, outH - 20); oc.stroke();
      oc.fillStyle = "#0f172a"; oc.font = "700 19px ui-monospace, monospace";
      oc.fillText("PARTS: " + (st.components || 0) + "   WIRES: " + (st.wires || 0) + "   CABLES: " + (st.cables || 0), midX + 32, tbY + 30);
      oc.fillText("HEAT: " + (st.total_watts || 0) + " W   TEMP: " + (st.internal_temp_c || 0) + " C   SCCR: " + (st.panel_sccr_ka || 0) + " kA", midX + 32, tbY + 66);
      oc.fillStyle = (st.errors || 0) > 0 ? "#b91c1c" : "#047857";
      oc.fillText("CHECKS: " + (st.errors || 0) + " ERRORS, " + (st.warnings || 0) + " WARNINGS | MAX DUCT: " + (st.max_duct_fill_pct || 0) + "%", midX + 32, tbY + 104);

      oc.strokeStyle = "#0f172a";
      oc.beginPath(); oc.moveTo(legX, tbY); oc.lineTo(legX, outH - 20); oc.stroke();
      oc.fillStyle = "#0f172a"; oc.font = "700 17px ui-sans-serif, system-ui, sans-serif";
      oc.fillText("LEGEND", legX + 26, tbY + 20);
      [["#dc2626", "AC Power"], ["#2563eb", "24V Control"], ["#eab308", "Safety"], ["#16a34a", "PE / Shield"]].forEach((item, idx) => {
        const lx = legX + 26 + (idx % 2) * 235, ly = tbY + 62 + Math.floor(idx / 2) * 38;
        oc.strokeStyle = item[0]; oc.lineWidth = 5;
        oc.beginPath(); oc.moveTo(lx, ly); oc.lineTo(lx + 34, ly); oc.stroke();
        oc.font = "600 16px ui-monospace, monospace"; oc.fillStyle = "#1e293b";
        oc.fillText(item[1], lx + 44, ly - 8);
      });
      return off;
    }

    function exportSchematicPng(filename) {
      return new Promise((resolve, reject) => {
        renderPngCanvas().toBlob((blob) => {
          if (!blob) { reject(new Error("PNG encoding failed.")); return; }
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = filename || "klemcad_schematic.png";
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          resolve(blob);
        }, "image/png");
      });
    }

    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);
    window.addEventListener("resize", resize);
    resize();

    return {
      setData,
      setSelection: (sel) => { selected = sel || null; scheduleDraw(); },
      fit,
      zoomIn: () => zoomBy(1.2),
      zoomOut: () => zoomBy(0.82),
      exportSchematicPng,
      resize,
    };
  }

  window.KlemSchematicRenderer = { create: createSchematicRenderer };
})();
