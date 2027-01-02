import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  ECAD_ROOT,
  FIXTURES,
  PUBLIC_DIR,
  TOKEN,
  dwell,
  recordClip,
  settleFrames,
  smoothClick,
  smoothDrag,
  smoothFill,
  smoothPress,
  uploadFixture,
  waitForOobMutation,
} from './capture_helpers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '../../apps/ecad-web/e2e');
const require = createRequire(path.join(e2eDir, 'package.json'));
const { expect, test } = require('@playwright/test');

const TEST_FILE = 'scripts/capture_e2e_videos_cd.spec.mjs';

const VFD_SWAP_ECAD = path.join(ECAD_ROOT, 'fixtures/m5b-part-swap/vfd_swap_panel.ecad');
const M8B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m8b-loom-flex/ductless_cnc_hinge_panel.ecad');
const REV_A_FIXTURE = path.join(ECAD_ROOT, 'fixtures/m6-harness-revisions/panel_rev_a.ecad');
const M6B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m6b-pro-physics/cnc_vfd_thermal_emi_panel.ecad');
const PRO_SMART_FIXTURE = path.join(ECAD_ROOT, 'fixtures/m8a-smart-mode/pro_smart_multipanel.ecad');
const DWG_FIXTURE = path.join(ECAD_ROOT, 'fixtures/v0_9_3-dwg-dxf/control_panel_r2018.dwg');
const CONDUIT_FIXTURE = path.join(ECAD_ROOT, 'fixtures/v0_9_4-conduit-fill/conduit_panel.ecad');
const MODBUS_FAT_FIXTURE = path.join(ECAD_ROOT, 'fixtures/v0_9_2-modbus-fat/brx_modbus_fat_skid.ecad');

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

async function resetAndLoadFixture(setupPage, setupRequest, fixturePath, expectedTitle) {
  const resp = await setupRequest.post('/cmd/reset?lang=en', {
    headers: { 'X-ECAD-Token': TOKEN },
  });
  expect(resp.status()).toBe(200);
  await setupPage.goto(`/?token=${encodeURIComponent(TOKEN)}&lang=en`);
  await uploadFixture(setupPage, fixturePath);
  if (expectedTitle) {
    await expect(setupPage.locator('#project-meta')).toContainText(expectedTitle);
  }
}

