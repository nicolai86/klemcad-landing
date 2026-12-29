import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '../../apps/ecad-web/e2e');
const require = createRequire(path.join(e2eDir, 'package.json'));
const { expect, test } = require('@playwright/test');

const TOKEN = 'landing-screenshot-token';
const ECAD_ROOT = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const OUT_DIR = path.resolve(__dirname, '../public/images');
const TUT_DIR = path.resolve(__dirname, '../public/images/tutorial');
const MANIFEST_PATH = path.resolve(__dirname, 'screenshots-manifest.json');

const SCREENSHOT_MANIFEST = [
  {
    id: 'studio-split-2d-3d',
    png: 'public/images/preview-studio-split-2d-3d.png',
    webp: 'public/images/preview-studio-split-2d-3d.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '1. Landing: Studio 2D Schematic + 3D Cabinet Split View',
    fixture: 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad',
    route: '/',
    used_in: ['public/index.html', 'public/tutorial/06-multi-sheet-schematics/index.html'],
  },
  {
    id: 'multi-cabinet-emi-xray',
    png: 'public/images/preview-multi-cabinet-emi-xray.png',
    webp: 'public/images/preview-multi-cabinet-emi-xray.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '2. Landing & Tutorial 05: Multi-Enclosure Component Routing & EMI Segregation',
    fixture: 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad',
    route: '/',
    used_in: ['public/index.html', 'public/tutorial/05-multi-cabinet-emi-routing/index.html'],
  },
  {
    id: 'wireman-bench-mode',
    png: 'public/images/preview-wireman-bench-mode.png',
    webp: 'public/images/preview-wireman-bench-mode.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '3. Landing & Tutorial 04: Wireman Bench Mode (/bench) Assembly & Wire Checkoff',
    fixture: 'fixtures/reference-panel/sample.ecad (default RefPanel-480V-VFD-PLC)',
    route: '/bench',
    used_in: ['public/index.html', 'public/tutorial/04-terminals-and-bench-mode/index.html'],
  },
  {
    id: 'tut-01-starter-catalog',
    png: 'public/images/tutorial/tut-01-starter-catalog.png',
    webp: 'public/images/tutorial/tut-01-starter-catalog.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '4. Tutorial 01: Starter Catalog Library Browser',
    fixture: 'catalog/starter/* (2,445 North American SKUs)',
    route: '/',
    used_in: ['public/tutorial/01-import-bom-and-wire-list/index.html'],
  },
  {
    id: 'tut-02-door-collision',
    png: 'public/images/tutorial/tut-02-door-collision.png',
    webp: 'public/images/tutorial/tut-02-door-collision.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '5. Tutorial 02: Door Cutouts & Closed-Door Interference (PHYS-006)',
    fixture: 'fixtures/m2-layout-dxf/door_interference.ecad',
    route: '/',
    used_in: ['public/tutorial/02-layout-and-door-cutouts/index.html'],
  },
  {
    id: 'tut-03-ampacity-autosize',
    png: 'public/images/tutorial/tut-03-ampacity-autosize.png',
    webp: 'public/images/tutorial/tut-03-ampacity-autosize.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '6. Tutorial 03: Ampacity Fault (AMP-002), Locked Gauges & Auto-Size',
    fixture: 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad',
    route: '/',
    used_in: ['public/tutorial/03-3d-routing-and-wire-sizing/index.html'],
  },
  {
    id: 'tut-04-terminal-strips',
    png: 'public/images/tutorial/tut-04-terminal-strips.png',
    webp: 'public/images/tutorial/tut-04-terminal-strips.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '7. Tutorial 04: Full Terminal Strip Editor (/view/terminals)',
    fixture: 'fixtures/m3-terminal-strips/multi_level_tb.ecad',
    route: '/view/terminals',
    used_in: ['public/tutorial/04-terminals-and-bench-mode/index.html'],
  },
  {
    id: 'tut-06-schematic-outline',
    png: 'public/images/tutorial/tut-06-schematic-outline.png',
    webp: 'public/images/tutorial/tut-06-schematic-outline.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '8. Tutorial 06: Multi-Sheet Schematic Drafting & Outline Tree',
    fixture: 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad',
    route: '/',
    used_in: ['public/tutorial/06-multi-sheet-schematics/index.html'],
  },
  {
    id: 'tut-07-nameplate-pdf',
    png: 'public/images/tutorial/tut-07-nameplate-pdf.png',
    webp: 'public/images/tutorial/tut-07-nameplate-pdf.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '9. Tutorial 07: Nameplate Data & Production PDF Package',
    fixture: 'fixtures/m3c-ampacity-pdf/motor_sizing_panel.ecad',
    route: '/',
    used_in: ['public/tutorial/07-pdf-packages-and-safety-gate/index.html'],
  },
  {
    id: 'tutorial-08-macros-plc-sync',
    png: 'public/images/tutorial-08-macros-plc-sync.png',
    webp: 'public/images/tutorial-08-macros-plc-sync.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '10. Tutorial 08: PLC Tag & Address Sync AutomationML Preview Diff',
    fixture: 'fixtures/m5-macros-plc/split_plc_16pt.ecad + sample_tia_portal.aml',
    route: '/',
    used_in: ['public/tutorial/08-macros-part-swaps-plc-sync/index.html'],
  },
  {
    id: 'tutorial-08-part-swap',
    png: 'public/images/tutorial-08-part-swap.png',
    webp: 'public/images/tutorial-08-part-swap.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '11. Tutorial 08: Guided Part Replacement with Pin Reassignment',
    fixture: 'fixtures/m5b-part-swap/vfd_swap_panel.ecad',
    route: '/',
    used_in: ['public/tutorial/08-macros-part-swaps-plc-sync/index.html'],
  },
  {
    id: 'tutorial-09-rear-routing-looms',
    png: 'public/images/tutorial-09-rear-routing-looms.png',
    webp: 'public/images/tutorial-09-rear-routing-looms.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '12. Tutorial 09: 2D Backplate Grommet Cutouts & 3D Rear Cavity View',
    fixture: 'fixtures/m6a-rear-routing/hybrid_rear_routed_panel.ecad',
    route: '/',
    used_in: ['public/tutorial/09-rear-routing-looms-bulkheads/index.html'],
  },
  {
    id: 'tutorial-09-loom-hinge-flex',
    png: 'public/images/tutorial-09-loom-hinge-flex.png',
    webp: 'public/images/tutorial-09-loom-hinge-flex.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '13. Tutorial 09: Ductless Tie-Mount Looms & Door-Hinge Flex',
    fixture: 'fixtures/m8b-loom-flex/ductless_cnc_hinge_panel.ecad',
    route: '/',
    used_in: ['public/tutorial/09-rear-routing-looms-bulkheads/index.html'],
  },
  {
    id: 'tutorial-10-cables-harnesses',
    png: 'public/images/tutorial-10-cables-harnesses.png',
    webp: 'public/images/tutorial-10-cables-harnesses.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '14. Tutorial 10: Cables & Harnesses Manager',
    fixture: 'fixtures/m6-harness-revisions/panel_rev_a.ecad',
    route: '/',
    used_in: ['public/tutorial/10-revisions-harnesses-shop-exports/index.html'],
  },
  {
    id: 'tutorial-10-revisions-harnesses',
    png: 'public/images/tutorial-10-revisions-harnesses.png',
    webp: 'public/images/tutorial-10-revisions-harnesses.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '15. Tutorial 10: Revisions & Semantic Diff Table',
    fixture: 'fixtures/m6-harness-revisions/panel_rev_a.ecad',
    route: '/',
    used_in: ['public/tutorial/10-revisions-harnesses-shop-exports/index.html'],
  },
  {
    id: 'tutorial-11-pro-physics-emi',
    png: 'public/images/tutorial-11-pro-physics-emi.png',
    webp: 'public/images/tutorial-11-pro-physics-emi.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '16. Tutorial 11: Pro Physics EMI Crosstalk Analysis',
    fixture: 'fixtures/m6b-pro-physics/cnc_vfd_thermal_emi_panel.ecad',
    route: '/',
    used_in: ['public/tutorial/11-pro-physics-emi-thermal-autolayout/index.html'],
  },
  {
    id: 'tutorial-11-pro-physics-autolayout',
    png: 'public/images/tutorial-11-pro-physics-autolayout.png',
    webp: 'public/images/tutorial-11-pro-physics-autolayout.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '17. Tutorial 11: Pro Physics Thermal & Fan Sizing Advisor',
    fixture: 'fixtures/m6b-pro-physics/cnc_vfd_thermal_emi_panel.ecad',
    route: '/',
    used_in: ['public/tutorial/11-pro-physics-emi-thermal-autolayout/index.html'],
  },
  {
    id: 'tutorial-12-smart-mode',
    png: 'public/images/tutorial-12-smart-mode.png',
    webp: 'public/images/tutorial-12-smart-mode.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '18. Tutorial 12: Smart Mode Assistant 1-Click Fixes',
    fixture: 'fixtures/m8a-smart-mode/pro_smart_multipanel.ecad',
    route: '/',
    used_in: ['public/tutorial/12-smart-mode-and-browser-live-editor/index.html'],
  },
  {
    id: 'tutorial-12-live-editor',
    png: 'public/images/tutorial-12-live-editor.png',
    webp: 'public/images/tutorial-12-live-editor.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '19. Tutorial 12: Free Browser Live Editor (4-Axis CNC Plasma + Named Pins)',
    fixture: 'fixtures/m7-live-editor/cnc_plasma.klem',
    route: '/live-editor/',
    used_in: ['public/tutorial/12-smart-mode-and-browser-live-editor/index.html'],
  },
  {
    id: 'tutorial-13-legacy-import',
    png: 'public/images/tutorial-13-legacy-import.png',
    webp: 'public/images/tutorial-13-legacy-import.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '20. Tutorial 13: Legacy Electrical CAD Import Preview (AutoCAD Electrical)',
    fixture: 'fixtures/v1_0_0-legacy-importers/acade/*',
    route: '/',
    used_in: ['public/tutorial/13-dxf-dwg-and-legacy-ecad-import/index.html'],
  },
  {
    id: 'tutorial-13-dxf-dwg-import',
    png: 'public/images/tutorial-13-dxf-dwg-import.png',
    webp: 'public/images/tutorial-13-dxf-dwg-import.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '21. Tutorial 13: Native Binary DWG & DXF Cutout Import Preview',
    fixture: 'fixtures/v0_9_3-dwg-dxf/control_panel_r2018.dwg',
    route: '/',
    used_in: ['public/tutorial/13-dxf-dwg-and-legacy-ecad-import/index.html'],
  },
  {
    id: 'tutorial-14-export-modal',
    png: 'public/images/tutorial-14-export-modal.png',
    webp: 'public/images/tutorial-14-export-modal.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '22. Tutorial 14: Unified Export Modal (Lamacoid, SLD, SPE-1000, QR, CNC)',
    fixture: 'fixtures/reference-panel/sample.ecad (default RefPanel-480V-VFD-PLC)',
    route: '/',
    used_in: ['public/tutorial/14-shop-handover-lamacoids-spe1000/index.html'],
  },
  {
    id: 'tutorial-14-handover-branding',
    png: 'public/images/tutorial-14-handover-branding.png',
    webp: 'public/images/tutorial-14-handover-branding.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '23. Tutorial 14: White-Label Branding & Smart Mode Handover Proposals',
    fixture: 'fixtures/reference-panel/sample.ecad (default RefPanel-480V-VFD-PLC)',
    route: '/',
    used_in: ['public/tutorial/14-shop-handover-lamacoids-spe1000/index.html'],
  },
  {
    id: 'tutorial-15-conduit-fill',
    png: 'public/images/tutorial-15-conduit-fill.png',
    webp: 'public/images/tutorial-15-conduit-fill.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '24. Tutorial 15: NEC Ch. 9 / CEC Field Conduit Fill & Wall Knockouts',
    fixture: 'fixtures/v0_9_4-conduit-fill/conduit_panel.ecad',
    route: '/',
    used_in: ['public/tutorial/15-conduit-fill-knockouts-and-standards/index.html'],
  },
  {
    id: 'tutorial-15-eu-standards-de',
    png: 'public/images/tutorial-15-eu-standards-de.png',
    webp: 'public/images/tutorial-15-eu-standards-de.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '25. Tutorial 15: German UI (DE) & IEC 60204-1 Wire Color Standard',
    fixture: 'fixtures/m3-terminal-strips/multi_level_tb.ecad',
    route: '/?lang=de',
    used_in: ['public/tutorial/15-conduit-fill-knockouts-and-standards/index.html'],
  },
  {
    id: 'tutorial-16-fat-deck',
    png: 'public/images/tutorial-16-fat-deck.png',
    webp: 'public/images/tutorial-16-fat-deck.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '26. Tutorial 16: Swipeable FAT Commissioning Deck & PE Continuity',
    fixture: 'fixtures/reference-panel/sample.ecad (default RefPanel-480V-VFD-PLC)',
    route: '/bench?mode=fat',
    used_in: ['public/tutorial/16-fat-commissioning-and-modbus-bench/index.html'],
  },
  {
    id: 'tutorial-16-modbus-live',
    png: 'public/images/tutorial-16-modbus-live.png',
    webp: 'public/images/tutorial-16-modbus-live.webp',
    test_file: 'scripts/capture_e2e_screenshots.spec.mjs',
    test_name: '27. Tutorial 16: Stage 6 Live Modbus TCP I/O Verification & STO Safety Lock',
    fixture: 'fixtures/v0_9_2-modbus-fat/brx_modbus_fat_skid.ecad',
    route: '/bench?mode=fat',
    used_in: ['public/tutorial/16-fat-commissioning-and-modbus-bench/index.html'],
  },
];

