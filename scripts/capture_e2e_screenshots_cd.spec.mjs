import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  ECAD_ROOT,
  FIXTURES,
  IMG_TUT_DIR,
  PUBLIC_DIR,
  TOKEN,
  ensureMediaDirs,
  selectEntityAndWaitInspector,
  settleFrames,
  trackPageErrors,
  uploadFixture,
  waitFor3DReady,
  waitForOobMutation,
  writeScreenshotJob,
} from './capture_helpers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '../../apps/ecad-web/e2e');
const require = createRequire(path.join(e2eDir, 'package.json'));
const { expect, test } = require('@playwright/test');

const TEST_FILE = 'scripts/capture_e2e_screenshots_cd.spec.mjs';
const LESSON_17_HTML = 'public/tutorial/17-custom-3d-cad-models/index.html';

const SPLIT_PLC_ECAD = path.join(ECAD_ROOT, 'fixtures/m5-macros-plc/split_plc_16pt.ecad');
const M6A_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m6a-rear-routing/hybrid_rear_routed_panel.ecad');
const REV_A_FIXTURE = path.join(ECAD_ROOT, 'fixtures/m6-harness-revisions/panel_rev_a.ecad');
const M6B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m6b-pro-physics/cnc_vfd_thermal_emi_panel.ecad');
const ACADE_FILES = [
  'pump_starter.wdp',
  'pump_panel.dxf',
  'pump_bom.csv',
  'pump_wires.csv',
].map((f) => path.join(ECAD_ROOT, 'fixtures/v1_0_0-legacy-importers/acade', f));
const CONDUIT_FIXTURE = path.join(ECAD_ROOT, 'fixtures/v0_9_4-conduit-fill/conduit_panel.ecad');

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

async function openCadModelDialog(page, buttonSelector) {
  const libPromise = page.waitForResponse(
    (resp) => resp.url().includes('/api/cad-models/library') && resp.status() === 200,
  );
  await page.locator(buttonSelector).click();
  await libPromise;
  const dlg = page.locator('#cad-model-dialog');
  await expect(dlg).toBeVisible();
  return dlg;
}

async function applyCadModelAndWaitClose(page, dlg) {
  const setPromise = page.waitForResponse(
    (resp) => resp.url().includes('/cmd/cad-model/set') && resp.request().method() === 'POST',
  );
  await page.locator('#cad-model-apply-btn').click();
  const resp = await setPromise;
  expect(resp.status(), 'POST /cmd/cad-model/set should succeed').toBe(200);
  await expect(dlg).toBeHidden();
}