async function waitForLiveEditorReady(page) {
  await expect(page.locator('#loading-overlay')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#stat-errors')).toHaveText('0 errors');
  await settleFrames(page, 250);
}

async function waitForFatBenchReady(page) {
  await expect(page.locator('#bench-fat-panel')).toBeVisible();
  await settleFrames(page, 220);
}

test.describe('Tutorial Silent Videos — Tracks C & D (Pilot)', () => {
  test('tut-17-custom-3d-model-and-pins', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-17-custom-3d-model-and-pins',
        title: 'Video 17: Custom 3D STL Model, Pin XYZ Alignment & Shop Library',
        testFile: TEST_FILE,
        fixture: 'fixtures/reference-panel/sample.ecad + fixtures/v1_0_0-custom-3d-models/contactor.stl',
        route: '/',
        usedIn: ['public/tutorial/17-custom-3d-cad-models/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        const resp = await setupRequest.post('/cmd/reset?lang=en', {
          headers: { 'X-ECAD-Token': TOKEN },
        });
        expect(resp.status()).toBe(200);
        await setupPage.goto(`/?token=${encodeURIComponent(TOKEN)}&lang=en`);
        await uploadFixture(setupPage, FIXTURES.reference);
        await expect(setupPage.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
      },
      async (page) => {
        // 1. Select KM1 in the sidebar device tree.
        const km1Item = page.locator('#device-tree-wrap .tree-item[data-select-id="KM1"]').first();
        if (await km1Item.isVisible().catch(() => false)) {
          const selResp = page.waitForResponse(
            (r) => r.url().includes('/select?id=KM1') && r.status() === 200,
          );
          await smoothClick(page, km1Item, { durationMs: 200, dwellAfterMs: 80 });
          await selResp;
        } else {
          const selResp = page.waitForResponse(
            (r) => r.url().includes('/select?id=KM1') && r.status() === 200,
          );
          await page.evaluate(() => window.EcadBridge.selectEntity('KM1'));
          await selResp;
        }
        await expect(page.locator('#inspector-content')).toHaveAttribute('data-selected-id', 'KM1');

        // 2. Open Replace 3D Model... dialog (cursor stays above native dialog via popover="manual").
        const libPromise1 = page.waitForResponse(
          (r) => r.url().includes('/api/cad-models/library') && r.status() === 200,
        );
        await smoothClick(page, page.locator('#btn-cad-model-device'), { durationMs: 200, dwellAfterMs: 60 });
        await libPromise1;
        const dlg = page.locator('#cad-model-dialog');
        await expect(dlg).toBeVisible();
        await dwell(page, 180);

        // 3. Upload contactor.stl, ensure Envelope fit mode, click Apply Model.
        await page.locator('#cad-model-file').setInputFiles(FIXTURES.contactorStl);
        await page.locator('#cad-model-fit-mode').selectOption('envelope');
        await dwell(page, 180);
        const setResp = page.waitForResponse(
          (r) => r.url().includes('/cmd/cad-model/set') && r.request().method() === 'POST',
        );
        await smoothClick(page, page.locator('#cad-model-apply-btn'), { durationMs: 180, dwellAfterMs: 60 });
        expect((await setResp).status()).toBe(200);
        await expect(dlg).toBeHidden();
        await dwell(page, 220);

        // 4. Reopen dialog, expand Edit Terminal Pin Positions, adjust A1 XYZ, check Save to Library, save.
        const libPromise2 = page.waitForResponse(
          (r) => r.url().includes('/api/cad-models/library') && r.status() === 200,
        );
        await smoothClick(page, page.locator('#btn-cad-model-device'), { durationMs: 180, dwellAfterMs: 60 });
        await libPromise2;
        await expect(dlg).toBeVisible();

        const pinsSummary = page.locator('#cad-model-pins-section summary');
        await smoothClick(page, pinsSummary, { durationMs: 180, dwellAfterMs: 140 });
        const a1Row = page.locator('#cad-model-pins-body tr[data-terminal-id="A1"]');
        await expect(a1Row).toBeVisible();
        await smoothFill(page, a1Row.locator('.cad-pin-x_mm'), '40', { delayMs: 25, durationMs: 140 });
        await smoothFill(page, a1Row.locator('.cad-pin-y_mm'), '70', { delayMs: 25, durationMs: 120 });
        await smoothFill(page, a1Row.locator('.cad-pin-z_mm'), '15', { delayMs: 25, durationMs: 120 });

        await smoothClick(page, page.locator('#cad-model-save-lib'), { durationMs: 160, dwellAfterMs: 100 });
        const pinsResp = page.waitForResponse(
          (r) => r.url().includes('/cmd/cad-model/pins') && r.request().method() === 'POST',
        );
        await smoothClick(page, page.locator('#cad-model-pins-save-btn'), { durationMs: 180, dwellAfterMs: 60 });
        expect((await pinsResp).status()).toBe(200);
        await expect(dlg).toBeHidden();

        // 5. Orbit 3D viewport to showcase the custom contactor mesh.
        const box = await page.locator('#canvas-3d').boundingBox();
        if (box) {
          const cx = box.x + box.width * 0.5;
          const cy = box.y + box.height * 0.5;
          await smoothDrag(page, cx, cy, cx + 110, cy - 30, 600);
        }
      },
    );
  });
});

