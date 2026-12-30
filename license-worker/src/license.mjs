// Stateless WebCrypto Ed25519 license signing, verification, and deterministic
// KLC1 offline license payload construction compatible with KlemCAD's M6d spec
// (apps/ecad-web/internal/license/ & apps/ecad-web/cmd/license-gen/).

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder('utf-8', { fatal: true });

// Standard RFC 8410 PKCS#8 v1 ASN.1 prefix wrapping a 32-byte Ed25519 private seed:
// 30 2e 02 01 00 30 05 06 03 2b 65 70 04 22 04 20
const ED25519_PKCS8_PREFIX_HEX = '302e020100300506032b657004220420';
const ONE_HOUR_MS = 60 * 60 * 1000;

export const LICENSE_FILENAME = 'klemcad.lic';
export const LICENSE_TOKEN_PREFIX = 'KLC1';
export const LICENSE_SCHEMA_VERSION = 1;
export const PRODUCT_ID = 'klemcad';
export const UPGRADE_WINDOW_MONTHS = 6;
export const STRIPE_SOFTWARE_TAX_CODE = 'txcd_10202003';

function urlMatchesAllowedDomain(rawUrl, rootDomain) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === rootDomain || host.endsWith(`.${rootDomain}`);
  } catch {
    return false;
  }
}

/**
 * Fail-closed product ownership gate for shared Stripe accounts.
 * Prevents KlemCAD webhooks and /claim endpoints from minting licenses or sending emails
 * for checkout sessions belonging to other products (such as RotaryCAM).
 */
export function isSessionForKlemcad(session) {
  const product = String(session?.metadata?.product || session?.metadata?.app || '')
    .trim()
    .toLowerCase();
  if (product) {
    return product === PRODUCT_ID;
  }
  return (
    urlMatchesAllowedDomain(session?.success_url, 'klemcad.com') ||
    urlMatchesAllowedDomain(session?.cancel_url, 'klemcad.com')
  );
}