test.describe('Tutorial Live UI E2E Screenshots — Tracks C & D (Pilot Lesson 17)', () => {
  /** @type {string[]} */
  let pageErrors = [];

  test.beforeEach(async ({ page, request }) => {
    ensureMediaDirs();
    pageErrors = trackPageErrors(page);
    const resetResp = await request.post('/cmd/reset?lang=en', {
      headers: { 'X-ECAD-Token': TOKEN },
    });
    expect(resetResp.status(), 'POST /cmd/reset should succeed').toBe(200);
    await page.goto(`/?token=${encodeURIComponent(TOKEN)}&lang=en`);
    await uploadFixture(page, FIXTURES.reference);
    await expect(page.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
  });

  test.afterEach(() => {
    expect(pageErrors, 'unexpected uncaught pageerror(s)').toEqual([]);
  });

  test('Tutorial 17a: Replace 3D Model modal with contactor.stl', async ({ page }) => {
    await waitFor3DReady(page);
    await selectEntityAndWaitInspector(page, 'KM1');
    const dlg = await openCadModelDialog(page, '#btn-cad-model-device');
    await page.locator('#cad-model-file').setInputFiles(FIXTURES.contactorStl);
    await page.locator('#cad-model-fit-mode').selectOption('envelope');
    await page.locator('[data-cad-rot-step="cad-model-rot-z"]').click();
    await expect(page.locator('#cad-model-rot-z')).toHaveValue('90');
    await expect(dlg).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-17-replace-3d-model-modal.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-17-replace-3d-model-modal',
      png: 'public/images/tutorial/tut-17-replace-3d-model-modal.png',
      webp: 'public/images/tutorial/tut-17-replace-3d-model-modal.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 17a: Replace 3D Model modal with contactor.stl',
      fixture: 'fixtures/reference-panel/sample.ecad + fixtures/v1_0_0-custom-3d-models/contactor.stl',
      route: '/',
      used_in: [LESSON_17_HTML],
    });
  });

  test('Tutorial 17b: Custom 3D meshes on device, rail, duct & enclosure', async ({ page }) => {
    await waitFor3DReady(page);

    // Contactor on KM1
    await selectEntityAndWaitInspector(page, 'KM1');
    let dlg = await openCadModelDialog(page, '#btn-cad-model-device');
    await page.locator('#cad-model-file').setInputFiles(FIXTURES.contactorStl);
    await page.locator('#cad-model-fit-mode').selectOption('envelope');
    await applyCadModelAndWaitClose(page, dlg);

    // DIN rail profile
    await selectEntityAndWaitInspector(page, 'rail:RAIL_TOP_R');
    dlg = await openCadModelDialog(page, '#btn-cad-model-rail');
    await page.locator('#cad-model-file').setInputFiles(FIXTURES.dinRailObj);
    await applyCadModelAndWaitClose(page, dlg);

    // Slotted wire duct
    await selectEntityAndWaitInspector(page, 'duct:DUCT_H_TOP_L');
    dlg = await openCadModelDialog(page, '#btn-cad-model-duct');
    await page.locator('#cad-model-file').setInputFiles(FIXTURES.slottedDuctStl);
    await applyCadModelAndWaitClose(page, dlg);

    // Chamfered enclosure
    await selectEntityAndWaitInspector(page, 'ENC1');
    dlg = await openCadModelDialog(page, '#btn-cad-model-enclosure');
    await page.locator('#cad-model-file').setInputFiles(FIXTURES.enclosureObj);
    await applyCadModelAndWaitClose(page, dlg);

    await page.locator('[data-viewport-toggle="3d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();
    await selectEntityAndWaitInspector(page, 'KM1');

    await settleFrames(page, 400);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-17-custom-meshes-3d-viewport.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-17-custom-meshes-3d-viewport',
      png: 'public/images/tutorial/tut-17-custom-meshes-3d-viewport.png',
      webp: 'public/images/tutorial/tut-17-custom-meshes-3d-viewport.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 17b: Custom 3D meshes on device, rail, duct & enclosure',
      fixture: 'fixtures/reference-panel/sample.ecad + fixtures/v1_0_0-custom-3d-models/*',
      route: '/',
      used_in: [LESSON_17_HTML],
    });
  });

  test('Tutorial 17c: Terminal Pin XYZ editor & Save to My Component Library', async ({ page }) => {
    await waitFor3DReady(page);
    await selectEntityAndWaitInspector(page, 'KM1');
    let dlg = await openCadModelDialog(page, '#btn-cad-model-device');
    await page.locator('#cad-model-scope-spec').check();
    await page.locator('#cad-model-file').setInputFiles(FIXTURES.contactorStl);
    await applyCadModelAndWaitClose(page, dlg);

    dlg = await openCadModelDialog(page, '#btn-cad-model-device');
    const pinsDetails = page.locator('#cad-model-pins-section');
    await expect(pinsDetails).toBeVisible();
    await pinsDetails.locator('summary').click();

    const a1Row = page.locator('#cad-model-pins-body tr[data-terminal-id="A1"]');
    await expect(a1Row).toBeVisible();
    await a1Row.locator('.cad-pin-face').selectOption('right');
    await a1Row.locator('.cad-pin-x_mm').fill('40');
    await a1Row.locator('.cad-pin-y_mm').fill('70');
    await a1Row.locator('.cad-pin-z_mm').fill('15');
    await page.locator('#cad-model-save-lib').check();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-17-terminal-pin-xyz-editor.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-17-terminal-pin-xyz-editor',
      png: 'public/images/tutorial/tut-17-terminal-pin-xyz-editor.png',
      webp: 'public/images/tutorial/tut-17-terminal-pin-xyz-editor.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 17c: Terminal Pin XYZ editor & Save to My Component Library',
      fixture: 'fixtures/reference-panel/sample.ecad + fixtures/v1_0_0-custom-3d-models/contactor.stl',
      route: '/',
      used_in: [LESSON_17_HTML],
    });
  });

  test('Tutorial 17d: Locked wire duct in Layout Manager', async ({ page }) => {
    await waitFor3DReady(page);
    const ductId = 'DUCT_H_TOP_L';

    await page.locator('#btn-sidebar-add-enclosure').click();
    const lmDlg = page.locator('#layout-manager-dialog');
    await expect(lmDlg).toBeVisible();
    const ductsTab = lmDlg.locator('.layout-tab-btn[data-layout-tab="ducts"]');
    await ductsTab.click();
    const rdPanel = lmDlg.locator('.layout-tab-panel[data-layout-panel="ducts"]');
    await expect(rdPanel).toBeVisible();

    const ductRow = rdPanel.locator('tr', { hasText: ductId }).first();
    await expect(ductRow).toBeVisible();
    await waitForOobMutation(page, '/cmd/duct/lock', () =>
      ductRow.locator('.duct-lock-btn').click(),
    );
    await expect(rdPanel.locator('tr', { hasText: ductId }).first().locator('.duct-lock-btn')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-17-locked-duct-klemscript.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-17-locked-duct-klemscript',
      png: 'public/images/tutorial/tut-17-locked-duct-klemscript.png',
      webp: 'public/images/tutorial/tut-17-locked-duct-klemscript.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 17d: Locked wire duct in Layout Manager',
      fixture: 'fixtures/reference-panel/sample.ecad',
      route: '/',
      used_in: [LESSON_17_HTML],
    });
  });
});

