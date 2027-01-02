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
        title: 'Video 01: Ctrl+K Catalog Search & New Custom Part Builder',
        testFile: TEST_FILE,
        fixture: 'fixtures/reference-panel/sample.ecad',
        route: '/',
        usedIn: ['public/tutorial/01-import-bom-and-wire-list/index.html'],
        baseURL,
        finalDwellMs: 900,
      },
      async (setupPage, setupRequest) => {
        await resetAndLoad(setupPage, setupRequest, FIXTURES.reference);
        await expect(setupPage.locator('#project-meta')).toContainText('RefPanel-480V-VFD-PLC');
      },
      async (page) => {
        await smoothPress(page, 'Control+k', { holdMs: 250, label: 'Ctrl + K' });
        const palette = page.locator('#cmd-palette');
        await expect(palette).toBeVisible();

        const search = page.locator('#palette-search');
        const searchResp = page.waitForResponse(
          (r) => r.url().includes('/catalog/search') && r.url().includes('QUINT4') && r.status() === 200,
        );
        await smoothFill(page, search, 'QUINT4', { delayMs: 35, durationMs: 200 });
        await searchResp;
        await expect(page.locator('#palette-results')).toContainText('QUINT4');
        await dwell(page, 250);

        const addBtn = page
          .locator('#palette-results form[hx-post="/cmd/catalog/add-starter"] button[type="submit"]')
          .first();
        if (await addBtn.isVisible().catch(() => false)) {
          await waitForOobMutation(page, '/cmd/catalog/add-starter', () =>
            smoothClick(page, addBtn, { durationMs: 240, dwellAfterMs: 220 }),
          );
          await expect(page.locator('#palette-status')).toBeVisible();
        }

        await smoothPress(page, 'Escape', { holdMs: 140, label: 'Esc' });
        if (await palette.isVisible().catch(() => false)) {
          await smoothPress(page, 'Escape', { holdMs: 140, label: 'Esc' });
        }
        await expect(palette).toBeHidden();

        await smoothClick(page, page.locator('#btn-parts-menu'), { durationMs: 240, dwellAfterMs: 180 });
        const formResp = page.waitForResponse(
          (r) => r.url().includes('/catalog/new') && r.status() === 200,
        );
        await smoothClick(page, page.locator('#btn-open-part-builder'), { durationMs: 220, dwellAfterMs: 120 });
        await formResp;

        const form = page.locator('#form-part-builder');
        await expect(page.locator('#part-builder-dialog')).toBeVisible();
        await smoothFill(page, form.locator('input[name="manufacturer"]'), 'Sigmatek', { delayMs: 28, durationMs: 180 });
        await smoothFill(page, form.locator('input[name="mpn"]'), 'DIAS-CP102', { delayMs: 28, durationMs: 180 });
        await smoothFill(page, form.locator('input[name="description"]'), 'Custom PLC CPU', { delayMs: 22, durationMs: 160 });

        await waitForOobMutation(page, '/cmd/catalog/spec', () =>
          smoothClick(page, form.locator('button[type="submit"]'), { durationMs: 240, dwellAfterMs: 180 }),
        );
        await expect(page.locator('#part-builder-status .notice-ok')).toBeVisible();
      },
    );
  });

  test('tut-02-layout-and-door-check', async ({ browser, baseURL }) => {
    await recordClip(
      browser,
      {
        id: 'tut-02-layout-and-door-check',
        title: 'Video 02: Door Layout, 3D Split View & PHYS-006 Collision Check',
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
          durationMs: 280,
          dwellAfterMs: 280,
        });
        await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'door');

        await smoothClick(page, page.locator('[data-canvas-action="fit-2d"]'), {
          durationMs: 220,
          dwellAfterMs: 180,
        });
        await smoothClick(page, page.locator('[data-canvas-action="fit-3d"]'), {
          durationMs: 220,
          dwellAfterMs: 220,
        });

        const drawer = page.locator('#problems-drawer');
        if ((await drawer.getAttribute('open')) === null) {
          await smoothClick(page, drawer.locator('summary'), { durationMs: 280, dwellAfterMs: 260 });
        }
        const physRow = page.locator('#problems-drawer-body .problem-row', { hasText: 'PHYS-006' }).first();
        await expect(physRow).toBeVisible();
        await smoothClick(page, physRow, { durationMs: 280, dwellAfterMs: 400 });

        const box = await page.locator('#canvas-3d').boundingBox();
        if (box) {
          const cx = box.x + box.width * 0.52;
          const cy = box.y + box.height * 0.48;
          await smoothDrag(page, cx, cy, cx - 120, cy - 35, 800);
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
        title: 'Video 07: Fail-Closed Safety Gate & Multilingual PDF Package Selector',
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
        // 1. Open File -> Export modal.
        await smoothClick(page, page.locator('#btn-file-menu'), { durationMs: 250, dwellAfterMs: 180 });
        await smoothClick(page, page.locator('#btn-open-export-dialog'), { durationMs: 250, dwellAfterMs: 300 });
        const dlg = page.locator('#export-dialog');
        await expect(dlg).toBeVisible();

        // 2. Filter to Drawings category, select French PDF language, then attempt production PDF.
        await smoothClick(page, dlg.locator('.export-cat-pill[data-export-cat-filter="drawings"]'), {
          durationMs: 240,
          dwellAfterMs: 220,
        });
        const langSel = dlg.locator('#export-sel-drawing-package');
        await smoothClick(page, langSel, { durationMs: 240, dwellAfterMs: 140 });
        await langSel.selectOption('/export/drawing_package_pdf?pdf_lang=fr');
        await expect(dlg.locator('#dl-drawing-package')).toHaveAttribute(
          'href',
          '/export/drawing_package_pdf?pdf_lang=fr',
        );
        await dwell(page, 320);

        // 3. Clicking Download with AMP-002 present triggers the fail-closed 409 alert banner.
        await smoothClick(page, dlg.locator('#dl-drawing-package'), { durationMs: 260, dwellAfterMs: 650 });
        await expect(page.locator('#export-dialog-error')).toBeVisible();
      },
    );
  });
});