export const SKU_CATALOG = Object.freeze({
  maker: Object.freeze({
    sku: 'maker',
    tier: 'maker',
    action: 'buy',
    seats: 2,
    upgradeMonths: 6,
    maxSheets: 1,
    maxComponents: 29,
    maxEnclosures: 1,
    amountCents: 4900,
    priceEnvVar: 'STRIPE_PRICE_MAKER',
    productName: 'KlemCAD Maker (Perpetual License, 6 Months Updates)',
    description:
      'Founding Launch pricing ($50 off $99 v1.0). One-time perpetual offline license (2 seats, 1 schematic sheet, 1 enclosure). Includes 6 months of free software updates.',
    checkoutSummary:
      'KlemCAD Maker: perpetual offline license (2 seats, 6 months of free updates). Instant klemcad.lic download after payment.',
    displayTier: 'KlemCAD Maker',
    needsExisting: false,
    requiredExistingTier: null,
  }),
  pro: Object.freeze({
    sku: 'pro',
    tier: 'pro',
    action: 'buy',
    seats: 3,
    upgradeMonths: 6,
    maxSheets: null,
    maxComponents: null,
    maxEnclosures: null,
    amountCents: 39900,
    priceEnvVar: 'STRIPE_PRICE_PRO',
    productName: 'KlemCAD Pro Shop (Perpetual License, 6 Months Updates)',
    description:
      'Founding Launch pricing ($100 off $499 v1.0). One-time perpetual offline license (3 seats) with unlimited sheets, components, and multi-cabinet layouts, Auto-Place, EMI crosstalk, multi-zone thermal TRN, macros, PLC sync, CNC/Komax/Perforex exports, and MCP. Includes 6 months of free software updates.',
    checkoutSummary:
      'KlemCAD Pro Shop: perpetual offline license (3 seats, unlimited cabinets, 6 months of free updates). Instant klemcad.lic download after payment.',
    displayTier: 'KlemCAD Pro Shop',
    needsExisting: false,
    requiredExistingTier: null,
  }),
  team: Object.freeze({
    sku: 'team',
    tier: 'pro',
    action: 'buy',
    seats: 5,
    upgradeMonths: 12,
    maxSheets: null,
    maxComponents: null,
    maxEnclosures: null,
    amountCents: 199900,
    priceEnvVar: 'STRIPE_PRICE_TEAM',
    productName: 'KlemCAD Shop Team, 5+ Seats (Perpetual License, 12 Months Updates)',
    description:
      'One-time perpetual offline license for 5+ engineering seats with everything in Pro Shop, 1 full year of free software updates, and direct phone support.',
    checkoutSummary:
      'KlemCAD Shop Team (5+ seats): perpetual offline license, 12 months of free updates, and direct phone support. Instant klemcad.lic download after payment.',
    displayTier: 'KlemCAD Shop Team (5+ Seats)',
    needsExisting: false,
    requiredExistingTier: null,
  }),
  upgrade_pro: Object.freeze({
    sku: 'upgrade_pro',
    tier: 'pro',
    action: 'upgrade',
    seats: 3,
    upgradeMonths: 6,
    maxSheets: null,
    maxComponents: null,
    maxEnclosures: null,
    amountCents: 35000,
    priceEnvVar: 'STRIPE_PRICE_UPGRADE_PRO',
    productName: 'KlemCAD Upgrade: Maker to Pro Shop (6 Months Updates)',
    description:
      'Founding Launch upgrade difference ($350 USD) from Maker to Pro Shop. Unlocks unlimited sheets, components, multi-cabinet layouts, Auto-Place, EMI crosstalk, multi-zone thermal TRN, macros, PLC sync, CNC/Komax/Perforex exports, and MCP.',
    checkoutSummary:
      'Upgrade Maker to KlemCAD Pro Shop: perpetual offline license (3 seats, 6 months of free updates). Instant updated klemcad.lic download after payment.',
    displayTier: 'KlemCAD Pro Shop',
    needsExisting: true,
    requiredExistingTier: 'maker',
  }),
  renew_maker: Object.freeze({
    sku: 'renew_maker',
    tier: 'maker',
    action: 'renew',
    seats: 2,
    upgradeMonths: 6,
    maxSheets: 1,
    maxComponents: 29,
    maxEnclosures: 1,
    amountCents: 4900,
    priceEnvVar: 'STRIPE_PRICE_RENEW_MAKER',
    productName: 'KlemCAD Maker (+6 Months Software Updates)',
    description:
      'Adds 6 more months of KlemCAD Maker software updates anytime, regardless of when you bought or if your prior update window expired.',
    checkoutSummary:
      'KlemCAD Maker renewal: adds +6 months of software updates. Instant updated klemcad.lic download after payment.',
    displayTier: 'KlemCAD Maker',
    needsExisting: true,
    requiredExistingTier: 'maker',
  }),
  renew_pro: Object.freeze({
    sku: 'renew_pro',
    tier: 'pro',
    action: 'renew',
    seats: 3,
    upgradeMonths: 6,
    maxSheets: null,
    maxComponents: null,
    maxEnclosures: null,
    amountCents: 29900,
    priceEnvVar: 'STRIPE_PRICE_RENEW_PRO',
    productName: 'KlemCAD Pro Shop (+6 Months Software Updates)',
    description:
      'Adds 6 more months of KlemCAD Pro Shop software updates anytime, regardless of when you bought or if your prior update window expired.',
    checkoutSummary:
      'KlemCAD Pro Shop renewal: adds +6 months of software updates. Instant updated klemcad.lic download after payment.',
    displayTier: 'KlemCAD Pro Shop',
    needsExisting: true,
    requiredExistingTier: 'pro',
  }),
});

export function normalizeTier(rawTier) {
  const t = String(rawTier || '')
    .trim()
    .toLowerCase();
  if (t === 'maker' || t === 'starter') return 'maker';
  if (t === 'pro' || t === 'pro_shop' || t === 'desktop_pro') return 'pro';
  return t;
}