test.describe('TrackCD Tutorial Screenshots', () => {
  /** @type {string[]} */
  let pageErrors = [];

  test.beforeEach(async ({ page, request }) => {
    ensureMediaDirs();
    pageErrors = trackPageErrors(page);
    const resetResp = await request.post('/cmd/reset?lang=en', {
      headers: { 'X-ECAD-Token': TOKEN },
    });
    expect(resetResp.status(), 'POST /cmd/reset should succeed').toBe(200);
    await page.goto(`/?token=${encodeURIComponent(TOKEN)}&lang=en`);
  });

  test.afterEach(() => {
    expect(pageErrors, 'unexpected uncaught pageerror(s)').toEqual([]);
  });

  test('Tutorial 08: Macro Stamp instantiation on Split PLC panel', async ({ page }) => {
    await uploadFixture(page, SPLIT_PLC_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M5-Split-PLC-16Pt-5Sheet');
    await waitFor3DReady(page);

    await page.locator('#btn-parts-menu').click();
    await expect(page.locator('#btn-open-macro-stamp')).toBeVisible();
    const fragPromise = page.waitForResponse(
      (r) => r.url().includes('/fragments/macro-stamp') && r.status() === 200,
    );
    await page.locator('#btn-open-macro-stamp').click();
    await fragPromise;

    const dlg = page.locator('#macro-stamp-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('#macro-stamp-select').selectOption('vfd_feeder_480v');
    await dlg.locator('select[name="param_motor_power_kw"]').selectOption('5.5kW');
    await dlg.locator('select[name="target_sheet_id"]').selectOption('S1');
    await dlg.locator('input[name="offset_x_mm"]').fill('40');

    await waitForOobMutation(page, '/cmd/macro/stamp', async () => {
      await dlg.locator('#form-macro-stamp button[type="submit"]').click();
    });
    await expect(dlg.locator('#macro-stamp-status')).toContainText('480V VFD Motor Feeder');

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-08-macro-instantiate.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-08-macro-instantiate',
      png: 'public/images/tutorial/tut-08-macro-instantiate.png',
      webp: 'public/images/tutorial/tut-08-macro-instantiate.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 08: Macro Stamp instantiation on Split PLC panel',
      fixture: 'fixtures/m5-macros-plc/split_plc_16pt.ecad',
      route: '/',
      used_in: ['public/tutorial/08-macros-part-swaps-plc-sync/index.html'],
    });
  });

  test('Tutorial 09: 2D Backplate bulkhead grommets & 3D rear cavity lens', async ({ page }) => {
    await uploadFixture(page, M6A_FIXTURE_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M6a-Hybrid-Rear-Routed-CNC-Plasma');
    await waitFor3DReady(page);

    await page.locator('.surface-btn[data-canvas-action="surface-backplate"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'backplate');
    const rearLens = page.locator('.lens-btn[data-lens="rear_cavity"]');
    if ((await rearLens.getAttribute('aria-pressed')) !== 'true') {
      await rearLens.click();
    }
    await expect(rearLens).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    await settleFrames(page, 350);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-09-bulkhead-grommet-2d.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-09-bulkhead-grommet-2d',
      png: 'public/images/tutorial/tut-09-bulkhead-grommet-2d.png',
      webp: 'public/images/tutorial/tut-09-bulkhead-grommet-2d.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 09: 2D Backplate bulkhead grommets & 3D rear cavity lens',
      fixture: 'fixtures/m6a-rear-routing/hybrid_rear_routed_panel.ecad',
      route: '/',
      used_in: ['public/tutorial/09-rear-routing-looms-bulkheads/index.html'],
    });
  });

  test('Tutorial 10: Machines & PLC exports (Komax WPCS, Perforex NC, Nailboard)', async ({ page }) => {
    await uploadFixture(page, REV_A_FIXTURE);
    await expect(page.locator('#project-meta')).toContainText('M6-Harness-Revisions-Panel');
    await waitFor3DReady(page);

    await page.locator('#btn-topbar-export').click();
    const dlg = page.locator('#export-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('.export-cat-pill[data-export-cat-filter="machines_plc"]').click();
    await expect(dlg.locator('.export-cat-section[data-export-cat="machines_plc"]')).toBeVisible();
    await expect(dlg.locator('.export-cat-section[data-export-cat="drawings"]')).toBeHidden();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-10-komax-perforex-exports.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-10-komax-perforex-exports',
      png: 'public/images/tutorial/tut-10-komax-perforex-exports.png',
      webp: 'public/images/tutorial/tut-10-komax-perforex-exports.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 10: Machines & PLC exports (Komax WPCS, Perforex NC, Nailboard)',
      fixture: 'fixtures/m6-harness-revisions/panel_rev_a.ecad',
      route: '/',
      used_in: ['public/tutorial/10-revisions-harnesses-shop-exports/index.html'],
    });
  });

  test('Tutorial 11: 3D Thermal Heatmap X-Ray lens', async ({ page }) => {
    await uploadFixture(page, M6B_FIXTURE_ECAD);
    await expect(page.locator('#project-meta')).toContainText('M6b-CNC-VFD-Thermal-EMI-Panel');
    await waitFor3DReady(page);

    const thermalLens = page.locator('.lens-btn[data-lens="thermal"]');
    if ((await thermalLens.getAttribute('aria-pressed')) !== 'true') {
      await thermalLens.click();
    }
    await expect(thermalLens).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-viewport-toggle="3d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    await settleFrames(page, 400);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-11-thermal-heatmap-3d.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-11-thermal-heatmap-3d',
      png: 'public/images/tutorial/tut-11-thermal-heatmap-3d.png',
      webp: 'public/images/tutorial/tut-11-thermal-heatmap-3d.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 11: 3D Thermal Heatmap X-Ray lens',
      fixture: 'fixtures/m6b-pro-physics/cnc_vfd_thermal_emi_panel.ecad',
      route: '/',
      used_in: ['public/tutorial/11-pro-physics-emi-thermal-autolayout/index.html'],
    });
  });

  test('Tutorial 12: Browser Live Editor real-time lint & 1-click Quick Fix', async ({ page }) => {
    const { server, url } = await startStaticServer();
    try {
      await page.goto(`${url}/live-editor/?sample=safety-24v`);
      await expect(page.locator('#loading-overlay')).toBeHidden({ timeout: 20_000 });
      await expect(page.locator('#stat-errors')).toHaveText('0 errors');

      const origCode = await page.locator('#dsl-editor').inputValue();
      const withPinTypo = origCode.replace('PS1.+24V', 'PS1.+25V');
      expect(withPinTypo).not.toBe(origCode);
      await page.locator('#dsl-editor').fill(withPinTypo);

      await expect(page.locator('#stat-errors')).toHaveClass(/is-err/);
      await expect(page.locator('#diag-list')).toContainText('DSL-E205');
      await expect(page.locator('#diag-list .diag-fix-btn').first()).toBeVisible();

      await settleFrames(page, 350);
      await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-12-live-editor-lint-quickfix.png'), type: 'png' });
      writeScreenshotJob({
        id: 'tut-12-live-editor-lint-quickfix',
        png: 'public/images/tutorial/tut-12-live-editor-lint-quickfix.png',
        webp: 'public/images/tutorial/tut-12-live-editor-lint-quickfix.webp',
        test_file: TEST_FILE,
        test_name: 'Tutorial 12: Browser Live Editor real-time lint & 1-click Quick Fix',
        fixture: 'klemcad-landing/public/live-editor/ (safety-24v sample + pin typo)',
        route: '/live-editor/?sample=safety-24v',
        used_in: ['public/tutorial/12-smart-mode-and-browser-live-editor/index.html'],
      });
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  test('Tutorial 13: Legacy AutoCAD Electrical import committed into live panel', async ({ page }) => {
    await uploadFixture(page, FIXTURES.reference);
    await waitFor3DReady(page);
    await page.locator('.surface-btn[data-canvas-action="surface-backplate"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'backplate');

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

    await page.locator('#btn-legacy-commit').click();
    await expect(page.locator('#import-dialog')).toBeHidden();
    await expect(page.locator('#ecad-status-toast')).toBeVisible();
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    await settleFrames(page, 350);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-13-legacy-import-result.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-13-legacy-import-result',
      png: 'public/images/tutorial/tut-13-legacy-import-result.png',
      webp: 'public/images/tutorial/tut-13-legacy-import-result.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 13: Legacy AutoCAD Electrical import committed into live panel',
      fixture: 'fixtures/v1_0_0-legacy-importers/acade/*',
      route: '/',
      used_in: ['public/tutorial/13-dxf-dwg-and-legacy-ecad-import/index.html'],
    });
  });

  test('Tutorial 14: Handover QR, Service Twin & SPE-1000 export pack', async ({ page }) => {
    await uploadFixture(page, FIXTURES.reference);
    await expect(page.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
    await waitFor3DReady(page);

    await page.locator('#btn-topbar-export').click();
    const dlg = page.locator('#export-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('.export-cat-pill[data-export-cat-filter="handover"]').click();
    await expect(dlg.locator('.export-cat-section[data-export-cat="handover"]')).toBeVisible();
    await expect(dlg.locator('.export-cat-section[data-export-cat="drawings"]')).toBeHidden();
    await expect(dlg.locator('#menu-export-service-twin')).toBeVisible();
    await expect(dlg.locator('#menu-export-handover-qr-svg')).toBeVisible();
    await expect(dlg.locator('#menu-export-spe1000-csv')).toBeVisible();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-14-handover-qr-service-twin.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-14-handover-qr-service-twin',
      png: 'public/images/tutorial/tut-14-handover-qr-service-twin.png',
      webp: 'public/images/tutorial/tut-14-handover-qr-service-twin.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 14: Handover QR, Service Twin & SPE-1000 export pack',
      fixture: 'fixtures/reference-panel/sample.ecad',
      route: '/',
      used_in: ['public/tutorial/14-shop-handover-lamacoids-spe1000/index.html'],
    });
  });

  test('Tutorial 15: Field conduit wall knockout layout', async ({ page }) => {
    await uploadFixture(page, CONDUIT_FIXTURE);
    await expect(page.locator('#project-meta')).toContainText('ConduitPanel-480V-v094');
    await waitFor3DReady(page);

    await page.locator('#btn-panel-menu').click();
    await page.locator('#btn-open-conduit-modal').click();
    await expect(page.locator('#conduit-modal')).toBeVisible();
    await page.locator('#conduit-tab-cutouts').click();
    await expect(page.locator('#conduit-panel-cutouts')).toBeVisible();
    await expect(page.locator('#conduit-panel-runs')).toBeHidden();

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-15-wall-knockout-layout.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-15-wall-knockout-layout',
      png: 'public/images/tutorial/tut-15-wall-knockout-layout.png',
      webp: 'public/images/tutorial/tut-15-wall-knockout-layout.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 15: Field conduit wall knockout layout',
      fixture: 'fixtures/v0_9_4-conduit-fill/conduit_panel.ecad',
      route: '/',
      used_in: ['public/tutorial/15-conduit-fill-knockouts-and-standards/index.html'],
    });
  });

  test('Tutorial 16: Signed FAT Certificate Summary on /bench?mode=fat', async ({ page }) => {
    await uploadFixture(page, FIXTURES.reference);
    await expect(page.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');

    await page.goto(`/bench?mode=fat&token=${encodeURIComponent(TOKEN)}&lang=en`);
    await expect(page.locator('#bench-fat-panel')).toBeVisible();
    const resetFatBtn = page.locator('#btn-fat-reset');
    if (await resetFatBtn.isVisible().catch(() => false)) {
      await resetFatBtn.click();
      await settleFrames(page, 180);
    }

    await page.locator('.fat-step-pill[data-fat-goto="2"]').click();
    await expect(page.locator('.fat-stage-card[data-fat-stage="2"]')).toBeVisible();
    await page.locator('#form-fat-pe button[type="submit"]').click();
    await expect(page.locator('#fat-status-banner')).toHaveClass(/fat-alert-ok/);

    await page.locator('.fat-step-pill[data-fat-goto="5"]').click();
    await expect(page.locator('.fat-stage-card[data-fat-stage="5"]')).toBeVisible();
    await page.locator('#form-fat-sign input[name="technician_name"]').fill('Jordan Miller');
    await page.locator('#form-fat-sign input[name="signature_text"]').fill('/s/ Jordan Miller');
    await page.locator('#form-fat-sign input[name="notes"]').fill('All panel checks complete');
    await page.locator('#btn-fat-sign').click();
    await expect(page.locator('#fat-signed-badge')).toHaveText('SIGNED');

    await settleFrames(page, 250);
    await page.screenshot({ path: path.join(IMG_TUT_DIR, 'tut-16-fat-certificate-summary.png'), type: 'png' });
    writeScreenshotJob({
      id: 'tut-16-fat-certificate-summary',
      png: 'public/images/tutorial/tut-16-fat-certificate-summary.png',
      webp: 'public/images/tutorial/tut-16-fat-certificate-summary.webp',
      test_file: TEST_FILE,
      test_name: 'Tutorial 16: Signed FAT Certificate Summary on /bench?mode=fat',
      fixture: 'fixtures/reference-panel/sample.ecad',
      route: '/bench?mode=fat',
      used_in: ['public/tutorial/16-fat-commissioning-and-modbus-bench/index.html'],
    });
  });
});
