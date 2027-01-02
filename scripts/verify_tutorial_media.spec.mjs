import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '../../apps/ecad-web/e2e');
const require = createRequire(path.join(e2eDir, 'package.json'));
const { expect, test } = require('@playwright/test');

const PUBLIC_DIR = path.resolve(__dirname, '../public');
const TUTORIAL_DIR = path.join(PUBLIC_DIR, 'tutorial');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.klem': 'text/plain; charset=utf-8',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let rel = urlPath.replace(/^\/+/, '');
      if (!rel || rel.endsWith('/')) rel += 'index.html';
      const full = path.resolve(PUBLIC_DIR, rel);
      if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const stat = fs.statSync(full);
      const ext = path.extname(full).toLowerCase();
      const ct = MIME[ext] || 'application/octet-stream';
      const range = req.headers.range;
      if (range && (ext === '.mp4' || ext === '.webm')) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(range);
        const start = m && m[1] ? parseInt(m[1], 10) : 0;
        const end = m && m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': ct,
        });
        fs.createReadStream(full, { start, end }).pipe(res);
        return;
      }
      res.writeHead(200, { 'Content-Type': ct, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('Verify landing #maker-vs-pro and all 17 tutorials (images, posters, video playback)', async ({ page }) => {
  test.setTimeout(120_000);
  const { server, url } = await startStaticServer();
  try {
    const failed404 = [];
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().startsWith(url)) {
        failed404.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. Verify landing page pricing comparison, zero overlap with pricing-subactions, & FAQs
    await page.goto(`${url}/`, { waitUntil: 'networkidle' });
    await expect(page.locator('#maker-vs-pro')).toBeVisible();
    await expect(page.locator('#maker-vs-pro')).toContainText('Sigmatek');
    await expect(page.locator('#faq')).toContainText('Sigmatek');
    // Force #pricing-checkout-subactions visible (as site.js does when Stripe checkout is live) and assert 0 overlap
    const overlapCheck = await page.evaluate(() => {
      const sub = document.getElementById('pricing-checkout-subactions');
      const jump = document.getElementById('maker-vs-pro-jump');
      const tbl = document.getElementById('maker-vs-pro');
      if (!sub || !jump || !tbl) return { ok: false, reason: 'missing elements' };
      sub.hidden = false;
      const rs = sub.getBoundingClientRect();
      const rj = jump.getBoundingClientRect();
      const rt = tbl.getBoundingClientRect();
      return {
        ok: rs.bottom <= rj.top + 0.5 && rj.bottom <= rt.top + 0.5,
        subBottom: rs.bottom,
        jumpTop: rj.top,
        jumpBottom: rj.bottom,
        tblTop: rt.top,
      };
    });
    expect(overlapCheck.ok, `Pricing subactions overlap detected: ${JSON.stringify(overlapCheck)}`).toBe(true);

    // 2. Verify all 17 tutorials load cleanly with every img & video valid
    const lessons = fs
      .readdirSync(TUTORIAL_DIR)
      .filter((d) => /^\d{2}-/.test(d) && fs.existsSync(path.join(TUTORIAL_DIR, d, 'index.html')))
      .sort();
    expect(lessons.length).toBe(17);

    let totalImgs = 0;
    let totalVideos = 0;

    for (const lesson of lessons) {
      await page.goto(`${url}/tutorial/${lesson}/`, { waitUntil: 'networkidle' });

      // Force eager check of all images on the lesson
      const imgResults = await page.evaluate(async () => {
        const imgs = Array.from(document.querySelectorAll('article img'));
        for (const img of imgs) {
          img.loading = 'eager';
          if (!img.complete) {
            await new Promise((r) => {
              img.addEventListener('load', r, { once: true });
              img.addEventListener('error', r, { once: true });
            });
          }
        }
        return imgs.map((i) => ({ src: i.getAttribute('src'), w: i.naturalWidth, h: i.naturalHeight }));
      });
      expect(imgResults.length, `${lesson} should have >= 3 images`).toBeGreaterThanOrEqual(3);
      for (const r of imgResults) {
        expect(r.w, `${lesson} image ${r.src} naturalWidth`).toBeGreaterThan(0);
      }
      totalImgs += imgResults.length;

      const videos = await page.evaluate(() =>
        Array.from(document.querySelectorAll('article video')).map((v) => ({
          poster: v.getAttribute('poster'),
          preload: v.getAttribute('preload'),
          muted: v.hasAttribute('muted'),
          playsinline: v.hasAttribute('playsinline'),
          sources: Array.from(v.querySelectorAll('source')).map((s) => s.getAttribute('src')),
        })),
      );
      expect(videos.length, `${lesson} should have >= 1 video`).toBeGreaterThanOrEqual(1);
      for (const v of videos) {
        expect(v.preload).toBe('none');
        expect(v.muted).toBe(true);
        expect(v.playsinline).toBe(true);
        expect(v.sources.length).toBe(2);
        const posterRes = await page.request.get(`${url}${v.poster}`);
        expect(posterRes.status(), `poster ${v.poster}`).toBe(200);
        for (const src of v.sources) {
          const srcRes = await page.request.head(`${url}${src}`);
          expect(srcRes.status(), `source ${src}`).toBe(200);
        }
      }
      totalVideos += videos.length;
    }

    // 3. Verify real browser video decodability on Lesson 01 and Lesson 17
    for (const sampleLesson of ['01-import-bom-and-wire-list', '17-custom-3d-cad-models']) {
      await page.goto(`${url}/tutorial/${sampleLesson}/`, { waitUntil: 'networkidle' });
      const ready = await page.evaluate(async () => {
        const v = document.querySelector('article video');
        v.preload = 'auto';
        v.load();
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('video load timeout')), 10000);
          v.addEventListener('loadeddata', () => { clearTimeout(timer); resolve(); }, { once: true });
          v.addEventListener('error', () => { clearTimeout(timer); reject(new Error('video error')); }, { once: true });
        });
        return { readyState: v.readyState, videoWidth: v.videoWidth, videoHeight: v.videoHeight, duration: v.duration };
      });
      expect(ready.readyState).toBeGreaterThanOrEqual(2);
      expect(ready.videoWidth).toBe(1280);
      expect(ready.videoHeight).toBe(800);
      expect(ready.duration).toBeGreaterThan(3);
    }

    expect(failed404, `Unexpected 4xx/5xx responses: ${failed404.join(', ')}`).toEqual([]);
    console.log(`VERIFIED_ALL_17_TUTORIALS: imgs=${totalImgs}, videos=${totalVideos}`);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