export function buildPermissionsForTier(tier) {
  const norm = normalizeTier(tier);
  if (norm === 'maker') {
    return {
      allowAutoPlace: false,
      allowEmiCrosstalk: false,
      allowMultiZoneThermal: false,
      allowPsuDerating: false,
      allowCircuitMacros: false,
      allowPlcSync: false,
      allowShopExports: false,
      allowMcpServer: false,
    };
  }
  return {
    allowAutoPlace: true,
    allowEmiCrosstalk: true,
    allowMultiZoneThermal: true,
    allowPsuDerating: true,
    allowCircuitMacros: true,
    allowPlcSync: true,
    allowShopExports: true,
    allowMcpServer: true,
  };
}

export function hexToBytes(hex) {
  const clean = String(hex || '').trim();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function base64EncodeBytes(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64EncodeUtf8(str) {
  return base64EncodeBytes(TEXT_ENCODER.encode(str));
}

export function base64UrlEncodeBytes(bytes) {
  return base64EncodeBytes(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function base64UrlDecodeToBytes(str) {
  const clean = String(str || '').trim();
  if (!clean || !/^[A-Za-z0-9\-_]+=*$/.test(clean)) {
    throw new Error('Invalid base64url string');
  }
  let b64 = clean.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) {
    b64 += '=';
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extractSeedBytes(privateKeyHex) {
  const raw = hexToBytes(privateKeyHex);
  if (raw.length === 32) {
    return raw;
  }
  if (raw.length === 64) {
    // Go crypto/ed25519 64-byte private key: first 32 bytes are the seed
    return raw.subarray(0, 32);
  }
  throw new Error('Ed25519 private key must be 32-byte seed (64 hex chars) or 64-byte key (128 hex chars)');
}

export async function importEd25519PrivateKey(privateKeyHex, { extractable = false } = {}) {
  const seed = extractSeedBytes(privateKeyHex);
  const prefix = hexToBytes(ED25519_PKCS8_PREFIX_HEX);
  const pkcs8 = new Uint8Array(prefix.length + seed.length);
  pkcs8.set(prefix, 0);
  pkcs8.set(seed, prefix.length);
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, extractable, ['sign']);
}

export async function derivePublicKeyHex(privateKeyHex) {
  const privKey = await importEd25519PrivateKey(privateKeyHex, { extractable: true });
  const jwk = await crypto.subtle.exportKey('jwk', privKey);
  if (!jwk || typeof jwk.x !== 'string') {
    throw new Error('Failed to derive Ed25519 public key from private seed');
  }
  const pubBytes = base64UrlDecodeToBytes(jwk.x);
  if (pubBytes.length !== 32) {
    throw new Error('Invalid derived Ed25519 public key length');
  }
  return bytesToHex(pubBytes);
}

export async function generateOfflineKeyPair() {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify']
  );
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey));
  const seed = pkcs8.subarray(pkcs8.length - 32);
  return {
    privateKeyHex: bytesToHex(seed),
    publicKeyHex: bytesToHex(rawPub),
  };
}

export async function signOfflineLicensePayload(payload, privateKeyHex) {
  const privKey = await importEd25519PrivateKey(privateKeyHex, { extractable: true });
  const jwk = await crypto.subtle.exportKey('jwk', privKey);
  const publicKeyHex = bytesToHex(base64UrlDecodeToBytes(jwk.x));

  const payloadJson = JSON.stringify(payload);
  const payloadBytes = TEXT_ENCODER.encode(payloadJson);
  const sigBuffer = await crypto.subtle.sign({ name: 'Ed25519' }, privKey, payloadBytes);
  const sigBytes = new Uint8Array(sigBuffer);

  const token = `${LICENSE_TOKEN_PREFIX}.${base64UrlEncodeBytes(payloadBytes)}.${base64UrlEncodeBytes(sigBytes)}`;
  return { token, publicKeyHex, payloadJson };
}

export async function verifyOfflineLicenseSignature(token, publicKeyHex) {
  const cleanToken = String(token || '').trim();
  const parts = cleanToken.split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_TOKEN_PREFIX || !parts[1] || !parts[2]) {
    throw new Error(`Malformed license token format (expected ${LICENSE_TOKEN_PREFIX}.<payload>.<signature>)`);
  }

  let payloadBytes;
  let sigBytes;
  try {
    payloadBytes = base64UrlDecodeToBytes(parts[1]);
    sigBytes = base64UrlDecodeToBytes(parts[2]);
  } catch {
    throw new Error('Invalid license base64url encoding');
  }

  if (sigBytes.length !== 64) {
    throw new Error('Invalid Ed25519 signature length');
  }

  let pubBytes;
  try {
    pubBytes = hexToBytes(publicKeyHex);
  } catch {
    throw new Error('Invalid Ed25519 public key hex');
  }
  if (pubBytes.length !== 32) {
    throw new Error('Invalid Ed25519 public key length');
  }

  const pubKey = await crypto.subtle.importKey('raw', pubBytes, { name: 'Ed25519' }, false, ['verify']);

  // Accept signature over canonical raw JSON bytes or base64url payload bytes
  const validRaw = await crypto.subtle.verify({ name: 'Ed25519' }, pubKey, sigBytes, payloadBytes);
  const validB64 =
    validRaw ||
    (await crypto.subtle.verify({ name: 'Ed25519' }, pubKey, sigBytes, TEXT_ENCODER.encode(parts[1])));

  if (!validB64) {
    throw new Error('Ed25519 signature verification failed');
  }

  let payload;
  try {
    payload = JSON.parse(TEXT_DECODER.decode(payloadBytes));
  } catch {
    throw new Error('Invalid license payload JSON');
  }

  if (
    !payload ||
    typeof payload !== 'object' ||
    payload.schema_version !== LICENSE_SCHEMA_VERSION ||
    typeof payload.tier !== 'string'
  ) {
    throw new Error('Malformed license payload schema');
  }

  return payload;
}

