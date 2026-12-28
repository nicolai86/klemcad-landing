import crypto from 'node:crypto';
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
  testMatch: /capture_e2e_screenshots\.spec\.mjs/,
  workers: 1,
  fullyParallel: false,
  timeout: 45_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL,
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `${quoteArg(webBin)} -addr 127.0.0.1:${port} -worker ${quoteArg(workerBin)} -token ${quoteArg(token)} -worker-idle-ttl 5s`,
    url: `${baseURL}/health`,
    reuseExistingServer: false,
    timeout: 20_000,
    env: {
      ...process.env,
      KLEMCAD_NO_PERSIST: '1',
      KLEMCAD_MODBUS_ALLOW_LOOPBACK: '1',
      KLEMCAD_TEST_PUBLIC_KEY_HEX: testPubHex,
      KLEMCAD_LICENSE_TOKEN: testLicenseToken,
    },
  },
});
