/* KlemCAD Live Editor: Interactive 3D Cabinet & 2D Backplate canvas renderer. */
(function () {
  "use strict";

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function shadeHex(hex, factor) {
    const clean = String(hex || "#475569").replace("#", "");
    if (clean.length !== 6) return hex || "#475569";
    const r = clamp(Math.round(parseInt(clean.slice(0, 2), 16) * factor), 0, 255);
    const g = clamp(Math.round(parseInt(clean.slice(2, 4), 16) * factor), 0, 255);
    const b = clamp(Math.round(parseInt(clean.slice(4, 6), 16) * factor), 0, 255);
    return "rgb(" + r + "," + g + "," + b + ")";
  }

  function wireColorForDark(hex) {
    const lc = String(hex || "#38bdf8").toLowerCase();
    if (lc === "#1f2937" || lc === "#000000" || lc === "#111827") return "#64748b";
    return hex || "#38bdf8";
  }

  function createCabinetRenderer(canvas, tooltipEl, callbacks) {
    const cb = callbacks || {};
    const ctx = canvas.getContext("2d");
    let data = null;
    let mode = "3d";
    let cssW = 800;
    let cssH = 420;
    let rafId = 0;

    // 3D orbit state
    let cam = { yaw: -0.48, pitch: 0.28, zoom: 1.0, panX: 0, panY: 0 };
    // 2D backplate state
    let bp = { scale: 0.65, tx: 40, ty: 20 };

    let dragState = null;
    let hovered = null;
    let selected = null;
    let hitRects = [];
    let hitWires = [];

    function getEnc() {
      return (data && data.enclosure) || { id: "PANEL", w_mm: 600, h_mm: 800, d_mm: 260, standoff_mm: 0, nema: "Nema12", material: "PaintedSteel" };
    }

    function fit() {
      const enc = getEnc();
      if (mode === "3d") {
        cam.panX = 0;
        cam.panY = 0;
        const maxDim = Math.max(enc.w_mm || 600, enc.h_mm || 800, enc.d_mm || 250);
        cam.zoom = clamp(Math.min(cssW, cssH) * 0.72 / maxDim, 0.22, 4.5);
      } else {
        const w = enc.w_mm || 600;
        const h = enc.h_mm || 800;
        const pad = 42;
        const sc = Math.min((cssW - pad * 2) / w, (cssH - pad * 2) / h);
        bp.scale = clamp(sc, 0.12, 8);
        bp.tx = (cssW - w * bp.scale) / 2;
        bp.ty = (cssH - h * bp.scale) / 2;
      }
      scheduleDraw();
    }

    function setView(preset) {
      if (preset === "front") { cam.yaw = 0; cam.pitch = 0; }
      else if (preset === "side") { cam.yaw = -1.25; cam.pitch = 0.12; }
      else if (preset === "top") { cam.yaw = 0; cam.pitch = 1.25; }
      else { cam.yaw = -0.48; cam.pitch = 0.28; }
      fit();
    }

    function setMode(nextMode) {
      mode = nextMode === "backplate" ? "backplate" : "3d";
      fit();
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

    function getZFrame() {
      const enc = getEnc();
      const st = enc.standoff_mm || 0;
      const D = enc.d_mm || 260;
      if (st <= 0) return { shellZ0: 0, shellDepth: D, subpanelZ: 0, cz: D / 2 };
      const s3 = (data && data.scene3d) || {};
      let minBpZ = Infinity;
      for (const r of s3.rails || []) minBpZ = Math.min(minBpZ, r.box[2]);
      for (const dev of s3.devices || []) {
        if (dev.surface === "backplate") minBpZ = Math.min(minBpZ, dev.box[2]);
      }
      if (isFinite(minBpZ) && minBpZ >= st - 1) {
        // DSL / front-origin frame: shell spans [0, D], subpanel front sits at z = st
        return { shellZ0: 0, shellDepth: D, subpanelZ: st, cz: D / 2 };
      }
      return { shellZ0: -st, shellDepth: D + st, subpanelZ: 0, cz: (D - st) / 2 };
    }

    // Center world coordinates on cabinet center
    function project3D(wx, wy, wz) {
      const enc = getEnc();
      const cx = (enc.w_mm || 600) / 2;
      const cy = (enc.h_mm || 800) / 2;
      const cz = getZFrame().cz;
      let x = wx - cx;
      let y = wy - cy;
      let z = wz - cz;

      // Rotate around Y (yaw)
      const cyaw = Math.cos(cam.yaw);
      const syaw = Math.sin(cam.yaw);
      const x1 = x * cyaw + z * syaw;
      const z1 = -x * syaw + z * cyaw;

      // Rotate around X (pitch)
      const cp = Math.cos(cam.pitch);
      const sp = Math.sin(cam.pitch);
      const y2 = y * cp - z1 * sp;
      const z2 = y * sp + z1 * cp;

      const persp = 2400 / (2400 - z2 * 0.55);
      const sx = cssW / 2 + cam.panX + x1 * cam.zoom * persp;
      const sy = cssH / 2 + cam.panY - y2 * cam.zoom * persp;
      return { x: sx, y: sy, z: z2 };
    }

    function boxCorners(x, y, z, w, h, d) {
      return [
        [x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z],
        [x, y, z + d], [x + w, y, z + d], [x + w, y + h, z + d], [x, y + h, z + d],
      ];
    }

    const FACES = [
      { idx: [0, 1, 2, 3], shade: 0.65, name: "back" },
      { idx: [4, 5, 6, 7], shade: 1.0, name: "front" },
      { idx: [0, 1, 5, 4], shade: 0.72, name: "bottom" },
      { idx: [3, 2, 6, 7], shade: 1.12, name: "top" },
      { idx: [0, 3, 7, 4], shade: 0.8, name: "left" },
      { idx: [1, 2, 6, 5], shade: 0.9, name: "right" },
    ];

    function drawPoly(pts, fill, stroke, lineWidth, dashed) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        if (dashed) ctx.setLineDash(dashed);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth || 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    function draw3DBox(box, color, opts) {
      const o = opts || {};
      const [x, y, z, w, h, d] = box;
      const proj = boxCorners(x, y, z, w, h, d).map((c) => project3D(c[0], c[1], c[2]));
      const faceList = FACES.map((f) => {
        const ps = f.idx.map((i) => proj[i]);
        const avgZ = (ps[0].z + ps[1].z + ps[2].z + ps[3].z) / 4;
        return { f, ps, avgZ };
      }).sort((a, b) => a.avgZ - b.avgZ);

      const alpha = o.alpha == null ? 1 : o.alpha;
      ctx.save();
      ctx.globalAlpha = alpha;
      let frontFace = null;
      for (const item of faceList) {
        const fill = o.wireOnly ? null : shadeHex(color, item.f.shade);
        drawPoly(item.ps, fill, o.stroke || "rgba(15,23,42,0.7)", o.lineWidth || 0.85, o.dashed);
        if (item.f.name === "front") frontFace = item.ps;
      }
      if (o.label && frontFace) {
        const cx = (frontFace[0].x + frontFace[2].x) / 2;
        const cy = (frontFace[0].y + frontFace[2].y) / 2;
        const pw = Math.hypot(frontFace[1].x - frontFace[0].x, frontFace[1].y - frontFace[0].y);
        const ph = Math.hypot(frontFace[3].x - frontFace[0].x, frontFace[3].y - frontFace[0].y);
        if (pw > 22 && ph > 12) {
          ctx.font = "700 " + clamp(Math.min(pw * 0.24, ph * 0.36), 8, 12).toFixed(1) + "px ui-monospace, monospace";
          ctx.fillStyle = "#f8fafc";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.shadowColor = "rgba(0,0,0,0.85)";
          ctx.shadowBlur = 3;
          ctx.fillText(o.label, cx, cy, pw - 4);
          if (o.watts > 0 && ph > 32 && pw > 38) {
            ctx.font = "500 8.5px ui-monospace, monospace";
            ctx.fillStyle = "#fde68a";
            ctx.fillText(o.watts + "W", cx, cy + 12, pw - 4);
          }
        }
      }
      ctx.restore();

      // Track bounding box of front face for click picking
      if (o.pick) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of proj) {
          minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        }
        hitRects.push({ x: minX, y: minY, w: maxX - minX, h: maxY - minY, depth: faceList[faceList.length - 1].avgZ, data: o.pick });
      }
    }

    function draw3DScene() {
      const enc = getEnc();
      const s3 = (data && data.scene3d) || { rails: [], ducts: [], devices: [], cutouts: [], wires: [] };
      const W = enc.w_mm || 600;
      const H = enc.h_mm || 800;
      const D = enc.d_mm || 260;
      const st = enc.standoff_mm || 0;
      const isFiberglass = String(enc.material || "").toLowerCase().includes("fiber");

      hitRects = [];
      hitWires = [];

      // Subtle vignette background
      ctx.fillStyle = "#0b111c";
      ctx.fillRect(0, 0, cssW, cssH);

      // Enclosure shell matches Rust STEP Z-frame (exact [0, D] depth for DSL front-origin panels)
      const zf = getZFrame();
      const shellFill = isFiberglass ? "rgba(148,163,184,0.16)" : "rgba(51,65,85,0.22)";
      const shellStroke = isFiberglass ? "#94a3b8" : "#475569";

      const shellCorners = boxCorners(0, 0, zf.shellZ0, W, H, zf.shellDepth).map((c) => project3D(c[0], c[1], c[2]));
      // Back wall
      drawPoly([shellCorners[0], shellCorners[1], shellCorners[2], shellCorners[3]], shellFill, shellStroke, 1.4);
      // Side walls translucent
      drawPoly([shellCorners[0], shellCorners[3], shellCorners[7], shellCorners[4]], "rgba(30,41,59,0.20)", shellStroke, 1.1);
      drawPoly([shellCorners[1], shellCorners[2], shellCorners[6], shellCorners[5]], "rgba(30,41,59,0.20)", shellStroke, 1.1);
      // Bottom bulkhead plate
      drawPoly([shellCorners[0], shellCorners[1], shellCorners[5], shellCorners[4]], "rgba(71,85,105,0.28)", shellStroke, 1.2);
      // Top wall frame
      drawPoly([shellCorners[3], shellCorners[2], shellCorners[6], shellCorners[7]], "rgba(51,65,85,0.12)", shellStroke, 0.9);

      // Rear-routed wires (drawn behind steel subpanel plate)
      draw3DWires(s3.wires, "rear");

      // Mounting subpanel plate flush at z = subpanelZ with subtle 100 mm grid
      const sp = boxCorners(16, 16, zf.subpanelZ, W - 32, H - 32, 0).map((c) => project3D(c[0], c[1], c[2]));
      drawPoly([sp[0], sp[1], sp[2], sp[3]], isFiberglass ? "#1f2937" : "#182230", "#64748b", 1.1);
      ctx.save();
      ctx.strokeStyle = "rgba(148,163,184,0.12)";
      ctx.lineWidth = 0.7;
      for (let gx = 100; gx < W - 32; gx += 100) {
        const a = project3D(gx, 16, zf.subpanelZ);
        const b = project3D(gx, H - 16, zf.subpanelZ);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (let gy = 100; gy < H - 32; gy += 100) {
        const a = project3D(16, gy, zf.subpanelZ);
        const b = project3D(W - 16, gy, zf.subpanelZ);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.restore();

      // DIN rails
      for (const r of s3.rails || []) {
        draw3DBox(r.box, "#94a3b8", { stroke: "#e2e8f0", lineWidth: 0.7, alpha: 0.85 });
      }

      // Wire ducts with fill % heat tint & EMI divider stripe
      for (const duct of s3.ducts || []) {
        const fill = duct.fill_pct || 0;
        const dc = duct.emi_conflict ? "#ef4444" : fill >= 50 ? "#ef4444" : fill >= 35 ? "#f59e0b" : "#3b82f6";
        draw3DBox(duct.box, dc, { alpha: 0.24, stroke: duct.emi_conflict ? "#f87171" : "#64748b", lineWidth: duct.emi_conflict ? 1.5 : 0.8 });
        if (duct.partitioned || duct.emi_conflict) {
          const [dx, dy, dz, dw, dh, dd] = duct.box;
          const a = dw >= dh ? project3D(dx, dy + dh / 2, dz + dd) : project3D(dx + dw / 2, dy, dz + dd);
          const b = dw >= dh ? project3D(dx + dw, dy + dh / 2, dz + dd) : project3D(dx + dw / 2, dy + dh, dz + dd);
          ctx.save();
          ctx.strokeStyle = duct.emi_conflict ? "#ef4444" : "#facc15";
          ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 3]);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          ctx.restore();
        }
      }

      // Depth-sorted devices at exact closed-door world Z coordinates from Rust IR
      const devList = (s3.devices || []).map((dev) => {
        const adjBox = dev.box.slice();
        const center = project3D(adjBox[0] + adjBox[3] / 2, adjBox[1] + adjBox[4] / 2, adjBox[2] + adjBox[5] / 2);
        return { dev, adjBox, depth: center.z };
      }).sort((a, b) => a.depth - b.depth);

      // Draw non-door devices, then front/direct wires, then door outline & door devices
      const nonDoor = devList.filter((x) => x.dev.surface !== "door");
      const doorDevs = devList.filter((x) => x.dev.surface === "door");

      for (const item of nonDoor) {
        const dev = item.dev;
        const isSel = selected && selected.type === "device" && selected.tag === dev.tag;
        const isHov = hovered && hovered.type === "device" && hovered.tag === dev.tag;
        draw3DBox(item.adjBox, dev.color || "#475569", {
          label: dev.tag,
          watts: dev.watts,
          stroke: isSel ? "#38bdf8" : isHov ? "#fde68a" : "rgba(15,23,42,0.85)",
          lineWidth: isSel ? 2.6 : isHov ? 2 : 0.9,
          alpha: 0.94,
          pick: { type: "device", tag: dev.tag, label: dev.label, watts: dev.watts, surface: dev.surface, line: dev.line, box: dev.box },
        });
      }

      draw3DWires(s3.wires, "front");
      draw3DWires(s3.wires, "direct");

      // Cutouts projected flat onto their true 3D wall/door plane (never screen-space billboards)
      function surfacePoint3D(surface, u, v) {
        if (surface === "door") return project3D(u, v, D);
        if (surface === "bottom") return project3D(u, 0, v);
        if (surface === "top") return project3D(u, H, v);
        if (surface === "left") return project3D(0, v, u);
        if (surface === "right") return project3D(W, v, u);
        return project3D(u, v, 1);
      }
      for (const c of s3.cutouts || []) {
        const hw = (c.w || 0) / 2;
        const hh = (c.h || 0) / 2;
        let pts;
        if (c.shape === "circle") {
          pts = [];
          const segs = 20;
          for (let i = 0; i < segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            pts.push(surfacePoint3D(c.surface, c.cx + hw * Math.cos(a), c.cy + hh * Math.sin(a)));
          }
        } else {
          pts = [
            surfacePoint3D(c.surface, c.cx - hw, c.cy - hh),
            surfacePoint3D(c.surface, c.cx + hw, c.cy - hh),
            surfacePoint3D(c.surface, c.cx + hw, c.cy + hh),
            surfacePoint3D(c.surface, c.cx - hw, c.cy + hh),
          ];
        }
        drawPoly(pts, "rgba(15,23,42,0.65)", "#f59e0b", 1.3);
      }

      // Open-front translucent door plane outline
      drawPoly([shellCorners[4], shellCorners[5], shellCorners[6], shellCorners[7]], "rgba(148,163,184,0.03)", "#38bdf8", 1.0, [6, 5]);

      for (const item of doorDevs) {
        const dev = item.dev;
        const isSel = selected && selected.type === "device" && selected.tag === dev.tag;
        draw3DBox(item.adjBox, dev.color || "#dc2626", {
          label: dev.tag,
          watts: dev.watts,
          alpha: 0.78,
          stroke: isSel ? "#38bdf8" : "#f8fafc",
          lineWidth: isSel ? 2.4 : 1.1,
          pick: { type: "device", tag: dev.tag, label: dev.label, watts: dev.watts, surface: dev.surface, line: dev.line, box: dev.box },
        });
      }

      // Corner info badge
      ctx.save();
      ctx.font = "600 11px ui-monospace, monospace";
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "left";
      ctx.fillText(enc.id + " · " + W + "x" + H + "x" + D + " mm" + (st > 0 ? " (standoff " + st + " mm)" : ""), 12, cssH - 12);
      ctx.restore();
    }

    function isWireSelected(w) {
      if (!selected) return false;
      if (selected.type === "device") return w.from_tag === selected.tag || w.to_tag === selected.tag;
      if (selected.type === "wire" && selected.id && w.id === selected.id) return true;
      if (selected.type === "net" || selected.type === "wire") {
        if (Array.isArray(selected.nets) && selected.nets.includes(w.net)) return true;
        if (selected.net && w.net === selected.net) return true;
      }
      return false;
    }

    function draw3DWires(wires, filterMode) {
      const hasSel = selected != null;
      for (const pass of [0, 1]) {
        for (const w of wires || []) {
          if ((w.mode || "front") !== filterMode) continue;
          const pts3 = w.points || [];
          if (pts3.length < 2) continue;
          const isSel = isWireSelected(w);
          if ((pass === 0 && isSel) || (pass === 1 && !isSel)) continue;
          const pts = pts3.map((p) => project3D(p[0], p[1], p[2]));
          ctx.save();
          ctx.globalAlpha = hasSel && !isSel ? 0.14 : isSel ? 1.0 : filterMode === "rear" ? 0.78 : 0.92;
          ctx.lineJoin = "round";
          ctx.lineCap = "round";
          if (filterMode === "rear") ctx.setLineDash([5, 4]);
          else if (filterMode === "direct") ctx.setLineDash([2.5, 3]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          if (isSel) {
            ctx.save();
            ctx.setLineDash([]);
            ctx.strokeStyle = "rgba(56,189,248,0.45)";
            ctx.lineWidth = 6.5;
            ctx.stroke();
            ctx.restore();
          }
          ctx.strokeStyle = wireColorForDark(w.color);
          ctx.lineWidth = isSel ? 3.4 : filterMode === "direct" ? 1.3 : 1.75;
          ctx.stroke();
          ctx.restore();
          if (pass === 0 || (pass === 1 && isSel)) {
            hitWires.push({ pts, data: { type: "net", id: w.id, net: w.net, nets: [w.net], mode: filterMode, line: w.line, cable_id: w.cable_id, from_tag: w.from_tag, to_tag: w.to_tag } });
          }
        }
      }
    }

    function draw2DBackplate() {
      const enc = getEnc();
      const s3 = (data && data.scene3d) || { rails: [], ducts: [], devices: [], cutouts: [], wires: [] };
      const W = enc.w_mm || 600;
      const H = enc.h_mm || 800;

      hitRects = [];
      hitWires = [];

      const sx = (x) => bp.tx + x * bp.scale;
      const sy = (y) => bp.ty + (H - y) * bp.scale;

      ctx.fillStyle = "#0b111c";
      ctx.fillRect(0, 0, cssW, cssH);

      // Enclosure footprint
      ctx.fillStyle = "#16202e";
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 2;
      ctx.fillRect(sx(0), sy(H), W * bp.scale, H * bp.scale);
      ctx.strokeRect(sx(0), sy(H), W * bp.scale, H * bp.scale);

      // mm grid
      ctx.save();
      for (let gx = 0; gx <= W; gx += 25) {
        const major = gx % 100 === 0;
        ctx.strokeStyle = major ? "rgba(148,163,184,0.22)" : "rgba(148,163,184,0.07)";
        ctx.lineWidth = major ? 0.9 : 0.5;
        ctx.beginPath(); ctx.moveTo(sx(gx), sy(0)); ctx.lineTo(sx(gx), sy(H)); ctx.stroke();
        if (major && bp.scale >= 0.35) {
          ctx.fillStyle = "#94a3b8";
          ctx.font = "500 9.5px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.fillText(String(gx), sx(gx), sy(0) + 13);
        }
      }
      for (let gy = 0; gy <= H; gy += 25) {
        const major = gy % 100 === 0;
        ctx.strokeStyle = major ? "rgba(148,163,184,0.22)" : "rgba(148,163,184,0.07)";
        ctx.lineWidth = major ? 0.9 : 0.5;
        ctx.beginPath(); ctx.moveTo(sx(0), sy(gy)); ctx.lineTo(sx(W), sy(gy)); ctx.stroke();
        if (major && bp.scale >= 0.35) {
          ctx.fillStyle = "#94a3b8";
          ctx.font = "500 9.5px ui-monospace, monospace";
          ctx.textAlign = "right";
          ctx.fillText(String(gy), sx(0) - 6, sy(gy) + 3);
        }
      }
      ctx.restore();

      // DIN rails
      for (const r of s3.rails || []) {
        const [rx, ry, , rw, rh] = r.box;
        ctx.fillStyle = "#475569";
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 0.8;
        ctx.fillRect(sx(rx), sy(ry + rh), rw * bp.scale, rh * bp.scale);
        ctx.strokeRect(sx(rx), sy(ry + rh), rw * bp.scale, rh * bp.scale);
      }

      // Wire ducts + fill %
      for (const duct of s3.ducts || []) {
        const [dx, dy, , dw, dh] = duct.box;
        const fill = duct.fill_pct || 0;
        const x = sx(dx);
        const y = sy(dy + dh);
        const pw = dw * bp.scale;
        const ph = dh * bp.scale;
        ctx.fillStyle = duct.emi_conflict ? "rgba(239,68,68,0.28)" : fill >= 50 ? "rgba(239,68,68,0.22)" : fill >= 35 ? "rgba(245,158,11,0.2)" : "rgba(56,189,248,0.14)";
        ctx.strokeStyle = duct.emi_conflict ? "#f87171" : "#64748b";
        ctx.lineWidth = 1;
        ctx.fillRect(x, y, pw, ph);
        ctx.strokeRect(x, y, pw, ph);
        if (duct.partitioned || duct.emi_conflict) {
          ctx.save();
          ctx.strokeStyle = duct.emi_conflict ? "#ef4444" : "#facc15";
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          if (dw >= dh) { ctx.moveTo(x, y + ph / 2); ctx.lineTo(x + pw, y + ph / 2); }
          else { ctx.moveTo(x + pw / 2, y); ctx.lineTo(x + pw / 2, y + ph); }
          ctx.stroke();
          ctx.restore();
        }
        if (pw > 38 && ph > 12) {
          const dLabel = duct.id + " " + fill.toFixed(0) + "%";
          ctx.font = "600 9px ui-monospace, monospace";
          const tw = ctx.measureText(dLabel).width + 6;
          ctx.fillStyle = "rgba(11,17,28,0.82)";
          ctx.fillRect(x + (pw - tw) / 2, y + ph / 2 - 6, tw, 12);
          ctx.fillStyle = "#e2e8f0";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(dLabel, x + pw / 2, y + ph / 2, pw - 4);
        }
      }

      // Devices (non-door solid, door dashed overlay)
      for (const dev of s3.devices || []) {
        const [bx, by, , bw, bh] = dev.box;
        const x = sx(bx);
        const y = sy(by + bh);
        const pw = bw * bp.scale;
        const ph = bh * bp.scale;
        const isDoor = dev.surface === "door";
        const isSel = selected && selected.type === "device" && selected.tag === dev.tag;

        ctx.save();
        if (isDoor) ctx.setLineDash([5, 3]);
        ctx.fillStyle = isDoor ? "rgba(220,38,38,0.18)" : (dev.color || "#334155");
        ctx.strokeStyle = isSel ? "#38bdf8" : isDoor ? "#f87171" : "#e2e8f0";
        ctx.lineWidth = isSel ? 2.5 : 1.1;
        ctx.fillRect(x, y, pw, ph);
        ctx.strokeRect(x, y, pw, ph);
        ctx.restore();

        if (pw > 20 && ph > 11) {
          ctx.fillStyle = "#ffffff";
          ctx.font = "700 " + clamp(Math.min(pw * 0.23, ph * 0.36), 8, 11).toFixed(1) + "px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(dev.tag, x + pw / 2, y + ph / 2, pw - 4);
        }
        hitRects.push({ x, y, w: pw, h: ph, depth: isDoor ? 10 : 1, data: { type: "device", tag: dev.tag, label: dev.label, watts: dev.watts, surface: dev.surface, line: dev.line, box: dev.box } });
      }

      // Routed wires projected onto X/Y backplate
      const hasSel = selected != null;
      for (const w of s3.wires || []) {
        const pts3 = w.points || [];
        if (pts3.length < 2) continue;
        const pts = pts3.map((p) => ({ x: sx(p[0]), y: sy(p[1]) }));
        const isSel = isWireSelected(w);
        ctx.save();
        ctx.globalAlpha = hasSel && !isSel ? 0.14 : isSel ? 1.0 : 0.85;
        ctx.strokeStyle = wireColorForDark(w.color);
        ctx.lineWidth = isSel ? 3.4 : 1.3;
        if (w.mode === "rear") ctx.setLineDash([5, 4]);
        else if (w.mode === "direct") ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
        ctx.restore();
        hitWires.push({ pts, data: { type: "net", id: w.id, net: w.net, nets: [w.net], mode: w.mode, line: w.line, cable_id: w.cable_id, from_tag: w.from_tag, to_tag: w.to_tag } });
      }

      // Door/backplate cutouts
      for (const c of s3.cutouts || []) {
        if (c.surface !== "door" && c.surface !== "backplate") continue;
        const cx = sx(c.cx);
        const cy = sy(c.cy);
        ctx.save();
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 1.4;
        if (c.shape === "circle") {
          ctx.beginPath(); ctx.arc(cx, cy, Math.max(4, (c.w / 2) * bp.scale), 0, Math.PI * 2); ctx.stroke();
        } else {
          ctx.strokeRect(cx - (c.w * bp.scale) / 2, cy - (c.h * bp.scale) / 2, c.w * bp.scale, c.h * bp.scale);
        }
        ctx.restore();
      }

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 11px ui-monospace, monospace";
      ctx.textAlign = "left";
      ctx.fillText("2D BACKPLATE (mm) · " + W + "x" + H + " mm", 12, cssH - 12);
    }

    function draw() {
      rafId = 0;
      if (mode === "backplate") draw2DBackplate();
      else draw3DScene();
    }

    function scheduleDraw() {
      if (!rafId) rafId = requestAnimationFrame(draw);
    }

    function distToSeg(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const l2 = dx * dx + dy * dy;
      if (l2 === 0) return Math.hypot(px - x1, py - y1);
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function hitTest(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      let bestDev = null;
      for (const r of hitRects) {
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
          if (!bestDev || r.depth > bestDev.depth) bestDev = r;
        }
      }
      if (bestDev) return bestDev.data;
      let bestW = null;
      let bestD = 6;
      for (const w of hitWires) {
        for (let i = 0; i < w.pts.length - 1; i++) {
          const d = distToSeg(px, py, w.pts[i].x, w.pts[i].y, w.pts[i + 1].x, w.pts[i + 1].y);
          if (d < bestD) { bestD = d; bestW = w.data; }
        }
      }
      return bestW;
    }

    function updateTooltip(hit, clientX, clientY) {
      if (!tooltipEl) return;
      if (!hit) { tooltipEl.hidden = true; return; }
      const rect = canvas.getBoundingClientRect();
      const x = Math.min(rect.width - 210, Math.max(8, clientX - rect.left + 12));
      const y = Math.min(rect.height - 46, Math.max(8, clientY - rect.top + 12));
      if (hit.type === "device") {
        const b = hit.box || [0, 0, 0];
        tooltipEl.textContent = hit.tag + " · " + (hit.label || "") + (hit.watts ? " · " + hit.watts + "W" : "") + " (" + b[0] + "," + b[1] + "," + b[2] + " mm)";
      } else {
        tooltipEl.textContent = (hit.id ? hit.id + " · " : "") + hit.net + (hit.mode ? " · " + hit.mode : "") + (hit.cable_id ? " [" + hit.cable_id + "]" : "");
      }
      tooltipEl.style.left = x + "px";
      tooltipEl.style.top = y + "px";
      tooltipEl.hidden = false;
    }

    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      dragState = {
        id: e.pointerId, startX: e.clientX, startY: e.clientY,
        yaw: cam.yaw, pitch: cam.pitch, panX: cam.panX, panY: cam.panY,
        bpTx: bp.tx, bpTy: bp.ty,
        panMode: mode === "backplate" || e.shiftKey || e.button === 1 || e.button === 2,
        moved: false,
      };
    });

    canvas.addEventListener("pointermove", (e) => {
      if (dragState && dragState.id === e.pointerId) {
        const dx = e.clientX - dragState.startX;
        const dy = e.clientY - dragState.startY;
        if (Math.abs(dx) + Math.abs(dy) > 3) dragState.moved = true;
        if (mode === "backplate") {
          bp.tx = dragState.bpTx + dx;
          bp.ty = dragState.bpTy + dy;
        } else if (dragState.panMode) {
          cam.panX = dragState.panX + dx;
          cam.panY = dragState.panY + dy;
        } else {
          cam.yaw = dragState.yaw + dx * 0.008;
          cam.pitch = clamp(dragState.pitch + dy * 0.007, -1.4, 1.4);
        }
        scheduleDraw();
        return;
      }
      const hit = hitTest(e.clientX, e.clientY);
      hovered = hit;
      canvas.style.cursor = hit ? "pointer" : mode === "3d" ? "grab" : "move";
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

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      if (mode === "backplate") {
        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const wx = (px - bp.tx) / bp.scale;
        const wy = (py - bp.ty) / bp.scale;
        bp.scale = clamp(bp.scale * factor, 0.12, 12);
        bp.tx = px - wx * bp.scale;
        bp.ty = py - wy * bp.scale;
      } else {
        cam.zoom = clamp(cam.zoom * factor, 0.18, 6);
      }
      scheduleDraw();
    }, { passive: false });

    function setData(nextData, shouldFit) {
      data = nextData;
      const enc = getEnc();
      canvas.setAttribute(
        "aria-label",
        (mode === "3d" ? "3D cabinet layout" : "2D backplate layout") + " for " + (enc.id || "panel") + " with " + ((nextData && nextData.stats && nextData.stats.components) || 0) + " components"
      );
      if (shouldFit) fit();
      else scheduleDraw();
    }

    function setSelection(sel) {
      selected = sel || null;
      scheduleDraw();
    }

    if ("ResizeObserver" in window) {
      new ResizeObserver(resize).observe(canvas);
    }
    window.addEventListener("resize", resize);
    resize();

    return { setData, setSelection, setMode, setView, fit, resize };
  }

  window.KlemCabinetRenderer = { create: createCabinetRenderer };
})();