export function toRFC3339Seconds(dateOrMs) {
  const ms = typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime();
  const wholeSecMs = Math.floor(ms / 1000) * 1000;
  return new Date(wholeSecMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function toUtcDateString(dateOrMs) {
  const ms = typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime();
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Adds calendar months in UTC, clamping day-of-month to the target month's end
 * (e.g., 2026-08-31 + 6 months -> 2027-02-28).
 */
export function addUtcMonths(dateStrOrMs, months) {
  let year;
  let monthIndex;
  let day;
  if (typeof dateStrOrMs === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStrOrMs)) {
    const [y, m, d] = dateStrOrMs.split('-').map(Number);
    year = y;
    monthIndex = m - 1;
    day = d;
  } else {
    const dt = new Date(typeof dateStrOrMs === 'number' ? dateStrOrMs : Date.parse(String(dateStrOrMs)));
    year = dt.getUTCFullYear();
    monthIndex = dt.getUTCMonth();
    day = dt.getUTCDate();
  }

  const totalMonths = year * 12 + monthIndex + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const maxDayInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTargetMonth);
  return new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay)).toISOString().slice(0, 10);
}

export async function deterministicLicenseIdFromSessionId(sessionId) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    TEXT_ENCODER.encode(`klemcad:license:${String(sessionId || '').trim()}`)
  );
  return `lic_${bytesToHex(new Uint8Array(digest)).slice(0, 12)}`;
}

export function resolveSkuFromStripeSession(session) {
  const rawSku = String(session?.metadata?.sku || session?.metadata?.plan || '')
    .trim()
    .toLowerCase();
  if (rawSku) {
    return SKU_CATALOG[rawSku] || null;
  }
  const amount = Number(session?.amount_subtotal ?? session?.amount_total ?? 0);
  if (Number.isFinite(amount) && amount > 0) {
    for (const def of Object.values(SKU_CATALOG)) {
      if (def.amountCents === amount) {
        return def;
      }
    }
  }
  return null;
}

export function isTestStripeSession(session) {
  if (session?.livemode === false) return true;
  if (String(session?.id || '').trim().startsWith('cs_test_')) return true;
  return false;
}

