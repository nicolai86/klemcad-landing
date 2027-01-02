import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  ECAD_ROOT,
  FIXTURES,
  IMG_TUT_DIR,
  TOKEN,
  dismissWelcomeIfVisible,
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

const TEST_FILE = 'scripts/capture_e2e_screenshots_ab.spec.mjs';

const EXTRA_FIXTURES = {
  pilotBomCsv: path.join(ECAD_ROOT, 'fixtures/m1-sidecar-import/pilot_panel_bom.csv'),
  pilotWiresCsv: path.join(ECAD_ROOT, 'fixtures/m1-sidecar-import/pilot_panel_wires.csv'),
  cleanCutouts: path.join(ECAD_ROOT, 'fixtures/m2-layout-dxf/clean_cutouts.ecad'),
  clean3dHarness: path.join(ECAD_ROOT, 'fixtures/m2b-3d-splines/clean_3d_harness.ecad'),
  undersizedFault: path.join(ECAD_ROOT, 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad'),
  motorSizing: path.join(ECAD_ROOT, 'fixtures/m3c-ampacity-pdf/motor_sizing_panel.ecad'),
  multiLevelTb: path.join(ECAD_ROOT, 'fixtures/m3-terminal-strips/multi_level_tb.ecad'),
  dualCabinetIso: path.join(ECAD_ROOT, 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad'),
  dualCabinetViol: path.join(ECAD_ROOT, 'fixtures/m3b-multi-panel/dual_cabinet_emi_violation.ecad'),
  annotated4Sheet: path.join(ECAD_ROOT, 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad'),
};

const LESSONS = {
  l01: 'public/tutorial/01-import-bom-and-wire-list/index.html',
  l02: 'public/tutorial/02-layout-and-door-cutouts/index.html',
  l03: 'public/tutorial/03-3d-routing-and-wire-sizing/index.html',
  l04: 'public/tutorial/04-terminals-and-bench-mode/index.html',
  l05: 'public/tutorial/05-multi-cabinet-emi-routing/index.html',
  l06: 'public/tutorial/06-multi-sheet-schematics/index.html',
  l07: 'public/tutorial/07-pdf-packages-and-safety-gate/index.html',
};

async function saveShot(page, { id, testName, fixture, route = '/', usedIn, delayMs = 280 }) {
  await settleFrames(page, delayMs);
  await page.screenshot({ path: path.join(IMG_TUT_DIR, `${id}.png`), type: 'png' });
  writeScreenshotJob({
    id,
    png: `public/images/tutorial/${id}.png`,
    webp: `public/images/tutorial/${id}.webp`,
    test_file: TEST_FILE,
    test_name: testName,
    fixture,
    route,
    used_in: [usedIn],
  });
}

async function importPilotSidecarCsvs(page) {
  const dlg = page.locator('#import-dialog');
  await page.locator('#btn-file-menu').click();
  await page.locator('#btn-open-import-dialog').click();
  await expect(dlg).toBeVisible();
  const formResp = page.waitForResponse(
    (r) => r.url().includes('/import/sidecar') && r.status() === 200,
  );
  await page.locator('#btn-open-import-sidecar').click();
  await formResp;
  await expect(page.locator('#import-panel-sidecar')).toBeVisible();
  await page.locator('#sidecar-bom-file').setInputFiles(EXTRA_FIXTURES.pilotBomCsv);
  await page.locator('#sidecar-wires-file').setInputFiles(EXTRA_FIXTURES.pilotWiresCsv);
  await waitForOobMutation(page, '/import/sidecar-csv', async () => {
    await page.locator('#form-import-sidecar button[type="submit"]').click();
  });
  await expect(page.locator('#sidecar-import-status .notice-warn')).toBeVisible();
  return dlg;
}

async function expandProblemsDrawer(page) {
  const drawer = page.locator('#problems-drawer');
  if ((await drawer.getAttribute('open')) === null) {
    await drawer.locator('summary').click();
  }
  await expect(page.locator('#problems-drawer-body')).toBeVisible();
}

test.describe('TrackAB Tutorial Screenshots', () => {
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
    await dismissWelcomeIfVisible(page);
    await uploadFixture(page, FIXTURES.reference);
    await expect(page.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
  });

  test.afterEach(() => {
    expect(pageErrors, 'unexpected uncaught pageerror(s)').toEqual([]);
  });

  // ── Lesson 01 ────────────────────────────────────────────────────────────
  test('tut-01-import-bom-csv', async ({ page }) => {
    await waitFor3DReady(page);
    await importPilotSidecarCsvs(page);
    await saveShot(page, {
      id: 'tut-01-import-bom-csv',
      testName: 'tut-01-import-bom-csv',
      fixture: 'fixtures/m1-sidecar-import/pilot_panel_bom.csv + pilot_panel_wires.csv',
      usedIn: LESSONS.l01,
    });
  });

  test('tut-01-new-part-builder', async ({ page }) => {
    await waitFor3DReady(page);
    await page.locator('#btn-parts-menu').click();
    const formResp = page.waitForResponse(
      (r) => r.url().includes('/catalog/new') && r.status() === 200,
    );
    await page.locator('#btn-open-part-builder').click();
    await formResp;

    const dlg = page.locator('#part-builder-dialog');
    const form = page.locator('#form-part-builder');
    await expect(dlg).toBeVisible();
    await form.locator('input[name="mpn"]').fill('DIAS-CP102');
    await form.locator('input[name="manufacturer"]').fill('Sigmatek');
    await form.locator('select[name="category"]').selectOption('plc');
    await form.locator('input[name="description"]').fill('Sigmatek DIAS PLC CPU (24VDC, 8DI/4DO)');
    await form.locator('input[name="width_mm"]').fill('85');
    await form.locator('input[name="height_mm"]').fill('110');
    await form.locator('input[name="depth_mm"]').fill('95');
    await form.locator('select[name="mounting"]').selectOption('din_rail');
    await form.locator('select[name="rail_profile"]').selectOption('TS35x7.5');
    await form.locator('input[name="rated_v"]').fill('24');
    await form.locator('input[name="fla_a"]').fill('0.5');
    await form.locator('input[name="watts"]').fill('6');
    await form.locator('select[name="sccr_mode"]').selectOption('tested');
    await form.locator('input[name="sccr_ka"]').fill('5');
    await form.locator('input[name="requires_pe"]').check();
    const termBox = form.locator('textarea[name="terminals"]');
    await termBox.fill(
      '+24V,power_dc_pos,Awg24,Awg14,1,true,24V+,top\n0V,power_dc_neg,Awg24,Awg14,1,true,0V,top\nPE,PE,Awg24,Awg14,1,true,PE,bottom\nDI0,DIO,Awg24,Awg14,1,,,bottom\nDO0,DIO,Awg24,Awg14,1,,,bottom',
    );
    await form.locator('input[name="save_to_library"]').check();
    await termBox.evaluate((el) => { el.scrollTop = 0; });
    await form.evaluate((el) => { el.scrollTop = 0; });

    await saveShot(page, {
      id: 'tut-01-new-part-builder',
      testName: 'tut-01-new-part-builder',
      fixture: 'fixtures/reference-panel/sample.ecad',
      usedIn: LESSONS.l01,
    });
  });

  test('tut-01-panel-checks-unverified', async ({ page }) => {
    await waitFor3DReady(page);
    const dlg = await importPilotSidecarCsvs(page);
    await dlg.locator('[data-close-dialog="import-dialog"]').click();
    await expect(dlg).toBeHidden();
    await expect(page.locator('#device-tree-wrap .tree-item[data-select-id="M1"] .badge-field')).toBeVisible();
    await expandProblemsDrawer(page);
    await expect(page.locator('#problems-drawer-body')).toContainText('CAT-001');
    await expect(page.locator('#problems-drawer-body')).toContainText('SCCR-001');

    await saveShot(page, {
      id: 'tut-01-panel-checks-unverified',
      testName: 'tut-01-panel-checks-unverified',
      fixture: 'fixtures/m1-sidecar-import/pilot_panel_bom.csv + pilot_panel_wires.csv',
      usedIn: LESSONS.l01,
    });
  });

  // ── Lesson 02 ────────────────────────────────────────────────────────────
  test('tut-02-2d-backplate-rails', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.cleanCutouts);
    await waitFor3DReady(page);
    await page.locator('.surface-btn[data-canvas-action="surface-backplate"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'backplate');
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    await saveShot(page, {
      id: 'tut-02-2d-backplate-rails',
      testName: 'tut-02-2d-backplate-rails',
      fixture: 'fixtures/m2-layout-dxf/clean_cutouts.ecad',
      usedIn: LESSONS.l02,
      delayMs: 360,
    });
  });

  test('tut-02-door-cutout-editor', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.cleanCutouts);
    await waitFor3DReady(page);
    await page.locator('.surface-btn[data-canvas-action="surface-door"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'door');

    await page.locator('#btn-panel-menu').click();
    await page.locator('#btn-open-conduit-modal').click();
    await expect(page.locator('#conduit-modal')).toBeVisible();
    await page.locator('#conduit-tab-cutouts').click();
    await expect(page.locator('#form-cutout-upsert')).toBeVisible();

    await saveShot(page, {
      id: 'tut-02-door-cutout-editor',
      testName: 'tut-02-door-cutout-editor',
      fixture: 'fixtures/m2-layout-dxf/clean_cutouts.ecad',
      usedIn: LESSONS.l02,
    });
  });

  test('tut-02-dxf-export-preview', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.cleanCutouts);
    await waitFor3DReady(page);
    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-export-dialog').click();
    const dlg = page.locator('#export-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('.export-cat-pill[data-export-cat-filter="cnc_labels"]').click();
    await expect(dlg.locator('#export-sel-cutouts')).toBeVisible();
    await expect(dlg.locator('.export-cat-section[data-export-cat="drawings"]')).toBeHidden();

    await saveShot(page, {
      id: 'tut-02-dxf-export-preview',
      testName: 'tut-02-dxf-export-preview',
      fixture: 'fixtures/m2-layout-dxf/clean_cutouts.ecad',
      usedIn: LESSONS.l02,
    });
  });

  // ── Lesson 03 ────────────────────────────────────────────────────────────
  test('tut-03-3d-routed-splines', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.clean3dHarness);
    await waitFor3DReady(page);
    await page.locator('[data-viewport-toggle="3d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();
    await settleFrames(page, 300);

    const box = await page.locator('#canvas-3d').boundingBox();
    if (box) {
      const cx = box.x + box.width * 0.5;
      const cy = box.y + box.height * 0.5;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx - 110, cy - 30, { steps: 10 });
      await page.mouse.up();
    }

    await saveShot(page, {
      id: 'tut-03-3d-routed-splines',
      testName: 'tut-03-3d-routed-splines',
      fixture: 'fixtures/m2b-3d-splines/clean_3d_harness.ecad',
      usedIn: LESSONS.l03,
      delayMs: 380,
    });
  });

  test('tut-03-duct-fill-xray', async ({ page }) => {
    await waitFor3DReady(page);
    await page.locator('[data-viewport-toggle="3d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();
    const ductLens = page.locator('.lens-btn[data-lens="duct_fill"]');
    if ((await ductLens.getAttribute('aria-pressed')) !== 'true') {
      await ductLens.click();
    }
    await expect(ductLens).toHaveAttribute('aria-pressed', 'true');

    await saveShot(page, {
      id: 'tut-03-duct-fill-xray',
      testName: 'tut-03-duct-fill-xray',
      fixture: 'fixtures/reference-panel/sample.ecad',
      usedIn: LESSONS.l03,
      delayMs: 420,
    });
  });

  test('tut-03-wire-inspector-lock', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.undersizedFault);
    await waitFor3DReady(page);
    await expandProblemsDrawer(page);
    await expect(page.locator('tr[data-entity-row="W009"] .wire-lock-btn')).toHaveAttribute('aria-pressed', 'true');
    const selResp = page.waitForResponse(
      (r) => r.url().includes('/select?id=W009') && r.status() === 200,
    );
    await page.locator('#wire-table-wrap tr[data-entity-row="W009"] button[data-select-id="W009"]').first().click();
    await selResp;
    await expect(page.locator('#inspector-content')).toContainText('W009');

    await saveShot(page, {
      id: 'tut-03-wire-inspector-lock',
      testName: 'tut-03-wire-inspector-lock',
      fixture: 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad',
      usedIn: LESSONS.l03,
    });
  });

  // ── Lesson 04 ────────────────────────────────────────────────────────────
  test('tut-04-terminal-jumper-bar', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.multiLevelTb);
    await waitFor3DReady(page);
    await page.locator('button[data-tab="terminals"]').click();
    await expect(page.locator('#terminals-table-wrap')).toBeVisible();
    await page.locator('#terminals-table-wrap button[data-open-dialog="terminal-jumper-dialog"]').click();
    const dlg = page.locator('#terminal-jumper-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('select[name="strip_id"]').selectOption('TB_CTRL');
    await dlg.locator('input[name="from_pos"]').fill('1');
    await dlg.locator('input[name="to_pos"]').fill('2');
    await dlg.locator('input[name="level"]').fill('1');
    await dlg.locator('select[name="side"]').selectOption('external');
    await dlg.locator('select[name="spec_id"]').selectOption('SPEC-PHX-FBS-3-5');

    await saveShot(page, {
      id: 'tut-04-terminal-jumper-bar',
      testName: 'tut-04-terminal-jumper-bar',
      fixture: 'fixtures/m3-terminal-strips/multi_level_tb.ecad',
      usedIn: LESSONS.l04,
    });
  });

  test('tut-04-bench-wire-highlight', async ({ page }) => {
    await page.goto(`/bench?token=${encodeURIComponent(TOKEN)}&lang=en`);
    await expect(page.locator('#bench-minimap')).toBeVisible();
    await expect(page.locator('#bench-build-panel')).toBeVisible();
    const firstWireBtn = page.locator('.bench-wire-select[data-select-id]').first();
    const wireId = await firstWireBtn.getAttribute('data-select-id');
    expect(wireId).toBeTruthy();
    await firstWireBtn.click();
    await expect(page.locator('#bench-minimap')).toHaveAttribute('data-active-wire', wireId);
    await expect(page.locator('#bench-active-wire-card')).toContainText(wireId);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

    await saveShot(page, {
      id: 'tut-04-bench-wire-highlight',
      testName: 'tut-04-bench-wire-highlight',
      fixture: 'fixtures/reference-panel/sample.ecad',
      route: '/bench',
      usedIn: LESSONS.l04,
      delayMs: 320,
    });
  });

  // ── Lesson 05 ────────────────────────────────────────────────────────────
  test('tut-05-enclosure-tabs', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.dualCabinetIso);
    await expect(page.locator('.enclosure-item')).toHaveCount(2);
    await waitFor3DReady(page);
    await page.locator('.surface-btn[data-canvas-action="surface-backplate"]').click();
    await expect(page.locator('#canvas2d-enclosure-select')).toBeVisible();
    await page.locator('#canvas2d-enclosure-select').selectOption('CAB_CTRL');
    await waitForOobMutation(page, '/select?id=CAB_CTRL', async () => {
      await page.locator('.enclosure-item[data-select-id="CAB_CTRL"]').click();
    });
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    await saveShot(page, {
      id: 'tut-05-enclosure-tabs',
      testName: 'tut-05-enclosure-tabs',
      fixture: 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad',
      usedIn: LESSONS.l05,
      delayMs: 350,
    });
  });

  test('tut-05-emi-duct-segregation', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.dualCabinetViol);
    await waitFor3DReady(page);
    await page.locator('[data-canvas-action="fit-3d"]').click();
    const emiLens = page.locator('.lens-btn[data-lens="emi"]');
    if ((await emiLens.getAttribute('aria-pressed')) !== 'true') {
      await emiLens.click();
    }
    await expect(emiLens).toHaveAttribute('aria-pressed', 'true');
    await expandProblemsDrawer(page);
    await expect(page.locator('#problems-drawer-body')).toContainText('DUCT-002');

    await saveShot(page, {
      id: 'tut-05-emi-duct-segregation',
      testName: 'tut-05-emi-duct-segregation',
      fixture: 'fixtures/m3b-multi-panel/dual_cabinet_emi_violation.ecad',
      usedIn: LESSONS.l05,
      delayMs: 400,
    });
  });

  test('tut-05-interpanel-pull-list', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.dualCabinetIso);
    await waitFor3DReady(page);
    await page.locator('#btn-panel-menu').click();
    await page.locator('#btn-open-layout-manager').click();
    const dlg = page.locator('#layout-manager-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('.layout-tab-btn[data-layout-tab="interconnects"]').click();
    await expect(dlg.locator('.layout-tab-panel[data-layout-panel="interconnects"]')).toBeVisible();
    await expect(dlg).toContainText('CONDUIT_CTRL_24V');

    await saveShot(page, {
      id: 'tut-05-interpanel-pull-list',
      testName: 'tut-05-interpanel-pull-list',
      fixture: 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad',
      usedIn: LESSONS.l05,
    });
  });

  // ── Lesson 06 ────────────────────────────────────────────────────────────
  test('tut-06-cross-reference-jump', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.annotated4Sheet);
    await waitFor3DReady(page);
    await page.locator('#sidebar-tab-outline').click();
    await expect(page.locator('#outline-tree-list')).toBeVisible();
    await page.locator('.surface-btn[data-canvas-action="surface-schematic"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'schematic');

    const symJump = page
      .locator('#outline-tree-list .outline-sheet[data-sheet-id="S2"] .outline-item-btn[data-select-id]')
      .first();
    const targetTag = await symJump.getAttribute('data-select-id');
    expect(targetTag).toBeTruthy();
    const selResp = page.waitForResponse(
      (r) => r.url().includes(`/select?id=${encodeURIComponent(targetTag)}`) && r.status() === 200,
    );
    await symJump.click();
    await selResp;
    await expect(page.locator('#schematic-sheet-bar .sheet-tab-btn[data-schematic-jump-sheet="S2"]')).toHaveClass(/active/);
    await page.locator('[data-canvas-action="fit-2d"]').click();

    await saveShot(page, {
      id: 'tut-06-cross-reference-jump',
      testName: 'tut-06-cross-reference-jump',
      fixture: 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad',
      usedIn: LESSONS.l06,
      delayMs: 360,
    });
  });

  test('tut-06-symbol-wire-drafting', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.annotated4Sheet);
    await waitFor3DReady(page);
    await page.locator('.surface-btn[data-canvas-action="surface-schematic"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'schematic');
    await page.locator('[data-viewport-toggle="2d"]').click();
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-schematic-tool="wire"]').click();
    await expect(page.locator('[data-schematic-tool="wire"]')).toHaveAttribute('aria-pressed', 'true');

    await saveShot(page, {
      id: 'tut-06-symbol-wire-drafting',
      testName: 'tut-06-symbol-wire-drafting',
      fixture: 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad',
      usedIn: LESSONS.l06,
      delayMs: 360,
    });
  });

  // ── Lesson 07 ────────────────────────────────────────────────────────────
  test('tut-07-error-gate-blocked', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.undersizedFault);
    await waitFor3DReady(page);
    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-export-dialog').click();
    const dlg = page.locator('#export-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('#dl-drawing-package').click();
    await expect(page.locator('#export-dialog-error')).toBeVisible();

    await saveShot(page, {
      id: 'tut-07-error-gate-blocked',
      testName: 'tut-07-error-gate-blocked',
      fixture: 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad',
      usedIn: LESSONS.l07,
    });
  });

  test('tut-07-sccr-weakest-link', async ({ page }) => {
    await waitFor3DReady(page);
    await page.locator('#btn-footer-more').click();
    await waitForOobMutation(page, '/cmd/demo-fault', async () => {
      await page.locator('button[hx-post="/cmd/demo-fault"][hx-vals=\'{"fault":"missing_sccr"}\']').click();
    });
    await expandProblemsDrawer(page);
    await expect(page.locator('#problems-drawer-body')).toContainText('SCCR');
    await selectEntityAndWaitInspector(page, 'Q1').catch(async () => {
      const firstTag = await page.locator('#device-tree-wrap .tree-item[data-select-id]').first().getAttribute('data-select-id');
      if (firstTag) await selectEntityAndWaitInspector(page, firstTag);
    });

    await saveShot(page, {
      id: 'tut-07-sccr-weakest-link',
      testName: 'tut-07-sccr-weakest-link',
      fixture: 'fixtures/reference-panel/sample.ecad (missing_sccr demo fault)',
      usedIn: LESSONS.l07,
      delayMs: 320,
    });
  });

  test('tut-07-multilang-pdf-export', async ({ page }) => {
    await uploadFixture(page, EXTRA_FIXTURES.motorSizing);
    await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');
    await waitFor3DReady(page);
    await page.locator('#btn-file-menu').click();
    await page.locator('#btn-open-export-dialog').click();
    const dlg = page.locator('#export-dialog');
    await expect(dlg).toBeVisible();
    await dlg.locator('.export-cat-pill[data-export-cat-filter="drawings"]').click();
    await dlg.locator('#export-sel-drawing-package').selectOption('/export/drawing_package_pdf?pdf_lang=fr');
    await expect(dlg.locator('#dl-drawing-package')).toHaveAttribute('href', '/export/drawing_package_pdf?pdf_lang=fr');
    await expect(dlg.locator('.export-cat-section[data-export-cat="wires_bom"]')).toBeHidden();

    await saveShot(page, {
      id: 'tut-07-multilang-pdf-export',
      testName: 'tut-07-multilang-pdf-export',
      fixture: 'fixtures/m3c-ampacity-pdf/motor_sizing_panel.ecad',
      usedIn: LESSONS.l07,
    });
  });
});