const M4B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad');
const DUAL_ISO_ECAD = path.join(ECAD_ROOT, 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad');
const DOOR_INTERFERENCE_ECAD = path.join(ECAD_ROOT, 'fixtures/m2-layout-dxf/door_interference.ecad');
const UNDERSIZED_FAULT_ECAD = path.join(ECAD_ROOT, 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad');
const MOTOR_SIZING_ECAD = path.join(ECAD_ROOT, 'fixtures/m3c-ampacity-pdf/motor_sizing_panel.ecad');
const MULTI_LEVEL_TB_ECAD = path.join(ECAD_ROOT, 'fixtures/m3-terminal-strips/multi_level_tb.ecad');
const SPLIT_PLC_ECAD = path.join(ECAD_ROOT, 'fixtures/m5-macros-plc/split_plc_16pt.ecad');
const SAMPLE_TIA_AML = path.join(ECAD_ROOT, 'fixtures/m5-macros-plc/sample_tia_portal.aml');
const VFD_SWAP_ECAD = path.join(ECAD_ROOT, 'fixtures/m5b-part-swap/vfd_swap_panel.ecad');
const M6A_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m6a-rear-routing/hybrid_rear_routed_panel.ecad');
const M8B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m8b-loom-flex/ductless_cnc_hinge_panel.ecad');
const REV_A_FIXTURE = path.join(ECAD_ROOT, 'fixtures/m6-harness-revisions/panel_rev_a.ecad');
const M6B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m6b-pro-physics/cnc_vfd_thermal_emi_panel.ecad');
const PRO_SMART_FIXTURE = path.join(ECAD_ROOT, 'fixtures/m8a-smart-mode/pro_smart_multipanel.ecad');
const ACADE_FILES = [
  'pump_starter.wdp',
  'pump_panel.dxf',
  'pump_bom.csv',
  'pump_wires.csv',
].map((f) => path.join(ECAD_ROOT, 'fixtures/v1_0_0-legacy-importers/acade', f));
const DWG_FIXTURE = path.join(ECAD_ROOT, 'fixtures/v0_9_3-dwg-dxf/control_panel_r2018.dwg');
const CONDUIT_FIXTURE = path.join(ECAD_ROOT, 'fixtures/v0_9_4-conduit-fill/conduit_panel.ecad');
const MODBUS_FAT_FIXTURE = path.join(ECAD_ROOT, 'fixtures/v0_9_2-modbus-fat/brx_modbus_fat_skid.ecad');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TUT_DIR, { recursive: true });

function trackPageErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function waitForOobMutation(page, urlPart, trigger) {
  const settledPromise = page.evaluate(
    () =>
      new Promise((resolve) => {
        document.body.addEventListener('htmx:afterSettle', () => resolve(), { once: true });
      }),
  );
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes(urlPart) && resp.status() === 200,
  );
  await trigger();
  const [resp] = await Promise.all([respPromise, settledPromise]);
  return resp;
}