export async function buildDeterministicLicensePayloadFromStripeSession(
  session,
  { allowPerpetualTestLicenses = false } = {}
) {
  const skuDef = resolveSkuFromStripeSession(session);
  if (!skuDef) {
    throw new Error('Unable to resolve a valid KlemCAD license SKU from Stripe checkout session.');
  }

  const createdSec = Number(session?.created);
  const issuedMs =
    Number.isFinite(createdSec) && createdSec > 0
      ? Math.floor(createdSec) * 1000
      : Math.floor(Date.now() / 1000) * 1000;
  const issuedAtDate = toUtcDateString(issuedMs);

  let upgradeBaseDate = issuedAtDate;
  if (skuDef.action === 'renew') {
    const prevRaw = String(session?.metadata?.previous_upgrade_until || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(prevRaw) && prevRaw > issuedAtDate) {
      upgradeBaseDate = prevRaw;
    }
  }
  const upgradeMonths = skuDef.upgradeMonths ?? UPGRADE_WINDOW_MONTHS;
  const upgradeUntilDate = addUtcMonths(upgradeBaseDate, upgradeMonths);

  const holderEmail = String(
    session?.customer_details?.email ||
      session?.customer_email ||
      session?.metadata?.email ||
      ''
  )
    .trim()
    .toLowerCase();

  const holderName = String(
    session?.metadata?.shop_name ||
      session?.metadata?.holder_name ||
      session?.metadata?.name ||
      session?.customer_details?.name ||
      holderEmail ||
      'Licensed Panel Builder'
  ).trim();

  const existingLicenseId = String(session?.metadata?.license_id || '').trim();
  const licenseId = existingLicenseId || (await deterministicLicenseIdFromSessionId(session?.id));

  // Defense-in-depth: Stripe test-mode sessions (`livemode === false` or `cs_test_*`) ALWAYS cap
  // `expires_at` to `session.created + 1 hour` unless explicitly overridden in local unit tests.
  const capTestExpiry = isTestStripeSession(session) && !allowPerpetualTestLicenses;

  return {
    schema_version: LICENSE_SCHEMA_VERSION,
    license_id: licenseId,
    holder_name: holderName,
    holder_email: holderEmail,
    tier: skuDef.tier,
    issued_at: issuedAtDate,
    upgrade_until: upgradeUntilDate,
    ...(capTestExpiry ? { expires_at: toRFC3339Seconds(issuedMs + ONE_HOUR_MS) } : {}),
    max_sheets: skuDef.maxSheets,
    max_components: skuDef.maxComponents,
    max_enclosures: skuDef.maxEnclosures,
    seats: skuDef.seats,
    permissions: buildPermissionsForTier(skuDef.tier),
  };
}

export async function verifyStripeWebhookSignature(
  rawBody,
  signatureHeader,
  webhookSecret,
  { nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = 300 } = {}
) {
  if (!signatureHeader || !webhookSecret) {
    throw new Error('Missing Stripe-Signature header or webhook secret');
  }

  let timestamp = null;
  const v1Signatures = [];
  for (const part of String(signatureHeader).split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (k === 't') {
      timestamp = Number(v);
    } else if (k === 'v1' && v) {
      v1Signatures.push(v);
    }
  }

  if (!Number.isFinite(timestamp) || v1Signatures.length === 0) {
    throw new Error('Malformed Stripe-Signature header');
  }

  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    throw new Error('Stripe webhook timestamp outside replay tolerance');
  }

  const key = await crypto.subtle.importKey(
    'raw',
    TEXT_ENCODER.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signedPayload = `${timestamp}.${rawBody}`;
  const expectedBytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, TEXT_ENCODER.encode(signedPayload))
  );

  for (const candidateHex of v1Signatures) {
    let candidateBytes;
    try {
      candidateBytes = hexToBytes(candidateHex);
    } catch {
      continue;
    }
    if (timingSafeEqualBytes(expectedBytes, candidateBytes)) {
      return true;
    }
  }

  throw new Error('Stripe webhook HMAC-SHA256 verification failed');
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
