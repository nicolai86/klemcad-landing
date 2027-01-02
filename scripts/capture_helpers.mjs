import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '../../apps/ecad-web/e2e');
const require = createRequire(path.join(e2eDir, 'package.json'));
const { expect } = require('@playwright/test');

export const TOKEN = 'landing-screenshot-token';
export const LANDING_DIR = path.resolve(__dirname, '..');
export const ECAD_ROOT = path.resolve(__dirname, '../..');
export const PUBLIC_DIR = path.join(LANDING_DIR, 'public');
export const IMG_OUT_DIR = path.join(PUBLIC_DIR, 'images');
export const IMG_TUT_DIR = path.join(IMG_OUT_DIR, 'tutorial');
export const VIDEO_OUT_DIR = path.join(PUBLIC_DIR, 'videos/tutorial');
export const SCREENSHOT_JOBS_DIR = path.join(LANDING_DIR, 'test-results-screenshots/jobs');
export const VIDEO_JOBS_DIR = path.join(LANDING_DIR, 'test-results-videos/jobs');
export const RAW_VIDEO_DIR = path.join(LANDING_DIR, 'test-results-videos/raw');

export const FIXTURES = {
  reference: path.join(ECAD_ROOT, 'fixtures/reference-panel/sample.ecad'),
  doorInterference: path.join(ECAD_ROOT, 'fixtures/m2-layout-dxf/door_interference.ecad'),
  custom3dDir: path.join(ECAD_ROOT, 'fixtures/v1_0_0-custom-3d-models'),
  contactorStl: path.join(ECAD_ROOT, 'fixtures/v1_0_0-custom-3d-models/contactor.stl'),
  dinRailObj: path.join(ECAD_ROOT, 'fixtures/v1_0_0-custom-3d-models/din_rail_profile.obj'),
  slottedDuctStl: path.join(ECAD_ROOT, 'fixtures/v1_0_0-custom-3d-models/slotted_duct.stl'),
  enclosureObj: path.join(ECAD_ROOT, 'fixtures/v1_0_0-custom-3d-models/custom_enclosure.obj'),
  sampleLocalKlem: path.join(ECAD_ROOT, 'fixtures/v1_0_0-custom-3d-models/sample_local_models.klem'),
};

const cursorState = new WeakMap();

function getCursorPos(page) {
  let st = cursorState.get(page);
  if (!st) {
    st = { x: 720, y: 450 };
    cursorState.set(page, st);
  }
  return st;
}

