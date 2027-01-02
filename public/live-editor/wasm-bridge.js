/* KlemCAD Live Editor: WebAssembly engine bridge and URL compression helpers. */
(function () {
  "use strict";

  const MAX_URL_BYTES = 65536;
  const MAX_B64URL_LEN = 87388;
  const WASM_URL = "./ecad_wasm.wasm";

  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: false });

  let wasmExports = null;
  let initPromise = null;

  function actionableError(message) {
    const err = new Error(message);
    err.userMessage = message;
    return err;
  }

  async function instantiateWasm() {
    const imports = {};
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        const res = await fetch(WASM_URL, { cache: "no-store" });
        if (!res.ok) {
          throw actionableError("Could not download the KlemCAD WebAssembly engine (status " + res.status + "). Check your internet connection and reload the page.");
        }
        const ct = res.headers.get("content-type") || "";
        if (ct.includes("application/wasm")) {
          const out = await WebAssembly.instantiateStreaming(res, imports);
          return out.instance.exports;
        }
        const buf = await res.arrayBuffer();
        const out = await WebAssembly.instantiate(buf, imports);
        return out.instance.exports;
      } catch (_streamErr) {
        const fallbackRes = await fetch(WASM_URL, { cache: "no-store" });
        if (!fallbackRes.ok) {
          throw actionableError("Could not download the KlemCAD WebAssembly engine (status " + fallbackRes.status + "). Check your internet connection and reload the page.");
        }
        const buf = await fallbackRes.arrayBuffer();
        const out = await WebAssembly.instantiate(buf, imports);
        return out.instance.exports;
      }
    }

    const res = await fetch(WASM_URL, { cache: "no-store" });
    if (!res.ok) {
      throw actionableError("Could not download the KlemCAD WebAssembly engine (status " + res.status + "). Check your internet connection and reload the page.");
    }
    const buf = await res.arrayBuffer();
    const out = await WebAssembly.instantiate(buf, imports);
    return out.instance.exports;
  }

  function init() {
    if (!initPromise) {
      initPromise = instantiateWasm().then((exports) => {
        wasmExports = exports;
        return exports;
      });
    }
    return initPromise;
  }

  function requireExports() {
    if (!wasmExports) {
      throw actionableError("The WebAssembly engine is still starting. Wait a moment or reload the page and try again.");
    }
    return wasmExports;
  }

  function withUtf8Input(str, fn) {
    const ex = requireExports();
    const bytes = encoder.encode(str);
    if (bytes.byteLength === 0) {
      return fn(0, 0);
    }
    const ptr = ex.ecad_alloc(bytes.byteLength);
    if (!ptr) {
      throw actionableError("Browser WebAssembly memory allocation failed. Reduce panel size or reload the page to free memory.");
    }
    try {
      new Uint8Array(ex.memory.buffer, ptr, bytes.byteLength).set(bytes);
      return fn(ptr, bytes.byteLength);
    } finally {
      ex.ecad_dealloc(ptr, bytes.byteLength);
    }
  }

  function readPackedString(packed) {
    const ex = requireExports();
    const val = typeof packed === "bigint" ? packed : BigInt(packed);
    if (val === 0n) {
      return "";
    }
    const ptr = Number((val >> 32n) & 0xffffffffn);
    const len = Number(val & 0xffffffffn);
    if (ptr === 0 || len === 0) {
      return "";
    }
    try {
      const mem = new Uint8Array(ex.memory.buffer);
      if (ptr + len > mem.byteLength) {
        throw actionableError("WebAssembly engine returned an out-of-bounds buffer. Reload the page to reset the browser engine.");
      }
      const copy = mem.slice(ptr, ptr + len);
      return decoder.decode(copy);
    } finally {
      ex.ecad_dealloc(ptr, len);
    }
  }

  function evalDsl(source) {
    if (!source || source.length === 0) {
      return {
        ok: false,
        memo_hit: false,
        fingerprint_hex: "0000000000000000",
        stats: {
          components: 0, max_components: 48, wires: 0, nets: 0, cables: 0,
          errors: 1, warnings: 0, info: 0, total_watts: 0, thermal_margin_w: 0,
          internal_temp_c: 25, panel_sccr_ka: 0, max_duct_fill_pct: 0,
        },
        diagnostics: [{
          source: "dsl", code: "DSL-E000", severity: "error",
          title: "Editor is empty", detail: "Enter a panel description or pick a sample below.",
          line: 1, col: 1, end_line: 1, end_col: 1, device_tags: [],
        }],
        enclosure: { id: "EMPTY", w_mm: 600, h_mm: 800, d_mm: 250, standoff_mm: 0, nema: "Nema12", material: "PaintedSteel" },
        schematic: { sheet_w: 431.8, sheet_h: 279.4, title: "", symbols: [], wires: [], jumpers: [], cable_shields: [], rail_flags: [] },
        scene3d: { rails: [], ducts: [], devices: [], cutouts: [], wires: [] },
      };
    }
    const packed = withUtf8Input(source, (ptr, len) => requireExports().ecad_dsl_eval(ptr, len));
    const json = readPackedString(packed);
    if (!json) {
      throw actionableError("The evaluation engine returned an empty response. Reload the page to reset the WebAssembly engine.");
    }
    return JSON.parse(json);
  }

  function listSamples() {
    const json = readPackedString(requireExports().ecad_dsl_list_samples());
    return json ? JSON.parse(json) : [];
  }

  function listCatalog() {
    const json = readPackedString(requireExports().ecad_dsl_list_catalog());
    return json ? JSON.parse(json) : [];
  }

  function exportIrTrace(source) {
    if (!source || !source.trim()) {
      throw actionableError("Editor is empty. Add an enclosure and at least one component before exporting an IR trace.");
    }
    const ex = requireExports();
    if (typeof ex.ecad_dsl_export_ir_trace !== "function") {
      throw actionableError("Live Editor engine is out of date. Hard-reload the page to load the latest WebAssembly binary.");
    }
    const packed = withUtf8Input(source, (ptr, len) => ex.ecad_dsl_export_ir_trace(ptr, len));
    const rawJson = readPackedString(packed);
    if (!rawJson) {
      throw actionableError("IR trace export exceeded browser WebAssembly memory limits. Reduce the number of parts or reload the page and retry.");
    }
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch (_e) {
      throw actionableError("Could not parse the IR trace returned by the engine. Reload the page and try exporting again.");
    }
    if (parsed && typeof parsed.error === "string") {
      throw actionableError("IR trace export failed: " + parsed.error + ". Fix the reported panel issue and click IR Trace again.");
    }
    if (!parsed || parsed.schema !== "ecad.live_editor.ir_trace.v1") {
      throw actionableError("Unexpected IR trace payload from the browser engine. Hard-reload the page and try again.");
    }
    return {
      json: JSON.stringify(parsed, null, 2) + "\n",
      data: parsed,
      enclosureId: parsed.enclosure && parsed.enclosure.id ? String(parsed.enclosure.id) : "",
    };
  }

  function exportStep(source) {
    if (!source || !source.trim()) {
      throw actionableError("Editor is empty. Add an enclosure and at least one component before exporting 3D STEP.");
    }
    const packed = withUtf8Input(source, (ptr, len) => requireExports().ecad_dsl_export_step(ptr, len));
    const stepText = readPackedString(packed);
    if (!stepText || !stepText.startsWith("ISO-10303-21;")) {
      throw actionableError("Could not generate a 3D STEP file for this panel. Fix any syntax or enclosure errors in Checks and click 3D STEP again.");
    }
    return stepText;
  }

  function bytesToBase64Url(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function base64UrlToBytes(b64url) {
    const raw = String(b64url || "").trim();
    if (!raw || raw.length > MAX_B64URL_LEN) {
      throw actionableError("Shared link payload exceeds the 64 KiB URL safety limit. Copy the .klem text directly instead of using a share URL.");
    }
    const norm = raw.replace(/-/g, "+").replace(/_/g, "/");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(norm)) {
      throw actionableError("Shared link encoding is malformed or truncated. Copy the full URL again from the sender.");
    }
    const padLen = (4 - (norm.length % 4)) % 4;
    const padded = norm + "=".repeat(padLen);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  async function compressForUrl(text) {
    const raw = encoder.encode(text);
    if (raw.byteLength > MAX_URL_BYTES) {
      throw actionableError("Panel text exceeds the 64 KiB share link limit. Trim comments or share the .klem file directly.");
    }
    if (typeof CompressionStream === "undefined") {
      return { param: "code", value: text };
    }
    const cs = new CompressionStream("deflate-raw");
    const writer = cs.writable.getWriter();
    writer.write(raw);
    writer.close();
    const reader = cs.readable.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.byteLength;
    }
    return { param: "z", value: bytesToBase64Url(out) };
  }

  async function decompressFromUrl(b64url) {
    if (typeof DecompressionStream === "undefined") {
      throw actionableError("This browser does not support DecompressionStream for ?z= links. Open the link in a modern Chromium, Firefox, or Safari browser.");
    }
    if (String(b64url || "").trim().length > MAX_B64URL_LEN) {
      throw actionableError("Shared link payload exceeds the 64 KiB safety limit. Ask the sender for the plain .klem text file instead.");
    }
    const compressed = base64UrlToBytes(b64url);
    if (compressed.byteLength > MAX_URL_BYTES) {
      throw actionableError("Shared link payload exceeds the 64 KiB safety limit. Ask the sender for the plain .klem text file instead.");
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(compressed).then(() => writer.close()).catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_URL_BYTES) {
          await reader.cancel();
          throw actionableError("Decompressed panel exceeds the 64 KiB safety limit. Open the .klem file in KlemCAD Desktop instead.");
        }
        chunks.push(value);
      }
    } finally {
      await writePromise;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.byteLength;
    }
    return decoder.decode(out);
  }

  window.KlemWasm = {
    MAX_URL_BYTES,
    init,
    evalDsl,
    listSamples,
    listCatalog,
    exportStep,
    exportIrTrace,
    compressForUrl,
    decompressFromUrl,
  };
})();
