import fs from 'node:fs';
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
    fixture: 'catalog/starter/* (160 starter SKUs)',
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
];

const M4B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad');
const DUAL_ISO_ECAD = path.join(ECAD_ROOT, 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad');
const DOOR_INTERFERENCE_ECAD = path.join(ECAD_ROOT, 'fixtures/m2-layout-dxf/door_interference.ecad');
const UNDERSIZED_FAULT_ECAD = path.join(ECAD_ROOT, 'fixtures/m3c-ampacity-pdf/undersized_wire_fault.ecad');
const MOTOR_SIZING_ECAD = path.join(ECAD_ROOT, 'fixtures/m3c-ampacity-pdf/motor_sizing_panel.ecad');
const MULTI_LEVEL_TB_ECAD = path.join(ECAD_ROOT, 'fixtures/m3-terminal-strips/multi_level_tb.ecad');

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
    await expect(dialog).toContainText('160 SKUs');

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
});
