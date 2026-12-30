import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildLicenseEmailContent, createWorkerHandler } from '../src/index.mjs';
import {
  buildWranglerOAuthEnv,
  dnsContentMatches,
  formatCloudflareDnsContent,
  normalizeDnsFqdn,
  probeCloudflareWorkersPermission,
  resolveSigningKeypair,
  resolveTargetEnv,
  resolveWranglerCommand,
} from '../scripts/provision.mjs';
import {
  LICENSE_FILENAME,
  LICENSE_TOKEN_PREFIX,
  SKU_CATALOG,
  addUtcMonths,
  buildDeterministicLicensePayloadFromStripeSession,
  buildPermissionsForTier,
  bytesToHex,
  derivePublicKeyHex,
  generateOfflineKeyPair,
  signOfflineLicensePayload,
  verifyOfflineLicenseSignature,
} from '../src/license.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(WORKER_DIR, '..');

const TEXT_ENCODER = new TextEncoder();

async function signStripeWebhookHeader(rawBody, secret, timestampSec) {
  const key = await crypto.subtle.importKey(
    'raw',
    TEXT_ENCODER.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, TEXT_ENCODER.encode(`${timestampSec}.${rawBody}`))
  );
  return `t=${timestampSec},v1=${bytesToHex(mac)}`;
}

test('Ed25519 keygen, KLC1 signing, verification, and tamper rejection', async () => {
  const { privateKeyHex, publicKeyHex } = await generateOfflineKeyPair();
  const otherKeys = await generateOfflineKeyPair();
  assert.equal(privateKeyHex.length, 64);
  assert.equal(publicKeyHex.length, 64);
  assert.equal(await derivePublicKeyHex(privateKeyHex), publicKeyHex);

  const makerPayload = {
    schema_version: 1,
    license_id: 'lic_a1b2c3d4e5f6',
    holder_name: 'Northern Controls Ltd.',
    holder_email: 'controls@shop.ca',
    tier: 'maker',
    issued_at: '2026-12-26',
    upgrade_until: '2027-06-26',
    max_sheets: 1,
    max_components: 29,
    max_enclosures: 1,
    seats: 2,
    permissions: buildPermissionsForTier('maker'),
  };

  const { token } = await signOfflineLicensePayload(makerPayload, privateKeyHex);
  assert.ok(token.startsWith(`${LICENSE_TOKEN_PREFIX}.`));

  const verified = await verifyOfflineLicenseSignature(token, publicKeyHex);
  assert.deepEqual(verified, makerPayload);
  assert.equal('expires_at' in verified, false);

  // Wrong public key fails
  await assert.rejects(() => verifyOfflineLicenseSignature(token, otherKeys.publicKeyHex), /verification failed/);

  // Tampered payload fails
  const parts = token.split('.');
  const tamperedPayload = parts[1].slice(0, -1) + (parts[1].endsWith('A') ? 'B' : 'A');
  await assert.rejects(
    () => verifyOfflineLicenseSignature(`${parts[0]}.${tamperedPayload}.${parts[2]}`, publicKeyHex),
    /verification failed|Invalid/
  );

  // Malformed prefix fails
  await assert.rejects(
    () => verifyOfflineLicenseSignature(`BAD1.${parts[1]}.${parts[2]}`, publicKeyHex),
    /Malformed license token/
  );
});

test('addUtcMonths handles 6-month calendar arithmetic and month-end clamping', () => {
  assert.equal(addUtcMonths('2026-12-26', 6), '2027-06-26');
  assert.equal(addUtcMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addUtcMonths('2027-08-31', 6), '2028-02-29'); // leap year
  assert.equal(addUtcMonths('2026-01-31', 6), '2026-07-31');
});

test('GET /health and CORS preflight support klemcad.com and localhost', async () => {
  const { privateKeyHex, publicKeyHex } = await generateOfflineKeyPair();
  const worker = createWorkerHandler();
  const env = {
    KLEMCAD_OFFLINE_PRIVATE_KEY_HEX: privateKeyHex,
    KLEMCAD_OFFLINE_PUBLIC_KEY_HEX: publicKeyHex,
    STRIPE_SECRET_KEY: 'sk_test_mock',
    RESEND_API_KEY: 're_test_mock',
    SITE_ORIGIN: 'https://klemcad.com',
  };

  const preflight = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'OPTIONS',
      headers: { Origin: 'http://127.0.0.1:8080' },
    }),
    env
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:8080');

  const healthRes = await worker.fetch(
    new Request('https://license.klemcad.com/health', {
      method: 'GET',
      headers: { Origin: 'https://klemcad.com' },
    }),
    env
  );
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('Access-Control-Allow-Origin'), 'https://klemcad.com');
  const health = await healthRes.json();
  assert.deepEqual(health, {
    ok: true,
    service: 'klemcad-license-worker',
    publicKeyHex,
    stripeConfigured: true,
    resendConfigured: true,
  });
});