export function ensureMediaDirs() {
  for (const dir of [IMG_OUT_DIR, IMG_TUT_DIR, VIDEO_OUT_DIR, SCREENSHOT_JOBS_DIR, VIDEO_JOBS_DIR, RAW_VIDEO_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function writeJsonAtomic(dir, id, payload) {
  fs.mkdirSync(dir, { recursive: true });
  const safeId = String(id).replace(/[^a-zA-Z0-9._-]/g, '_');
  const dest = path.join(dir, `${safeId}.json`);
  const tmp = `${dest}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, dest);
  return dest;
}

export function writeScreenshotJob(job) {
  return writeJsonAtomic(SCREENSHOT_JOBS_DIR, job.id, job);
}

export function writeVideoJob(job) {
  return writeJsonAtomic(VIDEO_JOBS_DIR, job.id, job);
}

export function trackPageErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

export async function dismissWelcomeIfVisible(page) {
  const welcome = page.locator('#welcome-dialog');
  if (await welcome.isVisible().catch(() => false)) {
    const startBtn = welcome.locator('#btn-welcome-start');
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click();
    } else {
      await page.keyboard.press('Escape');
    }
    await expect(welcome).toBeHidden();
  }
}

export async function waitForOobMutation(page, urlPart, trigger) {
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

export async function uploadFixture(page, filePath) {
  await waitForOobMutation(page, '/project/load', async () => {
    await page.locator('#ecad-file-input').setInputFiles(filePath);
  });
}

export async function settleFrames(page, ms = 320) {
  await page.evaluate(
    (delay) =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, delay))),
      ),
    ms,
  );
}

export async function waitFor3DReady(page) {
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

export async function fetchScene(page) {
  return page.evaluate(async () => {
    const r = await fetch('/api/scene', { cache: 'no-store' });
    if (!r.ok) throw new Error(`/api/scene failed: ${r.status}`);
    return r.json();
  });
}

export async function selectEntityAndWaitInspector(page, id) {
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/select?id=') && resp.status() === 200,
  );
  await page.evaluate((targetId) => {
    window.EcadBridge.selectEntity(targetId);
  }, id);
  await respPromise;
  await expect(page.locator('#inspector-content')).toHaveAttribute('data-selected-id', id);
}

/**
 * Installs a Top-Layer popover="manual" visual overlay (SVG pointer cursor,
 * amber click-ripple #f5a524, bottom-left keycap HUD) inside the recording
 * context only. A MutationObserver on dialog[open] re-promotes the popover
 * whenever a native .showModal() dialog opens so the cursor never hides behind
 * modal dialogs.
 */
export async function installVideoOverlay(context) {
  await context.addInitScript(() => {
    if (window.__klemVidOverlayInstalled) return;
    window.__klemVidOverlayInstalled = true;

    const mount = () => {
      if (document.getElementById('__klem_vid_overlay')) return;
      if (!document.body) return;

      const style = document.createElement('style');
      style.id = '__klem_vid_overlay_style';
      style.textContent = `
        #__klem_vid_overlay {
          position: fixed;
          inset: 0;
          width: 100vw;
          height: 100vh;
          max-width: none;
          max-height: none;
          margin: 0;
          padding: 0;
          border: 0;
          background: transparent;
          pointer-events: none;
          overflow: visible;
        }
        #__klem_vid_overlay::backdrop {
          background: transparent;
          pointer-events: none;
        }
        #__klem_vid_cursor {
          position: fixed;
          left: 0;
          top: 0;
          width: 28px;
          height: 28px;
          transform: translate3d(720px, 450px, 0);
          pointer-events: none;
          filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.55));
          will-change: transform;
        }
        .__klem_vid_ripple {
          position: fixed;
          width: 44px;
          height: 44px;
          margin-left: -22px;
          margin-top: -22px;
          border-radius: 999px;
          border: 3px solid #f5a524;
          background: rgba(245, 165, 36, 0.18);
          pointer-events: none;
          opacity: 0.95;
          transform: scale(0.35);
          animation: __klem_vid_ripple_anim 460ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes __klem_vid_ripple_anim {
          from { transform: scale(0.35); opacity: 0.95; }
          to { transform: scale(1.65); opacity: 0; }
        }
        #__klem_vid_keycap {
          position: fixed;
          left: 22px;
          bottom: 22px;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 8px 14px;
          border-radius: 10px;
          border: 1px solid rgba(245, 165, 36, 0.72);
          background: rgba(12, 16, 23, 0.90);
          color: #f8fafc;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 16px;
          font-weight: 700;
          letter-spacing: 0.03em;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
          opacity: 0;
          transform: translateY(6px);
          transition: opacity 140ms ease, transform 140ms ease;
          pointer-events: none;
        }
        #__klem_vid_keycap.is-visible {
          opacity: 1;
          transform: translateY(0);
        }
      `;
      document.head.appendChild(style);

      const overlay = document.createElement('div');
      overlay.id = '__klem_vid_overlay';
      overlay.setAttribute('popover', 'manual');
      overlay.setAttribute('aria-hidden', 'true');

      const ripples = document.createElement('div');
      ripples.id = '__klem_vid_ripples';
      overlay.appendChild(ripples);

      const cursor = document.createElement('div');
      cursor.id = '__klem_vid_cursor';
      cursor.innerHTML =
        '<svg viewBox="0 0 28 28" width="28" height="28" fill="none">' +
        '<path d="M5 3.5L22.5 14L14.2 15.6L11.2 23.5L5 3.5Z" fill="#ffffff" stroke="#0c1017" stroke-width="2" stroke-linejoin="round"/>' +
        '</svg>';
      overlay.appendChild(cursor);

      const keycap = document.createElement('div');
      keycap.id = '__klem_vid_keycap';
      overlay.appendChild(keycap);

      document.body.appendChild(overlay);

      let keyTimer = null;
      let promoting = false;

      const promote = () => {
        if (promoting) return;
        promoting = true;
        try {
          if (typeof overlay.hidePopover === 'function' && overlay.matches(':popover-open')) {
            overlay.hidePopover();
          }
          if (typeof overlay.showPopover === 'function') {
            overlay.showPopover();
          }
        } catch {
          // Ignore transient state errors during teardown.
        } finally {
          promoting = false;
        }
      };

      promote();

      const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.attributeName === 'open' && m.target.tagName === 'DIALOG') {
            promote();
            return;
          }
          if (m.type === 'childList') {
            for (const n of m.addedNodes) {
              if (n.nodeType === 1 && (n.tagName === 'DIALOG' || n.querySelector?.('dialog[open]'))) {
                promote();
                return;
              }
            }
          }
        }
      });
      mo.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['open'],
      });

      window.__klemVidOverlay = {
        move(x, y) {
          cursor.style.transform = `translate3d(${Math.round(x - 4)}px, ${Math.round(y - 3)}px, 0)`;
        },
        ripple(x, y) {
          promote();
          const ring = document.createElement('div');
          ring.className = '__klem_vid_ripple';
          ring.style.left = `${Math.round(x)}px`;
          ring.style.top = `${Math.round(y)}px`;
          ripples.appendChild(ring);
          setTimeout(() => ring.remove(), 520);
        },
        key(label) {
          promote();
          if (keyTimer) clearTimeout(keyTimer);
          keycap.textContent = label;
          keycap.classList.add('is-visible');
        },
        clearKey() {
          if (keyTimer) clearTimeout(keyTimer);
          keyTimer = null;
          keycap.classList.remove('is-visible');
        },
        promote,
      };
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mount, { once: true });
    } else {
      mount();
    }
    window.addEventListener('load', mount, { once: true });
  });
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export async function dwell(page, ms = 600) {
  await page.waitForTimeout(ms);
}

export async function smoothMove(page, targetX, targetY, durationMs = 400) {
  const st = getCursorPos(page);
  const startX = st.x;
  const startY = st.y;
  const stepMs = 20;
  const steps = Math.max(2, Math.round(durationMs / stepMs));
  for (let i = 1; i <= steps; i++) {
    const t = easeInOutCubic(i / steps);
    const x = startX + (targetX - startX) * t;
    const y = startY + (targetY - startY) * t;
    await page.mouse.move(x, y);
    await page.evaluate(
      ([px, py]) => window.__klemVidOverlay?.move(px, py),
      [x, y],
    );
    if (i < steps) await page.waitForTimeout(stepMs);
  }
  st.x = targetX;
  st.y = targetY;
}

export async function smoothClick(page, locator, { durationMs = 380, dwellAfterMs = 260 } = {}) {
  await locator.waitFor({ state: 'visible' });
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('smoothClick target has no visible boundingBox');
  }
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await smoothMove(page, cx, cy, durationMs);
  await page.evaluate(
    ([px, py]) => window.__klemVidOverlay?.ripple(px, py),
    [cx, cy],
  );
  await page.waitForTimeout(80);
  await locator.click();
  if (dwellAfterMs > 0) await dwell(page, dwellAfterMs);
}

export async function smoothDrag(page, x1, y1, x2, y2, durationMs = 900) {
  await smoothMove(page, x1, y1, 320);
  await page.evaluate(
    ([px, py]) => window.__klemVidOverlay?.ripple(px, py),
    [x1, y1],
  );
  await page.mouse.down();
  await smoothMove(page, x2, y2, durationMs);
  await page.mouse.up();
  await dwell(page, 280);
}

function formatKeyLabel(keys) {
  return String(keys)
    .replace(/ControlOrMeta/g, 'Ctrl')
    .replace(/Control/g, 'Ctrl')
    .replace(/Escape/g, 'Esc')
    .replace(/\+/g, ' + ')
    .replace(/\b([a-z])\b/g, (ch) => ch.toUpperCase());
}

export async function smoothPress(page, keys, { holdMs = 650, label } = {}) {
  const hud = label || formatKeyLabel(keys);
  await page.evaluate((text) => window.__klemVidOverlay?.key(text), hud);
  await page.waitForTimeout(200);
  await page.keyboard.press(keys);
  await page.waitForTimeout(holdMs);
  await page.evaluate(() => window.__klemVidOverlay?.clearKey());
}

export async function smoothFill(page, locator, text, { delayMs = 40, durationMs = 340 } = {}) {
  await smoothClick(page, locator, { durationMs, dwellAfterMs: 120 });
  await locator.fill('');
  await locator.pressSequentially(String(text), { delay: delayMs });
  await dwell(page, 220);
}

function buildAuthedUrl(route, baseURL, token) {
  const u = new URL(route, baseURL);
  if (u.origin === new URL(baseURL).origin) {
    if (!u.searchParams.has('token')) u.searchParams.set('token', token);
    if (!u.searchParams.has('lang')) u.searchParams.set('lang', 'en');
  }
  return u.toString();
}

/**
 * Records a clean, paced silent UI clip in a fresh 1440x900@1x Playwright
 * context AFTER running setupFn in a separate non-recording context.
 * Closes the recording context BEFORE calling video.saveAs() and writes an
 * atomic per-ID JSON sidecar for recapture-videos.sh.
 */
export async function recordClip(browser, opts, setupFn, actionFn) {
  const {
    id,
    title,
    testFile,
    fixture,
    route = '/',
    usedIn = [],
    baseURL,
    token = TOKEN,
    readyFn = waitFor3DReady,
    finalDwellMs = 1200,
  } = opts;

  if (!id || !baseURL) {
    throw new Error('recordClip requires opts.id and opts.baseURL');
  }
  ensureMediaDirs();

  // 1. Non-recording setup page (server-side reset + fixture upload).
  if (setupFn) {
    const setupCtx = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const setupPage = await setupCtx.newPage();
    try {
      await setupFn(setupPage, setupCtx.request);
    } finally {
      await setupCtx.close();
    }
  }

  // 2. Fresh recording context with Top-Layer cursor/ripple/keycap overlay.
  const recCtx = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    recordVideo: {
      dir: RAW_VIDEO_DIR,
      size: { width: 1440, height: 900 },
    },
  });
  await installVideoOverlay(recCtx);
  const page = await recCtx.newPage();
  const pageErrors = trackPageErrors(page);
  const video = page.video();
  const rawPath = path.join(RAW_VIDEO_DIR, `${id}.webm`);
  let failed = false;
  let actionDurationSec = 0;

  try {
    await page.goto(buildAuthedUrl(route, baseURL, token));
    await dismissWelcomeIfVisible(page);
    await readyFn(page);
    await page.evaluate(() => window.__klemVidOverlay?.promote());
    await dwell(page, 260);

    const tStart = performance.now();
    await actionFn(page);
    await dwell(page, finalDwellMs);

    // 1px cursor nudge + double rAF forces Chromium screencast to flush final frame.
    const st = getCursorPos(page);
    await page.mouse.move(st.x + 1, st.y);
    await page.mouse.move(st.x, st.y);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const tEnd = performance.now();
    actionDurationSec = Number(((tEnd - tStart) / 1000).toFixed(3));
    expect(pageErrors, `unexpected uncaught pageerror(s) during ${id}`).toEqual([]);
  } catch (err) {
    failed = true;
    throw err;
  } finally {
    await recCtx.close();
  }

  if (!failed && video) {
    await video.saveAs(rawPath);
    writeVideoJob({
      id,
      rawPath,
      actionDurationSec,
      title,
      testFile,
      fixture,
      route,
      usedIn,
    });
  }
}