async function uploadFixture(page, filePath) {
  await waitForOobMutation(page, '/project/load', async () => {
    await page.locator('#ecad-file-input').setInputFiles(filePath);
  });
}

async function settleFrames(page, ms = 320) {
  await page.evaluate(
    (delay) =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, delay))),
      ),
    ms,
  );
}

async function waitFor3DReady(page) {
  await page.waitForFunction(
    () =>
      window.EcadCanvas3D &&
      typeof window.EcadCanvas3D.getBackendName === 'function' &&
      window.EcadCanvas3D.getBackendName() !== 'initializing' &&
      Boolean(window.EcadCanvas3D.getScene()?.devices?.length),
  );
  await settleFrames(page, 350);
  const canvasStats = await page.evaluate(() => {
    const c = document.getElementById('canvas-3d');
    if (!c) return { ok: false, reason: 'missing canvas-3d' };
    const rect = c.getBoundingClientRect();
    const url = c.toDataURL('image/png');
    return {
      ok: rect.width > 50 && rect.height > 50 && c.width > 0 && c.height > 0 && url.length > 200,
      backend: window.EcadCanvas3D.getBackendName(),
    };
  });
  expect(canvasStats.ok, `canvas-3d must render non-empty pixels: ${JSON.stringify(canvasStats)}`).toBe(true);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let relPath = decodeURIComponent(reqUrl.pathname);
        if (relPath.endsWith('/')) relPath += 'index.html';
        const fullPath = path.resolve(PUBLIC_DIR, '.' + relPath);
        if (fullPath !== PUBLIC_DIR && !fullPath.startsWith(PUBLIC_DIR + path.sep)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const data = fs.readFileSync(fullPath);
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function startModbusSimulator() {
  const coils = new Map([[0, false], [1, false]]);
  const di = new Map([[0, true], [1, true]]);
  const ir = new Map([[0, 0xff9c]]);
  const hr = new Map([[0, 0xff9c]]);
  const sockets = new Set();
  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 7) {
        const txId = buf.readUInt16BE(0);
        const protoId = buf.readUInt16BE(2);
        const mbapLen = buf.readUInt16BE(4);
        const unitId = buf.readUInt8(6);
        const total = 6 + mbapLen;
        if (protoId !== 0 || mbapLen < 2 || mbapLen > 254) {
          sock.destroy();
          return;
        }
        if (buf.length < total) return;
        const pdu = buf.subarray(7, total);
        buf = buf.subarray(total);
        const fc = pdu[0];
        let respPdu;
        if (fc === 1 || fc === 2) {
          const table = fc === 1 ? coils : di;
          const addr = pdu.readUInt16BE(1);
          const qty = pdu.readUInt16BE(3);
          const byteCount = Math.ceil(qty / 8);
          respPdu = Buffer.alloc(2 + byteCount);
          respPdu[0] = fc;
          respPdu[1] = byteCount;
          for (let i = 0; i < qty; i++) {
            if (table.get(addr + i)) respPdu[2 + (i >> 3)] |= 1 << (i & 7);
          }
        } else if (fc === 3 || fc === 4) {
          const table = fc === 3 ? hr : ir;
          const addr = pdu.readUInt16BE(1);
          const qty = pdu.readUInt16BE(3);
          respPdu = Buffer.alloc(2 + qty * 2);
          respPdu[0] = fc;
          respPdu[1] = qty * 2;
          for (let i = 0; i < qty; i++) {
            respPdu.writeUInt16BE(table.get(addr + i) ?? 0, 2 + i * 2);
          }
        } else {
          respPdu = Buffer.from([fc | 0x80, 0x01]);
        }
        const hdr = Buffer.alloc(7);
        hdr.writeUInt16BE(txId, 0);
        hdr.writeUInt16BE(0, 2);
        hdr.writeUInt16BE(1 + respPdu.length, 4);
        hdr.writeUInt8(unitId, 6);
        sock.write(Buffer.concat([hdr, respPdu]));
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        host: '127.0.0.1',
        port: addr.port,
        close: () => {
          for (const s of sockets) s.destroy();
          return new Promise((r) => server.close(r));
        },
      });
    });
  });
}

