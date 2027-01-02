/* KlemCAD Live Editor controller: tabs, splitters, URL params, eval loop, exports. */
(function () {
  "use strict";

  const editor = document.getElementById("dsl-editor");
  const gutter = document.getElementById("line-gutter");
  const diagList = document.getElementById("diag-list");
  const diagSummary = document.getElementById("diag-summary");
  const samplesGrid = document.getElementById("samples-grid");
  const sampleSelect = document.getElementById("sample-select");
  const catalogList = document.getElementById("catalog-list");
  const catalogSearch = document.getElementById("catalog-search");
  const catalogCat = document.getElementById("catalog-category");
  const loadingOverlay = document.getElementById("loading-overlay");
  const toastEl = document.getElementById("toast");
  const upgradeDialog = document.getElementById("upgrade-dialog");
  const btnUpgrade = document.getElementById("btn-upgrade");
  const btnUpgradeDocs = document.getElementById("btn-upgrade-docs");

  const statParts = document.getElementById("stat-parts");
  const statErrors = document.getElementById("stat-errors");
  const statWarns = document.getElementById("stat-warns");
  const statInfo = document.getElementById("stat-info");
  const diagFilters = document.getElementById("diag-filters");
  const statHeat = document.getElementById("stat-heat");
  const statSccr = document.getElementById("stat-sccr");
  const statDuct = document.getElementById("stat-duct");

  const leftPane = document.getElementById("left-pane");
  const rightPane = document.getElementById("right-pane");
  const paneSchematic = document.getElementById("pane-schematic");
  const splitV = document.getElementById("split-vertical");
  const splitH = document.getElementById("split-horizontal");
  const workspace = document.getElementById("workspace");

  const btnMode3d = document.getElementById("btn-mode-3d");
  const btnModeBp = document.getElementById("btn-mode-bp");
  const previewTitle = document.getElementById("preview-title");
  const viewPresets = document.getElementById("view-presets");

  let samples = [];
  let catalog = [];
  let lastResult = null;
  let activeSampleId = "";
  let previewMode = "3d";
  let splitLeftPct = 42;
  let splitTopPct = 50;
  let evalTimer = 0;
  let toastTimer = 0;
  let isFirstEval = true;
  let editGen = 0;
  let evalGen = 0;
  let lastLineCount = 0;
  let isApplyingFix = false;
  let diagSevFilter = "all";
  let lastDiagnostics = [];

  function actionableMessage(err, fallback) {
    if (err && typeof err.userMessage === "string" && err.userMessage.trim()) {
      return err.userMessage.trim();
    }
    return fallback;
  }

  const schRenderer = window.KlemSchematicRenderer.create(
    document.getElementById("schematic-canvas"),
    document.getElementById("schematic-tooltip"),
    { onSelect: (hit) => handleCanvasSelect(hit, "schematic") }
  );

  const cabRenderer = window.KlemCabinetRenderer.create(
    document.getElementById("cabinet-canvas"),
    document.getElementById("cabinet-tooltip"),
    { onSelect: (hit) => handleCanvasSelect(hit, "cabinet") }
  );

  function showToast(msg, isError = false) {
    toastEl.textContent = msg;
    if (isError) {
      toastEl.setAttribute("role", "alert");
      toastEl.setAttribute("aria-live", "assertive");
      toastEl.classList.add("is-error");
    } else {
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      toastEl.classList.remove("is-error");
    }
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2800);
  }

  function lineColToUtf16Offset(text, line, col) {
    const targetLine = Number(line);
    const targetCol = Number(col);
    if (!Number.isInteger(targetLine) || !Number.isInteger(targetCol) || targetLine < 1 || targetCol < 1) {
      return -1;
    }
    let idx = 0;
    let curLine = 1;
    while (curLine < targetLine) {
      const nl = text.indexOf("\n", idx);
      if (nl === -1) return -1;
      idx = nl + 1;
      curLine++;
    }
    let curCol = 1;
    while (curCol < targetCol) {
      if (idx >= text.length || text.charCodeAt(idx) === 10) return -1;
      const cp = text.codePointAt(idx);
      idx += cp > 0xFFFF ? 2 : 1;
      curCol++;
    }
    return idx;
  }

  function updateLineNumbers() {
    let count = 1;
    const val = editor.value;
    for (let i = 0; i < val.length; i++) {
      if (val.charCodeAt(i) === 10) count++;
    }
    if (count !== lastLineCount) {
      if (count > lastLineCount) {
        const frag = document.createDocumentFragment();
        for (let i = lastLineCount + 1; i <= count; i++) {
          const row = document.createElement("div");
          row.className = "gutter-line";
          row.dataset.line = String(i);
          const dot = document.createElement("span");
          dot.className = "gutter-dot";
          const num = document.createElement("span");
          num.className = "gutter-num";
          num.textContent = String(i);
          row.append(dot, num);
          frag.appendChild(row);
        }
        gutter.appendChild(frag);
      } else {
        while (gutter.childElementCount > count) {
          gutter.removeChild(gutter.lastElementChild);
        }
      }
      lastLineCount = count;
    }
    gutter.scrollTop = editor.scrollTop;
  }

  function updateGutterDiagnostics(diags) {
    const rows = gutter.children;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.classList.contains("has-err") || row.classList.contains("has-warn") || row.classList.contains("has-info")) {
        row.classList.remove("has-err", "has-warn", "has-info");
        row.removeAttribute("title");
      }
    }
    if (!Array.isArray(diags) || diags.length === 0) return;

    const sevRank = (sev) => (sev === "error" ? 3 : (sev === "warning" ? 2 : 1));
    const byLine = new Map();
    for (const d of diags) {
      const line = Number(d && d.line);
      if (!Number.isInteger(line) || line < 1 || line > rows.length) continue;
      const sev = d.severity === "error" ? "error" : (d.severity === "info" ? "info" : "warning");
      const rank = sevRank(sev);
      const msg = ((d.code ? d.code + " " : "") + (d.title || "") + (d.detail ? ": " + d.detail : "")).trim();
      const prev = byLine.get(line);
      if (!prev || rank > prev.rank) {
        byLine.set(line, { sev, rank, title: msg });
      }
    }

    for (const [line, info] of byLine.entries()) {
      const row = rows[line - 1];
      if (!row) continue;
      row.classList.add(info.sev === "error" ? "has-err" : (info.sev === "info" ? "has-info" : "has-warn"));
      if (info.title) row.title = info.title;
    }
  }

  function jumpToLineCol(line, col) {
    const text = editor.value;
    const lines = text.split("\n");
    const targetLine = Math.max(1, Math.min(lines.length, Number(line) || 1));
    const lineStart = lineColToUtf16Offset(text, targetLine, 1);
    if (lineStart < 0) return;
    const lineEnd = lineStart + lines[targetLine - 1].length;
    const targetCol = Math.max(1, Number(col) || 1);
    const computedStart = lineColToUtf16Offset(text, targetLine, targetCol);
    const start = computedStart >= 0 ? Math.min(lineEnd, computedStart) : lineEnd;
    selectTab("tab-code", false);
    editor.focus();
    editor.setSelectionRange(start, Math.max(start, lineEnd));
    const lh = parseFloat(getComputedStyle(editor).lineHeight) || 18;
    editor.scrollTop = Math.max(0, (targetLine - 4) * lh);
    gutter.scrollTop = editor.scrollTop;
  }

  function applyQuickFix(fix) {
    if (!fix || typeof fix.replacement !== "string") return;
    if (editGen !== evalGen) {
      clearTimeout(evalTimer);
      runEval();
      showToast("Diagnostics refreshed \u2014 click Fix again");
      return;
    }
    const text = editor.value;
    const start = lineColToUtf16Offset(text, fix.line, fix.col);
    const end = lineColToUtf16Offset(text, fix.end_line, fix.end_col);
    if (start < 0 || end < start || end > text.length) {
      clearTimeout(evalTimer);
      runEval();
      showToast("Diagnostics refreshed \u2014 click Fix again");
      return;
    }
    const expected = text.slice(0, start) + fix.replacement + text.slice(end);
    selectTab("tab-code", false);
    editor.focus();
    isApplyingFix = true;
    try {
      editor.setSelectionRange(start, end);
      let replaced = false;
      try {
        replaced = typeof document.execCommand === "function" && document.execCommand("insertText", false, fix.replacement);
      } catch (_err) {
        replaced = false;
      }
      if (!replaced && editor.value === text) {
        editor.setRangeText(fix.replacement, start, end, "select");
      }
      if (editor.value !== expected) {
        editor.value = expected;
      }
      editor.setSelectionRange(start, start + fix.replacement.length);
      const lh = parseFloat(getComputedStyle(editor).lineHeight) || 18;
      const targetLine = Number(fix.line) || 1;
      const targetTop = Math.max(0, (targetLine - 4) * lh);
      if (targetTop < editor.scrollTop || targetTop > editor.scrollTop + editor.clientHeight - 2 * lh) {
        editor.scrollTop = targetTop;
      }
      gutter.scrollTop = editor.scrollTop;
    } finally {
      isApplyingFix = false;
    }
    markActiveSample("");
    updateLineNumbers();
    editGen++;
    clearTimeout(evalTimer);
    runEval();
    showToast("Applied fix: " + fix.replacement);
  }

  function handleCanvasSelect(hit, source) {
    if (source === "schematic") cabRenderer.setSelection(hit);
    else schRenderer.setSelection(hit);
    if (hit && hit.line) {
      jumpToLineCol(hit.line, 1);
    }
  }

  function sanitizeSlug(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/^[_-]+|[_-]+$/g, "")
      .slice(0, 64);
  }

  function fileSlug() {
    const raw = (lastResult && lastResult.enclosure && lastResult.enclosure.id) || "klemcad_panel";
    return sanitizeSlug(raw) || "klemcad_panel";
  }

  function applySplitPcts(leftPct, topPct) {
    splitLeftPct = Math.max(20, Math.min(80, leftPct));
    splitTopPct = Math.max(20, Math.min(80, topPct));
    leftPane.style.width = splitLeftPct.toFixed(1) + "%";
    paneSchematic.style.height = splitTopPct.toFixed(1) + "%";
    schRenderer.resize();
    cabRenderer.resize();
  }

  function setPreviewMode(next) {
    previewMode = next === "backplate" ? "backplate" : "3d";
    btnMode3d.setAttribute("aria-pressed", previewMode === "3d" ? "true" : "false");
    btnModeBp.setAttribute("aria-pressed", previewMode === "backplate" ? "true" : "false");
    previewTitle.textContent = previewMode === "3d" ? "3D Cabinet" : "2D Backplate";
    viewPresets.hidden = previewMode !== "3d";
    cabRenderer.setMode(previewMode);
  }

  // Accessible tabs with keyboard arrow support
  const tabs = Array.from(document.querySelectorAll('.le-tab[role="tab"]'));
  const panels = {
    "tab-code": document.getElementById("panel-code"),
    "tab-catalog": document.getElementById("panel-catalog"),
    "tab-docs": document.getElementById("panel-docs"),
  };

  function selectTab(tabId, shouldFocus) {
    for (const t of tabs) {
      const active = t.id === tabId;
      t.setAttribute("aria-selected", active ? "true" : "false");
      t.tabIndex = active ? 0 : -1;
      const p = panels[t.id];
      if (p) p.hidden = !active;
      if (active && shouldFocus) t.focus();
    }
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener("click", () => selectTab(tab.id, false));
    tab.addEventListener("keydown", (e) => {
      let nextIdx = idx;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = tabs.length - 1;
      else return;
      e.preventDefault();
      selectTab(tabs[nextIdx].id, true);
    });
  });

  // Render sample cards safely using textContent
  function renderSamples() {
    while (samplesGrid.firstChild) samplesGrid.removeChild(samplesGrid.firstChild);
    for (const s of samples) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sample-card";
      btn.dataset.sampleId = s.id;
      btn.setAttribute("aria-pressed", s.id === activeSampleId ? "true" : "false");
      const title = document.createElement("strong");
      title.textContent = s.title;
      const meta = document.createElement("span");
      meta.textContent = s.components + " parts";
      btn.append(title, meta);
      btn.addEventListener("click", () => loadSample(s.id));
      samplesGrid.appendChild(btn);
    }
  }

  function markActiveSample(id) {
    activeSampleId = id;
    for (const btn of samplesGrid.querySelectorAll(".sample-card")) {
      btn.setAttribute("aria-pressed", btn.dataset.sampleId === id ? "true" : "false");
    }
    if (sampleSelect) {
      sampleSelect.value = id && sampleSelect.querySelector('option[value="' + id + '"]') ? id : "";
    }
  }

  function syncSampleUrlParam(id) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("z");
      url.searchParams.delete("code");
      if (id) url.searchParams.set("sample", id);
      else url.searchParams.delete("sample");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (_err) {
      // Ignore history API restrictions in sandboxed origins.
    }
  }

  function loadSample(id, updateUrl) {
    const normalizedId = String(id || "").replace(/_/g, "-");
    const s = samples.find((x) => x.id === id || x.id === normalizedId);
    if (!s) return;
    clearTimeout(evalTimer);
    editGen++;
    markActiveSample(s.id);
    if (updateUrl !== false) syncSampleUrlParam(s.id);
    editor.value = s.code;
    updateLineNumbers();
    isFirstEval = true;
    runEval();
  }

  if (sampleSelect) {
    sampleSelect.addEventListener("change", () => {
      if (sampleSelect.value) loadSample(sampleSelect.value, true);
    });
  }

  // Render catalog list safely using textContent
  function populateCatalogCategories() {
    const cats = Array.from(new Set(catalog.map((c) => c.category))).sort();
    for (const c of cats) {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      catalogCat.appendChild(opt);
    }
  }

  function insertSnippetAtCursor(snippet) {
    const start = editor.selectionStart || 0;
    const end = editor.selectionEnd || start;
    const before = editor.value.slice(0, start);
    const after = editor.value.slice(end);
    const prefix = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
    const suffix = after.length > 0 && !after.startsWith("\n") ? "\n" : "";
    const insertText = prefix + snippet + suffix;
    editor.value = before + insertText + after;
    const newPos = before.length + insertText.length;
    selectTab("tab-code", false);
    editor.focus();
    editor.setSelectionRange(newPos, newPos);
    clearTimeout(evalTimer);
    editGen++;
    markActiveSample("");
    updateLineNumbers();
    runEval();
    showToast("Inserted snippet into editor");
  }

  function renderCatalog() {
    while (catalogList.firstChild) catalogList.removeChild(catalogList.firstChild);
    const q = (catalogSearch.value || "").trim().toLowerCase();
    const cat = catalogCat.value;
    const filtered = catalog.filter((item) => {
      if (cat !== "all" && item.category !== cat) return false;
      if (q) {
        const hay = (item.mpn + " " + item.vendor + " " + item.desc + " " + item.category + " " + (item.digikey || "")).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      const p = document.createElement("p");
      p.style.color = "#a3b1c2";
      p.textContent = "No matching parts found.";
      catalogList.appendChild(p);
      return;
    }

    for (const item of filtered) {
      const card = document.createElement("div");
      card.className = "catalog-card";

      const top = document.createElement("div");
      top.className = "catalog-card-top";
      const mpn = document.createElement("span");
      mpn.className = "catalog-mpn";
      mpn.textContent = item.mpn;
      const insertBtn = document.createElement("button");
      insertBtn.type = "button";
      insertBtn.className = "le-btn le-btn-sm";
      insertBtn.textContent = "Insert";
      insertBtn.setAttribute("aria-label", "Insert " + item.mpn + " snippet");
      insertBtn.addEventListener("click", () => insertSnippetAtCursor(item.snippet));
      top.append(mpn, insertBtn);

      const meta = document.createElement("div");
      meta.className = "catalog-meta";
      meta.textContent = item.vendor + " | " + item.size + " mm | " + item.mount;

      const desc = document.createElement("div");
      desc.className = "catalog-desc";
      desc.textContent = item.desc;

      card.append(top, meta, desc);
      catalogList.appendChild(card);
    }
  }

  function renderStats(st) {
    const parts = st.components || 0;
    const errs = st.errors || 0;
    const warns = st.warnings || 0;
    const infos = st.info || 0;
    statParts.textContent = parts + " parts";
    statErrors.textContent = errs + (errs === 1 ? " error" : " errors");
    statErrors.className = "stat-pill " + (errs > 0 ? "is-err" : "is-ok");
    statWarns.textContent = warns + (warns === 1 ? " warning" : " warnings");
    statWarns.className = "stat-pill " + (warns > 0 ? "is-warn" : "");
    if (statInfo) {
      statInfo.textContent = infos + " info";
      statInfo.hidden = infos === 0;
    }
    statHeat.textContent = (st.total_watts || 0) + " W";
    statSccr.textContent = "SCCR " + (st.panel_sccr_ka || 0) + " kA";
    statDuct.textContent = "Duct " + Number(st.max_duct_fill_pct || 0).toFixed(0) + "%";
  }

  function diagSevKind(d) {
    if (d && d.severity === "error") return "error";
    if (d && d.severity === "info") return "info";
    return "warning";
  }

  function renderDiagnostics(diags) {
    const list = Array.isArray(diags) ? diags : [];
    lastDiagnostics = list;
    updateGutterDiagnostics(list);
    while (diagList.firstChild) diagList.removeChild(diagList.firstChild);

    let errCnt = 0;
    let warnCnt = 0;
    let infoCnt = 0;
    for (const d of list) {
      const k = diagSevKind(d);
      if (k === "error") errCnt++;
      else if (k === "info") infoCnt++;
      else warnCnt++;
    }

    if (diagFilters) {
      diagFilters.hidden = list.length === 0;
      for (const btn of diagFilters.querySelectorAll(".diag-filter-btn")) {
        const f = btn.dataset.sevFilter;
        if (f === "all") btn.textContent = "All (" + list.length + ")";
        else if (f === "error") { btn.textContent = "Errors (" + errCnt + ")"; btn.hidden = errCnt === 0; }
        else if (f === "warning") { btn.textContent = "Warnings (" + warnCnt + ")"; btn.hidden = warnCnt === 0; }
        else if (f === "info") { btn.textContent = "Info (" + infoCnt + ")"; btn.hidden = infoCnt === 0; }
        const active = f === diagSevFilter;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      }
      if ((diagSevFilter === "error" && errCnt === 0) ||
          (diagSevFilter === "warning" && warnCnt === 0) ||
          (diagSevFilter === "info" && infoCnt === 0)) {
        diagSevFilter = "all";
        for (const btn of diagFilters.querySelectorAll(".diag-filter-btn")) {
          const active = btn.dataset.sevFilter === "all";
          btn.classList.toggle("active", active);
          btn.setAttribute("aria-pressed", active ? "true" : "false");
        }
      }
    }

    diagSummary.textContent = list.length === 0 ? "Checks: All clear" : "Checks (" + list.length + ")";
    if (list.length === 0) {
      const ok = document.createElement("div");
      ok.className = "diag-ok";
      ok.textContent = "All checks passed with 0 errors and 0 warnings.";
      diagList.appendChild(ok);
      return;
    }

    const visible = diagSevFilter === "all" ? list : list.filter((d) => diagSevKind(d) === diagSevFilter);
    for (const d of visible) {
      const sevKind = diagSevKind(d);
      const row = document.createElement("div");
      row.className = "diag-row";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "diag-item " + (sevKind === "error" ? "is-error" : (sevKind === "info" ? "is-info" : "is-warning"));
      btn.addEventListener("click", () => {
        jumpToLineCol(d.line, d.col);
        if (d.device_tags && d.device_tags.length > 0) {
          const sel = { type: "device", tag: d.device_tags[0], line: d.line };
          schRenderer.setSelection(sel);
          cabRenderer.setSelection(sel);
        }
      });

      const badge = document.createElement("span");
      badge.className = "diag-badge";
      badge.textContent = d.code || "CHK";

      const msg = document.createElement("span");
      msg.textContent = (d.title || "") + (d.detail ? ": " + d.detail : "");

      const loc = document.createElement("span");
      loc.className = "diag-loc";
      loc.textContent = "L" + (d.line || 1) + ":" + (d.col || 1);

      btn.append(badge, msg, loc);
      row.appendChild(btn);

      if (d.fix && typeof d.fix.replacement === "string") {
        const fix = d.fix;
        const fixLabel = fix.label || ("Fix: " + fix.replacement);
        const fixBtn = document.createElement("button");
        fixBtn.type = "button";
        fixBtn.className = "diag-fix-btn";
        fixBtn.textContent = fixLabel;
        fixBtn.setAttribute("aria-label", fixLabel + " at line " + (fix.line || d.line || 1));
        fixBtn.addEventListener("click", () => applyQuickFix(fix));
        row.appendChild(fixBtn);
      }

      diagList.appendChild(row);
    }
  }

  if (diagFilters) {
    diagFilters.addEventListener("click", (e) => {
      const btn = e.target.closest(".diag-filter-btn");
      if (!btn || !btn.dataset.sevFilter) return;
      diagSevFilter = btn.dataset.sevFilter;
      renderDiagnostics(lastDiagnostics);
    });
  }

  function runEval() {
    evalGen = editGen;
    try {
      const res = window.KlemWasm.evalDsl(editor.value);
      lastResult = res;
      renderStats(res.stats || {});
      renderDiagnostics(res.diagnostics || []);
      schRenderer.setData(res, isFirstEval);
      cabRenderer.setData(res, isFirstEval);
      isFirstEval = false;
    } catch (err) {
      console.error("Live Editor evaluation failed:", err);
      renderDiagnostics([{
        code: "ENGINE", severity: "error",
        title: actionableMessage(err, "Could not evaluate the panel script. Check recent syntax edits or reload the page to reset the WebAssembly engine."),
        detail: "", line: 1, col: 1, device_tags: [],
      }]);
    }
  }

  function scheduleEval() {
    clearTimeout(evalTimer);
    evalTimer = setTimeout(runEval, 110);
  }

  // Editor events
  gutter.addEventListener("click", (e) => {
    const row = e.target.closest(".gutter-line");
    if (!row || !gutter.contains(row)) return;
    const line = parseInt(row.dataset.line, 10);
    if (line >= 1) jumpToLineCol(line, 1);
  });
  editor.addEventListener("input", () => {
    if (isApplyingFix) return;
    editGen++;
    markActiveSample("");
    updateLineNumbers();
    scheduleEval();
  });
  editor.addEventListener("scroll", () => {
    gutter.scrollTop = editor.scrollTop;
  });
  editor.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      clearTimeout(evalTimer);
      runEval();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const s = editor.selectionStart;
      const en = editor.selectionEnd;
      editor.value = editor.value.slice(0, s) + "  " + editor.value.slice(en);
      editor.setSelectionRange(s + 2, s + 2);
      editGen++;
      markActiveSample("");
      updateLineNumbers();
      scheduleEval();
    }
  });

  catalogSearch.addEventListener("input", renderCatalog);
  catalogCat.addEventListener("change", renderCatalog);

  // View controls
  document.getElementById("btn-sch-fit").addEventListener("click", () => schRenderer.fit());
  document.getElementById("btn-sch-zoom-in").addEventListener("click", () => schRenderer.zoomIn());
  document.getElementById("btn-sch-zoom-out").addEventListener("click", () => schRenderer.zoomOut());
  btnMode3d.addEventListener("click", () => setPreviewMode("3d"));
  btnModeBp.addEventListener("click", () => setPreviewMode("backplate"));
  document.getElementById("btn-cab-fit").addEventListener("click", () => cabRenderer.fit());
  for (const b of document.querySelectorAll("[data-view]")) {
    b.addEventListener("click", () => cabRenderer.setView(b.dataset.view));
  }

  // Splitters (pointer drag + keyboard arrows)
  splitV.addEventListener("pointerdown", (e) => {
    splitV.setPointerCapture(e.pointerId);
    const rect = workspace.getBoundingClientRect();
    const onMove = (ev) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      applySplitPcts(pct, splitTopPct);
    };
    const onUp = () => {
      splitV.removeEventListener("pointermove", onMove);
      splitV.removeEventListener("pointerup", onUp);
    };
    splitV.addEventListener("pointermove", onMove);
    splitV.addEventListener("pointerup", onUp);
  });
  splitV.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); applySplitPcts(splitLeftPct - 3, splitTopPct); }
    else if (e.key === "ArrowRight") { e.preventDefault(); applySplitPcts(splitLeftPct + 3, splitTopPct); }
  });

  splitH.addEventListener("pointerdown", (e) => {
    splitH.setPointerCapture(e.pointerId);
    const rect = rightPane.getBoundingClientRect();
    const onMove = (ev) => {
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      applySplitPcts(splitLeftPct, pct);
    };
    const onUp = () => {
      splitH.removeEventListener("pointermove", onMove);
      splitH.removeEventListener("pointerup", onUp);
    };
    splitH.addEventListener("pointermove", onMove);
    splitH.addEventListener("pointerup", onUp);
  });
  splitH.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp") { e.preventDefault(); applySplitPcts(splitLeftPct, splitTopPct - 4); }
    else if (e.key === "ArrowDown") { e.preventDefault(); applySplitPcts(splitLeftPct, splitTopPct + 4); }
  });

  // Share button (?z=... round-trip)
  document.getElementById("btn-share").addEventListener("click", async () => {
    try {
      const packed = await window.KlemWasm.compressForUrl(editor.value);
      const url = new URL(window.location.href);
      url.search = "";
      url.searchParams.set(packed.param, packed.value);
      if (previewMode === "backplate") url.searchParams.set("preview", "backplate");
      url.searchParams.set("split", Math.round(splitLeftPct) + "," + Math.round(splitTopPct));
      const shareStr = url.toString();
      window.history.replaceState(null, "", shareStr);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareStr);
        showToast("Share link copied to clipboard");
      } else {
        showToast("Share link updated in address bar");
      }
    } catch (err) {
      console.error("Share link creation failed:", err);
      showToast(actionableMessage(err, "Could not create a share link. Shorten the panel text under 64 KiB or copy it manually from the editor."), true);
    }
  });

  // Export buttons
  document.getElementById("btn-dl-schematic").addEventListener("click", () => {
    if (!lastResult) {
      showToast("No schematic available to export yet. Wait for the script to compile or fix any syntax errors first.", true);
      return;
    }
    try {
      const fname = fileSlug() + "-schematic.svg";
      schRenderer.exportSvg(fname);
      showToast("Downloaded " + fname);
    } catch (err) {
      console.error("SVG export failed:", err);
      showToast(actionableMessage(err, "Could not export the schematic SVG. Fix any syntax errors so the schematic renders, then click Schematic SVG again."), true);
    }
  });

  document.getElementById("btn-dl-bench").addEventListener("click", () => {
    if (!lastResult) {
      showToast("No evaluated panel available to export yet. Wait for the script to compile or fix any syntax errors first.", true);
      return;
    }
    try {
      const fname = fileSlug() + "_assembly_bench.html";
      window.KlemBenchExport.downloadBenchHtml(lastResult, fname);
      showToast("Downloaded " + fname);
    } catch (err) {
      console.error("Bench export failed:", err);
      showToast(actionableMessage(err, "Could not export the Assembly Bench HTML. Fix any script errors so the panel evaluates cleanly, then try again."), true);
    }
  });

  document.getElementById("btn-dl-cabinet").addEventListener("click", () => {
    try {
      const step = window.KlemWasm.exportStep(editor.value);
      const fname = fileSlug() + "_cabinet.step";
      const blob = new Blob([step], { type: "model/step;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast("Downloaded " + fname);
    } catch (err) {
      console.error("STEP export failed:", err);
      showToast(actionableMessage(err, "Could not export the 3D STEP assembly. Define an enclosure with at least one placed component and try again."), true);
    }
  });

  document.getElementById("btn-dl-trace").addEventListener("click", () => {
    try {
      const trace = window.KlemWasm.exportIrTrace(editor.value);
      const slug = sanitizeSlug(trace.enclosureId) || "klemcad_panel";
      const fname = slug + "_ir_trace.json";
      const blob = new Blob([trace.json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast("Downloaded " + fname);
    } catch (err) {
      console.error("IR trace export failed:", err);
      showToast(actionableMessage(err, "Could not export the IR trace JSON. Define a valid enclosure and component, then click IR Trace again."), true);
    }
  });

  // Upgrade comparison modal dialog (with closedby light-dismiss fallback)
  function openUpgradeDialog() {
    if (upgradeDialog && typeof upgradeDialog.showModal === "function" && !upgradeDialog.open) {
      upgradeDialog.showModal();
    }
  }
  if (btnUpgrade) btnUpgrade.addEventListener("click", openUpgradeDialog);
  if (btnUpgradeDocs) btnUpgradeDocs.addEventListener("click", openUpgradeDialog);
  if (upgradeDialog) {
    upgradeDialog.addEventListener("close", () => {
      upgradeDialog.returnValue = "";
    });
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = upgradeDialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      upgradeDialog.addEventListener("pointerdown", (e) => {
        pressedOutside = outside(e);
      });
      upgradeDialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && outside(e)) upgradeDialog.close();
      });
    }
  }

  // Boot sequence respecting URL query params: ?z= > ?code= > ?sample=
  async function boot() {
    try {
      const params = new URLSearchParams(window.location.search);
      const splitParam = params.get("split");
      if (splitParam) {
        const parts = splitParam.split(",");
        const l = parseFloat(parts[0]);
        const t = parts.length > 1 ? parseFloat(parts[1]) : 50;
        if (isFinite(l) && isFinite(t)) applySplitPcts(l, t);
      }
      if (params.get("preview") === "backplate") {
        setPreviewMode("backplate");
      }

      await window.KlemWasm.init();
      samples = window.KlemWasm.listSamples();
      catalog = window.KlemWasm.listCatalog();
      renderSamples();
      populateCatalogCategories();
      renderCatalog();

      const zParam = params.get("z");
      const codeParam = params.get("code");
      const sampleParam = params.get("sample");
      const normalizedSample = sampleParam ? sampleParam.replace(/_/g, "-") : "";

      if (zParam) {
        try {
          editor.value = await window.KlemWasm.decompressFromUrl(zParam);
          markActiveSample("");
        } catch (err) {
          console.error("Shared link decompression failed:", err);
          showToast(actionableMessage(err, "Could not open the shared link because the URL payload is truncated or invalid. Ask the sender for a fresh Share link; loaded the default sample instead."), true);
          loadSample("cnc-plasma", true);
          loadingOverlay.hidden = true;
          return;
        }
      } else if (codeParam !== null) {
        if (codeParam.length > window.KlemWasm.MAX_URL_BYTES) {
          showToast("URL code exceeds 64 KiB limit; loaded default sample.", true);
          loadSample("cnc-plasma", true);
          loadingOverlay.hidden = true;
          return;
        }
        editor.value = codeParam;
        markActiveSample("");
      } else if (normalizedSample && samples.some((s) => s.id === normalizedSample)) {
        const s = samples.find((x) => x.id === normalizedSample);
        editor.value = s.code;
        markActiveSample(s.id);
        if (sampleParam !== s.id) syncSampleUrlParam(s.id);
      } else if (samples.length > 0) {
        const def = samples.find((x) => x.id === "cnc-plasma") || samples[0];
        editor.value = def.code;
        markActiveSample(def.id);
      }

      updateLineNumbers();
      isFirstEval = true;
      runEval();
      loadingOverlay.hidden = true;
    } catch (err) {
      console.error("Live Editor boot failed:", err);
      loadingOverlay.textContent = actionableMessage(err, "Failed to load the KlemCAD Live Editor engine. Check your network connection, disable strict WebAssembly blockers, and reload the page.");
    }
  }

  boot();
})();
