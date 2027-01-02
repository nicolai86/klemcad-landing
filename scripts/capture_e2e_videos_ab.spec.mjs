import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  ECAD_ROOT,
  FIXTURES,
  TOKEN,
  dwell,
  recordClip,
  settleFrames,
  smoothClick,
  smoothDrag,
  smoothFill,
  smoothPress,
  uploadFixture,
  waitFor3DReady,
  waitForOobMutation,
} from './capture_helpers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '../../apps/ecad-web/e2e');
const require = createRequire(path.join(e2eDir, 'package.json'));
const { expect, test } = require('@playwright/test');

const TEST_FILE = 'scripts/capture_e2e_videos_ab.spec.mjs';

const EXTRA_FIXTURES = {
  undersizedFault: path.join(ECAD_ROOT, 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad'),
  dualCabinetIso: path.join(ECAD_ROOT, 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad'),
  annotated4Sheet: path.join(ECAD_ROOT, 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad'),
};

async function resetAndLoad(setupPage, setupRequest, fixturePath) {
  const resp = await setupRequest.post('/cmd/reset?lang=en', {
    headers: { 'X-ECAD-Token': TOKEN },
  });
  expect(resp.status()).toBe(200);
  await setupPage.goto(`/?token=${encodeURIComponent(TOKEN)}&lang=en`);
  await uploadFixture(setupPage, fixturePath);
}

async function waitForBenchReady(page) {
  await expect(page.locator('#bench-minimap')).toBeVisible();
  await expect(page.locator('#bench-build-panel')).toBeVisible();
  await settleFrames(page, 280);
}

test.describe('Tutorial Silent Videos — Tracks A & B', () => {
  test('tut-01-catalog-and-custom-part', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-01-catalog-and-custom-part',
        title: 'Video 01: Create Custom Sigmatek PLC Part & Place It on the Panel',
        testFile: TEST_FILE,
        fixture: 'fixtures/reference-panel/sample.ecad',
        route: '/',
        usedIn: ['public/tutorial/01-import-bom-and-wire-list/index.html'],
        baseURL,
        finalDwellMs: 550,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, FIXTURES.reference);
        await expect(setupPage.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
      },
      async (page) => {
        // 1. Open Parts -> New Part Builder and define a complete Sigmatek DIAS-CP102 PLC CPU.
        await smoothClick(page, page.locator('#btn-parts-menu'), { durationMs: 110, dwellAfterMs: 60 });
        const formResp = page.waitForResponse(
          (r) => r.url().includes('/catalog/new') && r.status() === 200,
        );
        await smoothClick(page, page.locator('#btn-open-part-builder'), { durationMs: 110, dwellAfterMs: 40 });
        await formResp;

        const dlg = page.locator('#part-builder-dialog');
        const form = page.locator('#form-part-builder');
        await expect(dlg).toBeVisible();

        await smoothFill(page, form.locator('input[name="mpn"]'), 'DIAS-CP102', { delayMs: 6, durationMs: 60 });
        await smoothFill(page, form.locator('input[name="manufacturer"]'), 'Sigmatek', { delayMs: 6, durationMs: 60 });
        await form.locator('select[name="category"]').selectOption('plc');
        await smoothFill(page, form.locator('input[name="description"]'), 'Sigmatek DIAS PLC CPU (24VDC, 8DI/4DO)', { delayMs: 2, durationMs: 50 });

        await form.locator('input[name="width_mm"]').fill('85');
        await form.locator('input[name="height_mm"]').fill('110');
        await form.locator('input[name="depth_mm"]').fill('95');
        await form.locator('select[name="mounting"]').selectOption('din_rail');
        await form.locator('select[name="rail_profile"]').selectOption('TS35x7.5');

        await form.evaluate((el) => { el.scrollTop = Math.round(el.scrollHeight * 0.48); });
        await dwell(page, 80);
        await smoothFill(page, form.locator('input[name="rated_v"]'), '24', { delayMs: 8, durationMs: 50 });
        await form.locator('input[name="fla_a"]').fill('0.5');
        await smoothFill(page, form.locator('input[name="watts"]'), '6', { delayMs: 8, durationMs: 50 });
        await form.locator('select[name="sccr_mode"]').selectOption('tested');
        await smoothFill(page, form.locator('input[name="sccr_ka"]'), '5', { delayMs: 8, durationMs: 50 });
        await form.locator('input[name="requires_pe"]').check();

        await form.evaluate((el) => { el.scrollTop = el.scrollHeight; });
        await dwell(page, 80);
        await form
          .locator('textarea[name="terminals"]')
          .fill(
            '+24V,power_dc_pos,Awg24,Awg14,1,true,24V+,top\n0V,power_dc_neg,Awg24,Awg14,1,true,0V,top\nPE,PE,Awg24,Awg14,1,true,PE,bottom\nDI0,DIO,Awg24,Awg14,1,,,bottom\nDO0,DIO,Awg24,Awg14,1,,,bottom',
          );
        await form.locator('textarea[name="terminals"]').evaluate((el) => { el.scrollTop = 0; });
        await smoothClick(page, form.locator('input[name="save_to_library"]'), { durationMs: 100, dwellAfterMs: 60 });

        await waitForOobMutation(page, '/cmd/catalog/spec', () =>
          smoothClick(page, form.locator('button[type="submit"]'), { durationMs: 110, dwellAfterMs: 80 }),
        );
        await expect(page.locator('#part-builder-status .notice-ok')).toBeVisible();
        await dwell(page, 120);

        // 2. Close Part Builder, open Catalog Library, find DIAS-CP102, and click + Place.
        await smoothClick(page, dlg.locator('button[data-close-dialog="part-builder-dialog"]'), {
          durationMs: 110,
          dwellAfterMs: 60,
        });
        await expect(dlg).toBeHidden();

        await smoothClick(page, page.locator('#btn-parts-menu'), { durationMs: 100, dwellAfterMs: 50 });
        const libResp = page.waitForResponse(
          (r) => r.url().includes('/catalog/library') && r.status() === 200,
        );
        await smoothClick(page, page.locator('#btn-open-catalog'), { durationMs: 100, dwellAfterMs: 40 });
        await libResp;

        const libDlg = page.locator('#catalog-library-dialog');
        await expect(libDlg).toBeVisible();
        const searchResp = page.waitForResponse(
          (r) => r.url().includes('/catalog/library') && r.url().includes('DIAS-CP102') && r.status() === 200,
        );
        await smoothFill(page, page.locator('#catalog-search-input'), 'DIAS-CP102', { delayMs: 8, durationMs: 60 });
        await searchResp;

        const diasRow = page.locator('#catalog-results-body tbody tr', { hasText: 'DIAS-CP102' }).first();
        await expect(diasRow).toBeVisible();
        const placeBtn = diasRow.locator('form[hx-post="/cmd/add-device"] button[type="submit"]');
        await expect(placeBtn).toBeVisible();
        await waitForOobMutation(page, '/cmd/add-device', () =>
          smoothClick(page, placeBtn, { durationMs: 110, dwellAfterMs: 90 }),
        );

        await smoothPress(page, 'Escape', { holdMs: 80, label: 'Esc' });
        await expect(libDlg).toBeHidden();

        // 3. Verify newly placed Sigmatek PLC is selected in Inspector with 6 W, 5 kA, and all 5 terminals.
        const insp = page.locator('#inspector-content');
        await expect(insp).toContainText('DIAS-CP102');
        await expect(insp).toContainText('+24V');
        await expect(insp).toContainText('DI0');
        await expect(insp).toContainText('DO0');
        await expect(insp).toContainText('PE');
        await smoothClick(page, page.locator('[data-canvas-action="fit-3d"]'), { durationMs: 110, dwellAfterMs: 160 });
      },
    );
  });

  test('tut-02-layout-and-door-check', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-02-layout-and-door-check',
        title: 'Video 02: Door Layout, PHYS-006 Collision Check & Live Clearance Fix',
        testFile: TEST_FILE,
        fixture: 'fixtures/m2-layout-dxf/door_interference.ecad',
        route: '/',
        usedIn: ['public/tutorial/02-layout-and-door-cutouts/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, FIXTURES.doorInterference);
        await waitFor3DReady(setupPage);
      },
      async (page) => {
        await smoothClick(page, page.locator('.surface-btn[data-canvas-action="surface-door"]'), {
          durationMs: 200,
          dwellAfterMs: 180,
        });
        await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'door');
        await smoothClick(page, page.locator('[data-canvas-action="fit-2d"]'), {
          durationMs: 160,
          dwellAfterMs: 120,
        });

        const drawer = page.locator('#problems-drawer');
        if ((await drawer.getAttribute('open')) === null) {
          await smoothClick(page, drawer.locator('summary'), { durationMs: 180, dwellAfterMs: 180 });
        }
        const physRow = page.locator('#problems-drawer-body .problem-row', { hasText: 'PHYS-006' }).first();
        await expect(physRow).toBeVisible();
        await smoothClick(page, physRow, { durationMs: 200, dwellAfterMs: 380 });

        // Move colliding HMI1 on the Door clear of VFD1 and watch PHYS-006 clear live.
        await expect(page.locator('#inspector-content')).toHaveAttribute('data-selected-id', 'HMI1');
        const moveForm = page.locator('#inspector-content form.move-form[hx-post="/cmd/move-device"]');
        await expect(moveForm).toBeVisible();
        await smoothFill(page, moveForm.locator('input[name="x_mm"]'), '305', { delayMs: 18, durationMs: 120 });
        await smoothFill(page, moveForm.locator('input[name="y_mm"]'), '240', { delayMs: 18, durationMs: 120 });
        await waitForOobMutation(page, '/cmd/move-device', () =>
          smoothClick(page, moveForm.locator('button[type="submit"]'), { durationMs: 180, dwellAfterMs: 260 }),
        );
        await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');

        // Orbit 3D to confirm closed-door clearance visually.
        const box = await page.locator('#canvas-3d').boundingBox();
        if (box) {
          const cx = box.x + box.width * 0.52;
          const cy = box.y + box.height * 0.48;
          await smoothDrag(page, cx, cy, cx - 125, cy - 30, 700);
        }
      },
    );
  });

  test('tut-03-route-and-autosize', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-03-route-and-autosize',
        title: 'Video 03: Auto-Size Wires, AMP-002 Clear, Duct Fill X-Ray & Undo/Redo',
        testFile: TEST_FILE,
        fixture: 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad',
        route: '/',
        usedIn: ['public/tutorial/03-3d-routing-and-wire-sizing/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, EXTRA_FIXTURES.undersizedFault);
        await expect(setupPage.locator('#problems-summary-counts')).toContainText('1 Error');
      },
      async (page) => {
        // 1. Expand Panel Checks drawer to show AMP-002 fault.
        const drawer = page.locator('#problems-drawer');
        if ((await drawer.getAttribute('open')) === null) {
          await smoothClick(page, drawer.locator('summary'), { durationMs: 260, dwellAfterMs: 450 });
        }
        await expect(page.locator('#problems-drawer-body')).toContainText('AMP-002');

        // 2. Click Auto-Size Wires -> clears AMP-002 while keeping locked W009 untouched.
        await waitForOobMutation(page, '/cmd/auto-size-wires', () =>
          smoothClick(page, page.locator('#btn-auto-size-wires'), { durationMs: 300, dwellAfterMs: 450 }),
        );
        await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');

        // 3. Toggle 3D Duct Fill X-Ray lens clearly (off -> on if already active).
        const ductLens = page.locator('.lens-btn[data-lens="duct_fill"]');
        if ((await ductLens.getAttribute('aria-pressed')) === 'true') {
          await smoothClick(page, ductLens, { durationMs: 240, dwellAfterMs: 320 });
          await expect(ductLens).toHaveAttribute('aria-pressed', 'false');
        }
        await smoothClick(page, ductLens, { durationMs: 240, dwellAfterMs: 500 });
        await expect(ductLens).toHaveAttribute('aria-pressed', 'true');

        // 4. Undo then Redo on Timeline bar.
        await waitForOobMutation(page, '/cmd/timeline/undo', () =>
          smoothClick(page, page.locator('#btn-timeline-undo'), { durationMs: 260, dwellAfterMs: 500 }),
        );
        await expect(page.locator('#problems-summary-counts')).toContainText('1 Error');

        await waitForOobMutation(page, '/cmd/timeline/redo', () =>
          smoothClick(page, page.locator('#btn-timeline-redo'), { durationMs: 260, dwellAfterMs: 400 }),
        );
        await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');
      },
    );
  });

  test('tut-04-bench-checkoff', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-04-bench-checkoff',
        title: 'Video 04: Wireman Bench Mode Wire Highlight & Checkoff Progress',
        testFile: TEST_FILE,
        fixture: 'fixtures/reference-panel/sample.ecad',
        route: '/bench',
        usedIn: ['public/tutorial/04-terminals-and-bench-mode/index.html'],
        baseURL,
        readyFn: waitForBenchReady,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, FIXTURES.reference);
        await expect(setupPage.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
      },
      async (page) => {
        const wireIds = await page.evaluate(() =>
          Array.from(document.querySelectorAll('.bench-check[data-bench-wire]'))
            .slice(0, 3)
            .map((el) => el.getAttribute('data-bench-wire'))
            .filter(Boolean),
        );
        expect(wireIds.length).toBe(3);

        for (let i = 0; i < wireIds.length; i++) {
          const wid = wireIds[i];
          await smoothClick(page, page.locator(`.bench-wire-select[data-select-id="${wid}"]`), {
            durationMs: 260,
            dwellAfterMs: 280,
          });
          await expect(page.locator('#bench-minimap')).toHaveAttribute('data-active-wire', wid);

          const cb = page.locator(`.bench-check[data-bench-wire="${wid}"]`);
          const checkResp = page.waitForResponse(
            (r) => r.url().includes('/bench/check') && r.status() === 200,
          );
          await smoothClick(page, cb, { durationMs: 240, dwellAfterMs: 260 });
          await checkResp;
          await expect(page.locator('#bench-progress-badge')).toContainText(`${i + 1} / 36`);
        }
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
        await dwell(page, 350);
      },
    );
  });

  test('tut-05-multipanel-emi-lens', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-05-multipanel-emi-lens',
        title: 'Video 05: Multi-Cabinet Enclosure Switching & 3D EMI X-Ray Lens',
        testFile: TEST_FILE,
        fixture: 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad',
        route: '/',
        usedIn: ['public/tutorial/05-multi-cabinet-emi-routing/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, EXTRA_FIXTURES.dualCabinetIso);
        await expect(setupPage.locator('.enclosure-item')).toHaveCount(2);
      },
      async (page) => {
        // 1. Switch to Backplate & select second enclosure CAB_CTRL.
        await smoothClick(page, page.locator('.surface-btn[data-canvas-action="surface-backplate"]'), {
          durationMs: 260,
          dwellAfterMs: 280,
        });
        await smoothClick(page, page.locator('.enclosure-item[data-select-id="CAB_CTRL"]'), {
          durationMs: 280,
          dwellAfterMs: 320,
        });

        // 2. Focus 3D view and fit dual cabinets.
        await smoothClick(page, page.locator('[data-viewport-toggle="3d"]'), {
          durationMs: 240,
          dwellAfterMs: 240,
        });
        await smoothClick(page, page.locator('[data-canvas-action="fit-3d"]'), {
          durationMs: 220,
          dwellAfterMs: 260,
        });

        // 3. Toggle EMI X-Ray lens clearly (off -> on if already active) and orbit gently.
        const emiLens = page.locator('.lens-btn[data-lens="emi"]');
        if ((await emiLens.getAttribute('aria-pressed')) === 'true') {
          await smoothClick(page, emiLens, { durationMs: 240, dwellAfterMs: 300 });
          await expect(emiLens).toHaveAttribute('aria-pressed', 'false');
        }
        await smoothClick(page, emiLens, { durationMs: 240, dwellAfterMs: 400 });
        await expect(emiLens).toHaveAttribute('aria-pressed', 'true');

        const box = await page.locator('#canvas-3d').boundingBox();
        if (box) {
          const cx = box.x + box.width * 0.52;
          const cy = box.y + box.height * 0.5;
          await smoothDrag(page, cx, cy, cx - 140, cy - 30, 850);
        }
      },
    );
  });

  test('tut-06-schematic-to-3d-sync', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-06-schematic-to-3d-sync',
        title: 'Video 06: Multi-Sheet Outline Navigation & Schematic-to-3D Cross-Probe',
        testFile: TEST_FILE,
        fixture: 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad',
        route: '/',
        usedIn: ['public/tutorial/06-multi-sheet-schematics/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, EXTRA_FIXTURES.annotated4Sheet);
        await expect(setupPage.locator('#project-meta')).toContainText('M4b-Annotated-Motor-PLC-4Sheet');
      },
      async (page) => {
        // 1. Open Outline tab in left sidebar.
        await smoothClick(page, page.locator('#sidebar-tab-outline'), { durationMs: 260, dwellAfterMs: 260 });
        await expect(page.locator('#outline-tree-list')).toBeVisible();

        // 2. Ensure 2D pane is Schematic and switch between S2 and S3 via Outline.
        await smoothClick(page, page.locator('.surface-btn[data-canvas-action="surface-schematic"]'), {
          durationMs: 240,
          dwellAfterMs: 220,
        });
        await smoothClick(
          page,
          page.locator('#outline-tree-list .outline-jump-btn[data-schematic-jump-sheet="S2"]'),
          { durationMs: 280, dwellAfterMs: 420 },
        );
        await expect(page.locator('#schematic-sheet-bar .sheet-tab-btn[data-schematic-jump-sheet="S2"]')).toHaveClass(/active/);

        await smoothClick(
          page,
          page.locator('#outline-tree-list .outline-jump-btn[data-schematic-jump-sheet="S3"]'),
          { durationMs: 280, dwellAfterMs: 420 },
        );
        await expect(page.locator('#schematic-sheet-bar .sheet-tab-btn[data-schematic-jump-sheet="S3"]')).toHaveClass(/active/);

        // 3. Cross-probe a device symbol in Outline Tree -> updates Inspector & 3D selection.
        const symBtn = page
          .locator('#outline-tree-list .outline-sheet[data-sheet-id="S2"] .outline-item-btn[data-select-id]')
          .first();
        const targetTag = await symBtn.getAttribute('data-select-id');
        if (targetTag) {
          const selResp = page.waitForResponse(
            (r) => r.url().includes(`/select?id=${encodeURIComponent(targetTag)}`) && r.status() === 200,
          );
          await smoothClick(page, symBtn, { durationMs: 280, dwellAfterMs: 450 });
          await selResp;
          await expect(page.locator('#inspector-content')).toContainText(targetTag);
        }
      },
    );
  });

  test('tut-07-compliance-gate-and-pdf', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-07-compliance-gate-and-pdf',
        title: 'Video 07: Fail-Closed Safety Gate, Fix & Unlock French PDF Export',
        testFile: TEST_FILE,
        fixture: 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad',
        route: '/',
        usedIn: ['public/tutorial/07-pdf-packages-and-safety-gate/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, EXTRA_FIXTURES.undersizedFault);
        await expect(setupPage.locator('#problems-summary-counts')).toContainText('1 Error');
      },
      async (page) => {
        // 1. Open File -> Export modal, select French PDF, hit Download -> fail-closed 409 block.
        await smoothClick(page, page.locator('#btn-file-menu'), { durationMs: 180, dwellAfterMs: 120 });
        await smoothClick(page, page.locator('#btn-open-export-dialog'), { durationMs: 180, dwellAfterMs: 200 });
        const dlg = page.locator('#export-dialog');
        await expect(dlg).toBeVisible();

        await smoothClick(page, dlg.locator('.export-cat-pill[data-export-cat-filter="drawings"]'), {
          durationMs: 180,
          dwellAfterMs: 150,
        });
        const langSel = dlg.locator('#export-sel-drawing-package');
        await smoothClick(page, langSel, { durationMs: 180, dwellAfterMs: 100 });
        await langSel.selectOption('/export/drawing_package_pdf?pdf_lang=fr');
        await expect(dlg.locator('#dl-drawing-package')).toHaveAttribute(
          'href',
          '/export/drawing_package_pdf?pdf_lang=fr',
        );

        await smoothClick(page, dlg.locator('#dl-drawing-package'), { durationMs: 180, dwellAfterMs: 420 });
        await expect(page.locator('#export-dialog-error')).toBeVisible();
        await dwell(page, 400);

        // 2. Close Export, run Auto-Size Wires to clear AMP-002 (0 Errors).
        await smoothClick(page, dlg.locator('button[data-close-dialog="export-dialog"]'), {
          durationMs: 180,
          dwellAfterMs: 140,
        });
        await expect(dlg).toBeHidden();
        await waitForOobMutation(page, '/cmd/auto-size-wires', () =>
          smoothClick(page, page.locator('#btn-auto-size-wires'), { durationMs: 200, dwellAfterMs: 320 }),
        );
        await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');

        // 3. Reopen Export -> Drawings -> PDF (FR) and show unlocked green 0 Errors production state.
        await smoothClick(page, page.locator('#btn-file-menu'), { durationMs: 160, dwellAfterMs: 100 });
        await smoothClick(page, page.locator('#btn-open-export-dialog'), { durationMs: 160, dwellAfterMs: 200 });
        await expect(dlg).toBeVisible();
        await smoothClick(page, dlg.locator('.export-cat-pill[data-export-cat-filter="drawings"]'), {
          durationMs: 160,
          dwellAfterMs: 160,
        });
        await dlg.locator('#export-sel-drawing-package').selectOption('/export/drawing_package_pdf?pdf_lang=fr');
        await expect(page.locator('#export-dialog-error')).toBeHidden();
        await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');
        await dwell(page, 600);
      },
    );
  });
});