test.describe('Tutorial Silent Videos — Tracks C & D (Lessons 08–16)', () => {
  test('tut-08-part-swap-and-plc-sync', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-08-part-swap-and-plc-sync',
        title: 'Video 08: Guided Part Swap & Pin Reassignment',
        testFile: TEST_FILE,
        fixture: 'fixtures/m5b-part-swap/vfd_swap_panel.ecad',
        route: '/',
        usedIn: ['public/tutorial/08-macros-part-swaps-plc-sync/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, VFD_SWAP_ECAD, 'M5b-VFD-Part-Swap-4Sheet');
      },
      async (page) => {
        const vfdItem = page.locator('#device-tree-wrap .tree-item[data-select-id="VFD1"]').first();
        const selResp = page.waitForResponse((r) => r.url().includes('/select?id=VFD1') && r.status() === 200);
        if (await vfdItem.isVisible().catch(() => false)) {
          await smoothClick(page, vfdItem, { durationMs: 260, dwellAfterMs: 120 });
        } else {
          await page.evaluate(() => window.EcadBridge.selectEntity('VFD1'));
        }
        await selResp;
        await expect(page.locator('#inspector-content')).toContainText('25B-D6P0N104');

        const fragPromise = page.waitForResponse(
          (r) => r.url().includes('/fragments/part-replace') && r.url().includes('VFD1') && r.status() === 200,
        );
        await smoothPress(page, ';', { holdMs: 260, label: '; (Chord)' });
        await smoothPress(page, 'r', { holdMs: 200, label: 'R' });
        await smoothPress(page, 'p', { holdMs: 220, label: 'P (Replace)' });
        await fragPromise;

        const dlg = page.locator('#part-replace-dialog');
        await expect(dlg).toBeVisible();
        await dwell(page, 400);

        const skuFragPromise = page.waitForResponse(
          (r) => r.url().includes('/fragments/part-replace') && r.url().includes('SPEC-VFD-ALT-RST') && r.status() === 200,
        );
        await smoothClick(page, dlg.locator('#part-replace-sku-select'), { durationMs: 260, dwellAfterMs: 120 });
        await dlg.locator('#part-replace-sku-select').selectOption('SPEC-VFD-ALT-RST');
        await skuFragPromise;
        await expect(dlg).toContainText('CIMR-VU4A0007BAA');
        await dwell(page, 650);

        await waitForOobMutation(page, '/cmd/part/replace', async () => {
          await smoothClick(page, dlg.locator('#btn-apply-part-replace'), { durationMs: 280, dwellAfterMs: 100 });
        });
        await expect(dlg).toBeHidden();
        await expect(page.locator('#inspector-content')).toContainText('CIMR-VU4A0007BAA');
        await smoothClick(page, page.locator('[data-canvas-action="fit-3d"]'), { durationMs: 180, dwellAfterMs: 180 });
        const box = await page.locator('#canvas-3d').boundingBox();
        if (box) {
          const cx = box.x + box.width * 0.5;
          const cy = box.y + box.height * 0.5;
          await smoothDrag(page, cx, cy, cx - 105, cy - 28, 650);
        }
      },
    );
  });

  test('tut-09-rear-cavity-and-hinge-sim', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-09-rear-cavity-and-hinge-sim',
        title: 'Video 09: Rear Cavity Lens & Door-Hinge Loom Flex',
        testFile: TEST_FILE,
        fixture: 'fixtures/m8b-loom-flex/ductless_cnc_hinge_panel.ecad',
        route: '/',
        usedIn: ['public/tutorial/09-rear-routing-looms-bulkheads/index.html'],
        baseURL,
        finalDwellMs: 850,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, M8B_FIXTURE_ECAD, 'Ductless-CNC-Hinge-Panel');
      },
      async (page) => {
        const rearLens = page.locator('.lens-btn[data-lens="rear_cavity"]');
        if ((await rearLens.getAttribute('aria-pressed')) !== 'true') {
          await smoothClick(page, rearLens, { durationMs: 260, dwellAfterMs: 320 });
        }
        await expect(rearLens).toHaveAttribute('aria-pressed', 'true');

        await smoothClick(page, page.locator('#btn-3d-door-sim'), { durationMs: 280, dwellAfterMs: 350 });
        const doorBar = page.locator('#door-sim-bar');
        await expect(doorBar).toBeVisible();

        const slider = page.locator('#door-sim-slider');
        await smoothClick(page, page.locator('#door-sim-presets [data-door-preset="45"]'), { durationMs: 260, dwellAfterMs: 500 });
        await smoothClick(page, page.locator('#door-sim-presets [data-door-preset="90"]'), { durationMs: 260, dwellAfterMs: 550 });

        const box = await slider.boundingBox();
        if (box) {
          const y = box.y + box.height / 2;
          await smoothDrag(page, box.x + box.width * 0.65, y, box.x + box.width - 2, y, 800);
        }
        await dwell(page, 350);

        const c3d = await page.locator('#canvas-3d').boundingBox();
        if (c3d) {
          const cx = c3d.x + c3d.width * 0.5;
          const cy = c3d.y + c3d.height * 0.5;
          await smoothDrag(page, cx, cy, cx + 115, cy - 28, 700);
        }
      },
    );
  });

  test('tut-10-revision-diff-and-harness', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-10-revision-diff-and-harness',
        title: 'Video 10: Revision Semantic Diff & Cables Manager',
        testFile: TEST_FILE,
        fixture: 'fixtures/m6-harness-revisions/panel_rev_a.ecad',
        route: '/',
        usedIn: ['public/tutorial/10-revisions-harnesses-shop-exports/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, REV_A_FIXTURE, 'M6-Harness-Revisions-Panel');
        // Freeze REV-B and add CBL_SENS_1 during setup so the diff clip is crisp and non-empty.
        await setupPage.locator('#btn-file-menu').click();
        await setupPage.locator('#btn-open-revisions').click();
        const freezeForm = setupPage.locator('#form-freeze-revision');
        await freezeForm.locator('input[name="rev_id"]').fill('REV-B');
        await freezeForm.locator('input[name="author"]').fill('Shop Engineer');
        await freezeForm.locator('input[name="note"]').fill('Pre-release baseline');
        await waitForOobMutation(setupPage, '/cmd/revision/freeze', async () => {
          await freezeForm.locator('button[type="submit"]').click();
        });
        await setupPage.locator('#modal-revisions button[data-close-dialog="modal-revisions"]').click();

        await setupPage.locator('#btn-panel-menu').click();
        await setupPage.locator('#btn-open-cables').click();
        const cableForm = setupPage.locator('#form-upsert-cable');
        await cableForm.locator('input[name="cable_id"]').fill('CBL_SENS_1');
        await cableForm.locator('input[name="label"]').fill('Field Sensor Harness');
        await cableForm.locator('input[name="jacket_od_mm"]').fill('6.4');
        await cableForm.locator('input[name="wire_ids"]').fill('W019, W020');
        await cableForm.locator('input[name="enclosure_id"]').fill('ENC1');
        await cableForm.locator('input[name="shielded"]').check();
        await waitForOobMutation(setupPage, '/cmd/cable', async () => {
          await cableForm.locator('button[type="submit"]').click();
        });
      },
      async (page) => {
        await smoothClick(page, page.locator('#btn-file-menu'), { durationMs: 260, dwellAfterMs: 180 });
        await smoothClick(page, page.locator('#btn-open-revisions'), { durationMs: 260, dwellAfterMs: 280 });
        const revDlg = page.locator('#modal-revisions');
        await expect(revDlg).toBeVisible();

        await smoothClick(page, page.locator('#revisions-tab-diff'), { durationMs: 260, dwellAfterMs: 240 });
        const diffForm = page.locator('#form-diff-revisions');
        await diffForm.locator('select[name="base"]').selectOption('REV-B');
        await diffForm.locator('select[name="target"]').selectOption('current');
        const diffResp = page.waitForResponse(
          (r) => r.url().includes('/revisions/diff') && r.status() === 200,
        );
        await smoothClick(page, diffForm.locator('button[type="submit"]'), { durationMs: 260, dwellAfterMs: 150 });
        await diffResp;
        await expect(page.locator('#revision-diff-result')).toContainText('CBL_SENS_1');
        await dwell(page, 900);

        await smoothClick(page, revDlg.locator('button[data-close-dialog="modal-revisions"]'), { durationMs: 240, dwellAfterMs: 200 });
        await expect(revDlg).toBeHidden();

        await smoothClick(page, page.locator('#btn-panel-menu'), { durationMs: 240, dwellAfterMs: 160 });
        await smoothClick(page, page.locator('#btn-open-cables'), { durationMs: 260, dwellAfterMs: 320 });
        await expect(page.locator('#modal-cables')).toBeVisible();
        await expect(page.locator('#cables-modal-body')).toContainText('CBL_MTR_1');
        await expect(page.locator('#cables-modal-body')).toContainText('CBL_SENS_1');
      },
    );
  });

  test('tut-11-pro-physics-thermal-emi', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-11-pro-physics-thermal-emi',
        title: 'Video 11: Pro Physics EMI, Thermal & 3D Heatmap Lens',
        testFile: TEST_FILE,
        fixture: 'fixtures/m6b-pro-physics/cnc_vfd_thermal_emi_panel.ecad',
        route: '/',
        usedIn: ['public/tutorial/11-pro-physics-emi-thermal-autolayout/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, M6B_FIXTURE_ECAD, 'M6b-CNC-VFD-Thermal-EMI-Panel');
      },
      async (page) => {
        await smoothClick(page, page.locator('#btn-panel-menu'), { durationMs: 250, dwellAfterMs: 160 });
        await smoothClick(page, page.locator('#btn-open-physics'), { durationMs: 260, dwellAfterMs: 300 });
        const dlg = page.locator('#modal-physics');
        await expect(dlg).toBeVisible();
        await expect(page.locator('#physics-modal-body .physics-tab-panel[data-physics-panel="emi"]')).toBeVisible();
        await dwell(page, 900);

        await smoothClick(
          page,
          page.locator('#physics-modal-body .physics-tab-btn[data-physics-tab="thermal"]'),
          { durationMs: 280, dwellAfterMs: 1100 },
        );
        await expect(page.locator('#physics-modal-body .physics-tab-panel[data-physics-panel="thermal"]')).toBeVisible();

        await smoothClick(page, dlg.locator('button[data-close-dialog="modal-physics"]'), { durationMs: 240, dwellAfterMs: 220 });
        await expect(dlg).toBeHidden();

        const thermalLens = page.locator('.lens-btn[data-lens="thermal"]');
        if ((await thermalLens.getAttribute('aria-pressed')) !== 'true') {
          await smoothClick(page, thermalLens, { durationMs: 280, dwellAfterMs: 420 });
        }
        await expect(thermalLens).toHaveAttribute('aria-pressed', 'true');

        const box = await page.locator('#canvas-3d').boundingBox();
        if (box) {
          const cx = box.x + box.width * 0.5;
          const cy = box.y + box.height * 0.5;
          await smoothDrag(page, cx, cy, cx + 100, cy - 26, 700);
        }
      },
    );
  });

  test('tut-12-smart-mode-fix', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-12-smart-mode-fix',
        title: 'Video 12a: Smart Mode Assistant 1-Click Fix',
        testFile: TEST_FILE,
        fixture: 'fixtures/m8a-smart-mode/pro_smart_multipanel.ecad',
        route: '/',
        usedIn: ['public/tutorial/12-smart-mode-and-browser-live-editor/index.html'],
        baseURL,
        finalDwellMs: 950,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, PRO_SMART_FIXTURE);
      },
      async (page) => {
        await smoothClick(page, page.locator('#btn-open-smart-mode'), { durationMs: 300, dwellAfterMs: 450 });
        const dlg = page.locator('#smart-mode-dialog');
        await expect(dlg).toBeVisible();
        const firstCard = page.locator('#smart-mode-content .smart-proposal-card').first();
        await expect(firstCard).toBeVisible();
        await dwell(page, 900);

        const applyBtn = firstCard.locator('button[type="submit"]:has-text("Apply Fix")');
        const applyResp = page.waitForResponse(
          (r) => r.url().includes('/cmd/smart-mode/apply') && r.status() === 200,
        );
        await smoothClick(page, applyBtn, { durationMs: 300, dwellAfterMs: 250 });
        await applyResp;
        await expect(page.locator('#smart-mode-content')).toContainText('Applied proposal');
      },
    );
  });

  test('tut-12-live-editor-klemscript', async ({ browser, baseURL }) => {
    const { server, url } = await startStaticServer();
    try {
      await recordClip(
        browser,
        {
          id: 'tut-12-live-editor-klemscript',
          title: 'Video 12b: Browser Live Editor KlemScript Lint & Quick Fix',
          testFile: TEST_FILE,
          fixture: 'klemcad-landing/public/live-editor/ (safety-24v sample)',
          route: `${url}/live-editor/?sample=safety-24v`,
          usedIn: ['public/tutorial/12-smart-mode-and-browser-live-editor/index.html'],
          baseURL,
          readyFn: waitForLiveEditorReady,
          finalDwellMs: 950,
        },
        null,
        async (page) => {
          const origCode = await page.locator('#dsl-editor').inputValue();
          const withTypo = origCode.replace('PS1.+24V', 'PS1.+25V');
          await smoothClick(page, page.locator('#dsl-editor'), { durationMs: 260, dwellAfterMs: 180 });
          await page.locator('#dsl-editor').fill(withTypo);
          await expect(page.locator('#stat-errors')).toHaveClass(/is-err/);
          await expect(page.locator('#diag-list')).toContainText('DSL-E205');
          await dwell(page, 900);

          const fixBtn = page.locator('#diag-list .diag-fix-btn').first();
          await expect(fixBtn).toBeVisible();
          await smoothClick(page, fixBtn, { durationMs: 320, dwellAfterMs: 550 });
          await expect(page.locator('#stat-errors')).toHaveText('0 errors');

          await smoothClick(page, page.locator('#btn-mode-bp'), { durationMs: 280, dwellAfterMs: 650 });
          await expect(page.locator('#preview-title')).toHaveText('2D Backplate');
          await smoothClick(page, page.locator('#btn-mode-3d'), { durationMs: 280, dwellAfterMs: 450 });
          await expect(page.locator('#preview-title')).toHaveText('3D Cabinet');
        },
      );
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  test('tut-13-dwg-and-legacy-import', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-13-dwg-and-legacy-import',
        title: 'Video 13: Binary DWG Cutout Preview & Commit to Backplate',
        testFile: TEST_FILE,
        fixture: 'fixtures/reference-panel/sample.ecad + fixtures/v0_9_3-dwg-dxf/control_panel_r2018.dwg',
        route: '/',
        usedIn: ['public/tutorial/13-dxf-dwg-and-legacy-ecad-import/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, FIXTURES.reference, 'RefPanel-480V-VFD-PLC');
      },
      async (page) => {
        await smoothClick(page, page.locator('.surface-btn[data-canvas-action="surface-backplate"]'), {
          durationMs: 260,
          dwellAfterMs: 250,
        });
        await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'backplate');

        await smoothClick(page, page.locator('#btn-file-menu'), { durationMs: 260, dwellAfterMs: 160 });
        await smoothClick(page, page.locator('#btn-open-import-dialog'), { durationMs: 260, dwellAfterMs: 240 });
        const dlg = page.locator('#import-dialog');
        await expect(dlg).toBeVisible();
        await smoothClick(page, page.locator('#btn-open-import-cad'), { durationMs: 260, dwellAfterMs: 240 });
        await expect(page.locator('#import-panel-cad')).toBeVisible();

        await page.locator('#cad-file-input').setInputFiles(DWG_FIXTURE);
        await page.locator('#cad-surface-select').selectOption('backplate');
        await dwell(page, 250);
        await smoothClick(page, page.locator('#btn-cad-preview'), { durationMs: 280, dwellAfterMs: 650 });
        await expect(page.locator('#cad-badge-format')).toContainText('Binary DWG');
        await expect(page.locator('#cad-cutouts-table')).toBeVisible();
        await dwell(page, 700);

        await smoothClick(page, page.locator('#btn-cad-commit'), { durationMs: 220, dwellAfterMs: 320 });
        await expect(dlg).toBeHidden();
        await smoothClick(page, page.locator('[data-canvas-action="fit-2d"]'), { durationMs: 180, dwellAfterMs: 180 });
        await smoothClick(page, page.locator('[data-canvas-action="fit-3d"]'), { durationMs: 180, dwellAfterMs: 180 });
        const box = await page.locator('#canvas-3d').boundingBox();
        if (box) {
          const cx = box.x + box.width * 0.52;
          const cy = box.y + box.height * 0.5;
          await smoothDrag(page, cx, cy, cx - 115, cy - 32, 700);
        }
      },
    );
  });

  test('tut-14-handover-export-pack', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-14-handover-export-pack',
        title: 'Video 14: Configure White-Label Shop Branding & Handover Export Pack',
        testFile: TEST_FILE,
        fixture: 'fixtures/reference-panel/sample.ecad',
        route: '/',
        usedIn: ['public/tutorial/14-shop-handover-lamacoids-spe1000/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, FIXTURES.reference, 'RefPanel-480V-VFD-PLC');
      },
      async (page) => {
        // 1. Select enclosure ENC1 and open Nameplate & Shop Branding in Inspector.
        const encItem = page.locator('.enclosure-item').first();
        const selResp = page.waitForResponse((r) => r.url().includes('/select') && r.status() === 200);
        await smoothClick(page, encItem, { durationMs: 180, dwellAfterMs: 120 });
        await selResp;

        const details = page.locator('.nameplate-details');
        await expect(details).toBeVisible();
        if (!(await details.evaluate((el) => el.hasAttribute('open')))) {
          await smoothClick(page, details.locator('> summary'), { durationMs: 180, dwellAfterMs: 140 });
        }
        const npForm = page.locator('.nameplate-form');
        await npForm.scrollIntoViewIfNeeded();
        await smoothFill(page, npForm.locator('input[name="shop_name"]'), 'Northern Star Controls', { delayMs: 14, durationMs: 120 });
        await smoothFill(page, npForm.locator('input[name="shop_contact"]'), 'service@northernstar.ca', { delayMs: 12, durationMs: 120 });
        await smoothFill(page, npForm.locator('input[name="handover_base_url"]'), 'https://northernstar.ca/p', { delayMs: 12, durationMs: 120 });
        await waitForOobMutation(page, '/cmd/nameplate/update', () =>
          smoothClick(page, npForm.locator('button[type="submit"]'), { durationMs: 180, dwellAfterMs: 260 }),
        );
        await expect(npForm.locator('input[name="shop_name"]')).toHaveValue('Northern Star Controls');

        // 2. Open Export -> Handover tab showing the branded handover deliverables ready to ship.
        await smoothClick(page, page.locator('#btn-topbar-export'), { durationMs: 180, dwellAfterMs: 240 });
        const dlg = page.locator('#export-dialog');
        await expect(dlg).toBeVisible();

        await smoothClick(page, dlg.locator('.export-cat-pill[data-export-cat-filter="handover"]'), {
          durationMs: 200,
          dwellAfterMs: 550,
        });
        await expect(dlg.locator('#menu-export-service-twin')).toBeVisible();
        await expect(dlg.locator('#menu-export-handover-qr-svg')).toBeVisible();
        await expect(dlg.locator('#menu-export-spe1000-csv')).toBeVisible();
      },
    );
  });

  test('tut-15-conduit-fill-and-lang-switch', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-15-conduit-fill-and-lang-switch',
        title: 'Video 15: Resize Conduit Run, Sync Wall Knockouts & Live DE Switch',
        testFile: TEST_FILE,
        fixture: 'fixtures/v0_9_4-conduit-fill/conduit_panel.ecad',
        route: '/',
        usedIn: ['public/tutorial/15-conduit-fill-knockouts-and-standards/index.html'],
        baseURL,
        finalDwellMs: 950,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoadFixture(setupPage, setupRequest, CONDUIT_FIXTURE, 'ConduitPanel-480V-v094');
      },
      async (page) => {
        await smoothClick(page, page.locator('#btn-panel-menu'), { durationMs: 180, dwellAfterMs: 120 });
        await smoothClick(page, page.locator('#btn-open-conduit-modal'), { durationMs: 180, dwellAfterMs: 280 });
        const dlg = page.locator('#conduit-modal');
        await expect(dlg).toBeVisible();
        await expect(page.locator('#conduit-row-CON-FEED')).toBeVisible();
        await dwell(page, 380);

        // Edit CON-FEED and resize trade size (or apply recommended chip) so fill % & knockout recalculate live.
        const applyChip = page.locator('#conduit-row-CON-FEED [data-apply-upsize="CON-FEED"]');
        if (await applyChip.isVisible().catch(() => false)) {
          await smoothClick(page, applyChip, { durationMs: 200, dwellAfterMs: 380 });
        } else {
          await smoothClick(page, page.locator('#conduit-row-CON-FEED [data-edit-conduit="CON-FEED"]'), {
            durationMs: 180,
            dwellAfterMs: 220,
          });
          await page.locator('#conduit-trade-size-select').selectOption('ONE_AND_QUARTER_INCH');
          await smoothClick(page, page.locator('#btn-conduit-save'), { durationMs: 180, dwellAfterMs: 350 });
        }
        await expect(page.locator('#conduit-row-CON-FEED')).toBeVisible();
        await dwell(page, 350);

        // Switch to Wall & Door Cutouts tab to verify synced knockout update.
        await smoothClick(page, page.locator('#conduit-tab-cutouts'), { durationMs: 200, dwellAfterMs: 550 });
        await expect(page.locator('#conduit-panel-cutouts')).toBeVisible();
        await smoothClick(page, dlg.locator('[data-close-dialog="conduit-modal"]'), { durationMs: 180, dwellAfterMs: 220 });
        await expect(dlg).toBeHidden();

        // Switch live UI language to DE.
        await smoothClick(page, page.locator('#btn-lang-menu'), { durationMs: 180, dwellAfterMs: 150 });
        await Promise.all([
          page.waitForURL(/lang=de/),
          smoothClick(page, page.locator('#lang-switch-de'), { durationMs: 180, dwellAfterMs: 0 }),
        ]);
        await expect(page.locator('#lang-switch-de')).toHaveAttribute('aria-current', 'true');
      },
    );
  });

  test('tut-16-fat-swipe-and-modbus', async ({ browser, baseURL }) => {
    const sim = await startModbusSimulator();
    try {
      await recordClip(
        browser,
        {
          id: 'tut-16-fat-swipe-and-modbus',
          title: 'Video 16: FAT Commissioning Deck & Stage 6 Live Modbus TCP',
          testFile: TEST_FILE,
          fixture: 'fixtures/v0_9_2-modbus-fat/brx_modbus_fat_skid.ecad',
          route: '/bench?mode=fat',
          usedIn: ['public/tutorial/16-fat-commissioning-and-modbus-bench/index.html'],
          baseURL,
          readyFn: waitForFatBenchReady,
          finalDwellMs: 950,
        },
        async (setupPage, setupRequest) => {
          await resetAndLoadFixture(setupPage, setupRequest, MODBUS_FAT_FIXTURE);
          await setupPage.goto(`/bench?mode=fat&token=${encodeURIComponent(TOKEN)}&lang=en`);
          const resetFatBtn = setupPage.locator('#btn-fat-reset');
          if (await resetFatBtn.isVisible().catch(() => false)) {
            await resetFatBtn.click();
            await settleFrames(setupPage, 160);
          }
        },
        async (page) => {
          await smoothClick(page, page.locator('#btn-fat-next'), { durationMs: 280, dwellAfterMs: 420 });
          await expect(page.locator('.fat-stage-card[data-fat-stage="2"]')).toBeVisible();
          await smoothClick(page, page.locator('#form-fat-pe button[type="submit"]'), { durationMs: 260, dwellAfterMs: 480 });
          await expect(page.locator('#fat-status-banner')).toHaveClass(/fat-alert-ok/);

          await smoothClick(page, page.locator('.fat-step-pill[data-fat-goto="6"]'), { durationMs: 280, dwellAfterMs: 380 });
          await expect(page.locator('#fat-stage6-panel')).toBeVisible();

          await smoothFill(page, page.locator('#modbus-host'), sim.host, { delayMs: 22, durationMs: 200 });
          await smoothFill(page, page.locator('#modbus-port'), String(sim.port), { delayMs: 25, durationMs: 180 });
          await smoothClick(page, page.locator('#btn-modbus-connect'), { durationMs: 260, dwellAfterMs: 450 });
          await expect(page.locator('#fat-status-banner')).toContainText('Connected');

          await smoothClick(page, page.locator('#btn-modbus-poll-all'), { durationMs: 260, dwellAfterMs: 600 });
          await expect(
            page.locator('#fat-stage6-table tr[data-device-tag="PLC_CPU"][data-terminal-id="X001"] [data-modbus-live]'),
          ).toContainText('ON (1)');
          await expect(
            page.locator('#fat-stage6-table tr[data-device-tag="PLC_CPU"][data-terminal-id="DF1"] [data-modbus-live]'),
          ).toContainText('-100');
        },
      );
    } finally {
      await sim.close();
    }
  });
});
