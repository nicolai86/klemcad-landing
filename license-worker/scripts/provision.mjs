#!/usr/bin/env node
// 1-command idempotent provisioning for KlemCAD's stateless licensing stack (npx-managed):
//   Step 1: Ed25519 signing keypair (~/.config/KlemCAD/signing-keypair.json) + GitHub Actions secrets
//   Step 2: Cloudflare Zone discovery + Resend domain (klemcad.com) DKIM/SPF/MX DNS upsert
//   Step 3: Stripe KlemCAD catalog (5 SKUs) + webhook endpoint (~/.config/KlemCAD/stripe-webhook.json)
//   Step 4: Cloudflare Worker deploy (license.klemcad.com) via npx wrangler + bulk secret upload
//   Step 5: Live /health readiness verification

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  SKU_CATALOG,
  STRIPE_SOFTWARE_TAX_CODE,
  derivePublicKeyHex,
  generateOfflineKeyPair,
  signOfflineLicensePayload,
  verifyOfflineLicenseSignature,
} from '../src/license.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(WORKER_DIR, '..');

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';
const STRIPE_API = 'https://api.stripe.com/v1';
const RESEND_API = 'https://api.resend.com';
const WRANGLER_NPX_PACKAGE = 'wrangler@^4';

export function resolveWranglerCommand(workerDir = WORKER_DIR, env = process.env) {
  const explicit = String(env?.WRANGLER_BIN || '').trim();
  if (explicit) {
    return { bin: explicit, baseArgs: [] };
  }
  const localBin = path.join(
    workerDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler'
  );
  if (fs.existsSync(localBin)) {
    return { bin: localBin, baseArgs: [] };
  }
  return {
    bin: process.platform === 'win32' ? 'npx.cmd' : 'npx',
    baseArgs: ['--yes', WRANGLER_NPX_PACKAGE],
  };
}