test('POST /checkout handles maker ($49), pro ($399), upgrade_pro ($350), and renewals with Ed25519 checks', async () => {
  const { privateKeyHex, publicKeyHex } = await generateOfflineKeyPair();
  const otherKeys = await generateOfflineKeyPair();

  const capturedStripeBodies = [];
  const worker = createWorkerHandler({
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
      assert.equal(init.method, 'POST');
      capturedStripeBodies.push(new URLSearchParams(init.body));
      return new Response(
        JSON.stringify({
          id: `cs_test_${capturedStripeBodies.length}`,
          url: `https://checkout.stripe.com/c/pay/cs_test_${capturedStripeBodies.length}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const env = {
    KLEMCAD_OFFLINE_PRIVATE_KEY_HEX: privateKeyHex,
    KLEMCAD_OFFLINE_PUBLIC_KEY_HEX: publicKeyHex,
    STRIPE_SECRET_KEY: 'sk_test_mock',
    STRIPE_PRICE_PRO: 'price_provisioned_pro_399',
    SITE_ORIGIN: 'https://klemcad.com',
  };

  // 1. Maker ($49 Founding Launch inline price_data fallback when STRIPE_PRICE_MAKER is unset)
  const makerRes = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://klemcad.com' },
      body: JSON.stringify({
        sku: 'maker',
        email: 'builder@panelshop.ca',
        name: 'Northern Controls Ltd.',
      }),
    }),
    env
  );
  assert.equal(makerRes.status, 200);
  const makerJson = await makerRes.json();
  assert.equal(makerJson.url, 'https://checkout.stripe.com/c/pay/cs_test_1');
  assert.equal(makerJson.checkoutUrl, 'https://checkout.stripe.com/c/pay/cs_test_1');
  assert.equal(makerJson.sessionId, 'cs_test_1');

  const makerForm = capturedStripeBodies[0];
  assert.equal(makerForm.get('mode'), 'payment');
  assert.equal(makerForm.get('customer_email'), 'builder@panelshop.ca');
  assert.equal(makerForm.get('line_items[0][price_data][unit_amount]'), '4900');
  assert.equal(makerForm.get('line_items[0][price_data][product_data][tax_code]'), 'txcd_10202003');
  assert.equal(makerForm.get('branding_settings[display_name]'), 'KlemCAD');
  assert.match(makerForm.get('custom_text[submit][message]') || '', /KlemCAD Maker.*6 months of free updates/i);
  assert.equal(
    makerForm.get('payment_intent_data[description]'),
    'KlemCAD Maker (Perpetual License, 6 Months Updates)'
  );
  assert.equal(makerForm.get('payment_intent_data[statement_descriptor_suffix]'), 'KLEMCAD');
  assert.equal(makerForm.get('metadata[sku]'), 'maker');
  assert.equal(makerForm.get('metadata[tier]'), 'maker');
  assert.equal(makerForm.get('metadata[shop_name]'), 'Northern Controls Ltd.');
  assert.equal(
    makerForm.get('success_url'),
    'https://klemcad.com/?claim_session_id={CHECKOUT_SESSION_ID}#pricing'
  );

  // 2. Pro Shop ($399 Founding Launch using provisioned STRIPE_PRICE_PRO + localhost returnUrl)
  const proRes = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:8080' },
      body: JSON.stringify({
        sku: 'pro',
        email: 'lead@panelshop.ca',
        name: 'Cascade Automation',
        returnUrl: 'http://localhost:8080',
      }),
    }),
    env
  );
  assert.equal(proRes.status, 200);
  const proForm = capturedStripeBodies[1];
  assert.equal(proForm.get('line_items[0][price]'), 'price_provisioned_pro_399');
  assert.equal(proForm.get('branding_settings[display_name]'), 'KlemCAD');
  assert.match(proForm.get('custom_text[submit][message]') || '', /KlemCAD Pro Shop.*6 months of free updates/i);
  assert.equal(
    proForm.get('payment_intent_data[description]'),
    'KlemCAD Pro Shop (Perpetual License, 6 Months Updates)'
  );
  assert.equal(
    proForm.get('success_url'),
    'http://localhost:8080/?claim_session_id={CHECKOUT_SESSION_ID}#pricing'
  );

  // Reject disallowed returnUrl origin
  const badOriginRes = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'pro', returnUrl: 'https://evil.example' }),
    }),
    env
  );
  assert.equal(badOriginRes.status, 400);

  // Mint valid maker and pro tokens for upgrade/renewal checks
  const { token: validMakerToken } = await signOfflineLicensePayload(
    {
      schema_version: 1,
      license_id: 'lic_existing1234',
      holder_name: 'Northern Controls Ltd.',
      holder_email: 'builder@panelshop.ca',
      tier: 'maker',
      issued_at: '2026-12-26',
      upgrade_until: '2027-06-26',
      max_sheets: 1,
      max_components: 29,
      max_enclosures: 1,
      seats: 2,
      permissions: buildPermissionsForTier('maker'),
    },
    privateKeyHex
  );

  const { token: validProToken } = await signOfflineLicensePayload(
    {
      schema_version: 1,
      license_id: 'lic_pro99999999',
      holder_name: 'Cascade Automation',
      holder_email: 'lead@panelshop.ca',
      tier: 'pro',
      issued_at: '2026-12-26',
      upgrade_until: '2027-06-26',
      max_sheets: null,
      max_components: null,
      max_enclosures: null,
      seats: 3,
      permissions: buildPermissionsForTier('pro'),
    },
    privateKeyHex
  );

  const { token: wrongKeyMakerToken } = await signOfflineLicensePayload(
    {
      schema_version: 1,
      license_id: 'lic_forged',
      holder_name: 'Forged',
      holder_email: 'forged@shop.ca',
      tier: 'maker',
      issued_at: '2026-12-26',
      upgrade_until: '2027-06-26',
      max_sheets: 1,
      max_components: 29,
      max_enclosures: 1,
      seats: 2,
      permissions: buildPermissionsForTier('maker'),
    },
    otherKeys.privateKeyHex
  );

  // 3. upgrade_pro with valid maker token -> succeeds and preserves license_id in metadata
  const upgOkRes = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sku: 'upgrade_pro',
        existingLicenseToken: validMakerToken,
      }),
    }),
    env
  );
  assert.equal(upgOkRes.status, 200);
  const upgForm = capturedStripeBodies[2];
  assert.equal(upgForm.get('line_items[0][price_data][unit_amount]'), '35000');
  assert.equal(upgForm.get('metadata[license_id]'), 'lic_existing1234');
  assert.equal(upgForm.get('metadata[previous_upgrade_until]'), '2027-06-26');
  assert.equal(upgForm.get('metadata[tier]'), 'pro');

  // 4. upgrade_pro rejected when missing, signed by wrong key, or already pro
  for (const badToken of ['', wrongKeyMakerToken, validProToken]) {
    const badRes = await worker.fetch(
      new Request('https://license.klemcad.com/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sku: 'upgrade_pro',
          existingToken: badToken,
        }),
      }),
      env
    );
    assert.equal(badRes.status, 400);
  }

  // 5. renew_pro rejects maker token (400), accepts pro token (200)
  const badRenewPro = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'renew_pro', licenseKey: validMakerToken }),
    }),
    env
  );
  assert.equal(badRenewPro.status, 400);

  const okRenewPro = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'renew_pro', licenseKey: validProToken }),
    }),
    env
  );
  assert.equal(okRenewPro.status, 200);
  assert.equal(capturedStripeBodies[3].get('line_items[0][price_data][unit_amount]'), '29900');

  // 6. team (5+ seats, $1,999 one-time, 12 months upgrades + phone support)
  const teamRes = await worker.fetch(
    new Request('https://license.klemcad.com/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sku: 'team',
        name: 'Prairie Panel Builders',
        email: 'ops@prairiepanels.ca',
      }),
    }),
    env
  );
  assert.equal(teamRes.status, 200);
  assert.equal(capturedStripeBodies[4].get('line_items[0][price_data][unit_amount]'), '199900');
  assert.equal(capturedStripeBodies[4].get('metadata[product]'), 'klemcad');
  assert.equal(capturedStripeBodies[4].get('metadata[sku]'), 'team');
  assert.equal(capturedStripeBodies[4].get('metadata[tier]'), 'pro');

  const teamPayload = await buildDeterministicLicensePayloadFromStripeSession({
    id: 'cs_live_team_5plus_test',
    livemode: true,
    created: 1798243200, // 2026-12-26
    payment_status: 'paid',
    customer_email: 'ops@prairiepanels.ca',
    metadata: {
      sku: 'team',
      shop_name: 'Prairie Panel Builders',
    },
  });
  assert.equal(teamPayload.tier, 'pro');
  assert.equal(teamPayload.seats, 5);
  assert.equal(teamPayload.issued_at, '2026-12-26');
  assert.equal(teamPayload.upgrade_until, '2027-12-26');
  assert.equal(teamPayload.permissions.allowMcpServer, true);
});

test('GET /claim & POST /webhook/stripe mint identical deterministic klemcad.lic and send Resend attachment', async () => {
  const { privateKeyHex, publicKeyHex } = await generateOfflineKeyPair();
  const webhookSecret = 'whsec_test_deterministic_secret_12345';

  const mockPaidSession = {
    id: 'cs_live_a1B2c3D4e5F6g7H8',
    livemode: true,
    created: 1798243200, // 2026-12-26T00:00:00Z
    payment_status: 'paid',
    customer_email: 'controls@panelshop.ca',
    customer_details: {
      email: 'controls@panelshop.ca',
      name: 'Fallback Cardholder',
    },
    metadata: {
      product: 'klemcad',
      sku: 'pro',
      tier: 'pro',
      action: 'buy',
      shop_name: 'Northern Controls Ltd.',
      email: 'controls@panelshop.ca',
    },
  };

  let sessionPaid = false;
  const resendCalls = [];

  const worker = createWorkerHandler({
    nowSeconds: 1798243250,
    fetchImpl: async (url, init) => {
      if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/')) {
        return new Response(
          JSON.stringify({
            ...mockPaidSession,
            payment_status: sessionPaid ? 'paid' : 'unpaid',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://api.resend.com/emails') {
        resendCalls.push({ url, init, body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ id: 'email_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    },
  });

  const env = {
    KLEMCAD_OFFLINE_PRIVATE_KEY_HEX: privateKeyHex,
    KLEMCAD_OFFLINE_PUBLIC_KEY_HEX: publicKeyHex,
    STRIPE_SECRET_KEY: 'sk_test_mock',
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    RESEND_API_KEY: 're_test_mock',
    SITE_ORIGIN: 'https://klemcad.com',
    FROM_EMAIL: 'KlemCAD Licenses <licenses@klemcad.com>',
  };

  // 1. Pending payment returns 202
  const pendingRes = await worker.fetch(
    new Request(`https://license.klemcad.com/claim?session_id=${mockPaidSession.id}`),
    env
  );
  assert.equal(pendingRes.status, 202);
  const pendingJson = await pendingRes.json();
  assert.equal(pendingJson.status, 'pending');

  // 2. Paid session returns deterministic KLC1 signed token
  sessionPaid = true;
  const claimRes1 = await worker.fetch(
    new Request(`https://license.klemcad.com/claim?session_id=${mockPaidSession.id}`),
    env
  );
  assert.equal(claimRes1.status, 200);
  const claim1 = await claimRes1.json();
  assert.equal(claim1.ok, true);
  assert.equal(claim1.status, 'ready');
  assert.equal(claim1.filename, LICENSE_FILENAME);
  assert.equal(claim1.token, claim1.licenseKey);
  assert.ok(claim1.token.startsWith('KLC1.'));
  assert.equal(claim1.payload.schema_version, 1);
  assert.equal(claim1.payload.holder_name, 'Northern Controls Ltd.');
  assert.equal(claim1.payload.holder_email, 'controls@panelshop.ca');
  assert.equal(claim1.payload.tier, 'pro');
  assert.equal(claim1.payload.seats, 3);
  assert.equal(claim1.payload.max_sheets, null);
  assert.equal(claim1.payload.max_components, null);
  assert.equal(claim1.payload.issued_at, '2026-12-26');
  assert.equal(claim1.payload.upgrade_until, '2027-06-26');
  assert.equal('expires_at' in claim1.payload, false);

  // Verify token independently
  const verifiedPayload = await verifyOfflineLicenseSignature(claim1.token, publicKeyHex);
  assert.deepEqual(verifiedPayload, claim1.payload);

  // 3. ?download=1 returns attachment with identical token
  const downloadRes = await worker.fetch(
    new Request(`https://license.klemcad.com/claim?session_id=${mockPaidSession.id}&download=1`),
    env
  );
  assert.equal(downloadRes.status, 200);
  assert.equal(
    downloadRes.headers.get('Content-Disposition'),
    'attachment; filename="klemcad.lic"'
  );
  assert.match(downloadRes.headers.get('Content-Type') || '', /^text\/plain/);
  const downloadedToken = await downloadRes.text();
  assert.equal(downloadedToken, claim1.token);

  // 4. Webhook rejects bad signature & stale timestamp, accepts valid HMAC-SHA256 and emails exact same token
  const eventBody = JSON.stringify({
    id: 'evt_123',
    type: 'checkout.session.completed',
    data: { object: mockPaidSession },
  });

  const badSigRes = await worker.fetch(
    new Request('https://license.klemcad.com/webhook/stripe', {
      method: 'POST',
      headers: { 'Stripe-Signature': 't=1798243250,v1=deadbeef' },
      body: eventBody,
    }),
    env
  );
  assert.equal(badSigRes.status, 400);

  const staleSig = await signStripeWebhookHeader(eventBody, webhookSecret, 1798243250 - 600);
  const staleRes = await worker.fetch(
    new Request('https://license.klemcad.com/webhook/stripe', {
      method: 'POST',
      headers: { 'Stripe-Signature': staleSig },
      body: eventBody,
    }),
    env
  );
  assert.equal(staleRes.status, 400);

  const validSig = await signStripeWebhookHeader(eventBody, webhookSecret, 1798243245);
  const webhookRes = await worker.fetch(
    new Request('https://license.klemcad.com/webhook/stripe', {
      method: 'POST',
      headers: { 'Stripe-Signature': validSig },
      body: eventBody,
    }),
    env
  );
  assert.equal(webhookRes.status, 200);
  const webhookJson = await webhookRes.json();
  assert.equal(webhookJson.ok, true);
  assert.equal(webhookJson.emailed, true);

  assert.equal(resendCalls.length, 1);
  const sentEmail = resendCalls[0].body;
  assert.deepEqual(sentEmail.to, ['controls@panelshop.ca']);
  assert.deepEqual(sentEmail.bcc, ['contact@klemcad.com']);
  assert.equal(sentEmail.reply_to, 'contact@klemcad.com');
  assert.equal(sentEmail.from, 'KlemCAD Licenses <licenses@klemcad.com>');
  assert.equal(sentEmail.attachments.length, 1);
  assert.equal(sentEmail.attachments[0].filename, 'klemcad.lic');
  assert.ok(!/\u2014/.test(sentEmail.subject + sentEmail.text + sentEmail.html), 'no em-dashes in email');

  const attachedLicText = Buffer.from(sentEmail.attachments[0].content, 'base64').toString('utf8');
  assert.equal(attachedLicText, claim1.token);

  // 5. Renewal extends from max(previous_upgrade_until, issued_at) + 6 months
  const renewFutureSession = {
    id: 'cs_live_renew_future',
    livemode: true,
    created: 1798243200, // 2026-12-26
    payment_status: 'paid',
    customer_email: 'controls@panelshop.ca',
    metadata: {
      product: 'klemcad',
      sku: 'renew_maker',
      license_id: 'lic_existing1234',
      shop_name: 'Northern Controls Ltd.',
      previous_upgrade_until: '2027-06-26',
    },
  };
  const workerRenew = createWorkerHandler({
    fetchImpl: async () =>
      new Response(JSON.stringify(renewFutureSession), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  const renewRes = await workerRenew.fetch(
    new Request('https://license.klemcad.com/claim?session_id=cs_live_renew_future'),
    env
  );
  assert.equal(renewRes.status, 200);
  const renewJson = await renewRes.json();
  assert.equal(renewJson.payload.license_id, 'lic_existing1234');
  assert.equal(renewJson.payload.tier, 'maker');
  assert.equal(renewJson.payload.max_sheets, 1);
  assert.equal(renewJson.payload.max_components, 29);
  assert.equal(renewJson.payload.upgrade_until, '2027-12-26');

  // 6. Renewal after an expired window starts a fresh 6-month window from issued_at (no back-billing)
  const renewExpiredSession = {
    id: 'cs_live_renew_expired',
    livemode: true,
    created: 1798243200, // 2026-12-26
    payment_status: 'paid',
    customer_email: 'controls@panelshop.ca',
    metadata: {
      product: 'klemcad',
      sku: 'renew_pro',
      license_id: 'lic_pro99999999',
      shop_name: 'Northern Controls Ltd.',
      previous_upgrade_until: '2025-06-01',
    },
  };
  const workerRenewExpired = createWorkerHandler({
    fetchImpl: async () =>
      new Response(JSON.stringify(renewExpiredSession), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  const renewExpiredRes = await workerRenewExpired.fetch(
    new Request('https://license.klemcad.com/claim?session_id=cs_live_renew_expired'),
    env
  );
  assert.equal(renewExpiredRes.status, 200);
  const renewExpiredJson = await renewExpiredRes.json();
  assert.equal(renewExpiredJson.payload.license_id, 'lic_pro99999999');
  assert.equal(renewExpiredJson.payload.tier, 'pro');
  assert.equal(renewExpiredJson.payload.issued_at, '2026-12-26');
  assert.equal(renewExpiredJson.payload.upgrade_until, '2027-06-26');
});

test('License email copy has zero em-dashes and references klemcad.lic paths', () => {
  const { subject, text, html } = buildLicenseEmailContent({
    payload: {
      holder_name: 'Northern Controls Ltd.',
      upgrade_until: '2027-06-26',
      seats: 3,
    },
    token: 'KLC1.abc.def',
    skuDef: SKU_CATALOG.pro,
    sessionId: 'cs_live_123',
    siteOrigin: 'https://klemcad.com',
  });
  const combined = `${subject}\n${text}\n${html}`;
  assert.ok(!/\u2014|\x26mdash;|\x26#8212;/.test(combined), 'zero em-dashes');
  assert.ok(combined.includes('klemcad.lic'));
  assert.ok(combined.includes('contact@klemcad.com'));
  assert.ok(combined.includes('12560 Dome Creek Road, Dome Creek, BC V0J 1H0, Canada'));
  assert.ok(combined.includes('https://klemcad.com/?claim_session_id=cs_live_123#pricing'));
  assert.ok(!combined.includes('stripe_env=test'));

  const testEmail = buildLicenseEmailContent({
    payload: {
      holder_name: 'Test Shop',
      upgrade_until: '2027-06-26',
      seats: 3,
    },
    token: 'KLC1.abc.def',
    skuDef: SKU_CATALOG.pro,
    sessionId: 'cs_test_999',
    siteOrigin: 'https://klemcad.com',
    isTestMode: true,
  });
  assert.ok(testEmail.text.includes('https://klemcad.com/?stripe_env=test&claim_session_id=cs_test_999#pricing'));
  assert.ok(testEmail.html.includes('https://klemcad.com/?stripe_env=test&amp;claim_session_id=cs_test_999#pricing'));
});

test('Provisioner DNS helpers handle Resend relative names and RFC 1035 255-char DKIM TXT chunking', () => {
  assert.equal(normalizeDnsFqdn('send', 'klemcad.com'), 'send.klemcad.com');
  assert.equal(
    normalizeDnsFqdn('resend._domainkey', 'klemcad.com'),
    'resend._domainkey.klemcad.com'
  );
  assert.equal(normalizeDnsFqdn('@', 'klemcad.com'), 'klemcad.com');
  assert.equal(normalizeDnsFqdn('send.klemcad.com.', 'klemcad.com'), 'send.klemcad.com');

  const spf = 'v=spf1 include:amazonses.com ~all';
  assert.equal(formatCloudflareDnsContent('TXT', spf), `"${spf}"`);
  assert.equal(dnsContentMatches('TXT', `"${spf}"`, spf), true);

  const longDkim = 'p=' + 'A'.repeat(380);
  const formattedDkim = formatCloudflareDnsContent('TXT', longDkim);
  assert.match(formattedDkim, /^"[^"]{255}" "[^"]{127}"$/);
  assert.equal(dnsContentMatches('TXT', formattedDkim, longDkim), true);
});

test('resolveWranglerCommand uses npx --yes wrangler@^4 when node_modules is absent', () => {
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'klemcad-wrangler-cmd-'));
  try {
    const cmd = resolveWranglerCommand(emptyDir, {});
    assert.equal(cmd.bin, process.platform === 'win32' ? 'npx.cmd' : 'npx');
    assert.deepEqual(cmd.baseArgs, ['--yes', 'wrangler@^4']);

    const explicit = resolveWranglerCommand(emptyDir, { WRANGLER_BIN: '/custom/wrangler' });
    assert.deepEqual(explicit, { bin: '/custom/wrangler', baseArgs: [] });
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});

test('Step 4 Workers permission probe detects 403 DNS-only token and strips API tokens for Wrangler OAuth', async () => {
  const denied = await probeCloudflareWorkersPermission(
    'cf_dns_only_token',
    'acc_123',
    async () => new Response(JSON.stringify({ success: false }), { status: 403 })
  );
  assert.deepEqual(denied, { permitted: false, status: 403 });

  const allowed = await probeCloudflareWorkersPermission(
    'cf_full_token',
    'acc_123',
    async () => new Response(JSON.stringify({ success: true, result: [] }), { status: 200 })
  );
  assert.deepEqual(allowed, { permitted: true, status: 200 });

  const oauthEnv = buildWranglerOAuthEnv(
    {
      PATH: '/usr/bin',
      CLOUDFLARE_API_TOKEN: 'cf_dns_only_token',
      CF_API_TOKEN: 'cf_legacy_token',
      CLOUDFLARE_API_KEY: 'cf_global_key',
    },
    'acc_123'
  );
  assert.equal('CLOUDFLARE_API_TOKEN' in oauthEnv, false);
  assert.equal('CF_API_TOKEN' in oauthEnv, false);
  assert.equal('CLOUDFLARE_API_KEY' in oauthEnv, false);
  assert.equal(oauthEnv.CLOUDFLARE_ACCOUNT_ID, 'acc_123');
  assert.equal(oauthEnv.WRANGLER_SEND_METRICS, 'false');
});

test('Defense-in-depth: livemode=false / cs_test_ caps expires_at to +1h and test env isolates signing keys', async () => {
  const { privateKeyHex, publicKeyHex } = await generateOfflineKeyPair();

  const testSession = {
    id: 'cs_test_4242_card_checkout',
    livemode: false,
    created: 1798243200, // 2026-12-26T00:00:00Z
    payment_status: 'paid',
    customer_email: 'tester@shop.ca',
    success_url: 'https://klemcad.com/?stripe_env=test&claim_session_id={CHECKOUT_SESSION_ID}#pricing',
    metadata: {
      sku: 'pro',
      shop_name: 'Test Bench Shop',
    },
  };

  const worker = createWorkerHandler({
    fetchImpl: async () =>
      new Response(JSON.stringify(testSession), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  const baseEnv = {
    KLEMCAD_OFFLINE_PRIVATE_KEY_HEX: privateKeyHex,
    KLEMCAD_OFFLINE_PUBLIC_KEY_HEX: publicKeyHex,
    STRIPE_SECRET_KEY: 'sk_test_mock',
  };

  // Default behavior: test session is capped to session.created + 1 hour
  const cappedRes = await worker.fetch(
    new Request('https://license-test.klemcad.com/claim?session_id=cs_test_4242_card_checkout'),
    baseEnv
  );
  assert.equal(cappedRes.status, 200);
  const cappedJson = await cappedRes.json();
  assert.equal(cappedJson.payload.issued_at, '2026-12-26');
  assert.equal(cappedJson.payload.expires_at, '2026-12-26T01:00:00Z');

  // Explicit unit-test override omits expires_at
  const overrideRes = await worker.fetch(
    new Request('https://license-test.klemcad.com/claim?session_id=cs_test_4242_card_checkout'),
    { ...baseEnv, ALLOW_PERPETUAL_TEST_LICENSES: 'true' }
  );
  const overrideJson = await overrideRes.json();
  assert.equal('expires_at' in overrideJson.payload, false);

  // Target env resolution & cross-mode safety guards
  assert.equal(resolveTargetEnv({ explicitEnv: null, stripeSecretKey: 'sk_test_abc' }), 'test');
  assert.equal(resolveTargetEnv({ explicitEnv: null, stripeSecretKey: 'sk_live_abc' }), 'prod');
  assert.throws(() => resolveTargetEnv({ explicitEnv: 'prod', stripeSecretKey: 'sk_test_abc' }));
  assert.throws(() => resolveTargetEnv({ explicitEnv: 'test', stripeSecretKey: 'sk_live_abc' }));

  // Isolated signing-keypair-test.json never reuses signing-keypair.json
  const tmpCfg = fs.mkdtempSync(path.join(os.tmpdir(), 'klemcad-test-keys-'));
  try {
    const prodKey = await resolveSigningKeypair({
      configDir: tmpCfg,
      dryRun: false,
      rotateSigningKey: false,
      targetEnv: 'prod',
    });
    const testKey = await resolveSigningKeypair({
      configDir: tmpCfg,
      dryRun: false,
      rotateSigningKey: false,
      targetEnv: 'test',
    });
    assert.notEqual(testKey.publicKeyHex, prodKey.publicKeyHex);
    assert.equal(path.basename(testKey.keypairPath), 'signing-keypair-test.json');
    assert.equal(fs.existsSync(path.join(tmpCfg, 'signing-keypair-test.json')), true);
  } finally {
    fs.rmSync(tmpCfg, { recursive: true, force: true });
  }
});

test('./scripts/provision-licensing.sh --dry-run --skip-bundle exits 0 cleanly (prod and --env test)', () => {
  const tmpCfg = fs.mkdtempSync(path.join(os.tmpdir(), 'klemcad-prov-test-'));
  try {
    const res = spawnSync(
      path.join(REPO_ROOT, 'scripts', 'provision-licensing.sh'),
      ['--dry-run', '--skip-bundle'],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          KLEMCAD_CONFIG_DIR: tmpCfg,
        },
        encoding: 'utf8',
      }
    );
    assert.equal(
      res.status,
      0,
      `provision-licensing.sh --dry-run failed (${res.status}):\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`
    );
    assert.match(res.stdout, /KLEMCAD_OFFLINE_PUBLIC_KEY_HEX/);
    assert.match(res.stdout, /Dry run succeeded/);

    const testEnvRes = spawnSync(
      path.join(REPO_ROOT, 'scripts', 'provision-licensing.sh'),
      ['--dry-run', '--skip-bundle', '--env', 'test'],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          KLEMCAD_CONFIG_DIR: tmpCfg,
        },
        encoding: 'utf8',
      }
    );
    assert.equal(
      testEnvRes.status,
      0,
      `provision-licensing.sh --dry-run --env test failed:\n${testEnvRes.stderr}`
    );
    assert.match(testEnvRes.stdout, /license-test\.klemcad\.com/);
    assert.match(testEnvRes.stdout, /skipping GitHub Actions secret sync in TEST environment/);
  } finally {
    fs.rmSync(tmpCfg, { recursive: true, force: true });
  }
});

test('Maker vs Pro Shop capability flags and quotas match M6d specification', async () => {
  const makerPayload = await buildDeterministicLicensePayloadFromStripeSession(
    {
      id: 'cs_live_maker_spec',
      livemode: true,
      created: 1798243200,
      customer_email: 'maker@shop.ca',
      metadata: { sku: 'maker', shop_name: 'Garage CNC' },
    },
    { allowPerpetualTestLicenses: true }
  );
  assert.equal(makerPayload.tier, 'maker');
  assert.equal(makerPayload.max_sheets, 1);
  assert.equal(makerPayload.max_components, 29);
  assert.equal(makerPayload.max_enclosures, 1);
  assert.equal(makerPayload.permissions.allowAutoPlace, false);
  assert.equal(makerPayload.permissions.allowEmiCrosstalk, false);
  assert.equal(makerPayload.permissions.allowMcpServer, false);

  const proPayload = await buildDeterministicLicensePayloadFromStripeSession(
    {
      id: 'cs_live_pro_spec',
      livemode: true,
      created: 1798243200,
      customer_email: 'pro@shop.ca',
      metadata: { sku: 'pro', shop_name: 'Pro Panel Shop' },
    },
    { allowPerpetualTestLicenses: true }
  );
  assert.equal(proPayload.tier, 'pro');
  assert.equal(proPayload.max_sheets, null);
  assert.equal(proPayload.max_components, null);
  assert.equal(proPayload.max_enclosures, null);
  assert.equal(proPayload.permissions.allowAutoPlace, true);
  assert.equal(proPayload.permissions.allowEmiCrosstalk, true);
  assert.equal(proPayload.permissions.allowMcpServer, true);
});

test('public/checkout.js ?stripe_env=test swaps worker origin, preserves return URLs, and decodes KLC1 tokens', async () => {
  await import('../../public/checkout.js');
  const helpers = globalThis.__KLEMCAD_CHECKOUT_HELPERS__;
  assert.ok(helpers, 'checkout.js helpers exported');

  // Default -> production worker, live public checkout enabled
  const defaultEnv = helpers.resolveLicenseEnv('');
  assert.deepEqual(
    { isTest: defaultEnv.isTest, checkoutEnabled: defaultEnv.checkoutEnabled, apiBase: defaultEnv.apiBase },
    { isTest: false, checkoutEnabled: true, apiBase: 'https://license.klemcad.com' }
  );

  // ?stripe_env=test -> Cloudflare test worker, test checkout enabled
  const testEnv = helpers.resolveLicenseEnv('?stripe_env=test');
  assert.deepEqual(
    { isTest: testEnv.isTest, checkoutEnabled: testEnv.checkoutEnabled, apiBase: testEnv.apiBase },
    { isTest: true, checkoutEnabled: true, apiBase: 'https://license-test.klemcad.com' }
  );

  // Checkout return URLs preserve ?stripe_env=test
  assert.deepEqual(helpers.buildCheckoutUrls('https://klemcad.com', '/', true), {
    successUrl: 'https://klemcad.com/?stripe_env=test&claim_session_id={CHECKOUT_SESSION_ID}#pricing',
    cancelUrl: 'https://klemcad.com/?stripe_env=test#pricing',
  });
  assert.deepEqual(helpers.buildCheckoutUrls('https://klemcad.com', '/', false), {
    successUrl: 'https://klemcad.com/?claim_session_id={CHECKOUT_SESSION_ID}#pricing',
    cancelUrl: 'https://klemcad.com/#pricing',
  });

  // Decodes a real worker-minted KLC1 token cleanly
  const { privateKeyHex } = await generateOfflineKeyPair();
  const { token } = await signOfflineLicensePayload(
    {
      schema_version: 1,
      license_id: 'lic_front123456',
      holder_name: 'Northern Controls Ltd.',
      holder_email: 'controls@panelshop.ca',
      tier: 'maker',
      issued_at: '2026-12-26',
      upgrade_until: '2027-06-26',
      max_sheets: 1,
      max_components: 29,
      max_enclosures: 1,
      seats: 2,
      permissions: buildPermissionsForTier('maker'),
    },
    privateKeyHex
  );
  const decoded = helpers.decodeKlemcadLicensePayload(token);
  assert.equal(decoded.holder_name, 'Northern Controls Ltd.');
  assert.equal(decoded.tier, 'maker');
  assert.equal(decoded.upgrade_until, '2027-06-26');
  assert.equal(helpers.decodeKlemcadLicensePayload('not-a-token'), null);
});

test('Shared Stripe account isolation: KlemCAD webhook ignores RotaryCAM sessions and /claim rejects them with 403', async () => {
  const { privateKeyHex, publicKeyHex } = await generateOfflineKeyPair();
  const webhookSecret = 'whsec_test_isolation_secret';

  const rotarycamSessions = [
    {
      id: 'cs_live_rotarycam_tagged',
      livemode: true,
      created: 1798243200,
      payment_status: 'paid',
      customer_email: 'welder@rotarycam.app',
      success_url: 'https://rotarycam.app/?claim_session_id={CHECKOUT_SESSION_ID}#pricing',
      metadata: { product: 'rotarycam', sku: 'pro', shop_name: 'Apex Fab' },
    },
    {
      id: 'cs_live_rotarycam_legacy',
      livemode: true,
      created: 1798243200,
      payment_status: 'paid',
      customer_email: 'welder@rotarycam.app',
      success_url: 'https://rotarycam.app/?claim_session_id={CHECKOUT_SESSION_ID}#pricing',
      metadata: { sku: 'pro', shop_name: 'Apex Fab' },
    },
  ];

  const resendCalls = [];
  const sessionById = new Map(rotarycamSessions.map((s) => [s.id, s]));
  const worker = createWorkerHandler({
    nowSeconds: 1798243250,
    fetchImpl: async (url) => {
      if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/')) {
        const sid = url.split('/').pop();
        return new Response(JSON.stringify(sessionById.get(sid)), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.resend.com/emails') {
        resendCalls.push(url);
        return new Response(JSON.stringify({ id: 'should_not_send' }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const env = {
    KLEMCAD_OFFLINE_PRIVATE_KEY_HEX: privateKeyHex,
    KLEMCAD_OFFLINE_PUBLIC_KEY_HEX: publicKeyHex,
    STRIPE_SECRET_KEY: 'sk_test_mock',
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    RESEND_API_KEY: 're_test_mock',
  };

  for (const foreignSession of rotarycamSessions) {
    const claimRes = await worker.fetch(
      new Request(`https://license.klemcad.com/claim?session_id=${foreignSession.id}`),
      env
    );
    assert.equal(claimRes.status, 403);

    const rawEvent = JSON.stringify({
      id: `evt_${foreignSession.id}`,
      type: 'checkout.session.completed',
      data: { object: foreignSession },
    });
    const ts = 1798243250;
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigHex = Buffer.from(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${rawEvent}`))
    ).toString('hex');

    const whRes = await worker.fetch(
      new Request('https://license.klemcad.com/webhook/stripe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': `t=${ts},v1=${sigHex}`,
        },
        body: rawEvent,
      }),
      env
    );
    assert.equal(whRes.status, 200);
    const whJson = await whRes.json();
    assert.equal(whJson.ignored, true);
    assert.equal(whJson.reason, 'product_mismatch');
  }
  assert.equal(resendCalls.length, 0);
});

test('Fail-closed SKU resolution: unknown/missing SKU never falls back to Pro on /claim or webhook', async () => {
  const { privateKeyHex, publicKeyHex } = await generateOfflineKeyPair();
  const webhookSecret = 'whsec_test_fail_closed_sku';

  const badSessions = [
    {
      id: 'cs_live_unmatched_amount',
      livemode: true,
      created: 1798243200,
      payment_status: 'paid',
      amount_subtotal: 500,
      amount_total: 500,
      customer_email: 'buyer@shop.ca',
      success_url: 'https://klemcad.com/?claim_session_id={CHECKOUT_SESSION_ID}#pricing',
      metadata: { product: 'klemcad' },
    },
    {
      id: 'cs_live_bogus_sku',
      livemode: true,
      created: 1798243200,
      payment_status: 'paid',
      amount_subtotal: 39900,
      amount_total: 39900,
      customer_email: 'buyer@shop.ca',
      success_url: 'https://klemcad.com/?claim_session_id={CHECKOUT_SESSION_ID}#pricing',
      metadata: { product: 'klemcad', sku: 'free_pro_bypass' },
    },
  ];

  for (const s of badSessions) {
    await assert.rejects(
      () => buildDeterministicLicensePayloadFromStripeSession(s),
      /Unable to resolve a valid KlemCAD license SKU/
    );
  }

  const resendCalls = [];
  const sessionById = new Map(badSessions.map((s) => [s.id, s]));
  const worker = createWorkerHandler({
    nowSeconds: 1798243250,
    fetchImpl: async (url) => {
      if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/')) {
        const sid = url.split('/').pop();
        return new Response(JSON.stringify(sessionById.get(sid)), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.resend.com/emails') {
        resendCalls.push(url);
        return new Response(JSON.stringify({ id: 'should_not_send' }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const env = {
    KLEMCAD_OFFLINE_PRIVATE_KEY_HEX: privateKeyHex,
    KLEMCAD_OFFLINE_PUBLIC_KEY_HEX: publicKeyHex,
    STRIPE_SECRET_KEY: 'sk_test_mock',
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    RESEND_API_KEY: 're_test_mock',
  };

  for (const s of badSessions) {
    const claimRes = await worker.fetch(
      new Request(`https://license.klemcad.com/claim?session_id=${s.id}`),
      env
    );
    assert.equal(claimRes.status, 403);
    const claimJson = await claimRes.json();
    assert.equal(claimJson.ok, false);
    assert.equal(claimJson.token, undefined);

    const rawEvent = JSON.stringify({
      id: `evt_${s.id}`,
      type: 'checkout.session.completed',
      data: { object: s },
    });
    const ts = 1798243250;
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(webhookSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sigHex = Buffer.from(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ts}.${rawEvent}`))
    ).toString('hex');

    const whRes = await worker.fetch(
      new Request('https://license.klemcad.com/webhook/stripe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': `t=${ts},v1=${sigHex}`,
        },
        body: rawEvent,
      }),
      env
    );
    assert.equal(whRes.status, 200);
    const whJson = await whRes.json();
    assert.equal(whJson.ignored, true);
    assert.equal(whJson.reason, 'unknown_sku');
  }
  assert.equal(resendCalls.length, 0);
});
