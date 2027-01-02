import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDir = path.resolve(__dirname, '../../apps/ecad-web/e2e');
const require = createRequire(path.join(e2eDir, 'package.json'));
const { defineConfig } = require('@playwright/test');

const port = 18766;
const baseURL = `http://127.0.0.1:${port}`;
const token = 'landing-screenshot-token';

const webBin =
  process.env.ECAD_WEB_BIN ||
  path.resolve(__dirname, '../../bazel-bin/apps/ecad-web/cmd/ecad-web/ecad-web_/ecad-web');
const workerBin =
  process.env.ECAD_WORKER_BIN ||
  path.resolve(__dirname, '../../bazel-bin/crates/ecad-worker/ecad-worker');

const quoteArg = (val) => JSON.stringify(val);

// Isolated temp HOME / XDG_CONFIG_HOME / KLEMCAD_LIBRARY_DIR so Lesson 17's
// "Save to My Component Library" never mutates the user's real ~/.config/KlemCAD.
const isolatedHome = path.join(os.tmpdir(), 'klemcad-landing-media-home');
const isolatedXdg = path.join(isolatedHome, '.config');
const isolatedLib = path.join(isolatedHome, 'library');
for (const dir of [isolatedHome, isolatedXdg, isolatedLib]) {
  fs.mkdirSync(dir, { recursive: true });
}

// Mint an ephemeral test Pro Shop Ed25519 license for dev ecad-web captures so all Pro features are unlocked.
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const spki = publicKey.export({ type: 'spki', format: 'der' });
const testPubHex = spki.subarray(spki.length - 32).toString('hex');
const payloadB64 = Buffer.from(
  JSON.stringify({
    schema_version: 1,
    license_id: 'LIC-SCREENSHOT-PRO',
    holder_name: 'KlemCAD Demo Shop',
    holder_email: 'demo@klemcad.com',
    tier: 'pro',
    issued_at: '2026-01-01',
    upgrade_until: '2035-12-31',
  }),
  'utf8',
).toString('base64url');
const sigB64 = crypto
  .sign(null, Buffer.from(`KLC1.${payloadB64}`, 'utf8'), privateKey)
  .toString('base64url');
const testLicenseToken = `KLC1.${payloadB64}.${sigB64}`;

export default defineConfig({
  testDir: __dirname,
  workers: 1,
  fullyParallel: false,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL,
    channel: 'chrome',
    headless: true,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'screenshots',
      testMatch: /capture_e2e_screenshots.*\.spec\.mjs/,
      timeout: 45_000,
      outputDir: path.resolve(__dirname, '../test-results-screenshots/artifacts'),
      use: {
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      },
    },
    {
      name: 'videos',
      testMatch: /capture_e2e_videos.*\.spec\.mjs/,
      timeout: 90_000,
      outputDir: path.resolve(__dirname, '../test-results-videos/artifacts'),
      use: {
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
    {
      name: 'verify',
      testMatch: /verify_tutorial_media\.spec\.mjs/,
      timeout: 120_000,
      outputDir: path.resolve(__dirname, '../test-results-verify/artifacts'),
      use: {
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: {
    command: `${quoteArg(webBin)} -addr 127.0.0.1:${port} -worker ${quoteArg(workerBin)} -token ${quoteArg(token)} -worker-idle-ttl 5s`,
    url: `${baseURL}/health`,
    reuseExistingServer: false,
    timeout: 20_000,
    env: {
      ...process.env,
      HOME: isolatedHome,
      XDG_CONFIG_HOME: isolatedXdg,
      KLEMCAD_LIBRARY_DIR: isolatedLib,
      KLEMCAD_NO_PERSIST: '1',
      KLEMCAD_MODBUS_ALLOW_LOOPBACK: '1',
      KLEMCAD_TEST_PUBLIC_KEY_HEX: testPubHex,
      KLEMCAD_LICENSE_TOKEN: testLicenseToken,
    },
  },
});