export function normalizeTargetEnv(rawEnv) {
  const clean = String(rawEnv || '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  if (clean === 'test' || clean === 'staging') return 'test';
  if (clean === 'prod' || clean === 'production' || clean === 'live') return 'prod';
  throw new Error(`Invalid --env "${rawEnv}". Expected "test" or "prod".`);
}

export function resolveTargetEnv({ explicitEnv, stripeSecretKey }) {
  const normExplicit = normalizeTargetEnv(explicitEnv);
  const key = String(stripeSecretKey || '').trim();
  const keyIsTest = key.startsWith('sk_test_') || key.startsWith('rk_test_');
  const keyIsLive = key.startsWith('sk_live_') || key.startsWith('rk_live_');

  if (normExplicit === 'prod' && keyIsTest) {
    throw new Error(
      'Refusing to deploy a Stripe TEST key (sk_test_...) to production (license.klemcad.com). Omit --env prod or pass --env test.'
    );
  }
  if (normExplicit === 'test' && keyIsLive) {
    throw new Error(
      'Refusing to deploy a Stripe LIVE key (sk_live_...) to staging (license-test.klemcad.com). Omit --env test or pass --env prod.'
    );
  }
  if (normExplicit) return normExplicit;
  if (keyIsTest) return 'test';
  return 'prod';
}

function parseArgs(argv) {
  const flags = {
    dryRun: false,
    skipBundle: false,
    rotateWebhook: false,
    rotateSigningKey: false,
    skipGh: false,
    wranglerLogin: false,
    env: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run' || arg === '-n') flags.dryRun = true;
    else if (arg === '--skip-bundle') flags.skipBundle = true;
    else if (arg === '--rotate-webhook') flags.rotateWebhook = true;
    else if (arg === '--rotate-signing-key') flags.rotateSigningKey = true;
    else if (arg === '--skip-gh') flags.skipGh = true;
    else if (arg === '--wrangler-login') flags.wranglerLogin = true;
    else if (arg === '--env' || arg === '-e') {
      flags.env = normalizeTargetEnv(argv[++i]);
    } else if (arg.startsWith('--env=')) {
      flags.env = normalizeTargetEnv(arg.slice('--env='.length));
    } else if (arg === '--help' || arg === '-h') flags.help = true;
    else {
      throw new Error(`Unknown flag "${arg}". Run with --help for usage.`);
    }
  }
  return flags;
}

function printHelp() {
  console.log(`KlemCAD Licensing Provisioner (npx-managed)

Usage:
  ./scripts/provision-licensing.sh [options]
  cd license-worker && npm run provision -- [options]

Options:
  --env <test|prod>     Target environment (auto-detected: sk_test_* -> test, sk_live_* -> prod)
  --dry-run             Validate keypair, bundle Worker via npx wrangler, and print planned API steps
  --skip-bundle         With --dry-run, skip invoking npx wrangler bundle check (useful offline)
  --wrangler-login      Force interactive \`npx wrangler login\` OAuth if CLOUDFLARE_API_TOKEN lacks Workers scope
  --rotate-webhook      Recreate the Stripe webhook endpoint and rotate STRIPE_WEBHOOK_SECRET
  --rotate-signing-key  Generate a brand-new Ed25519 keypair (overrides cached keypair)
  --skip-gh             Skip syncing KLEMCAD_OFFLINE_*_KEY_HEX to GitHub Actions secrets via gh
  -h, --help            Show this help message

Environment Variables:
  CLOUDFLARE_API_TOKEN  Required (Zone DNS:Edit + Workers Scripts:Edit + Workers Routes:Edit)
  STRIPE_SECRET_KEY     Required (sk_test_... deploys license-test.klemcad.com; sk_live_... deploys license.klemcad.com)
  RESEND_API_KEY        Optional (provisions klemcad.com DKIM/SPF/MX DNS & backup license emails)
  CLOUDFLARE_ACCOUNT_ID Optional (auto-discovered from Cloudflare zone/account API)
`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeSecureJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(tmpPath, 0o600);
  fs.renameSync(tmpPath, filePath);
  fs.chmodSync(filePath, 0o600);
}

function readJsonIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function readHexKeyFileIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}([0-9a-fA-F]{64})?$/.test(raw)) {
      return raw.toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveSigningKeypair({
  configDir,
  dryRun,
  rotateSigningKey,
  targetEnv = 'prod',
}) {
  const prodKeypairPath = path.join(configDir, 'signing-keypair.json');
  const cachedProd = readJsonIfExists(prodKeypairPath);
  const cachedProdPub = String(cachedProd?.publicKeyHex || cachedProd?.public_key_hex || '').trim();

  if (targetEnv === 'test') {
    const testKeypairPath = path.join(configDir, 'signing-keypair-test.json');
    if (!rotateSigningKey) {
      const envTestPriv = String(process.env.KLEMCAD_OFFLINE_TEST_PRIVATE_KEY_HEX || '').trim();
      if (envTestPriv) {
        const publicKeyHex = await derivePublicKeyHex(envTestPriv);
        if (cachedProdPub && publicKeyHex === cachedProdPub) {
          throw new Error(
            'Security guard: refusing to use production signing public key in TEST environment.'
          );
        }
        return {
          privateKeyHex: envTestPriv,
          publicKeyHex,
          source: 'env:KLEMCAD_OFFLINE_TEST_PRIVATE_KEY_HEX',
          keypairPath: testKeypairPath,
        };
      }

      const cached = readJsonIfExists(testKeypairPath);
      const cachedPriv = String(cached?.privateKeyHex || cached?.private_key_hex || '').trim();
      if (cachedPriv) {
        const publicKeyHex = await derivePublicKeyHex(cachedPriv);
        if (!cachedProdPub || publicKeyHex !== cachedProdPub) {
          return {
            privateKeyHex: cachedPriv,
            publicKeyHex,
            source: testKeypairPath,
            keypairPath: testKeypairPath,
          };
        }
      }
    }

    const generated = await generateOfflineKeyPair();
    if (!dryRun) {
      writeSecureJson(testKeypairPath, {
        privateKeyHex: generated.privateKeyHex,
        publicKeyHex: generated.publicKeyHex,
        environment: 'test',
        createdAt: new Date().toISOString(),
      });
    }
    return {
      privateKeyHex: generated.privateKeyHex,
      publicKeyHex: generated.publicKeyHex,
      source: dryRun
        ? `generated isolated TEST keypair in-memory (will save to ${testKeypairPath})`
        : `generated isolated TEST keypair -> ${testKeypairPath}`,
      keypairPath: testKeypairPath,
    };
  }

  const masterKeyPath = path.join(configDir, 'master_ed25519.key');

  if (!rotateSigningKey) {
    const envPriv = String(
      process.env.KLEMCAD_OFFLINE_PRIVATE_KEY_HEX || process.env.KLEMCAD_LICENSE_PRIVATE_KEY || ''
    ).trim();
    if (envPriv) {
      const publicKeyHex = await derivePublicKeyHex(envPriv);
      return {
        privateKeyHex: envPriv,
        publicKeyHex,
        source: 'env:KLEMCAD_OFFLINE_PRIVATE_KEY_HEX',
        keypairPath: prodKeypairPath,
      };
    }

    const cachedPriv = String(cachedProd?.privateKeyHex || cachedProd?.private_key_hex || '').trim();
    if (cachedPriv) {
      const publicKeyHex = await derivePublicKeyHex(cachedPriv);
      return {
        privateKeyHex: cachedPriv,
        publicKeyHex,
        source: prodKeypairPath,
        keypairPath: prodKeypairPath,
      };
    }

    const masterPriv = readHexKeyFileIfExists(masterKeyPath);
    if (masterPriv) {
      const publicKeyHex = await derivePublicKeyHex(masterPriv);
      if (!dryRun) {
        writeSecureJson(prodKeypairPath, {
          privateKeyHex: masterPriv,
          publicKeyHex,
          importedFrom: masterKeyPath,
          updatedAt: new Date().toISOString(),
        });
      }
      return {
        privateKeyHex: masterPriv,
        publicKeyHex,
        source: dryRun
          ? `${masterKeyPath} (will sync to ${prodKeypairPath})`
          : `${masterKeyPath} -> ${prodKeypairPath}`,
        keypairPath: prodKeypairPath,
      };
    }
  }

  const generated = await generateOfflineKeyPair();
  if (!dryRun) {
    writeSecureJson(prodKeypairPath, {
      privateKeyHex: generated.privateKeyHex,
      publicKeyHex: generated.publicKeyHex,
      createdAt: new Date().toISOString(),
    });
    const pubPath = path.join(configDir, 'master_ed25519.pub');
    if (!fs.existsSync(pubPath) || rotateSigningKey) {
      fs.writeFileSync(pubPath, `${generated.publicKeyHex}\n`, { mode: 0o644 });
    }
  }
  return {
    privateKeyHex: generated.privateKeyHex,
    publicKeyHex: generated.publicKeyHex,
    source: dryRun
      ? `generated in-memory (will save to ${prodKeypairPath})`
      : `generated -> ${prodKeypairPath}`,
    keypairPath: prodKeypairPath,
  };
}

function syncGitHubSecrets({ privateKeyHex, publicKeyHex, dryRun, skipGh, targetEnv = 'prod' }) {
  if (targetEnv === 'test') {
    console.log(
      '  * Security guard: skipping GitHub Actions secret sync in TEST environment (protects production signing keys)'
    );
    return;
  }
  if (skipGh) {
    console.log('  * Skipping GitHub Actions secret sync (--skip-gh)');
    return;
  }
  if (dryRun) {
    console.log(
      '  * [dry-run] Would check `gh auth status` and push KLEMCAD_OFFLINE_PRIVATE_KEY_HEX & KLEMCAD_OFFLINE_PUBLIC_KEY_HEX via `gh secret set`'
    );
    return;
  }

  const statusRes = spawnSync('gh', ['auth', 'status'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (statusRes.status !== 0) {
    console.log('  * `gh` CLI not authenticated; skipping GitHub Actions secret sync (non-fatal)');
    return;
  }

  for (const [name, value] of [
    ['KLEMCAD_OFFLINE_PRIVATE_KEY_HEX', privateKeyHex],
    ['KLEMCAD_OFFLINE_PUBLIC_KEY_HEX', publicKeyHex],
  ]) {
    const res = spawnSync('gh', ['secret', 'set', name], {
      cwd: REPO_ROOT,
      input: value,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (res.status === 0) {
      console.log(`  + Synced GitHub Actions secret: ${name}`);
    } else {
      const stderr = (res.stderr || '').trim();
      console.warn(`  ! Could not set GitHub secret ${name}: ${stderr || `exit ${res.status}`}`);
    }
  }
}

async function cfRequest(token, method, endpoint, body = undefined) {
  const res = await fetch(`${CLOUDFLARE_API}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const detail =
      data?.errors?.map((e) => `${e.code}: ${e.message}`).join('; ') || `HTTP ${res.status}`;
    throw new Error(`Cloudflare API ${method} ${endpoint} failed: ${detail}`);
  }
  return data.result;
}

async function resendRequest(apiKey, method, endpoint, body = undefined) {
  const res = await fetch(`${RESEND_API}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg = data?.message || data?.error || text || `HTTP ${res.status}`;
    throw new Error(`Resend API ${method} ${endpoint} failed: ${msg}`);
  }
  return data;
}

async function stripeRequest(secretKey, method, endpoint, formFields = undefined) {
  let body;
  const headers = {
    Authorization: `Bearer ${secretKey}`,
  };
  if (formFields !== undefined && method !== 'GET' && method !== 'DELETE') {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(formFields)) {
      if (v !== undefined && v !== null) {
        params.set(k, String(v));
      }
    }
    body = params.toString();
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }

  const res = await fetch(`${STRIPE_API}${endpoint}`, {
    method,
    headers,
    body,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Stripe API ${method} ${endpoint} failed: ${msg}`);
  }
  return data;
}

export function normalizeDnsFqdn(recordName, domainName) {
  const raw = String(recordName || '')
    .trim()
    .replace(/\.$/, '');
  if (!raw || raw === '@' || raw.toLowerCase() === domainName.toLowerCase()) {
    return domainName;
  }
  if (raw.toLowerCase().endsWith(`.${domainName.toLowerCase()}`)) {
    return raw;
  }
  return `${raw}.${domainName}`;
}

export function normalizeTxtValue(val) {
  const s = String(val || '').trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    const matches = [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)];
    if (matches.length > 0) {
      return matches.map((m) => m[1].replace(/\\"/g, '"')).join('');
    }
  }
  return s;
}

export function formatCloudflareDnsContent(type, rawValue) {
  const trimmed = String(rawValue || '').trim();
  if (type === 'TXT') {
    const unquoted = normalizeTxtValue(trimmed);
    // RFC 1035 / Cloudflare API v4: each quoted <character-string> in a TXT record has a 255-char max
    const chunks = [];
    for (let i = 0; i < unquoted.length; i += 255) {
      const part = unquoted.slice(i, i + 255).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      chunks.push(`"${part}"`);
    }
    return chunks.length > 0 ? chunks.join(' ') : '""';
  }
  return trimmed.replace(/\.$/, '');
}

export function dnsContentMatches(type, existingContent, desiredRawValue) {
  if (type === 'TXT') {
    return normalizeTxtValue(existingContent) === normalizeTxtValue(desiredRawValue);
  }
  return (
    String(existingContent || '')
      .trim()
      .replace(/\.$/, '')
      .toLowerCase() ===
    String(desiredRawValue || '')
      .trim()
      .replace(/\.$/, '')
      .toLowerCase()
  );
}

async function provisionCloudflareAndResend({
  cfToken,
  explicitAccountId,
  resendApiKey,
  domainName,
  dryRun,
}) {
  if (dryRun) {
    console.log(`  * [dry-run] Would query Cloudflare Zone ID for ${domainName}`);
    if (resendApiKey) {
      console.log(
        `  * [dry-run] Would ensure Resend domain "${domainName}", upsert DKIM/SPF/MX records into Cloudflare DNS, and trigger verification`
      );
    } else {
      console.log(
        `  * [dry-run] RESEND_API_KEY not set; Resend domain & DNS setup will be skipped unless exported`
      );
    }
    return { zoneId: 'dry-run-zone-id', accountId: explicitAccountId || 'dry-run-account-id' };
  }

  const zones = await cfRequest(cfToken, 'GET', `/zones?name=${encodeURIComponent(domainName)}`);
  if (!Array.isArray(zones) || zones.length === 0) {
    throw new Error(
      `Cloudflare zone "${domainName}" was not found or CLOUDFLARE_API_TOKEN lacks Zone:Read access for ${domainName}.`
    );
  }
  const zone = zones[0];
  const zoneId = zone.id;
  let accountId = explicitAccountId || zone?.account?.id || '';

  if (!accountId) {
    const accounts = await cfRequest(cfToken, 'GET', '/accounts');
    if (Array.isArray(accounts) && accounts.length > 0) {
      accountId = accounts[0].id;
    }
  }
  if (!accountId) {
    throw new Error(
      'Unable to auto-discover Cloudflare Account ID. Export CLOUDFLARE_ACCOUNT_ID and re-run.'
    );
  }

  console.log(`  + Cloudflare Zone: ${domainName} (${zoneId})`);
  console.log(`  + Cloudflare Account ID: ${accountId}`);

  if (!resendApiKey) {
    console.warn(
      '  ! RESEND_API_KEY is not set; skipping Resend email domain setup. Browser post-checkout download (/claim) works immediately; re-run with RESEND_API_KEY anytime to enable backup email delivery.'
    );
    return { zoneId, accountId, resendStatus: 'skipped' };
  }

  const listResp = await resendRequest(resendApiKey, 'GET', '/domains');
  const domains = Array.isArray(listResp?.data) ? listResp.data : [];
  let domainObj = domains.find(
    (d) => String(d?.name || '').toLowerCase() === domainName.toLowerCase()
  );

  await sleep(550); // Respect Resend 2 req/s rate limit
  if (domainObj) {
    domainObj = await resendRequest(resendApiKey, 'GET', `/domains/${domainObj.id}`);
    console.log(`  + Found existing Resend domain: ${domainName} (${domainObj.id}, status=${domainObj.status})`);
  } else {
    domainObj = await resendRequest(resendApiKey, 'POST', '/domains', { name: domainName });
    console.log(`  + Created Resend domain: ${domainName} (${domainObj.id})`);
  }

  const records = Array.isArray(domainObj?.records) ? domainObj.records : [];
  for (const rec of records) {
    const type = String(rec.type || '').toUpperCase();
    if (!type || !rec.value) continue;

    const fqdn = normalizeDnsFqdn(rec.name, domainName);
    const desiredContent = formatCloudflareDnsContent(type, rec.value);

    const existingList = await cfRequest(
      cfToken,
      'GET',
      `/zones/${zoneId}/dns_records?type=${encodeURIComponent(type)}&name=${encodeURIComponent(fqdn)}`
    );

    const exact = (existingList || []).find((r) => {
      if (!dnsContentMatches(type, r.content, rec.value)) return false;
      if (type === 'MX' && rec.priority != null && Number(r.priority) !== Number(rec.priority)) {
        return false;
      }
      return true;
    });

    if (exact) {
      console.log(`  + DNS ${type.padEnd(5)} ${fqdn} already up to date`);
      continue;
    }

    const dnsBody = {
      type,
      name: fqdn,
      content: desiredContent,
      ttl: 1, // Auto TTL in Cloudflare API
      proxied: false,
      ...(type === 'MX' && rec.priority != null ? { priority: Number(rec.priority) } : {}),
    };

    const updatable = (existingList || []).find((r) => {
      if (type === 'CNAME' || type === 'MX') return true;
      if (type === 'TXT') {
        const cleanExisting = normalizeTxtValue(r.content);
        if (fqdn.includes('_domainkey')) return true;
        if (cleanExisting.startsWith('v=spf1') && normalizeTxtValue(rec.value).startsWith('v=spf1')) {
          return true;
        }
      }
      return false;
    });

    if (updatable) {
      await cfRequest(cfToken, 'PATCH', `/zones/${zoneId}/dns_records/${updatable.id}`, dnsBody);
      console.log(`  + Updated DNS ${type.padEnd(5)} ${fqdn}`);
    } else {
      await cfRequest(cfToken, 'POST', `/zones/${zoneId}/dns_records`, dnsBody);
      console.log(`  + Created DNS ${type.padEnd(5)} ${fqdn}`);
    }
  }

  let resendStatus = String(domainObj?.status || 'pending');
  if (resendStatus !== 'verified') {
    await sleep(550);
    await resendRequest(resendApiKey, 'POST', `/domains/${domainObj.id}/verify`);
    resendStatus = 'verification_triggered';
    console.log(`  + Triggered Resend DNS verification for ${domainName}`);
  } else {
    console.log(`  + Resend domain ${domainName} is already verified`);
  }

  return { zoneId, accountId, resendStatus };
}

async function provisionStripeCatalogAndWebhook({
  stripeSecretKey,
  licenseHost,
  configDir,
  rotateWebhook,
  dryRun,
}) {
  const stripeMode =
    stripeSecretKey.startsWith('sk_live_') || stripeSecretKey.startsWith('rk_live_')
      ? 'live'
      : 'test';
  const webhookUrl = `https://${licenseHost}/webhook/stripe`;
  const webhookCachePath = path.join(configDir, 'stripe-webhook.json');

  if (dryRun) {
    for (const def of Object.values(SKU_CATALOG)) {
      console.log(
        `  * [dry-run] Would ensure Stripe product/price: ${def.sku.padEnd(12)} ($${(def.amountCents / 100).toFixed(2)} USD -> ${def.priceEnvVar})`
      );
    }
    console.log(
      `  * [dry-run] Would ensure Stripe webhook endpoint ${webhookUrl} [checkout.session.completed] and cache secret in ${webhookCachePath}`
    );
    return {
      stripeMode,
      priceIds: {
        STRIPE_PRICE_MAKER: 'price_dry_run_maker',
        STRIPE_PRICE_PRO: 'price_dry_run_pro',
        STRIPE_PRICE_TEAM: 'price_dry_run_team',
        STRIPE_PRICE_UPGRADE_PRO: 'price_dry_run_upgrade_pro',
        STRIPE_PRICE_RENEW_MAKER: 'price_dry_run_renew_maker',
        STRIPE_PRICE_RENEW_PRO: 'price_dry_run_renew_pro',
      },
      webhookId: 'we_dry_run',
      webhookSecret: 'whsec_dry_run',
    };
  }

  console.log(`  * Stripe mode: ${stripeMode.toUpperCase()}`);
  const productsResp = await stripeRequest(stripeSecretKey, 'GET', '/products?active=true&limit=100');
  const activeProducts = Array.isArray(productsResp?.data) ? productsResp.data : [];

  const priceIds = {};
  for (const def of Object.values(SKU_CATALOG)) {
    let product = activeProducts.find((p) => p?.metadata?.klemcad_sku === def.sku);
    if (!product) {
      product = await stripeRequest(stripeSecretKey, 'POST', '/products', {
        name: def.productName,
        description: def.description,
        tax_code: STRIPE_SOFTWARE_TAX_CODE,
        'metadata[klemcad_sku]': def.sku,
      });
      console.log(`  + Created Stripe product [${def.sku}]: ${product.id}`);
    } else if (product.name !== def.productName || product.description !== def.description) {
      product = await stripeRequest(stripeSecretKey, 'POST', `/products/${encodeURIComponent(product.id)}`, {
        name: def.productName,
        description: def.description,
      });
      console.log(`  + Updated Stripe product [${def.sku}]: ${product.id} -> "${def.productName}"`);
    } else {
      console.log(`  + Found Stripe product   [${def.sku}]: ${product.id}`);
    }

    const pricesResp = await stripeRequest(
      stripeSecretKey,
      'GET',
      `/prices?product=${encodeURIComponent(product.id)}&active=true&limit=100`
    );
    const activePrices = Array.isArray(pricesResp?.data) ? pricesResp.data : [];
    let price = activePrices.find(
      (pr) =>
        pr?.currency === 'usd' &&
        Number(pr?.unit_amount) === def.amountCents &&
        pr?.type === 'one_time'
    );

    if (!price) {
      price = await stripeRequest(stripeSecretKey, 'POST', '/prices', {
        product: product.id,
        currency: 'usd',
        unit_amount: def.amountCents,
        tax_behavior: 'exclusive',
        'metadata[klemcad_sku]': def.sku,
      });
      console.log(
        `  + Created Stripe price   [${def.sku}]: ${price.id} ($${(def.amountCents / 100).toFixed(2)} USD)`
      );
    } else {
      console.log(
        `  + Found Stripe price     [${def.sku}]: ${price.id} ($${(def.amountCents / 100).toFixed(2)} USD)`
      );
    }

    priceIds[def.priceEnvVar] = price.id;
  }

  const webhookCache = readJsonIfExists(webhookCachePath) || {};
  const cachedEntry = webhookCache[stripeMode] || null;
  const envWebhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();

  const endpointsResp = await stripeRequest(stripeSecretKey, 'GET', '/webhook_endpoints?limit=100');
  const allEndpoints = Array.isArray(endpointsResp?.data) ? endpointsResp.data : [];
  const matchingEndpoints = allEndpoints.filter((ep) => ep?.url === webhookUrl);

  let reusableEndpoint = null;
  let reusableSecret = '';

  if (!rotateWebhook && matchingEndpoints.length > 0) {
    if (envWebhookSecret) {
      reusableEndpoint = matchingEndpoints[0];
      reusableSecret = envWebhookSecret;
    } else if (cachedEntry?.secret && cachedEntry?.endpointId) {
      const found = matchingEndpoints.find((ep) => ep.id === cachedEntry.endpointId);
      if (found) {
        reusableEndpoint = found;
        reusableSecret = cachedEntry.secret;
      }
    }
  }

  if (reusableEndpoint && reusableSecret) {
    const events = Array.isArray(reusableEndpoint.enabled_events)
      ? reusableEndpoint.enabled_events
      : [];
    if (!events.includes('checkout.session.completed') && !events.includes('*')) {
      await stripeRequest(
        stripeSecretKey,
        'POST',
        `/webhook_endpoints/${encodeURIComponent(reusableEndpoint.id)}`,
        {
          'enabled_events[0]': 'checkout.session.completed',
          'enabled_events[1]': 'checkout.session.async_payment_succeeded',
        }
      );
    }
    console.log(`  + Reusing Stripe webhook endpoint: ${reusableEndpoint.id} (${webhookUrl})`);
    return {
      stripeMode,
      priceIds,
      webhookId: reusableEndpoint.id,
      webhookSecret: reusableSecret,
    };
  }

  for (const oldEp of matchingEndpoints) {
    await stripeRequest(
      stripeSecretKey,
      'DELETE',
      `/webhook_endpoints/${encodeURIComponent(oldEp.id)}`
    );
    console.log(`  * Removed stale Stripe webhook endpoint: ${oldEp.id}`);
  }

  const createdWebhook = await stripeRequest(stripeSecretKey, 'POST', '/webhook_endpoints', {
    url: webhookUrl,
    description: 'KlemCAD Stateless Offline License Worker',
    'enabled_events[0]': 'checkout.session.completed',
    'enabled_events[1]': 'checkout.session.async_payment_succeeded',
  });

  if (!createdWebhook?.secret) {
    throw new Error('Stripe did not return a signing secret when creating the webhook endpoint.');
  }

  webhookCache[stripeMode] = {
    endpointId: createdWebhook.id,
    secret: createdWebhook.secret,
    url: webhookUrl,
    updatedAt: new Date().toISOString(),
  };
  writeSecureJson(webhookCachePath, webhookCache);
  console.log(`  + Created Stripe webhook endpoint: ${createdWebhook.id} (secret cached in ${webhookCachePath})`);

  return {
    stripeMode,
    priceIds,
    webhookId: createdWebhook.id,
    webhookSecret: createdWebhook.secret,
  };
}

export function buildWranglerOAuthEnv(baseEnv, accountId) {
  const env = { ...baseEnv };
  // Wrangler refuses to use OAuth (`wrangler login`) if any API token/key env vars are set
  delete env.CLOUDFLARE_API_TOKEN;
  delete env.CF_API_TOKEN;
  delete env.CLOUDFLARE_API_KEY;
  delete env.CF_API_KEY;
  delete env.CLOUDFLARE_EMAIL;
  delete env.CF_EMAIL;
  env.CLOUDFLARE_ACCOUNT_ID = accountId;
  env.WRANGLER_SEND_METRICS = 'false';
  return env;
}

export async function probeCloudflareWorkersPermission(
  cfToken,
  accountId,
  fetchImpl = (...args) => fetch(...args)
) {
  const res = await fetchImpl(`${CLOUDFLARE_API}/accounts/${encodeURIComponent(accountId)}/workers/scripts`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${cfToken}`,
      'Content-Type': 'application/json',
    },
  });
  if (res.status === 401 || res.status === 403) {
    return { permitted: false, status: res.status };
  }
  return { permitted: res.ok, status: res.status };
}

function runWrangler(wranglerCmd, args, options) {
  return spawnSync(wranglerCmd.bin, [...wranglerCmd.baseArgs, ...args], options);
}

async function deployWorkerAndPushSecrets({
  cfToken,
  accountId,
  secretsMap,
  dryRun,
  skipBundle = false,
  wranglerLogin = false,
  targetEnv = 'prod',
  licenseHost = 'license.klemcad.com',
}) {
  const wranglerCmd = resolveWranglerCommand(WORKER_DIR, process.env);
  const envArgs = targetEnv === 'test' ? ['--env', 'test'] : [];
  const workerLabel =
    targetEnv === 'test' ? 'klemcad-license-worker-test (--env test)' : 'klemcad-license-worker (prod)';

  if (dryRun) {
    if (skipBundle) {
      console.log(`  * [dry-run] Skipped Wrangler bundle validation (--skip-bundle) for ${workerLabel}`);
    } else {
      const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'klemcad-worker-dryrun-'));
      try {
        const bundleEnv = buildWranglerOAuthEnv(process.env, accountId);
        const bundleRes = runWrangler(
          wranglerCmd,
          ['deploy', '--dry-run', ...envArgs, `--outdir=${tmpOut}`],
          {
            cwd: WORKER_DIR,
            env: bundleEnv,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
          }
        );
        if (bundleRes.status !== 0) {
          throw new Error(
            `Wrangler dry-run bundle validation failed:\n${bundleRes.stderr || bundleRes.stdout}`
          );
        }
        console.log(`  + Verified Cloudflare Worker bundle compiles cleanly for ${workerLabel}`);
      } finally {
        fs.rmSync(tmpOut, { recursive: true, force: true });
      }
    }
    console.log(
      `  * [dry-run] Would deploy ${workerLabel} to ${licenseHost} and upload ${Object.keys(secretsMap).length} secrets`
    );
    return;
  }

  let wranglerEnv = {
    ...process.env,
    CLOUDFLARE_API_TOKEN: cfToken,
    CLOUDFLARE_ACCOUNT_ID: accountId,
    WRANGLER_SEND_METRICS: 'false',
  };

  const probe = await probeCloudflareWorkersPermission(cfToken, accountId);
  if (!probe.permitted && (probe.status === 401 || probe.status === 403)) {
    console.warn(
      `  ! CLOUDFLARE_API_TOKEN succeeded for DNS (Step 2) but returned HTTP ${probe.status} for Cloudflare Workers`
    );
    console.warn(
      '    (missing `Account -> Workers Scripts: Edit` + `Zone -> Workers Routes: Edit` permissions).'
    );
    console.log('  * Falling back to Wrangler OAuth session (stripping CLOUDFLARE_API_TOKEN for Wrangler)...');

    wranglerEnv = buildWranglerOAuthEnv(process.env, accountId);

    const whoamiRes = runWrangler(wranglerCmd, ['whoami'], {
      cwd: WORKER_DIR,
      env: wranglerEnv,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const combinedOut = `${whoamiRes.stdout || ''}\n${whoamiRes.stderr || ''}`;
    const isOAuthLoggedIn =
      whoamiRes.status === 0 && !/not authenticated|please run [`'"]?wrangler login/i.test(combinedOut);

    if (isOAuthLoggedIn) {
      console.log('  + Found active Wrangler OAuth login session');
    } else if (process.stdout.isTTY || process.stdin.isTTY || wranglerLogin) {
      console.log(
        '  * Launching 1-click `wrangler login` in your browser to authorize Worker deployment...'
      );
      const loginRes = runWrangler(wranglerCmd, ['login'], {
        cwd: WORKER_DIR,
        env: wranglerEnv,
        stdio: 'inherit',
      });
      if (loginRes.status !== 0) {
        throw new Error(
          `wrangler login exited with status ${loginRes.status}. Alternatively, add 'Account -> Workers Scripts: Edit' and 'Zone -> Workers Routes: Edit' to CLOUDFLARE_API_TOKEN.`
        );
      }
      console.log('  + Wrangler OAuth login succeeded');
    } else {
      throw new Error(
        `CLOUDFLARE_API_TOKEN lacks Workers permissions (HTTP ${probe.status}) and no interactive TTY is available for \`wrangler login\`.\n` +
          `  Fix Option A (fastest): run \`./scripts/provision-licensing.sh --wrangler-login\` in your terminal and click Authorize.\n` +
          `  Fix Option B: edit CLOUDFLARE_API_TOKEN in Cloudflare Dashboard to add 'Account -> Workers Scripts: Edit' + 'Zone -> Workers Routes: Edit'.`
      );
    }
  }

  console.log(`  * Deploying ${workerLabel} to Cloudflare (${licenseHost})...`);
  const deployRes = runWrangler(wranglerCmd, ['deploy', ...envArgs], {
    cwd: WORKER_DIR,
    env: wranglerEnv,
    stdio: 'inherit',
  });
  if (deployRes.status !== 0) {
    throw new Error(`wrangler deploy exited with status ${deployRes.status}`);
  }

  const tmpSecretDir = fs.mkdtempSync(path.join(os.tmpdir(), 'klemcad-cf-secrets-'));
  fs.chmodSync(tmpSecretDir, 0o700);
  const tmpSecretFile = path.join(tmpSecretDir, 'secrets.json');
  try {
    fs.writeFileSync(tmpSecretFile, JSON.stringify(secretsMap, null, 2), { mode: 0o600 });
    fs.chmodSync(tmpSecretFile, 0o600);

    console.log(`  * Uploading ${Object.keys(secretsMap).length} Worker secrets via \`wrangler secret bulk\`...`);
    const secretRes = runWrangler(wranglerCmd, ['secret', 'bulk', tmpSecretFile, ...envArgs], {
      cwd: WORKER_DIR,
      env: wranglerEnv,
      stdio: 'inherit',
    });
    if (secretRes.status !== 0) {
      throw new Error(`wrangler secret bulk exited with status ${secretRes.status}`);
    }
  } finally {
    fs.rmSync(tmpSecretDir, { recursive: true, force: true });
  }
}

async function checkWorkerReadiness({ licenseHost, expectedPublicKeyHex, dryRun }) {
  const healthUrl = `https://${licenseHost}/health`;
  if (dryRun) {
    console.log(`  * [dry-run] Would poll ${healthUrl} and verify publicKeyHex=${expectedPublicKeyHex}`);
    return { healthy: true };
  }

  let lastError = '';
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(healthUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          console.log(`  + Live health check passed (${healthUrl})`);
          if (data.publicKeyHex && data.publicKeyHex !== expectedPublicKeyHex) {
            console.warn(
              `  ! Worker reported publicKeyHex=${data.publicKeyHex} (expected ${expectedPublicKeyHex}); edge propagation may take a few seconds.`
            );
          }
          return { healthy: true, data };
        }
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err?.message || 'TLS/DNS propagating';
    }
    if (attempt < 6) {
      await sleep(2000);
    }
  }

  console.warn(
    `  ! ${healthUrl} is still propagating at the Cloudflare edge (${lastError}). Re-check in ~30s: curl -s ${healthUrl}`
  );
  return { healthy: false, lastError };
}

async function main() {
  let flags;
  try {
    flags = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  if (flags.help) {
    printHelp();
    return;
  }

  const cfToken = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const explicitAccountId = String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const stripeSecretKey = String(process.env.STRIPE_SECRET_KEY || '').trim();
  const resendApiKey = String(process.env.RESEND_API_KEY || '').trim();

  const domainName = String(process.env.KLEMCAD_DOMAIN || 'klemcad.com').trim();
  const targetEnv = resolveTargetEnv({
    explicitEnv: flags.env,
    stripeSecretKey,
  });
  const defaultLicenseHost =
    targetEnv === 'test' ? `license-test.${domainName}` : `license.${domainName}`;
  const licenseHost = String(process.env.KLEMCAD_LICENSE_HOST || defaultLicenseHost).trim();
  const configDir =
    process.env.KLEMCAD_CONFIG_DIR || path.join(os.homedir(), '.config', 'KlemCAD');

  console.log('========================================================================');
  console.log(
    `KlemCAD Licensing Provisioner [${targetEnv.toUpperCase()} -> ${licenseHost}]${flags.dryRun ? ' [DRY RUN]' : ''}`
  );
  console.log('========================================================================');

  if (flags.dryRun) {
    console.log('Environment check:');
    console.log(`  * CLOUDFLARE_API_TOKEN : ${cfToken ? 'present' : 'not set (required for live run)'}`);
    console.log(
      `  * STRIPE_SECRET_KEY    : ${stripeSecretKey ? 'present' : 'not set (required for live run)'}`
    );
    console.log(`  * RESEND_API_KEY       : ${resendApiKey ? 'present' : 'not set (optional)'}`);
  } else {
    const missing = [];
    if (!cfToken) {
      missing.push(
        '  * export CLOUDFLARE_API_TOKEN="..."   # Cloudflare token (Zone DNS:Edit + Workers Scripts:Edit + Workers Routes:Edit)'
      );
    }
    if (!stripeSecretKey) {
      missing.push(
        '  * export STRIPE_SECRET_KEY="sk_..."   # Stripe secret key (sk_live_... or sk_test_...)'
      );
    }
    if (missing.length > 0) {
      console.error('\nMissing required environment variable(s):');
      for (const line of missing) console.error(line);
      console.error('\nOptional:');
      console.error(
        '  * export RESEND_API_KEY="re_..."      # Auto-provisions klemcad.com DKIM/SPF DNS & backup license emails\n'
      );
      process.exit(1);
    }
    if (stripeSecretKey.startsWith('pk_')) {
      console.error(
        '\nSTRIPE_SECRET_KEY starts with "pk_..." (publishable key). Export your secret key starting with "sk_live_..." or "sk_test_...".\n'
      );
      process.exit(1);
    }
  }

  // Step 1: Ed25519 Signing Keypair
  console.log(`\n[1/5] Ed25519 Offline License Signing Keypair (${targetEnv.toUpperCase()})`);
  const keypair = await resolveSigningKeypair({
    configDir,
    dryRun: flags.dryRun,
    rotateSigningKey: flags.rotateSigningKey,
    targetEnv,
  });

  // Cryptographic self-test
  const probe = await signOfflineLicensePayload(
    {
      schema_version: 1,
      license_id: 'lic_selftest0000',
      holder_name: 'Provisioner Self-Test',
      holder_email: 'probe@klemcad.com',
      tier: 'pro',
      issued_at: '2026-12-26',
      upgrade_until: '2027-06-26',
      max_sheets: null,
      max_components: null,
      max_enclosures: null,
      seats: 3,
      permissions: {},
    },
    keypair.privateKeyHex
  );
  await verifyOfflineLicenseSignature(probe.token, keypair.publicKeyHex);

  console.log(`  + Keypair source                 : ${keypair.source}`);
  console.log(`  + KLEMCAD_OFFLINE_PUBLIC_KEY_HEX : ${keypair.publicKeyHex}`);
  if (targetEnv === 'test') {
    console.log(
      '  + Isolated TEST signing key active (tokens from license-test.klemcad.com will NOT unlock production builds unless KLEMCAD_TEST_PUBLIC_KEY_HEX is overridden locally)'
    );
  }

  syncGitHubSecrets({
    privateKeyHex: keypair.privateKeyHex,
    publicKeyHex: keypair.publicKeyHex,
    dryRun: flags.dryRun,
    skipGh: flags.skipGh,
    targetEnv,
  });

  // Step 2: Cloudflare Zone & Resend Domain
  console.log(`\n[2/5] Cloudflare Zone & Resend Email Domain (${domainName})`);
  const cfResend = await provisionCloudflareAndResend({
    cfToken,
    explicitAccountId,
    resendApiKey,
    domainName,
    dryRun: flags.dryRun,
  });

  // Step 3: Stripe Catalog & Webhook
  const effectiveStripeKey =
    stripeSecretKey || (targetEnv === 'test' ? 'sk_test_dry_run' : 'sk_live_dry_run');
  console.log(`\n[3/5] Stripe KlemCAD Catalog (${Object.keys(SKU_CATALOG).length} SKUs) & Webhook`);
  const stripeResult = await provisionStripeCatalogAndWebhook({
    stripeSecretKey: effectiveStripeKey,
    licenseHost,
    configDir,
    rotateWebhook: flags.rotateWebhook,
    dryRun: flags.dryRun,
  });

  // Step 4: Deploy Worker & Bulk Secrets
  console.log(`\n[4/5] Deploy Cloudflare Worker (${licenseHost}) & Secrets`);
  const secretsMap = {
    STRIPE_SECRET_KEY: effectiveStripeKey,
    STRIPE_WEBHOOK_SECRET: stripeResult.webhookSecret,
    KLEMCAD_OFFLINE_PRIVATE_KEY_HEX: keypair.privateKeyHex,
    KLEMCAD_OFFLINE_PUBLIC_KEY_HEX: keypair.publicKeyHex,
    ...stripeResult.priceIds,
    ...(resendApiKey ? { RESEND_API_KEY: resendApiKey } : {}),
  };
  await deployWorkerAndPushSecrets({
    cfToken,
    accountId: cfResend.accountId,
    secretsMap,
    dryRun: flags.dryRun,
    skipBundle: flags.skipBundle,
    wranglerLogin: flags.wranglerLogin,
    targetEnv,
    licenseHost,
  });

  // Step 5: Live Readiness Check
  console.log('\n[5/5] Live Readiness Check');
  await checkWorkerReadiness({
    licenseHost,
    expectedPublicKeyHex: keypair.publicKeyHex,
    dryRun: flags.dryRun,
  });

  console.log('\n========================================================================');
  console.log(
    flags.dryRun
      ? 'Dry run succeeded. Ready for live provisioning: ./scripts/provision-licensing.sh'
      : 'KlemCAD Licensing Stack Provisioned Successfully!'
  );
  console.log('------------------------------------------------------------------------');
  console.log(`  Endpoint       : https://${licenseHost}`);
  console.log(`  Health Check   : https://${licenseHost}/health`);
  console.log(`  Stripe Webhook : https://${licenseHost}/webhook/stripe (${stripeResult.stripeMode.toUpperCase()})`);
  console.log(`  Public Key Hex : ${keypair.publicKeyHex}`);
  console.log('========================================================================');
}

const isDirectCli =
  process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;

if (isDirectCli) {
  main().catch((err) => {
    console.error(`\nProvisioning failed: ${err?.message || err}`);
    process.exit(1);
  });
}
