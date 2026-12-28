/* KlemCAD Live Editor: HiDPI 2D schematic canvas renderer, vector SVG and PNG exporter. */
(function () {
  "use strict";

  const ROLE_COLORS = {
    PowerIn: "#ef4444", PowerOut: "#f59e0b", Power: "#ef4444", Safety: "#eab308",
    Analog: "#fb923c", Comm: "#38bdf8", ProtectiveEarth: "#22c55e", Ground: "#22c55e",
    Control: "#60a5fa", Io: "#93c5fd", PassThrough: "#cbd5e1",
  };

  const SVG_MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  const SVG_SANS_FONT = "ui-sans-serif, system-ui, -apple-system, sans-serif";

  function escXml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function fmtNum(n) {
    if (typeof n !== "number" || !isFinite(n)) return "0";
    const r = Math.round(n * 100) / 100;
    return Object.is(r, -0) ? "0" : String(r);
  }

  function fmtScale(n) {
    if (typeof n !== "number" || !isFinite(n)) return "1";
    const r = Math.round(n * 10000) / 10000;
    return Object.is(r, -0) ? "0" : String(r);
  }

  function fmtAlpha(n) {
    if (typeof n !== "number" || !isFinite(n)) return "1";
    const r = Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
    return String(r);
  }

  function parseSvgColor(raw) {
    const s = String(raw == null ? "#000000" : raw).trim();
    if (!s || s.toLowerCase() === "transparent" || s.toLowerCase() === "none") {
      return { color: "none", alpha: 0 };
    }
    const rgba = s.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i);
    if (rgba) {
      return { color: "rgb(" + rgba[1] + "," + rgba[2] + "," + rgba[3] + ")", alpha: Math.max(0, Math.min(1, parseFloat(rgba[4]))) };
    }
    return { color: s, alpha: 1 };
  }

  function parseCssFont(fontStr) {
    const s = String(fontStr || "12px " + SVG_SANS_FONT);
    const m = s.match(/^\s*(?:(italic|oblique|normal)\s+)?(?:(bold|bolder|lighter|\d{3})\s+)?(\d+(?:\.\d+)?)px\s+(.+)$/i);
    if (!m) {
      return { style: "normal", weight: "400", size: 12, family: SVG_SANS_FONT, isMono: false };
    }
    const style = m[1] ? m[1].toLowerCase() : "normal";
    const weight = m[2] ? m[2].toLowerCase() : "400";
    const size = parseFloat(m[3]) || 12;
    const isMono = m[4].toLowerCase().includes("mono");
    return { style, weight, size, family: isMono ? SVG_MONO_FONT : SVG_SANS_FONT, isMono };
  }

  function fallbackMeasureText(text, font) {
    const str = String(text == null ? "" : text);
    const wNum = parseInt(font.weight, 10);
    const isBold = font.weight === "bold" || font.weight === "bolder" || (isFinite(wNum) && wNum >= 600);
    if (font.isMono) {
      return str.length * font.size * (isBold ? 0.62 : 0.60);
    }
    let width = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === " ") width += 0.28;
      else if ("iIl1|.,:;!'`".includes(ch)) width += 0.30;
      else if ("tfrj()[]-".includes(ch)) width += 0.38;
      else if ("mMwW".includes(ch)) width += 0.85;
      else if (ch >= "A" && ch <= "Z") width += 0.68;
      else width += 0.55;
    }
    return width * font.size * (isBold ? 1.04 : 1.0);
  }

  function createSvgContext(width, height, titleText) {
    const w = Math.max(1, Math.round(width || 2400));
    const h = Math.max(1, Math.round(height || 1600));
    const out = [];
    let pathCmds = [];
    let curX = 0, curY = 0, startX = 0, startY = 0, hasSubpath = false;
    let measureCtx = null;

    if (typeof document !== "undefined" && typeof document.createElement === "function") {
      try {
        const mc = document.createElement("canvas");
        measureCtx = mc.getContext("2d");
      } catch (_err) {
        measureCtx = null;
      }
    }

    const defaultState = () => ({
      fillStyle: "#000000",
      strokeStyle: "#000000",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      globalAlpha: 1,
      font: "10px " + SVG_SANS_FONT,
      textAlign: "start",
      textBaseline: "alphabetic",
      lineDash: [],
      groupsOpen: 0,
    });

    let state = defaultState();
    const stack = [];

    function strokeAttrs() {
      const parsed = parseSvgColor(state.strokeStyle);
      if (parsed.color === "none" || parsed.alpha <= 0) return null;
      const op = state.globalAlpha * parsed.alpha;
      if (op <= 0) return null;
      const attrs = [
        'stroke="' + escXml(parsed.color) + '"',
        'stroke-width="' + fmtNum(state.lineWidth) + '"',
      ];
      if (state.lineCap && state.lineCap !== "butt") attrs.push('stroke-linecap="' + escXml(state.lineCap) + '"');
      if (state.lineJoin && state.lineJoin !== "miter") attrs.push('stroke-linejoin="' + escXml(state.lineJoin) + '"');
      if (state.lineDash && state.lineDash.length > 0) {
        attrs.push('stroke-dasharray="' + state.lineDash.map(fmtNum).join(" ") + '"');
      }
      if (op < 0.999) attrs.push('stroke-opacity="' + fmtAlpha(op) + '"');
      return attrs.join(" ");
    }

    function fillAttrs() {
      const parsed = parseSvgColor(state.fillStyle);
      if (parsed.color === "none" || parsed.alpha <= 0) return null;
      const op = state.globalAlpha * parsed.alpha;
      if (op <= 0) return null;
      const attrs = ['fill="' + escXml(parsed.color) + '"'];
      if (op < 0.999) attrs.push('fill-opacity="' + fmtAlpha(op) + '"');
      return attrs.join(" ");
    }

    function pushMoveTo(x, y) {
      pathCmds.push("M" + fmtNum(x) + " " + fmtNum(y));
      curX = x; curY = y; startX = x; startY = y; hasSubpath = true;
    }

    function pushLineTo(x, y) {
      if (!hasSubpath) { pushMoveTo(x, y); return; }
      pathCmds.push("L" + fmtNum(x) + " " + fmtNum(y));
      curX = x; curY = y;
    }

    function appendArc(cx, cy, rx, ry, rotation, startAngle, endAngle, ccw) {
      if (!(rx > 0) || !(ry > 0)) return;
      const cosR = Math.cos(rotation || 0), sinR = Math.sin(rotation || 0);
      const rotDeg = ((rotation || 0) * 180) / Math.PI;
      const ptAt = (a) => {
        const px = rx * Math.cos(a), py = ry * Math.sin(a);
        return [cx + px * cosR - py * sinR, cy + px * sinR + py * cosR];
      };
      const rawDelta = endAngle - startAngle;
      const isFull = Math.abs(rawDelta) >= Math.PI * 2 - 1e-6;
      const p0 = ptAt(startAngle);
      if (!hasSubpath) pushMoveTo(p0[0], p0[1]);
      else pushLineTo(p0[0], p0[1]);

      if (isFull) {
        const midAngle = startAngle + (ccw ? -Math.PI : Math.PI);
        const pm = ptAt(midAngle);
        const sweep = ccw ? 0 : 1;
        pathCmds.push("A" + fmtNum(rx) + " " + fmtNum(ry) + " " + fmtNum(rotDeg) + " 1 " + sweep + " " + fmtNum(pm[0]) + " " + fmtNum(pm[1]));
        pathCmds.push("A" + fmtNum(rx) + " " + fmtNum(ry) + " " + fmtNum(rotDeg) + " 1 " + sweep + " " + fmtNum(p0[0]) + " " + fmtNum(p0[1]));
        curX = p0[0]; curY = p0[1];
        return;
      }

      let delta = rawDelta;
      if (!ccw) {
        while (delta < 0) delta += Math.PI * 2;
        while (delta > Math.PI * 2) delta -= Math.PI * 2;
      } else {
        while (delta > 0) delta -= Math.PI * 2;
        while (delta < -Math.PI * 2) delta += Math.PI * 2;
      }
      if (Math.abs(delta) < 1e-6) return;
      const p1 = ptAt(endAngle);
      const largeArc = Math.abs(delta) > Math.PI ? 1 : 0;
      const sweep = ccw ? 0 : 1;
      pathCmds.push("A" + fmtNum(rx) + " " + fmtNum(ry) + " " + fmtNum(rotDeg) + " " + largeArc + " " + sweep + " " + fmtNum(p1[0]) + " " + fmtNum(p1[1]));
      curX = p1[0]; curY = p1[1];
    }

    function normalizeCornerRadii(radii, rw, rh) {
      let tl = 0, tr = 0, br = 0, bl = 0;
      if (typeof radii === "number") {
        tl = tr = br = bl = Math.max(0, isFinite(radii) ? radii : 0);
      } else if (Array.isArray(radii)) {
        const num = (v) => Math.max(0, typeof v === "number" && isFinite(v) ? v : 0);
        if (radii.length === 1) { tl = tr = br = bl = num(radii[0]); }
        else if (radii.length === 2) { tl = br = num(radii[0]); tr = bl = num(radii[1]); }
        else if (radii.length === 3) { tl = num(radii[0]); tr = bl = num(radii[1]); br = num(radii[2]); }
        else if (radii.length >= 4) { tl = num(radii[0]); tr = num(radii[1]); br = num(radii[2]); bl = num(radii[3]); }
      }
      let scale = 1;
      if (tl + tr > rw && tl + tr > 0) scale = Math.min(scale, rw / (tl + tr));
      if (bl + br > rw && bl + br > 0) scale = Math.min(scale, rw / (bl + br));
      if (tl + bl > rh && tl + bl > 0) scale = Math.min(scale, rh / (tl + bl));
      if (tr + br > rh && tr + br > 0) scale = Math.min(scale, rh / (tr + br));
      return [tl * scale, tr * scale, br * scale, bl * scale];
    }

    return {
      get fillStyle() { return state.fillStyle; },
      set fillStyle(v) { state.fillStyle = v; },
      get strokeStyle() { return state.strokeStyle; },
      set strokeStyle(v) { state.strokeStyle = v; },
      get lineWidth() { return state.lineWidth; },
      set lineWidth(v) { if (typeof v === "number" && isFinite(v) && v >= 0) state.lineWidth = v; },
      get lineCap() { return state.lineCap; },
      set lineCap(v) { state.lineCap = String(v); },
      get lineJoin() { return state.lineJoin; },
      set lineJoin(v) { state.lineJoin = String(v); },
      get globalAlpha() { return state.globalAlpha; },
      set globalAlpha(v) { if (typeof v === "number" && isFinite(v)) state.globalAlpha = Math.max(0, Math.min(1, v)); },
      get font() { return state.font; },
      set font(v) { state.font = String(v); },
      get textAlign() { return state.textAlign; },
      set textAlign(v) { state.textAlign = String(v); },
      get textBaseline() { return state.textBaseline; },
      set textBaseline(v) { state.textBaseline = String(v); },

      save() {
        stack.push({
          fillStyle: state.fillStyle,
          strokeStyle: state.strokeStyle,
          lineWidth: state.lineWidth,
          lineCap: state.lineCap,
          lineJoin: state.lineJoin,
          globalAlpha: state.globalAlpha,
          font: state.font,
          textAlign: state.textAlign,
          textBaseline: state.textBaseline,
          lineDash: state.lineDash.slice(),
          groupsOpen: 0,
        });
      },
      restore() {
        for (let i = 0; i < state.groupsOpen; i++) out.push("</g>");
        if (stack.length > 0) state = stack.pop();
      },
      translate(dx, dy) {
        if (!isFinite(dx) || !isFinite(dy)) return;
        out.push('<g transform="translate(' + fmtNum(dx) + "," + fmtNum(dy) + ')">');
        state.groupsOpen += 1;
      },
      scale(sxv, syv) {
        if (!isFinite(sxv) || !isFinite(syv)) return;
        out.push('<g transform="scale(' + fmtScale(sxv) + "," + fmtScale(syv) + ')">');
        state.groupsOpen += 1;
      },
      setLineDash(arr) {
        state.lineDash = Array.isArray(arr) ? arr.map(Number).filter((n) => isFinite(n) && n >= 0) : [];
      },
      fillRect(x, y, rw, rh) {
        if (!isFinite(x) || !isFinite(y) || !isFinite(rw) || !isFinite(rh) || rw === 0 || rh === 0) return;
        const fa = fillAttrs();
        if (!fa) return;
        const rx = rw < 0 ? x + rw : x, ry = rh < 0 ? y + rh : y;
        out.push('<rect x="' + fmtNum(rx) + '" y="' + fmtNum(ry) + '" width="' + fmtNum(Math.abs(rw)) + '" height="' + fmtNum(Math.abs(rh)) + '" ' + fa + "/>");
      },
      strokeRect(x, y, rw, rh) {
        if (!isFinite(x) || !isFinite(y) || !isFinite(rw) || !isFinite(rh) || rw === 0 || rh === 0) return;
        const sa = strokeAttrs();
        if (!sa) return;
        const rx = rw < 0 ? x + rw : x, ry = rh < 0 ? y + rh : y;
        out.push('<rect x="' + fmtNum(rx) + '" y="' + fmtNum(ry) + '" width="' + fmtNum(Math.abs(rw)) + '" height="' + fmtNum(Math.abs(rh)) + '" fill="none" ' + sa + "/>");
      },
      beginPath() {
        pathCmds = [];
        hasSubpath = false;
      },
      closePath() {
        if (hasSubpath) {
          pathCmds.push("Z");
          curX = startX; curY = startY;
        }
      },
      moveTo(x, y) {
        if (isFinite(x) && isFinite(y)) pushMoveTo(x, y);
      },
      lineTo(x, y) {
        if (isFinite(x) && isFinite(y)) pushLineTo(x, y);
      },
      arc(cx, cy, r, startAngle, endAngle, ccw) {
        if (isFinite(cx) && isFinite(cy) && isFinite(r) && isFinite(startAngle) && isFinite(endAngle)) {
          appendArc(cx, cy, r, r, 0, startAngle, endAngle, Boolean(ccw));
        }
      },
      ellipse(cx, cy, rx, ry, rotation, startAngle, endAngle, ccw) {
        if (isFinite(cx) && isFinite(cy) && isFinite(rx) && isFinite(ry) && isFinite(startAngle) && isFinite(endAngle)) {
          appendArc(cx, cy, rx, ry, rotation || 0, startAngle, endAngle, Boolean(ccw));
        }
      },
      roundRect(x, y, rw, rh, radii) {
        if (!isFinite(x) || !isFinite(y) || !isFinite(rw) || !isFinite(rh)) return;
        const x0 = rw < 0 ? x + rw : x, y0 = rh < 0 ? y + rh : y;
        const wAbs = Math.abs(rw), hAbs = Math.abs(rh);
        if (wAbs === 0 || hAbs === 0) return;
        const [tl, tr, br, bl] = normalizeCornerRadii(radii, wAbs, hAbs);
        pushMoveTo(x0 + tl, y0);
        pushLineTo(x0 + wAbs - tr, y0);
        if (tr > 0) pathCmds.push("A" + fmtNum(tr) + " " + fmtNum(tr) + " 0 0 1 " + fmtNum(x0 + wAbs) + " " + fmtNum(y0 + tr));
        pushLineTo(x0 + wAbs, y0 + hAbs - br);
        if (br > 0) pathCmds.push("A" + fmtNum(br) + " " + fmtNum(br) + " 0 0 1 " + fmtNum(x0 + wAbs - br) + " " + fmtNum(y0 + hAbs));
        pushLineTo(x0 + bl, y0 + hAbs);
        if (bl > 0) pathCmds.push("A" + fmtNum(bl) + " " + fmtNum(bl) + " 0 0 1 " + fmtNum(x0) + " " + fmtNum(y0 + hAbs - bl));
        pushLineTo(x0, y0 + tl);
        if (tl > 0) pathCmds.push("A" + fmtNum(tl) + " " + fmtNum(tl) + " 0 0 1 " + fmtNum(x0 + tl) + " " + fmtNum(y0));
        pathCmds.push("Z");
        curX = x0 + tl; curY = y0; startX = curX; startY = curY;
      },
      fill() {
        if (pathCmds.length === 0) return;
        const fa = fillAttrs();
        if (!fa) return;
        out.push('<path d="' + pathCmds.join("") + '" ' + fa + ' stroke="none"/>');
      },
      stroke() {
        if (pathCmds.length === 0) return;
        const sa = strokeAttrs();
        if (!sa) return;
        out.push('<path d="' + pathCmds.join("") + '" fill="none" ' + sa + "/>");
      },
      measureText(text) {
        const font = parseCssFont(state.font);
        if (measureCtx) {
          try {
            measureCtx.font = state.font;
            const m = measureCtx.measureText(String(text == null ? "" : text));
            if (m && typeof m.width === "number" && isFinite(m.width)) return { width: m.width };
          } catch (_err) {
            // Fall through to deterministic metrics
          }
        }
        return { width: fallbackMeasureText(text, font) };
      },
      fillText(text, x, y, maxWidth) {
        const str = String(text == null ? "" : text);
        if (!str || !isFinite(x) || !isFinite(y)) return;
        const fa = fillAttrs();
        if (!fa) return;
        const font = parseCssFont(state.font);
        let anchor = "start";
        if (state.textAlign === "center") anchor = "middle";
        else if (state.textAlign === "right" || state.textAlign === "end") anchor = "end";
        let yOff = 0;
        if (state.textBaseline === "top") yOff = font.size * 0.80;
        else if (state.textBaseline === "hanging") yOff = font.size * 0.72;
        else if (state.textBaseline === "middle") yOff = font.size * 0.35;
        else if (state.textBaseline === "bottom") yOff = -font.size * 0.20;
        else if (state.textBaseline === "ideographic") yOff = -font.size * 0.15;

        const attrs = [
          'x="' + fmtNum(x) + '"',
          'y="' + fmtNum(y + yOff) + '"',
          fa,
          'font-family="' + escXml(font.family) + '"',
          'font-size="' + fmtNum(font.size) + '"',
        ];
        if (font.weight && font.weight !== "400" && font.weight !== "normal") {
          attrs.push('font-weight="' + escXml(font.weight) + '"');
        }
        if (font.style && font.style !== "normal") {
          attrs.push('font-style="' + escXml(font.style) + '"');
        }
        if (anchor !== "start") attrs.push('text-anchor="' + anchor + '"');
        if (str.includes("  ") || /^\s|\s$/.test(str)) attrs.push('xml:space="preserve"');
        if (typeof maxWidth === "number" && isFinite(maxWidth) && maxWidth > 0) {
          const measured = this.measureText(str).width;
          if (measured > maxWidth) {
            attrs.push('textLength="' + fmtNum(maxWidth) + '"');
            attrs.push('lengthAdjust="spacingAndGlyphs"');
          }
        }
        out.push("<text " + attrs.join(" ") + ">" + escXml(str) + "</text>");
      },
      toSvg() {
        let closing = "";
        for (let i = 0; i < state.groupsOpen; i++) closing += "</g>";
        for (let j = stack.length - 1; j >= 0; j--) {
          for (let k = 0; k < stack[j].groupsOpen; k++) closing += "</g>";
        }
        const labelAttr = titleText ? ' role="img" aria-label="' + escXml(titleText) + '"' : "";
        return '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '"' + labelAttr + ">\n" +
          out.join("\n") + closing + "\n</svg>\n";
      },
    };
  }

  function createSchematicRenderer(canvas, tooltipEl, callbacks) {
    const cb = callbacks || {};
    const ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    let data = null;
    let view = { scale: 2.2, tx: 20, ty: 20 };
    let cssW = 800, cssH = 420, rafId = 0;
    let hovered = null, selected = null, dragState = null;

    const symW = (s) => (typeof s.w === "number" && s.w > 0 ? s.w : 32);
    const symH = (s) => (typeof s.h === "number" && s.h > 0 ? s.h : 20);
    const sx = (x) => x * view.scale + view.tx;
    const sy = (y) => view.ty - y * view.scale;

    function isPeNet(name) {
      const u = String(name || "").toUpperCase();
      return u === "PE" || u.startsWith("PE_") || u.startsWith("PE0") || u.startsWith("PE1") ||
        u === "SHLD" || u.startsWith("SHLD") || u.includes("SHIELD") || u === "EARTH";
    }

    function isDcReturnNet(name) {
      if (isPeNet(name)) return false;
      const u = String(name || "").toUpperCase();
      return u === "0V" || u === "0VDC" || u === "GND" || u.includes("GND") ||
        u === "COM" || u.endsWith("_COM") || u.endsWith("_0V") || /^V\d+_N$/.test(u);
    }

    function isAcNeutralNet(name) {
      const u = String(name || "").toUpperCase();
      return u === "AC_N" || u === "AC_IN_N" || u.endsWith("_AC_N") || /^AC\d*_N$/.test(u);
    }

    const CLASS_COLORS = {
      pe:      { dark: "#22c55e", print: "#16a34a" },
      safety:  { dark: "#eab308", print: "#ca8a04" },
      ac:      { dark: "#ef4444", print: "#dc2626" },
      dc48:    { dark: "#f59e0b", print: "#d97706" },
      analog:  { dark: "#c084fc", print: "#9333ea" },
      comm:    { dark: "#22d3ee", print: "#0891b2" },
      ctrl:    { dark: "#60a5fa", print: "#2563eb" },
      ret:     { dark: "#94a3b8", print: "#475569" },
    };

    function classifyNet(netName, voltage, rawHex) {
      const u = String(netName || "").toUpperCase();
      const v = typeof voltage === "number" ? voltage : 0;
      const lc = String(rawHex || "").toLowerCase();
      // 1. PE / Shield ALWAYS green
      if (isPeNet(u) || lc === "#16a34a" || lc === "#22c55e") return "pe";
      // 2. DC 0V return (V48_N, V24_N, 0V, GND, AGND, EGND) ALWAYS slate gray (NEVER orange!)
      if (isDcReturnNet(u)) return "ret";
      // 3. AC Neutral (AC_N, AC_IN_N) neutral slate gray (distinct from red AC hot!)
      if (isAcNeutralNet(u)) return "ret";
      // 4. Safety / E-Stop / STO ALWAYS yellow
      if (u.includes("ESTOP") || u.startsWith("SAF") || u.startsWith("STO") || lc === "#eab308" || lc === "#facc15") return "safety";
      // 5. 48VDC positive power (V48_P, V48_RAW, V48_PROT, MOT_DRV, CBL_X/Y/Z) ALWAYS orange
      if (u.startsWith("V48") || u.startsWith("MOT_DRV") || u.startsWith("CBL_X") || u.startsWith("CBL_Y") || u.startsWith("CBL_Z") || (v >= 36 && v < 100)) return "dc48";
      // 6. AC Power hot lines (AC_L*, AC_PWR_*, AC24_*, AC48_*, AC_IN_L, L*_MAIN/VFD/CTL, M*_U/V/W) ALWAYS red
      if (v >= 100 || u.startsWith("AC") || /^L[123](_|$)/.test(u) || /^M\d+_[UVW]$/.test(u)) return "ac";
      // 7. Analog / Step-Dir ALWAYS purple
      if (u.includes("STP") || u.includes("ARC") || u.includes("THC") || u.includes("AIN")) return "analog";
      // 8. Comm / Ethernet ALWAYS cyan
      if (u.includes("ETH") || u.includes("RS485") || u.includes("CAN") || u.includes("MODBUS")) return "comm";
      // 9. Raw color fallback
      if (lc === "#dc2626" || lc === "#ef4444") return "ac";
      if (lc === "#ea580c" || lc === "#fb923c") return "analog";
      return "ctrl";
    }

    function colorForClass(cls, printMode) {
      const entry = CLASS_COLORS[cls] || CLASS_COLORS.ctrl;
      return printMode ? entry.print : entry.dark;
    }

    function buildNetVoltageMap(sch) {
      const m = new Map();
      for (const w of (sch && sch.wires) || []) {
        if (w.net && typeof w.voltage === "number" && !m.has(w.net)) {
          m.set(w.net, w.voltage);
        }
      }
      return m;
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
      if (!canvas || !ctx || typeof canvas.getBoundingClientRect !== "function") return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      cssW = rect.width; cssH = rect.height;
      const dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scheduleDraw();
    }

    function getSelectedNetSet() {
      if (!selected) return null;
      const set = new Set();
      if (Array.isArray(selected.nets)) {
        for (const n of selected.nets) if (n) set.add(String(n));
      }
      if (selected.net) set.add(String(selected.net));
      return set.size > 0 ? set : null;
    }

    function isWireHighlighted(w) {
      if (selected && (selected.type === "wire" || selected.type === "net")) {
        const netSet = getSelectedNetSet();
        if (netSet && netSet.has(String(w.net))) return true;
        if (w.id && selected.id && w.id === selected.id) return true;
        return false;
      }
      if (selected && selected.type === "device") return w.from_tag === selected.tag || w.to_tag === selected.tag;
      if (hovered && (hovered.type === "wire" || hovered.type === "net")) {
        if (Array.isArray(hovered.nets) && hovered.nets.includes(String(w.net))) return true;
        return hovered.net === w.net || (hovered.id && hovered.id === w.id);
      }
      return false;
    }

    function isDeviceHighlighted(s) {
      if (selected && selected.type === "device") return s.tag === selected.tag;
      if (selected && selected.type === "wire") return s.tag === selected.from_tag || s.tag === selected.to_tag;
      return Boolean(hovered && hovered.type === "device" && s.tag === hovered.tag);
    }

    function wireStrokeForTheme(hex, printMode, netName, voltage) {
      if (netName) {
        return colorForClass(classifyNet(netName, voltage, hex), printMode);
      }
      const lc = (hex || "#60a5fa").toLowerCase();
      if (!printMode && (lc === "#1f2937" || lc === "#111827" || lc === "#000000" || lc === "#334155")) return "#ef4444";
      if (printMode && (lc === "#f1f5f9" || lc === "#ffffff" || lc === "#e2e8f0")) return "#475569";
      return hex || (printMode ? "#2563eb" : "#60a5fa");
    }

    function drawPillBadge(c, label, cx, cy, strokeColor, textColor, printMode, fontPx, alignMode) {
      if (!label) return;
      c.save();
      c.font = "700 " + fontPx.toFixed(1) + "px ui-monospace, monospace";
      const tw = c.measureText(label).width;
      const padX = Math.max(2.2, fontPx * 0.48);
      const bw = tw + padX * 2;
      const bh = Math.max(fontPx * 1.38, fontPx + 2.4);
      const bx = alignMode === "right" ? cx - bw : alignMode === "left" ? cx : cx - bw / 2;
      const by = cy - bh / 2;
      c.fillStyle = printMode ? "#f8fafc" : "#0f172a";
      c.strokeStyle = strokeColor;
      c.lineWidth = Math.max(0.75, Math.min(1.8, fontPx * 0.13));
      c.beginPath();
      c.roundRect(bx, by, bw, bh, Math.min(3.5, bh * 0.28));
      c.fill();
      c.stroke();
      c.fillStyle = textColor;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(label, bx + bw / 2, cy + 0.35);
      c.restore();
    }

    function drawPowerRails(c, sch, tx, ty, v, baseWireW, printMode, netVolts) {
      const rails = sch.power_rails || [];
      const netSet = printMode ? null : getSelectedNetSet();
      const railW = baseWireW * 2.5;
      const dotR = Math.max(1.8, Math.min(5.5, 1.05 * v.scale));
      const fontPx = Math.max(4.5, Math.min(11.5, 2.2 * v.scale));
      const gap = Math.max(2.5, 1.35 * v.scale);
      for (const r of rails) {
        const y = ty(r.y), x0 = tx(r.x0), x1 = tx(r.x1);
        const rName = String(r.net || "");
        const pe = isPeNet(rName);
        const dcRet = isDcReturnNet(rName);
        const isHl = netSet != null && netSet.has(rName);
        const cls = classifyNet(rName, netVolts.get(rName), r.color);
        const stroke = pe ? colorForClass("pe", printMode)
          : dcRet ? colorForClass("ret", printMode)
          : colorForClass(cls, printMode);
        const textCol = stroke;
        c.save();
        if (netSet != null && !isHl) c.globalAlpha = 0.18;
        if (isHl) {
          c.strokeStyle = "rgba(56,189,248,0.48)";
          c.lineWidth = railW + 5;
          c.lineCap = "square";
          c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke();
        }
        c.strokeStyle = stroke; c.lineWidth = isHl ? railW + 1.2 : railW; c.lineCap = "square";
        c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke();
        c.fillStyle = stroke;
        for (const tp of r.taps || []) {
          c.beginPath(); c.arc(tx(tp[0]), ty(tp[1]), dotR, 0, Math.PI * 2); c.fill();
        }
        c.restore();
        c.save();
        if (netSet != null && !isHl) c.globalAlpha = 0.18;
        drawPillBadge(c, rName, x0 - gap, y, isHl ? "#38bdf8" : stroke, textCol, printMode, fontPx, "right");
        drawPillBadge(c, rName, x1 + gap, y, isHl ? "#38bdf8" : stroke, textCol, printMode, fontPx, "left");
        c.restore();
      }
    }

    function busColor(b, printMode, netVolts) {
      const members = Array.isArray(b.member_nets) ? b.member_nets : [];
      const firstNet = members.length > 0 ? String(members[0]) : "";
      const sampleV = firstNet ? netVolts.get(firstNet) : undefined;
      const cls = classifyNet(firstNet || String(b.label || b.id || ""), sampleV, b.color);
      return colorForClass(cls, printMode);
    }

    function drawBusTrunkLines(c, sch, tx, ty, v, baseWireW, printMode, netVolts) {
      const netSet = printMode ? null : getSelectedNetSet();
      const trunkW = baseWireW * 2.5;
      const ripW = Math.max(0.9, baseWireW * 0.88);
      const tapR = Math.max(1.5, Math.min(4.0, 0.78 * v.scale));
      const labels = [];
      for (const b of sch.bus_trunks || []) {
        const pts = b.points || [];
        if (pts.length < 2) continue;
        const members = Array.isArray(b.member_nets) ? b.member_nets.map(String) : [];
        const isHl = netSet != null && members.some((m) => netSet.has(m));
        const stroke = busColor(b, printMode, netVolts);
        c.save();
        if (netSet != null && !isHl) c.globalAlpha = 0.18;
        c.strokeStyle = stroke; c.lineWidth = isHl ? ripW + 1.0 : ripW; c.lineJoin = "round"; c.lineCap = "round";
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
        const segsPx = [];
        for (let i = 1; i < pts.length; i++) {
          const x1 = tx(pts[i - 1][0]), y1 = ty(pts[i - 1][1]);
          const x2 = tx(pts[i][0]), y2 = ty(pts[i][1]);
          const segLen = Math.hypot(x2 - x1, y2 - y1);
          segsPx.push({ x1, y1, x2, y2, len: segLen });
          if (segLen > bestLen) {
            bestLen = segLen;
            midX = (x1 + x2) / 2;
            midY = (y1 + y2) / 2;
          }
        }
        const ripPts = (b.rippers || []).map((rip) => ({
          x: tx(rip.tap_x),
          y: ty(rip.tap_y),
        }));
        const label = String(b.label || b.id || "");
        const segsMm = [];
        let bestLenMm = -1;
        let midXMm = (pts[0][0] + pts[pts.length - 1][0]) / 2;
        let midYMm = (pts[0][1] + pts[pts.length - 1][1]) / 2;
        for (let i = 1; i < pts.length; i++) {
          const x1m = pts[i - 1][0], y1m = pts[i - 1][1];
          const x2m = pts[i][0], y2m = pts[i][1];
          const lenMm = Math.hypot(x2m - x1m, y2m - y1m);
          segsMm.push({ x1: x1m, y1: y1m, x2: x2m, y2: y2m, len: lenMm });
          if (lenMm > bestLenMm) {
            bestLenMm = lenMm;
            midXMm = (x1m + x2m) / 2;
            midYMm = (y1m + y2m) / 2;
          }
        }
        const ripPtsMm = (b.rippers || []).map((rip) => ({ x: rip.tap_x, y: rip.tap_y }));
        if (label) labels.push({ label, midX, midY, stroke, segsPx, ripPts, midXMm, midYMm, segsMm, ripPtsMm });
      }
      return labels;
    }

    function drawRailFlags(c, sch, tx, ty, v, bg, printMode, netVolts) {
      const flags = sch.rail_flags || [];
      const netSet = printMode ? null : getSelectedNetSet();
      const fontPx = Math.max(4.5, Math.min(10.0, 2.0 * v.scale));
      const stemW = Math.max(0.85, Math.min(2.2, 0.58 * v.scale));
      const capHalf = Math.max(2.4, Math.min(7.2, 1.65 * v.scale));
      const placedLabels = [];

      for (const f of flags) {
        const fName = String(f.net || "");
        const isHl = netSet != null && netSet.has(fName);
        const fx = tx(f.x), fy = ty(f.y);
        const hasPin = typeof f.pin_x === "number" && typeof f.pin_y === "number";
        const px = hasPin ? tx(f.pin_x) : fx, py = hasPin ? ty(f.pin_y) : fy;
        const pe = isPeNet(fName);
        const dcRet = isDcReturnNet(fName);
        const side = f.side || (f.is_top ? "top" : "bottom");
        const color = pe ? colorForClass("pe", printMode)
          : dcRet ? colorForClass("ret", printMode)
          : wireStrokeForTheme(f.color, printMode, fName, netVolts.get(fName));
        const textCol = color;
        const nx = side === "left" ? -1 : side === "right" ? 1 : 0;
        const ny = side === "top" ? -1 : side === "bottom" ? 1 : 0;
        const txv = -ny, tyv = nx;

        c.save();
        if (netSet != null && !isHl) c.globalAlpha = 0.18;
        c.strokeStyle = isHl ? "#38bdf8" : color; c.fillStyle = isHl ? "#38bdf8" : color; c.lineWidth = isHl ? stemW + 1.0 : stemW;
        c.lineCap = "round"; c.lineJoin = "round";
        if (hasPin) { c.beginPath(); c.moveTo(px, py); c.lineTo(fx, fy); c.stroke(); }

        if (pe) {
          // Green 3-bar earth rake STRICTLY reserved for Protective Earth / Shield!
          const step = Math.max(1.8, capHalf * 0.48);
          for (let i = 0; i < 3; i++) {
            const half = capHalf * (1 - i * 0.32);
            const bx = fx + nx * (i * step), by = fy + ny * (i * step);
            c.beginPath(); c.moveTo(bx - txv * half, by - tyv * half); c.lineTo(bx + txv * half, by + tyv * half); c.stroke();
          }
        } else if (dcRet) {
          // DC 0V / common return: clean hollow downward triangle (never green earth rake!)
          const aw = capHalf * 0.72, ah = capHalf * 0.95;
          c.fillStyle = bg;
          c.beginPath();
          c.moveTo(fx - txv * aw, fy - tyv * aw);
          c.lineTo(fx + txv * aw, fy + tyv * aw);
          c.lineTo(fx + nx * ah, fy + ny * ah);
          c.closePath();
          c.fill();
          c.stroke();
        } else {
          // Positive supply / line flag: crisp T-bar + upward arrow (or bold supply bar at bottom)
          const aw = capHalf * 0.6, ah = capHalf * 0.85;
          if (side === "bottom") {
            c.lineWidth = Math.max(stemW * 1.4, 1.6);
            c.beginPath();
            c.moveTo(fx - capHalf * 0.85, fy);
            c.lineTo(fx + capHalf * 0.85, fy);
            c.stroke();
            c.lineWidth = stemW;
            const r = Math.max(1.6, capHalf * 0.28);
            c.beginPath();
            c.arc(fx, fy - r * 0.2, r, 0, Math.PI * 2);
            c.fill();
          } else {
            c.beginPath();
            c.moveTo(fx, fy);
            c.lineTo(fx - nx * ah + txv * aw, fy - ny * ah + tyv * aw);
            c.lineTo(fx - nx * ah - txv * aw, fy - ny * ah - tyv * aw);
            c.closePath();
            c.fill();
            c.beginPath();
            c.moveTo(fx - txv * capHalf * 0.85, fy - tyv * capHalf * 0.85);
            c.lineTo(fx + txv * capHalf * 0.85, fy + tyv * capHalf * 0.85);
            c.stroke();
          }
        }

        const label = fName;
        if (label) {
          c.font = "700 " + fontPx.toFixed(1) + "px ui-monospace, monospace";
          const tw = c.measureText(label).width;
          const th = fontPx + 1.5;
          const pad = pe || dcRet ? capHalf * 1.3 + 2 : 2.5;
          let lx = fx, ly = fy;
          if (side === "top") { ly = fy - pad - th / 2; }
          else if (side === "bottom") { ly = fy + pad + th / 2; }
          else if (side === "left") { lx = fx - pad - tw / 2; }
          else { lx = fx + pad + tw / 2; }

          const collides = placedLabels.some((pl) =>
            Math.abs(pl.lx - lx) < (pl.tw + tw) / 2 + 2 &&
            Math.abs(pl.ly - ly) < (pl.th + th) / 2 + 1
          );
          if (!collides) {
            placedLabels.push({ lx, ly, tw, th, label });
            c.fillStyle = bg;
            c.fillRect(lx - tw / 2 - 1.5, ly - th / 2, tw + 3, th);
            c.fillStyle = textCol;
            c.textAlign = "center";
            c.textBaseline = "middle";
            c.fillText(label, lx, ly + 0.35);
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

      const pinR = Math.max(1.3, Math.min(3.8, 0.9 * v.scale));
      const showPinText = v.scale >= 1.1 || printMode;
      const pinFontPx = Math.max(4.0, Math.min(9.5, 1.85 * v.scale));
      const inset = pinR + Math.max(1.6, 0.9 * v.scale);

      // Measure left/right pin label widths so device tag/subtitle never collides
      const cleanPinLabel = (p) => {
        const lbl = p && typeof p.label === "string" ? p.label.trim() : "";
        return lbl && lbl !== p.name ? lbl : "";
      };
      const pinGapPx = Math.max(3.0, pinFontPx * 0.55);
      const pinSubFontPx = Math.max(3.6, pinFontPx * 0.90);
      const pinBoldFont = "700 " + pinFontPx.toFixed(1) + "px ui-monospace, monospace";
      const pinLabelFont = "500 " + pinSubFontPx.toFixed(1) + "px ui-monospace, monospace";
      const pinLabelColor = printMode ? "#0369a1" : "#7dd3fc";
      const pinIdColor = printMode ? "#0f172a" : "#e2e8f0";
      let maxLeftW = 0, maxRightW = 0, hasTopPins = false;
      for (const p of s.pins || []) {
        if (showPinText && p.name) {
          c.font = pinBoldFont;
          let tw = c.measureText(p.name).width;
          const lbl = cleanPinLabel(p);
          if (lbl) {
            c.font = pinLabelFont;
            tw += pinGapPx + c.measureText(lbl).width;
          }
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
          const lbl = cleanPinLabel(p);
          c.font = pinBoldFont;
          c.fillStyle = pinIdColor;
          if (p.side === "left") {
            const x0 = px + inset + (px - x < accentW ? accentW * 0.55 : 0);
            c.textAlign = "left"; c.textBaseline = "middle";
            c.fillText(p.name, x0, py);
            if (lbl) {
              const idW = c.measureText(p.name).width;
              c.font = pinLabelFont;
              c.fillStyle = pinLabelColor;
              c.fillText(lbl, x0 + idW + pinGapPx, py);
            }
          } else if (p.side === "right") {
            const x0 = px - inset;
            c.textAlign = "right"; c.textBaseline = "middle";
            c.fillText(p.name, x0, py);
            if (lbl) {
              const idW = c.measureText(p.name).width;
              c.font = pinLabelFont;
              c.fillStyle = pinLabelColor;
              c.fillText(lbl, x0 - idW - pinGapPx, py);
            }
          } else if (p.side === "top") {
            c.textAlign = "center"; c.textBaseline = "top";
            c.fillText(p.name, px, py + inset);
            if (lbl) {
              c.font = pinLabelFont;
              c.fillStyle = pinLabelColor;
              c.fillText(lbl, px, py + inset + pinFontPx + 1.2);
            }
          } else if (p.side === "bottom") {
            c.textAlign = "center"; c.textBaseline = "bottom";
            c.fillText(p.name, px, py - inset);
            if (lbl) {
              c.font = pinLabelFont;
              c.fillStyle = pinLabelColor;
              c.fillText(lbl, px, py - inset - pinFontPx - 1.2);
            }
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
      const baseWireW = printMode ? 1.65 : Math.max(1.15, Math.min(2.2, 0.65 * v.scale));
      const wires = sch.wires || [];
      const netVolts = buildNetVoltageMap(sch);
      const symMap = new Map();
      for (const s of sch.symbols || []) symMap.set(s.tag, s);

      if (sch.sheet_w && sch.sheet_h && !printMode) {
        c.save();
        c.strokeStyle = "#26354d"; c.setLineDash([6, 4]); c.lineWidth = 1;
        c.strokeRect(tx(0), ty(sch.sheet_h), sch.sheet_w * v.scale, sch.sheet_h * v.scale);
        c.restore();
      }

      // 1. Top/bottom horizontal power and return rails
      drawPowerRails(c, sch, tx, ty, v, baseWireW, printMode, netVolts);

      // 2. Compact IEC 60617 cable shield rings anchored to longest wire segment
      const clamp = (val, lo, hi) => Math.max(lo, Math.min(hi, val));
      const cableGroups = new Map();
      for (const w of wires) {
        if (!w.cable_id || !w.points || w.points.length < 2) continue;
        if (!cableGroups.has(w.cable_id)) cableGroups.set(w.cable_id, []);
        cableGroups.get(w.cable_id).push(w);
      }
      const shieldBonds = new Map();
      for (const cs of sch.cable_shields || []) shieldBonds.set(cs.cable_id, cs.pe_tag);
      const selNetSet = !printMode ? getSelectedNetSet() : null;
      for (const [cid, cwires] of cableGroups.entries()) {
        let bestLen = 0, bestDx = 0, bestDy = 0, bestMidX = 0, bestMidY = 0;
        for (const w of cwires) {
          const pts = w.points;
          for (let i = 1; i < pts.length; i++) {
            const dx = pts[i][0] - pts[i - 1][0];
            const dy = pts[i][1] - pts[i - 1][1];
            const segLen = Math.abs(dx) + Math.abs(dy);
            if (segLen > bestLen) {
              bestLen = segLen;
              bestDx = dx;
              bestDy = dy;
              bestMidX = (pts[i - 1][0] + pts[i][0]) / 2;
              bestMidY = (pts[i - 1][1] + pts[i][1]) / 2;
            }
          }
        }
        if (bestLen < 0.5) continue;
        const isHoriz = Math.abs(bestDx) >= Math.abs(bestDy);
        const cx = tx(bestMidX), cy = ty(bestMidY);
        const rx = isHoriz ? clamp(2.4 * v.scale, 4, 7) : clamp(5.0 * v.scale, 8, 14);
        const ry = isHoriz ? clamp(5.0 * v.scale, 8, 14) : clamp(2.4 * v.scale, 4, 7);
        const wireSel = !hasSel || (selNetSet
          ? cwires.some((w) => selNetSet.has(String(w.net)) || (selected.id && w.id === selected.id))
          : cwires.some((w) => isWireHighlighted(w)));
        c.save();
        c.globalAlpha = wireSel ? 1 : 0.18;
        c.strokeStyle = printMode ? "#047857" : "#34d399";
        c.lineWidth = 1.25; c.setLineDash([3, 2]);
        c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.stroke();
        c.setLineDash([]);
        c.font = "700 " + clamp(2.1 * v.scale, 7.0, 10.0).toFixed(1) + "px ui-monospace, monospace";
        c.fillStyle = printMode ? "#047857" : "#34d399";
        if (isHoriz) {
          c.textAlign = "center";
          c.textBaseline = "bottom";
          c.fillText(cid, cx, cy - ry - 4);
        } else {
          c.textAlign = "left";
          c.textBaseline = "middle";
          c.fillText(cid, cx + rx + 4, cy);
        }
        if (shieldBonds.has(cid)) {
          const stub = clamp(2.2 * v.scale, 6, 10);
          c.lineWidth = 1.1;
          c.beginPath();
          let gx, gy;
          if (isHoriz) {
            gx = cx; gy = cy + ry + stub;
            c.moveTo(cx, cy + ry);
            c.lineTo(gx, gy);
          } else {
            gx = cx - rx - stub; gy = cy + 3;
            c.moveTo(cx - rx, cy);
            c.lineTo(gx, cy);
            c.lineTo(gx, gy);
          }
          c.moveTo(gx - 4.5, gy); c.lineTo(gx + 4.5, gy);
          c.moveTo(gx - 2.8, gy + 2.4); c.lineTo(gx + 2.8, gy + 2.4);
          c.moveTo(gx - 1.2, gy + 4.8); c.lineTo(gx + 1.2, gy + 4.8);
          c.stroke();
        }
        c.restore();
      }

      // 3. Bus trunk lines + 45-degree rippers (labels deferred over wires)
      const busLabels = drawBusTrunkLines(c, sch, tx, ty, v, baseWireW, printMode, netVolts);

      // 4. Authoritative orthogonal wires (2-pass for selection glow)
      for (const pass of [0, 1]) {
        for (const w of wires) {
          const hl = !printMode && isWireHighlighted(w);
          if ((pass === 0 && hl) || (pass === 1 && !hl)) continue;
          const pts = w.points || [];
          if (pts.length < 2) continue;
          c.save();
          const stroke = wireStrokeForTheme(w.color, printMode, w.net, w.voltage);
          c.lineJoin = "round"; c.lineCap = "round";
          c.globalAlpha = hasSel && !hl ? 0.18 : 1;
          c.beginPath();
          c.moveTo(tx(pts[0][0]), ty(pts[0][1]));
          for (let i = 1; i < pts.length; i++) c.lineTo(tx(pts[i][0]), ty(pts[i][1]));
          if (hl) { c.strokeStyle = "rgba(56,189,248,0.48)"; c.lineWidth = 6.5; c.stroke(); }
          c.strokeStyle = stroke; c.lineWidth = hl ? 3.2 : baseWireW;
          if (w.shielded) c.setLineDash([7, 2.5]);
          c.stroke();
          c.restore();
        }
      }

      // 5. Semicircular bridge hops over non-connecting '+' crossings
      const crossings = sch.crossings || [];
      if (crossings.length > 0) {
        const hopR = Math.max(2.5, Math.min(7.5, 1.45 * v.scale));
        for (const cp of crossings) {
          const hw = findWireAt(wires, cp[0], cp[1], true);
          const hl = !printMode && hw != null && isWireHighlighted(hw);
          const stroke = hw ? wireStrokeForTheme(hw.color, printMode, hw.net, hw.voltage) : (printMode ? "#334155" : "#94a3b8");
          const cx = tx(cp[0]), cy = ty(cp[1]);
          c.save();
          c.globalAlpha = hasSel && !hl ? 0.25 : 1;
          c.strokeStyle = bg; c.lineWidth = Math.max(3.5, baseWireW * 2.3);
          c.beginPath(); c.moveTo(cx - hopR, cy); c.lineTo(cx + hopR, cy); c.stroke();
          c.strokeStyle = stroke; c.lineWidth = hl ? 2.8 : baseWireW;
          c.beginPath(); c.arc(cx, cy, hopR, Math.PI, 0, false); c.stroke();
          c.restore();
        }
      }

      // 6. Explicit T-junction solder dots
      const junctions = sch.junctions || [];
      if (junctions.length > 0) {
        const dotR = Math.max(1.8, Math.min(5.0, 1.0 * v.scale));
        for (const jp of junctions) {
          const w = findWireAt(wires, jp[0], jp[1], false);
          const hl = !printMode && w != null && isWireHighlighted(w);
          const fill = w ? wireStrokeForTheme(w.color, printMode, w.net, w.voltage) : (printMode ? "#0f172a" : "#e2e8f0");
          c.save();
          c.globalAlpha = hasSel && !hl ? 0.25 : 1;
          c.fillStyle = fill; c.strokeStyle = bg; c.lineWidth = 0.85;
          c.beginPath(); c.arc(tx(jp[0]), ty(jp[1]), dotR, 0, Math.PI * 2); c.fill(); c.stroke();
          c.restore();
        }
      }

      // 7. Bus trunk pill labels sized & collision-avoided purely in world coordinates (mm)
      // so low-zoom canvases never inflate pills into adjacent device symbol boxes.
      const BUS_REF_FONT = 20;
      const busFontMm = 2.05;
      const mmPerRef = busFontMm / BUS_REF_FONT;
      const symRectsMm = (sch.symbols || []).map((s) => {
        const wMm = symW(s), hMm = symH(s);
        const pad = 2.2;
        return {
          x0: s.x - wMm / 2 - pad,
          y0: s.y - hMm / 2 - pad,
          x1: s.x + wMm / 2 + pad,
          y1: s.y + hMm / 2 + pad,
        };
      });
      const wireSegsMm = [];
      for (const w of wires) {
        const pts = w.points || [];
        for (let i = 1; i < pts.length; i++) {
          wireSegsMm.push({
            x1: pts[i - 1][0], y1: pts[i - 1][1],
            x2: pts[i][0], y2: pts[i][1],
          });
        }
      }
      const busTrunkSegsMm = [];
      for (const bl of busLabels) {
        for (const sg of bl.segsMm || []) {
          busTrunkSegsMm.push({ x1: sg.x1, y1: sg.y1, x2: sg.x2, y2: sg.y2 });
        }
      }
      const flagRectsMm = (sch.rail_flags || []).map((f) => {
        const r = 5.0;
        return { x0: f.x - r, y0: f.y - r, x1: f.x + r, y1: f.y + r };
      });
      const rectsOverlap = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
      const segHitsRect = (sg, r) => {
        const sx0 = Math.min(sg.x1, sg.x2), sx1 = Math.max(sg.x1, sg.x2);
        const sy0 = Math.min(sg.y1, sg.y2), sy1 = Math.max(sg.y1, sg.y2);
        return sx0 < r.x1 && sx1 > r.x0 && sy0 < r.y1 && sy1 > r.y0;
      };
      const placedBusRectsMm = [];

      c.save();
      c.font = "700 " + BUS_REF_FONT + "px ui-monospace, monospace";
      for (const bl of busLabels) {
        const twRef = c.measureText(bl.label).width;
        const padXRef = BUS_REF_FONT * 0.48;
        const bwRef = twRef + padXRef * 2;
        const bhRef = BUS_REF_FONT * 1.42;
        const bwMm = bwRef * mmPerRef;
        const bhMm = bhRef * mmPerRef;

        const cands = [];
        for (const sg of bl.segsMm || []) {
          if (sg.len < 2.5) continue;
          const isVert = Math.abs(sg.x2 - sg.x1) < Math.abs(sg.y2 - sg.y1);
          const ts = [0.5, 0.32, 0.68, 0.16, 0.84, 0.04, 0.96];
          const off1 = (isVert ? bwMm * 0.58 : bhMm * 0.95) + 1.8;
          const step = 5.5;
          const offs = [off1, -off1, off1 + step, -(off1 + step), off1 + step * 2.2, -(off1 + step * 2.2)];
          for (const t of ts) {
            const bx = sg.x1 + (sg.x2 - sg.x1) * t;
            const by = sg.y1 + (sg.y2 - sg.y1) * t;
            cands.push({ x: bx, y: by, anchorX: bx, anchorY: by, onTrunk: true });
            for (const off of offs) {
              cands.push({
                x: isVert ? bx + off : bx,
                y: isVert ? by : by + off,
                anchorX: bx,
                anchorY: by,
                onTrunk: false,
              });
            }
          }
          // Also offer clear end-cap placements just beyond the trunk start/end
          const endPad = bhMm + 2.2;
          if (isVert) {
            const botY = Math.min(sg.y1, sg.y2), topY = Math.max(sg.y1, sg.y2);
            const ex = 0.5 * (sg.x1 + sg.x2);
            cands.push({ x: ex, y: topY + endPad, anchorX: ex, anchorY: topY, onTrunk: false });
            cands.push({ x: ex, y: botY - endPad, anchorX: ex, anchorY: botY, onTrunk: false });
          } else {
            const leftX = Math.min(sg.x1, sg.x2), rightX = Math.max(sg.x1, sg.x2);
            const ey = 0.5 * (sg.y1 + sg.y2);
            cands.push({ x: leftX - bwMm * 0.55 - 2.2, y: ey, anchorX: leftX, anchorY: ey, onTrunk: false });
            cands.push({ x: rightX + bwMm * 0.55 + 2.2, y: ey, anchorX: rightX, anchorY: ey, onTrunk: false });
          }
        }
        if (cands.length === 0) {
          cands.push({ x: bl.midXMm, y: bl.midYMm, anchorX: bl.midXMm, anchorY: bl.midYMm, onTrunk: true });
        }

        const padBox = 0.9;
        let best = cands[0], bestScore = Infinity;
        for (const cand of cands) {
          const r = { x0: cand.x - bwMm / 2 - padBox, y0: cand.y - bhMm / 2 - padBox, x1: cand.x + bwMm / 2 + padBox, y1: cand.y + bhMm / 2 + padBox };
          let score = Math.hypot(cand.x - bl.midXMm, cand.y - bl.midYMm) * 0.18 +
            Math.hypot(cand.x - cand.anchorX, cand.y - cand.anchorY) * 0.85 +
            (cand.onTrunk ? 220 : 0);
          for (const sr of symRectsMm) if (rectsOverlap(r, sr)) score += 12000;
          for (const pr of placedBusRectsMm) if (rectsOverlap(r, pr)) score += 4500;
          for (const fr of flagRectsMm) if (rectsOverlap(r, fr)) score += 3500;
          for (const rp of bl.ripPtsMm || []) {
            if (rp.x >= r.x0 && rp.x <= r.x1 && rp.y >= r.y0 && rp.y <= r.y1) score += 900;
          }
          for (const bs of busTrunkSegsMm) {
            if (segHitsRect(bs, r)) score += 750;
          }
          for (const ws of wireSegsMm) {
            if (segHitsRect(ws, r)) score += 420;
          }
          if (score < bestScore) {
            bestScore = score;
            best = cand;
          }
        }
        placedBusRectsMm.push({ x0: best.x - bwMm / 2 - 1.3, y0: best.y - bhMm / 2 - 1.3, x1: best.x + bwMm / 2 + 1.3, y1: best.y + bhMm / 2 + 1.3 });
        if (Math.hypot(best.x - best.anchorX, best.y - best.anchorY) > 2.5) {
          c.save();
          c.strokeStyle = bl.stroke;
          c.lineWidth = Math.max(0.45, baseWireW * 0.55);
          c.setLineDash([Math.max(1.0, 1.1 * v.scale), Math.max(0.8, 0.9 * v.scale)]);
          c.beginPath();
          c.moveTo(tx(best.anchorX), ty(best.anchorY));
          c.lineTo(tx(best.x), ty(best.y));
          c.stroke();
          c.restore();
        }
        c.save();
        c.translate(tx(best.x), ty(best.y));
        const pillScale = v.scale * mmPerRef;
        c.scale(pillScale, pillScale);
        c.fillStyle = printMode ? "#f8fafc" : "#0f172a";
        c.strokeStyle = bl.stroke;
        c.lineWidth = BUS_REF_FONT * 0.13;
        c.beginPath();
        c.roundRect(-bwRef / 2, -bhRef / 2, bwRef, bhRef, bhRef * 0.28);
        c.fill();
        c.stroke();
        c.fillStyle = printMode ? "#0f172a" : "#e2e8f0";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(bl.label, 0, BUS_REF_FONT * 0.04);
        c.restore();
      }
      c.restore();

      // 8. Attached IEC rail stub flags with duplicate-overlap suppression
      drawRailFlags(c, sch, tx, ty, v, bg, printMode, netVolts);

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

    function draw() { rafId = 0; if (ctx) drawScene(ctx, cssW, cssH, view, false); }
    function scheduleDraw() {
      if (!ctx || typeof requestAnimationFrame !== "function") return;
      if (!rafId) rafId = requestAnimationFrame(draw);
    }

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
      // Power rail bars & left/right pill badges
      for (const r of sch.power_rails || []) {
        const ry = sy(r.y), rx0 = sx(r.x0), rx1 = sx(r.x1);
        const padX = Math.max(26, 12 * view.scale);
        if (px >= rx0 - padX && px <= rx1 + padX && Math.abs(py - ry) <= 10) {
          return { type: "net", net: r.net, nets: [r.net], line: 1 };
        }
      }
      // Power/ground stub flags
      for (const f of sch.rail_flags || []) {
        const fx = sx(f.x), fy = sy(f.y);
        const ppx = typeof f.pin_x === "number" ? sx(f.pin_x) : fx;
        const ppy = typeof f.pin_y === "number" ? sy(f.pin_y) : fy;
        if (distToSegment(px, py, ppx, ppy, fx, fy) <= 10 || Math.hypot(px - fx, py - fy) <= 14) {
          return { type: "net", net: f.net, nets: [f.net], line: 1 };
        }
      }
      // Bus trunks & rippers
      for (const b of sch.bus_trunks || []) {
        const members = Array.isArray(b.member_nets) ? b.member_nets.slice() : [];
        const pts = b.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          if (distToSegment(px, py, sx(pts[i][0]), sy(pts[i][1]), sx(pts[i + 1][0]), sy(pts[i + 1][1])) <= 8) {
            return { type: "net", net: b.label || b.id, nets: members, line: 1 };
          }
        }
        for (const rip of b.rippers || []) {
          if (distToSegment(px, py, sx(rip.pin_x), sy(rip.pin_y), sx(rip.tap_x), sy(rip.tap_y)) <= 7) {
            return { type: "net", net: b.label || b.id, nets: members, line: 1 };
          }
        }
      }
      let best = null, bestDist = 7;
      for (const w of sch.wires || []) {
        const pts = w.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const d = distToSegment(px, py, sx(pts[i][0]), sy(pts[i][1]), sx(pts[i + 1][0]), sy(pts[i + 1][1]));
          if (d < bestDist) {
            bestDist = d;
            best = { type: "net", id: w.id, net: w.net, nets: [w.net], gauge: w.gauge, voltage: w.voltage, cable_id: w.cable_id, from_tag: w.from_tag, to_tag: w.to_tag, line: w.line };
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
        : (hit.id ? hit.id + " · " : "") + hit.net + (hit.gauge ? " · " + hit.gauge : "") + (hit.voltage ? " · " + hit.voltage + "V" : "") + (hit.cable_id ? " [" + hit.cable_id + "]" : "");
      tooltipEl.style.left = Math.min(rect.width - 180, Math.max(8, clientX - rect.left + 12)) + "px";
      tooltipEl.style.top = Math.min(rect.height - 44, Math.max(8, clientY - rect.top + 12)) + "px";
      tooltipEl.hidden = false;
    }

    if (canvas && typeof canvas.addEventListener === "function") {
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
    }

    function setData(nextData, shouldFit) {
      data = nextData;
      const st = (nextData && nextData.stats) || {};
      if (canvas && typeof canvas.setAttribute === "function") {
        canvas.setAttribute("aria-label", "2D electrical schematic with " + (st.components || 0) + " components and " + (st.wires || 0) + " wires");
      }
      if (shouldFit) fit(); else scheduleDraw();
    }

    function drawPrintSheet(oc, outW, outH) {
      const titleH = 156, margin = 40;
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
      oc.fillStyle = "#0f172a"; oc.font = "700 15px ui-sans-serif, system-ui, sans-serif";
      oc.fillText("SIGNAL COLOR LEGEND (see Bench for wire color)", legX + 20, tbY + 16);
      [
        ["#dc2626", "AC Power"],
        ["#d97706", "48VDC Power"],
        ["#2563eb", "24V Control"],
        ["#ca8a04", "Safety / STO"],
        ["#9333ea", "Analog / Step"],
        ["#16a34a", "PE / Shield"],
        ["#475569", "DC 0V Return"],
        ["#0891b2", "Comm / Eth"],
      ].forEach((item, idx) => {
        const lx = legX + 24 + (idx % 2) * 238, ly = tbY + 48 + Math.floor(idx / 2) * 26;
        oc.strokeStyle = item[0]; oc.lineWidth = 4.5;
        oc.beginPath(); oc.moveTo(lx, ly); oc.lineTo(lx + 28, ly); oc.stroke();
        oc.font = "600 14px ui-monospace, monospace"; oc.fillStyle = "#1e293b";
        oc.fillText(item[1], lx + 36, ly - 7);
      });
    }

    function renderSchematicSvg() {
      const outW = 2400, outH = 1600;
      const enc = (data && data.enclosure) || {};
      const svgCtx = createSvgContext(outW, outH, (enc.id || "PANEL") + " SCHEMATIC");
      drawPrintSheet(svgCtx, outW, outH);
      return svgCtx.toSvg();
    }

    function exportSvg(filename) {
      const svgText = renderSchematicSvg();
      if (typeof document !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename || "klemcad-schematic.svg";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      return svgText;
    }

    function renderPngCanvas() {
      const outW = 2400, outH = 1600;
      const off = document.createElement("canvas");
      off.width = outW; off.height = outH;
      drawPrintSheet(off.getContext("2d"), outW, outH);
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

    if (typeof window !== "undefined") {
      if ("ResizeObserver" in window && canvas) new ResizeObserver(resize).observe(canvas);
      window.addEventListener("resize", resize);
    }
    resize();

    return {
      setData,
      setSelection: (sel) => { selected = sel || null; scheduleDraw(); },
      fit,
      zoomIn: () => zoomBy(1.2),
      zoomOut: () => zoomBy(0.82),
      renderSchematicSvg,
      exportSvg,
      exportSchematicPng,
      resize,
    };
  }

  const exportedApi = { create: createSchematicRenderer, createSvgContext };
  if (typeof window !== "undefined") window.KlemSchematicRenderer = exportedApi;
  if (typeof module !== "undefined" && module.exports) module.exports = exportedApi;
})();