test.describe('Landing & Tutorial Live UI E2E Screenshots', () => {
  /** @type {string[]} */
  let pageErrors = [];

  test.beforeEach(async ({ page, request }) => {
    pageErrors = trackPageErrors(page);
    const resetResp = await request.post('/cmd/reset?lang=en', {
      headers: { 'X-ECAD-Token': TOKEN },
    });
    expect(resetResp.status(), 'POST /cmd/reset should succeed').toBe(200);
    await page.goto(`/?token=${encodeURIComponent(TOKEN)}&lang=en`);
    await expect(page.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
  });

  test.afterEach(() => {
    expect(pageErrors, 'unexpected uncaught pageerror(s)').toEqual([]);
  });

  test.afterAll(() => {
    fs.writeFileSync(
      MANIFEST_PATH,
      JSON.stringify(
        {
          generator: 'scripts/recapture-screenshots.sh',
          parent_e2e_trigger: 'CAPTURE_LANDING_SCREENSHOTS=1 make e2e',
          viewport: '1440x900@2x -> 1600x1000',
          screenshots: SCREENSHOT_MANIFEST,
        },
        null,
        2,
      ) + '\n',
    );
  });

  test('1. Landing: Studio 2D Schematic + 3D Cabinet Split View', async ({ page }) => {
    await uploadFixture(page, M4B_FIXTURE_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M4b-Annotated-Motor-PLC-4Sheet');

    await page.locator('.surface-btn[data-canvas-action="surface-schematic"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'schematic');

    await waitFor3DReady(page);
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    const firstDevBtn = page.locator('#device-tree-wrap .tree-item[data-select-id]').first();
    if (await firstDevBtn.count()) {
      const selId = await firstDevBtn.getAttribute('data-select-id');
      if (selId) {
        const selResp = page.waitForResponse(
          (r) => r.url().includes(`/select?id=${encodeURIComponent(selId)}`) && r.status() === 200,
        );
        await firstDevBtn.click();
        await selResp;
      }
    }

    await settleFrames(page);
    await page.screenshot({ path: path.join(OUT_DIR, 'preview-studio-split-2d-3d.png'), type: 'png' });
  });

  test('2. Landing & Tutorial 05: Multi-Enclosure Component Routing & EMI Segregation', async ({ page }) => {
    await uploadFixture(page, DUAL_ISO_ECAD);
    await expect(page.locator('.enclosure-item')).toHaveCount(2);
    await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');

    await waitFor3DReady(page);
    await page.locator('[data-viewport-toggle="3d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    const crossCabWire = page
      .locator('#wire-table-wrap tr[data-entity-row="W_ANALOG_COM"] button[data-select-id="W_ANALOG_COM"]')
      .first();
    const fallbackWire = page.locator('#wire-table-wrap tr[data-entity-row] button[data-select-id]').first();
    const wireBtn = (await crossCabWire.count()) ? crossCabWire : fallbackWire;
    const wireId = await wireBtn.getAttribute('data-select-id');
    if (wireId) {
      const selResp = page.waitForResponse(
        (r) => r.url().includes(`/select?id=${encodeURIComponent(wireId)}`) && r.status() === 200,
      );
      await wireBtn.click();
      await selResp;
    }

    await settleFrames(page, 350);
    await page.screenshot({ path: path.join(OUT_DIR, 'preview-multi-cabinet-emi-xray.png'), type: 'png' });
  });

  test('3. Landing & Tutorial 04: Wireman Bench Mode (/bench) Assembly & Wire Checkoff', async ({ page, request }) => {
    await page.goto(`/bench?token=${encodeURIComponent(TOKEN)}&lang=en`);
    await expect(page.locator('#bench-minimap')).toBeVisible();
    await expect(page.locator('#bench-progress-badge')).toContainText('/ 36');

    const firstThreeIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.bench-check[data-bench-wire]'))
        .slice(0, 3)
        .map((el) => el.getAttribute('data-bench-wire'))
        .filter(Boolean),
    );
    const checkWires = firstThreeIds.slice(0, 2);
    const activeWire = firstThreeIds[2] || firstThreeIds[0];

    try {
      for (const wid of checkWires) {
        const cb = page.locator(`.bench-check[data-bench-wire="${wid}"]`);
        if ((await cb.count()) && !(await cb.isChecked())) {
          const checkResp = page.waitForResponse(
            (r) => r.url().includes('/bench/check') && r.status() === 200,
          );
          await cb.check();
          await checkResp;
        }
      }
      await expect(page.locator('#bench-progress-badge')).toContainText(`${checkWires.length} / 36`);

      await page.locator(`.bench-wire-select[data-select-id="${activeWire}"]`).click();
      await expect(page.locator('#bench-minimap')).toHaveAttribute('data-active-wire', activeWire);
      await expect(page.locator('#bench-active-wire-card')).toContainText(activeWire);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

      await settleFrames(page);
      await page.screenshot({ path: path.join(OUT_DIR, 'preview-wireman-bench-mode.png'), type: 'png' });
    } finally {
      for (const wid of checkWires) {
        await request.post('/bench/check', {
          headers: { 'X-ECAD-Token': TOKEN, 'Content-Type': 'application/json' },
          data: { wire_id: wid, done: false },
        });
      }
    }
  });

  test('4. Tutorial 01: Starter Catalog Library Browser', async ({ page }) => {
    await waitFor3DReady(page);
    await page.locator('#btn-parts-menu').click();
    const openResp = page.waitForResponse(
      (resp) => resp.url().includes('/catalog/library') && resp.status() === 200,
    );
    await page.locator('#btn-open-catalog').click();
    await openResp;

    const dialog = page.locator('#catalog-library-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.catalog-sku-row, tbody tr, .catalog-card').first()).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(TUT_DIR, 'tut-01-starter-catalog.png'), type: 'png' });
  });

  test('5. Tutorial 02: Door Cutouts & Closed-Door Interference (PHYS-006)', async ({ page }) => {
    await uploadFixture(page, DOOR_INTERFERENCE_ECAD);
    await waitFor3DReady(page);

    await page.locator('.surface-btn[data-canvas-action="surface-door"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'door');
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    const drawer = page.locator('#problems-drawer');
    if ((await drawer.getAttribute('open')) === null) {
      await drawer.locator('summary').click();
    }
    const physRow = page.locator('#problems-drawer-body .problem-row', { hasText: 'PHYS-006' }).first();
    await expect(physRow).toBeVisible();
    await physRow.click();

    await settleFrames(page, 350);
    await page.screenshot({ path: path.join(TUT_DIR, 'tut-02-door-collision.png'), type: 'png' });
  });

  test('6. Tutorial 03: Ampacity Fault (AMP-002), Locked Gauges & Auto-Size', async ({ page }) => {
    await uploadFixture(page, UNDERSIZED_FAULT_ECAD);
    await waitFor3DReady(page);
    await page.locator('[data-canvas-action="fit-3d"]').click();

    const drawer = page.locator('#problems-drawer');
    if ((await drawer.getAttribute('open')) === null) {
      await drawer.locator('summary').click();
    }
    const ampRow = page.locator('#problems-drawer-body .problem-row', { hasText: 'AMP-002' }).first();
    await expect(ampRow).toBeVisible();

    const selResp = page.waitForResponse(
      (r) => r.url().includes('/select?id=W006') && r.status() === 200,
    );
    await page.locator('#wire-table-wrap tr[data-entity-row="W006"] button[data-select-id="W006"]').first().click();
    await selResp;

    await expect(page.locator('#inspector-target')).toContainText('W006');
    await settleFrames(page, 350);
    await page.screenshot({ path: path.join(TUT_DIR, 'tut-03-ampacity-autosize.png'), type: 'png' });
  });

  test('7. Tutorial 04: Full Terminal Strip Editor (/view/terminals)', async ({ page }) => {
    await uploadFixture(page, MULTI_LEVEL_TB_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M3-TerminalStrips-NFPA79');

    await page.goto(`/view/terminals?token=${encodeURIComponent(TOKEN)}&lang=en`);
    const fullTable = page.locator('.terminal-strip-card[data-strip-id="TB_CTRL"] .terminals-full-table');
    await expect(fullTable).toBeVisible();
    await expect(page.locator('#timeline-bar')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(TUT_DIR, 'tut-04-terminal-strips.png'), type: 'png' });
  });

  test('8. Tutorial 06: Multi-Sheet Schematic Drafting & Outline Tree', async ({ page }) => {
    await uploadFixture(page, M4B_FIXTURE_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M4b-Annotated-Motor-PLC-4Sheet');

    await page.locator('#sidebar-tab-outline').click();
    await expect(page.locator('#outline-tree-list')).toBeVisible();

    await page.locator('.surface-btn[data-canvas-action="surface-schematic"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'schematic');
    await page.locator('[data-viewport-toggle="2d"]').click();
    await page.locator('[data-canvas-action="fit-2d"]').click();

    await settleFrames(page, 350);
    await page.screenshot({ path: path.join(TUT_DIR, 'tut-06-schematic-outline.png'), type: 'png' });
  });

  test('9. Tutorial 07: Nameplate Data & Production PDF Package', async ({ page }) => {
    await uploadFixture(page, MOTOR_SIZING_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M3c-MotorSizing-480V');
    await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');

    await waitFor3DReady(page);
    await page.locator('[data-canvas-action="fit-3d"]').click();

    await waitForOobMutation(page, '/select', async () => {
      await page.locator('.enclosure-item').first().click();
    });
    await page.locator('.nameplate-details > summary').click();
    await expect(page.locator('.nameplate-form input[name="panel_fla_a"]')).toHaveValue('25');

    await settleFrames(page, 300);
    await page.screenshot({ path: path.join(TUT_DIR, 'tut-07-nameplate-pdf.png'), type: 'png' });
  });

  test('10. Tutorial 08: PLC Tag & Address Sync AutomationML Preview Diff', async ({ page }) => {
    await uploadFixture(page, SPLIT_PLC_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M5-Split-PLC-16Pt-5Sheet');

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-import-dialog').click();
    const dlg = page.locator('#import-dialog');
    await expect(dlg).toBeVisible();
    await page.locator('#btn-open-plc-sync').click();
    await expect(page.locator('#import-panel-plc-sync')).toBeVisible();
    await dlg.locator('#plc-sync-file').setInputFiles(SAMPLE_TIA_AML);
    await waitForOobMutation(page, '/import/plc-sync/preview', async () => {
      await dlg.locator('#form-plc-sync-preview button[type="submit"]').click();
    });
    await expect(dlg.locator('#plc-sync-preview-wrap')).toContainText('MTR1_RUNNING_FB');

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-08-macros-plc-sync.png'), type: 'png' });
  });

  test('11. Tutorial 08: Guided Part Replacement with Pin Reassignment', async ({ page }) => {
    await uploadFixture(page, VFD_SWAP_ECAD);
    await waitFor3DReady(page);

    await page.evaluate(() => {
      if (window.EcadBridge && typeof window.EcadBridge.selectEntity === 'function') {
        window.EcadBridge.selectEntity('VFD1');
      }
    });
    await expect(page.locator('#inspector-content')).toContainText('25B-D6P0N104');

    const fragPromise = page.waitForResponse(
      (r) => r.url().includes('/fragments/part-replace') && r.url().includes('VFD1') && r.status() === 200,
    );
    await page.keyboard.press(';');
    await page.keyboard.press('r');
    await page.keyboard.press('p');
    await fragPromise;

    const dlg = page.locator('#part-replace-dialog');
    await expect(dlg).toBeVisible();
    const skuFragPromise = page.waitForResponse(
      (r) => r.url().includes('/fragments/part-replace') && r.url().includes('SPEC-VFD-ALT-RST') && r.status() === 200,
    );
    await dlg.locator('#part-replace-sku-select').selectOption('SPEC-VFD-ALT-RST');
    await skuFragPromise;
    await expect(dlg).toContainText('CIMR-VU4A0007BAA');

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-08-part-swap.png'), type: 'png' });
  });

  test('12. Tutorial 09: 2D Backplate Grommet Cutouts & 3D Rear Cavity View', async ({ page }) => {
    await uploadFixture(page, M6A_FIXTURE_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M6a-Hybrid-Rear-Routed-CNC-Plasma');
    await waitFor3DReady(page);

    await page.locator('.surface-btn[data-canvas-action="surface-backplate"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'backplate');
    const rearLens = page.locator('[data-lens-toggle="rear-cavity"], [data-canvas-action="lens-rear"]').first();
    if (await rearLens.count()) {
      await rearLens.click();
    }
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    await settleFrames(page, 350);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-09-rear-routing-looms.png'), type: 'png' });
  });

  test('13. Tutorial 09: Ductless Tie-Mount Looms & Door-Hinge Flex', async ({ page }) => {
    await uploadFixture(page, M8B_FIXTURE_ECAD);
    await waitFor3DReady(page);

    await page.locator('#btn-open-smart-mode').click();
    await expect(page.locator('#smart-mode-dialog')).toBeVisible();
    await page.locator('#smart-tab-looms').click();
    await expect(page.locator('#loom-flex-section')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-09-loom-hinge-flex.png'), type: 'png' });
  });

  test('14. Tutorial 10: Cables & Harnesses Manager', async ({ page }) => {
    await uploadFixture(page, REV_A_FIXTURE);
    await expect(page.locator('#project-meta')).toContainText('M6-Harness-Revisions-Panel');

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-cables').click();
    await expect(page.locator('#modal-cables')).toBeVisible();
    await expect(page.locator('#cables-modal-body')).toContainText('CBL_MTR_1');

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-10-cables-harnesses.png'), type: 'png' });
  });

  test('15. Tutorial 10: Revisions & Semantic Diff Table', async ({ page }) => {
    await uploadFixture(page, REV_A_FIXTURE);
    await expect(page.locator('#project-meta')).toContainText('M6-Harness-Revisions-Panel');

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-revisions').click();
    await expect(page.locator('#modal-revisions')).toBeVisible();

    const freezeForm = page.locator('#form-freeze-revision');
    await freezeForm.locator('input[name="rev_id"]').fill('REV-B');
    await freezeForm.locator('input[name="author"]').fill('Shop Engineer');
    await freezeForm.locator('input[name="note"]').fill('Pre-release baseline');
    await waitForOobMutation(page, '/cmd/revision/freeze', async () => {
      await freezeForm.locator('button[type="submit"]').click();
    });
    await page.locator('#modal-revisions button[data-close-dialog="modal-revisions"]').click();

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-cables').click();
    const cableForm = page.locator('#form-upsert-cable');
    await cableForm.locator('input[name="cable_id"]').fill('CBL_SENS_1');
    await cableForm.locator('input[name="label"]').fill('Field Sensor Harness');
    await cableForm.locator('input[name="jacket_od_mm"]').fill('6.4');
    await cableForm.locator('input[name="wire_ids"]').fill('W019, W020');
    await cableForm.locator('input[name="enclosure_id"]').fill('ENC1');
    await cableForm.locator('input[name="shielded"]').check();
    await waitForOobMutation(page, '/cmd/cable', async () => {
      await cableForm.locator('button[type="submit"]').click();
    });
    await page.locator('#modal-cables button[data-close-dialog="modal-cables"]').click();

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-revisions').click();
    const diffForm = page.locator('#form-diff-revisions');
    await diffForm.locator('select[name="base"]').selectOption('REV-B');
    await diffForm.locator('select[name="target"]').selectOption('current');
    const diffResp = page.waitForResponse(
      (r) => r.url().includes('/revisions/diff') && r.status() === 200,
    );
    await diffForm.locator('button[type="submit"]').click();
    await diffResp;
    await expect(page.locator('#revision-diff-result')).toContainText('CBL_SENS_1');

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-10-revisions-harnesses.png'), type: 'png' });
  });

  test('16. Tutorial 11: Pro Physics EMI Crosstalk Analysis', async ({ page }) => {
    await uploadFixture(page, M6B_FIXTURE_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M6b-CNC-VFD-Thermal-EMI-Panel');

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-physics').click();
    await expect(page.locator('#modal-physics')).toBeVisible();
    await expect(page.locator('#physics-modal-body .physics-tab-panel[data-physics-panel="emi"]')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-11-pro-physics-emi.png'), type: 'png' });
  });

  test('17. Tutorial 11: Pro Physics Thermal & Fan Sizing Advisor', async ({ page }) => {
    await uploadFixture(page, M6B_FIXTURE_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M6b-CNC-VFD-Thermal-EMI-Panel');

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-physics').click();
    await expect(page.locator('#modal-physics')).toBeVisible();
    await page.locator('#physics-modal-body .physics-tab-btn[data-physics-tab="thermal"]').click();
    await expect(page.locator('#physics-modal-body .physics-tab-panel[data-physics-panel="thermal"]')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-11-pro-physics-autolayout.png'), type: 'png' });
  });

  test('18. Tutorial 12: Smart Mode Assistant 1-Click Fixes', async ({ page }) => {
    await uploadFixture(page, PRO_SMART_FIXTURE);
    await waitFor3DReady(page);

    await page.locator('#btn-open-smart-mode').click();
    await expect(page.locator('#smart-mode-dialog')).toBeVisible();
    await expect(page.locator('#smart-mode-content .smart-proposal-card').first()).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-12-smart-mode.png'), type: 'png' });
  });

  test('19. Tutorial 12: Free Browser Live Editor (4-Axis CNC Plasma + Named Pins)', async ({ page }) => {
    const { server, url } = await startStaticServer();
    try {
      await page.goto(`${url}/live-editor/?sample=cnc-plasma`);
      await expect(page.locator('#loading-overlay')).toBeHidden({ timeout: 20_000 });
      await expect(page.locator('#stat-errors')).toHaveText('0 errors');
      await settleFrames(page, 400);
      await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-12-live-editor.png'), type: 'png' });
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  test('20. Tutorial 13: Legacy Electrical CAD Import Preview (AutoCAD Electrical)', async ({ page }) => {
    await waitFor3DReady(page);
    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-import-dialog').click();
    await expect(page.locator('#import-dialog')).toBeVisible();
    await page.locator('#btn-open-legacy-import').click();
    await expect(page.locator('#import-panel-legacy')).toBeVisible();

    await page.locator('#legacy-platform-select').selectOption('auto');
    await page.locator('#legacy-files-input').setInputFiles(ACADE_FILES);
    await page.locator('#btn-legacy-preview').click();
    await expect(page.locator('#legacy-badge-platform')).toContainText('AutoCAD Electrical');
    await expect(page.locator('#legacy-devices-table tbody tr')).toHaveCount(6);

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-13-legacy-import.png'), type: 'png' });
  });

  test('21. Tutorial 13: Native Binary DWG & DXF Cutout Import Preview', async ({ page }) => {
    await waitFor3DReady(page);
    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-import-dialog').click();
    await expect(page.locator('#import-dialog')).toBeVisible();
    await page.locator('#btn-open-import-cad').click();
    await expect(page.locator('#import-panel-cad')).toBeVisible();

    await page.locator('#cad-file-input').setInputFiles(DWG_FIXTURE);
    await page.locator('#cad-surface-select').selectOption('backplate');
    await page.locator('#btn-cad-preview').click();
    await expect(page.locator('#cad-badge-format')).toContainText('Binary DWG');
    await expect(page.locator('#cad-cutouts-table')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-13-dxf-dwg-import.png'), type: 'png' });
  });

  test('22. Tutorial 14: Unified Export Modal (Lamacoid, SLD, SPE-1000, QR, CNC)', async ({ page }) => {
    await waitFor3DReady(page);
    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-export-dialog').click();
    await expect(page.locator('#export-dialog')).toBeVisible();
    await expect(page.locator('#menu-export-lamacoid-dxf')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-14-export-modal.png'), type: 'png' });
  });

  test('23. Tutorial 14: White-Label Branding & Smart Mode Handover Proposals', async ({ page }) => {
    await waitFor3DReady(page);
    await waitForOobMutation(page, '/select', async () => {
      await page.locator('.enclosure-item').first().click();
    });
    const details = page.locator('.nameplate-details');
    if ((await details.getAttribute('open')) === null) {
      await details.locator('> summary').click();
    }
    await page.locator('.nameplate-form input[name="shop_name"]').fill('Northern Star Controls');
    await page.locator('.nameplate-form input[name="shop_contact"]').fill('+1-604-555-0199 · service@northernstar.ca');
    await page.locator('.nameplate-form input[name="handover_base_url"]').fill('https://northernstar.ca/p');
    const saveResp = page.waitForResponse(
      (r) => r.url().includes('/cmd/nameplate/update') && r.status() === 200,
    );
    await page.locator('.nameplate-form button[type="submit"]').click();
    await saveResp;

    await page.locator('#btn-open-smart-mode').click();
    await expect(page.locator('#smart-mode-dialog')).toBeVisible();
    await expect(
      page.locator('.smart-proposal-card[data-code="HANDOVER-NP-001"], .smart-proposal-card[data-code="HANDOVER-LAM-001"]').first(),
    ).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-14-handover-branding.png'), type: 'png' });
  });

  test('24. Tutorial 15: NEC Ch. 9 / CEC Field Conduit Fill & Wall Knockouts', async ({ page }) => {
    await uploadFixture(page, CONDUIT_FIXTURE);
    await expect(page.locator('#project-meta')).toContainText('ConduitPanel-480V-v094');
    await waitFor3DReady(page);

    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-conduit-modal').click();
    await expect(page.locator('#conduit-modal')).toBeVisible();
    await expect(page.locator('#conduit-row-CON-FEED')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-15-conduit-fill.png'), type: 'png' });
  });

  test('25. Tutorial 15: German UI (DE) & IEC 60204-1 Wire Color Standard', async ({ page }) => {
    await uploadFixture(page, MULTI_LEVEL_TB_ECAD);
    await page.goto(`/?token=${encodeURIComponent(TOKEN)}&lang=de`);
    await waitFor3DReady(page);
    await page.locator('button[data-tab="terminals"]').click();
    const stdSelect = page.locator('#terminals-table-wrap select[name="wire_standard"]');
    const stdSubmit = page.locator('#terminals-table-wrap form.terminals-std-compact button[type="submit"]');
    await expect(stdSelect).toBeVisible();
    await waitForOobMutation(page, '/cmd/wire-standard', async () => {
      await stdSelect.selectOption('iec_60204_1');
      await stdSubmit.click();
    });
    await expect(stdSelect).toHaveValue('iec_60204_1');

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-15-eu-standards-de.png'), type: 'png' });
  });

  test('26. Tutorial 16: Swipeable FAT Commissioning Deck & PE Continuity', async ({ page }) => {
    await page.goto(`/bench?mode=fat&token=${encodeURIComponent(TOKEN)}&lang=en`);
    await expect(page.locator('#bench-fat-panel')).toBeVisible();
    await page.locator('#btn-fat-next').click();
    await expect(page.locator('.fat-stage-card[data-fat-stage="2"]')).toBeVisible();
    await page.locator('#form-fat-pe button[type="submit"]').click();
    await expect(page.locator('#fat-status-banner')).toHaveClass(/fat-alert-ok/);

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-16-fat-deck.png'), type: 'png' });
  });

  test('27. Tutorial 16: Stage 6 Live Modbus TCP I/O Verification & STO Safety Lock', async ({ page }) => {
    const sim = await startModbusSimulator();
    try {
      await uploadFixture(page, MODBUS_FAT_FIXTURE);
      await page.goto(`/bench?mode=fat&lang=en&token=${encodeURIComponent(TOKEN)}`);
      const resetFatBtn = page.locator('#btn-fat-reset, button:has-text("Reset FAT Session")').first();
      if (await resetFatBtn.isVisible()) {
        await resetFatBtn.click();
        await settleFrames(page, 200);
      }
      await page.locator('.fat-step-pill[data-fat-goto="6"]').click();
      await expect(page.locator('#fat-stage6-panel')).toBeVisible();

      await page.locator('#modbus-host').fill(sim.host);
      await page.locator('#modbus-port').fill(String(sim.port));
      await page.locator('#modbus-unit').fill('1');
      await page.locator('#btn-modbus-connect').click();
      await expect(page.locator('#fat-status-banner')).toContainText('Connected');

      await page.locator('#btn-modbus-poll-all').click();
      await expect(page.locator('#fat-stage6-table tr[data-device-tag="PLC_CPU"][data-terminal-id="X001"] [data-modbus-live]')).toContainText('ON (1)');
      await expect(page.locator('#fat-stage6-table tr[data-device-tag="PLC_CPU"][data-terminal-id="DF1"] [data-modbus-live]')).toContainText('-100');

      await settleFrames(page, 250);
      await page.screenshot({ path: path.join(OUT_DIR, 'tutorial-16-modbus-live.png'), type: 'png' });
    } finally {
      await sim.close();
    }
  });
});
