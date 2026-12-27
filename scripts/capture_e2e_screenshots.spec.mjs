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

const M4B_FIXTURE_ECAD = path.join(ECAD_ROOT, 'fixtures/m4b-drafting-annotations/annotated_panel_4sheet.ecad');
const DUAL_ISO_ECAD = path.join(ECAD_ROOT, 'fixtures/m3b-multi-panel/dual_cabinet_emi_isolated.ecad');

fs.mkdirSync(OUT_DIR, { recursive: true });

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

async function waitFor3DReady(page) {
  await page.waitForFunction(
    () =>
      window.EcadCanvas3D &&
      typeof window.EcadCanvas3D.getBackendName === 'function' &&
      window.EcadCanvas3D.getBackendName() !== 'initializing' &&
      Boolean(window.EcadCanvas3D.getScene()?.devices?.length),
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 350))),
      ),
  );
  const canvasStats = await page.evaluate(() => {
    const c = document.getElementById('canvas-3d');
    if (!c) return { ok: false, reason: 'missing canvas-3d' };
    const rect = c.getBoundingClientRect();
    const url = c.toDataURL('image/png');
    return {
      ok: rect.width > 50 && rect.height > 50 && c.width > 0 && c.height > 0 && url.length > 200,
      backend: window.EcadCanvas3D.getBackendName(),
      width: rect.width,
      height: rect.height,
    };
  });
  expect(canvasStats.ok, `canvas-3d must render non-empty pixels: ${JSON.stringify(canvasStats)}`).toBe(true);
}

test.describe('Landing Page Live UI E2E Screenshots', () => {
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

  test('1. Studio 2D Schematic + 3D Cabinet Split View', async ({ page }) => {
    await waitForOobMutation(page, '/project/load', async () => {
      await page.locator('#ecad-file-input').setInputFiles(M4B_FIXTURE_ECAD);
    });
    await expect(page.locator('#project-meta')).toContainText('M4b-Annotated-Motor-PLC-4Sheet');

    // Switch 2D pane to multi-sheet Schematic mode.
    await page.locator('.surface-btn[data-canvas-action="surface-schematic"]').click();
    await expect(page.locator('#viewport-2d-card')).toHaveAttribute('data-2d-mode', 'schematic');

    await waitFor3DReady(page);
    await page.locator('[data-canvas-action="fit-2d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    // Select a primary device so both 2D schematic, 3D cabinet, and Inspector highlight in sync.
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

    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))),
    );
    await page.screenshot({
      path: path.join(OUT_DIR, 'preview-studio-split-2d-3d.png'),
      type: 'png',
    });
  });

  test('2. Multi-Enclosure Component Routing & EMI Segregation', async ({ page }) => {
    await waitForOobMutation(page, '/project/load', async () => {
      await page.locator('#ecad-file-input').setInputFiles(DUAL_ISO_ECAD);
    });
    await expect(page.locator('.enclosure-item')).toHaveCount(2);
    await expect(page.locator('#problems-summary-counts')).toContainText('0 Errors');

    await waitFor3DReady(page);

    // Focus 3D viewport so both cabinets and the inter-panel EMI conduits fill the frame cleanly.
    await page.locator('[data-viewport-toggle="3d"]').click();
    await page.locator('[data-canvas-action="fit-3d"]').click();

    // Select a cross-cabinet wire (PLC1 -> VFD1) routed through the segregated inter-panel conduit.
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

    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 350)))),
    );
    await page.screenshot({
      path: path.join(OUT_DIR, 'preview-multi-cabinet-emi-xray.png'),
      type: 'png',
    });
  });

  test('3. Wireman Bench Mode (/bench) Assembly & Wire Checkoff', async ({ page, request }) => {
    await page.goto(`/bench?token=${encodeURIComponent(TOKEN)}&lang=en`);
    await expect(page.locator('#bench-minimap')).toBeVisible();
    await expect(page.locator('#bench-progress-badge')).toContainText('/ 36');

    // Pick the first 3 wires in visible top-of-page DOM order: check off #1 and #2, highlight #3.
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

      // Highlight the next wire right at the top of the bench checklist and keep the header in frame.
      await page.locator(`.bench-wire-select[data-select-id="${activeWire}"]`).click();
      await expect(page.locator('#bench-minimap')).toHaveAttribute('data-active-wire', activeWire);
      await expect(page.locator('#bench-active-wire-card')).toContainText(activeWire);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))),
      );
      await page.screenshot({
        path: path.join(OUT_DIR, 'preview-wireman-bench-mode.png'),
        type: 'png',
      });
    } finally {
      for (const wid of checkWires) {
        await request.post('/bench/check', {
          headers: { 'X-ECAD-Token': TOKEN, 'Content-Type': 'application/json' },
          data: { wire_id: wid, done: false },
        });
      }
    }
  });
});
