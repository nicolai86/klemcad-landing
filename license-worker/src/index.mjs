import {
  LICENSE_FILENAME,
  PRODUCT_ID,
  SKU_CATALOG,
  STRIPE_SOFTWARE_TAX_CODE,
  base64EncodeUtf8,
  buildDeterministicLicensePayloadFromStripeSession,
  derivePublicKeyHex,
  isSessionForKlemcad,
  isTestStripeSession,
  normalizeTier,
  resolveSkuFromStripeSession,
  signOfflineLicensePayload,
  verifyOfflineLicenseSignature,
  verifyStripeWebhookSignature,
} from './license.mjs';
import { DEFAULT_SITE_ORIGIN, buildCorsHeaders, escapeHtml, isAllowedOrigin, jsonResponse } from './http.mjs';
import { CASL_SENDER_LINES, handleSubscribe } from './subscribe.mjs';

const DEFAULT_FROM_EMAIL = 'KlemCAD Licenses <licenses@klemcad.com>';
const DEFAULT_BCC_EMAIL = 'contact@klemcad.com';
const DEFAULT_REPLY_TO_EMAIL = 'contact@klemcad.com';
const STRIPE_API_BASE = 'https://api.stripe.com/v1';
const STRIPE_CHECKOUT_API_VERSION = '2025-09-30.clover';
const CHECKOUT_BRAND_DISPLAY_NAME = 'KlemCAD';
const CHECKOUT_STATEMENT_DESCRIPTOR_SUFFIX = 'KLEMCAD';
const RESEND_API_URL = 'https://api.resend.com/emails';

async function resolvePublicKeyHex(env) {
  const explicit = String(env?.KLEMCAD_OFFLINE_PUBLIC_KEY_HEX || '').trim();
  if (explicit) return explicit;
  const priv = String(env?.KLEMCAD_OFFLINE_PRIVATE_KEY_HEX || '').trim();
  if (priv) {
    return derivePublicKeyHex(priv);
  }
  return '';
}

function validateAllowedReturnUrl(rawUrl, env) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  // Temporarily substitute Stripe's {CHECKOUT_SESSION_ID} placeholder so URL parser accepts it
  const probe = trimmed.replace(/\{CHECKOUT_SESSION_ID\}/g, 'cs_placeholder');
  let parsed;
  try {
    parsed = new URL(probe);
  } catch {
    return null;
  }
  if (!isAllowedOrigin(parsed.origin, env)) {
    return null;
  }
  return trimmed;
}

function resolveCheckoutRedirectUrls(body, env) {
  const defaultOrigin = String(env?.SITE_ORIGIN || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');

  let baseOrigin = defaultOrigin;
  if (body?.returnUrl) {
    const validatedReturn = validateAllowedReturnUrl(body.returnUrl, env);
    if (!validatedReturn) {
      throw new HttpError(400, 'Invalid returnUrl origin');
    }
    baseOrigin = validatedReturn.replace(/\/+$/, '');
  }

  let successUrl = `${baseOrigin}/?claim_session_id={CHECKOUT_SESSION_ID}#pricing`;
  if (body?.successUrl) {
    const validatedSuccess = validateAllowedReturnUrl(body.successUrl, env);
    if (!validatedSuccess) {
      throw new HttpError(400, 'Invalid successUrl origin');
    }
    successUrl = validatedSuccess.includes('{CHECKOUT_SESSION_ID}')
      ? validatedSuccess
      : `${validatedSuccess}${validatedSuccess.includes('?') ? '&' : '?'}claim_session_id={CHECKOUT_SESSION_ID}`;
  }

  let cancelUrl = `${baseOrigin}/#pricing`;
  if (body?.cancelUrl) {
    const validatedCancel = validateAllowedReturnUrl(body.cancelUrl, env);
    if (!validatedCancel) {
      throw new HttpError(400, 'Invalid cancelUrl origin');
    }
    cancelUrl = validatedCancel;
  }

  return { successUrl, cancelUrl };
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function buildLicenseEmailContent({ payload, token, skuDef, sessionId, siteOrigin, isTestMode = false }) {
  const displayTier = skuDef.displayTier;
  const stampPreview = `Licensed to: ${payload.holder_name} (${displayTier})`;
  const upgradeDate = String(payload.upgrade_until || '').slice(0, 10);
  const testQuery = isTestMode ? 'stripe_env=test&' : '';
  const claimUrl = `${siteOrigin.replace(/\/+$/, '')}/?${testQuery}claim_session_id=${encodeURIComponent(sessionId)}#pricing`;
  const seatsLabel =
    skuDef.sku === 'team'
      ? '5+ shop computers (Shop Team license)'
      : `Up to ${payload.seats} shop computer${payload.seats === 1 ? '' : 's'}`;
  const supportLine =
    skuDef.sku === 'team'
      ? 'Direct phone support included (reply to this email to connect with engineering)'
      : 'Email support included';

  const subject = `Your ${displayTier} Perpetual Offline License (${LICENSE_FILENAME})`;

  const text = [
    `Thanks for backing KlemCAD.`,
    ``,
    `Your perpetual offline license file (${LICENSE_FILENAME}) is attached to this email.`,
    ``,
    `License Summary`,
    `  Licensee       : ${stampPreview}`,
    `  Edition        : ${displayTier} (Perpetual, never expires)`,
    `  Activations    : ${seatsLabel} (honor system, zero phone-home)`,
    `  Upgrades Window: Included through ${upgradeDate} (perpetual fallback on builds dated on or before ${upgradeDate})`,
    `  Support        : ${supportLine}`,
    ``,
    `Activate Offline in 3 Steps:`,
    `  1. Save ${LICENSE_FILENAME} alongside your panel job backups so you always have a copy.`,
    `  2. Place ${LICENSE_FILENAME} next to the klemcad executable, or into:`,
    `     * Windows     : %APPDATA%\\KlemCAD\\${LICENSE_FILENAME}`,
    `     * macOS/Linux : ~/.config/KlemCAD/${LICENSE_FILENAME}`,
    `     (You can also paste the token below directly into KlemCAD's License dialog.)`,
    `  3. Relaunch KlemCAD. Your license unlocks offline immediately with zero account login.`,
    ``,
    `Re-download anytime in your browser:`,
    `  ${claimUrl}`,
    ``,
    `Raw ${LICENSE_FILENAME} token (copy/paste backup):`,
    token,
    ``,
    `Questions about a panel build, custom catalog, or CNC export? Reply directly to this email.`,
    ...CASL_SENDER_LINES,
    DEFAULT_REPLY_TO_EMAIL,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#0c1017;color:#e5e7eb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;line-height:1.6;">
  <div style="max-width:620px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:12px;padding:28px;">
    <div style="font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#f5a524;margin-bottom:6px;">KlemCAD Perpetual Offline License</div>
    <h1 style="margin:0 0 12px;font-size:22px;color:#ffffff;">Your <code style="color:#10b981;">${escapeHtml(LICENSE_FILENAME)}</code> key is ready</h1>
    <p style="margin:0 0 18px;color:#9ca3af;font-size:15px;">
      Your signed <strong style="color:#ffffff;">${escapeHtml(LICENSE_FILENAME)}</strong> file is attached to this email. Keep a backup copy with your shop files: it unlocks KlemCAD offline forever with zero login and zero phone-home.
    </p>

    <div style="background:#0c1017;border:1px solid #374151;border-radius:8px;padding:14px 16px;margin-bottom:20px;font-size:14px;">
      <div style="color:#10b981;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:600;margin-bottom:8px;">${escapeHtml(stampPreview)}</div>
      <div style="color:#d1d5db;"><strong>Edition:</strong> ${escapeHtml(displayTier)} (Perpetual, never expires)</div>
      <div style="color:#d1d5db;"><strong>Shop Seats:</strong> ${escapeHtml(seatsLabel)}</div>
      <div style="color:#d1d5db;"><strong>Included Releases:</strong> Through ${escapeHtml(upgradeDate)}</div>
      <div style="color:#d1d5db;"><strong>Support:</strong> ${escapeHtml(supportLine)}</div>
    </div>

    <div style="margin-bottom:22px;">
      <a href="${escapeHtml(claimUrl)}" style="display:inline-block;background:#f5a524;color:#0c1017;font-weight:700;text-decoration:none;padding:11px 18px;border-radius:7px;font-size:14px;">Download ${escapeHtml(LICENSE_FILENAME)} in Browser &rarr;</a>
    </div>

    <h2 style="font-size:16px;color:#ffffff;margin:0 0 10px;">Activate Offline in 3 Steps</h2>
    <ol style="margin:0 0 20px 20px;padding:0;color:#d1d5db;font-size:14px;">
      <li style="margin-bottom:8px;"><strong>Save <code style="color:#f5a524;">${escapeHtml(LICENSE_FILENAME)}</code></strong> with your shop backups.</li>
      <li style="margin-bottom:8px;"><strong>Drop it into KlemCAD:</strong> Place <code style="color:#f5a524;">${escapeHtml(LICENSE_FILENAME)}</code> next to the KlemCAD executable, or into <code style="color:#9ca3af;">%APPDATA%\\KlemCAD\\</code> (Windows) or <code style="color:#9ca3af;">~/.config/KlemCAD/</code> (macOS/Linux), or paste the token directly into KlemCAD's License dialog.</li>
      <li><strong>Relaunch offline:</strong> Your holder name and tier unlock immediately.</li>
    </ol>

    <div style="font-size:12px;color:#9ca3af;margin-bottom:6px;">Backup copy/paste license token:</div>
    <pre style="margin:0 0 18px;padding:12px;background:#0c1017;border:1px solid #374151;border-radius:6px;color:#e5e7eb;font-size:11px;white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${escapeHtml(token)}</pre>

    <p style="margin:0;color:#6b7280;font-size:12px;">
      Questions about a panel build, custom catalog, or CNC export? Reply directly to this email.<br />
      ${CASL_SENDER_LINES.map(escapeHtml).join('<br />\n      ')}<br />
      <a href="mailto:${DEFAULT_REPLY_TO_EMAIL}" style="color:#6b7280;">${DEFAULT_REPLY_TO_EMAIL}</a>
    </p>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

async function handleHealth(request, env) {
  const publicKeyHex = await resolvePublicKeyHex(env);
  return jsonResponse(
    {
      ok: true,
      service: 'klemcad-license-worker',
      publicKeyHex,
      stripeConfigured: Boolean(env?.STRIPE_SECRET_KEY),
      resendConfigured: Boolean(env?.RESEND_API_KEY),
    },
    200,
    request,
    env
  );
}

async function handleCheckout(request, env, fetchImpl) {
  if (!env?.STRIPE_SECRET_KEY) {
    return jsonResponse({ ok: false, error: 'Stripe checkout is not configured on this worker.' }, 503, request, env);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Request body must be valid JSON.' }, 400, request, env);
  }

  const rawSku = String(body?.sku || body?.plan || '')
    .trim()
    .toLowerCase();
  const skuDef = SKU_CATALOG[rawSku];
  if (!skuDef) {
    return jsonResponse(
      {
        ok: false,
        error: `Unsupported SKU "${rawSku}". Expected one of: ${Object.keys(SKU_CATALOG).join(', ')}.`,
      },
      400,
      request,
      env
    );
  }

  const existingToken = String(
    body?.existingLicenseToken ||
      body?.existingToken ||
      body?.existingLicense ||
      body?.licenseKey ||
      body?.token ||
      ''
  ).trim();

  let existingPayload = null;
  if (skuDef.needsExisting) {
    if (!existingToken) {
      return jsonResponse(
        {
          ok: false,
          error: `An existing ${LICENSE_FILENAME} license token is required for upgrades and renewals.`,
        },
        400,
        request,
        env
      );
    }

    const publicKeyHex = await resolvePublicKeyHex(env);
    if (!publicKeyHex) {
      return jsonResponse({ ok: false, error: 'License verification public key is not configured.' }, 500, request, env);
    }

    try {
      existingPayload = await verifyOfflineLicenseSignature(existingToken, publicKeyHex);
    } catch (err) {
      return jsonResponse(
        {
          ok: false,
          error: `Invalid existing ${LICENSE_FILENAME} key: ${err.message}`,
        },
        400,
        request,
        env
      );
    }

    const existingTier = normalizeTier(existingPayload.tier);
    if (skuDef.sku === 'upgrade_pro' && existingTier !== 'maker') {
      const msg =
        existingTier === 'pro'
          ? 'This license is already a Pro Shop license. No upgrade is needed.'
          : `Upgrade to Pro Shop requires a valid Maker ${LICENSE_FILENAME} license.`;
      return jsonResponse({ ok: false, error: msg }, 400, request, env);
    }
    if (skuDef.sku === 'renew_maker' && existingTier !== 'maker') {
      return jsonResponse(
        {
          ok: false,
          error: `Maker renewal requires a valid Maker ${LICENSE_FILENAME} license.`,
        },
        400,
        request,
        env
      );
    }
    if (skuDef.sku === 'renew_pro' && existingTier !== 'pro') {
      return jsonResponse(
        {
          ok: false,
          error: `Pro Shop renewal requires a valid Pro Shop ${LICENSE_FILENAME} license.`,
        },
        400,
        request,
        env
      );
    }
  }

  let redirectUrls;
  try {
    redirectUrls = resolveCheckoutRedirectUrls(body, env);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 400;
    return jsonResponse({ ok: false, error: err.message }, status, request, env);
  }

  const email = String(body?.email || existingPayload?.holder_email || '')
    .trim()
    .toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ ok: false, error: 'Invalid email address.' }, 400, request, env);
  }

  const shopName = String(body?.name || body?.shopName || body?.holderName || existingPayload?.holder_name || '')
    .trim()
    .slice(0, 250);

  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', redirectUrls.successUrl);
  params.set('cancel_url', redirectUrls.cancelUrl);

  if (email) {
    params.set('customer_email', email);
  }
  if (existingPayload?.license_id) {
    params.set('client_reference_id', existingPayload.license_id);
  }

  if (String(env?.STRIPE_AUTOMATIC_TAX || '').toLowerCase() === 'true') {
    params.set('automatic_tax[enabled]', 'true');
  }

  const provisionedPriceId = String(env?.[skuDef.priceEnvVar] || '').trim();
  params.set('line_items[0][quantity]', '1');
  if (provisionedPriceId) {
    params.set('line_items[0][price]', provisionedPriceId);
  } else {
    params.set('line_items[0][price_data][currency]', 'usd');
    params.set('line_items[0][price_data][unit_amount]', String(skuDef.amountCents));
    params.set('line_items[0][price_data][tax_behavior]', 'exclusive');
    params.set('line_items[0][price_data][product_data][name]', skuDef.productName);
    params.set('line_items[0][price_data][product_data][description]', skuDef.description);
    params.set('line_items[0][price_data][product_data][tax_code]', STRIPE_SOFTWARE_TAX_CODE);
  }

  params.set('branding_settings[display_name]', CHECKOUT_BRAND_DISPLAY_NAME);
  if (skuDef.checkoutSummary) {
    params.set('custom_text[submit][message]', skuDef.checkoutSummary);
  }
  params.set('payment_intent_data[description]', skuDef.productName);
  params.set('payment_intent_data[statement_descriptor_suffix]', CHECKOUT_STATEMENT_DESCRIPTOR_SUFFIX);

  params.set('metadata[product]', PRODUCT_ID);
  params.set('metadata[sku]', skuDef.sku);
  params.set('metadata[tier]', skuDef.tier);
  params.set('metadata[action]', skuDef.action);
  if (shopName) {
    params.set('metadata[shop_name]', shopName);
    params.set('metadata[holder_name]', shopName);
  }
  if (email) {
    params.set('metadata[email]', email);
  }
  if (existingPayload) {
    if (existingPayload.license_id) params.set('metadata[license_id]', String(existingPayload.license_id));
    if (existingPayload.tier) params.set('metadata[previous_tier]', String(existingPayload.tier));
    if (existingPayload.upgrade_until) {
      params.set('metadata[previous_upgrade_until]', String(existingPayload.upgrade_until));
    }
    if (existingPayload.issued_at) {
      params.set('metadata[previous_issued_at]', String(existingPayload.issued_at));
    }
  }

  const stripeRes = await fetchImpl(`${STRIPE_API_BASE}/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': STRIPE_CHECKOUT_API_VERSION,
    },
    body: params.toString(),
  });

  const stripeData = await stripeRes.json().catch(() => null);
  if (!stripeRes.ok || !stripeData?.url || !stripeData?.id) {
    const errMsg =
      stripeData?.error?.message || `Stripe Checkout session creation failed (HTTP ${stripeRes.status}).`;
    return jsonResponse({ ok: false, error: errMsg }, 502, request, env);
  }

  return jsonResponse(
    {
      ok: true,
      url: stripeData.url,
      checkoutUrl: stripeData.url,
      sessionId: stripeData.id,
    },
    200,
    request,
    env
  );
}

async function handleClaim(request, url, env, fetchImpl) {
  if (!env?.STRIPE_SECRET_KEY || !env?.KLEMCAD_OFFLINE_PRIVATE_KEY_HEX) {
    return jsonResponse(
      { ok: false, error: 'License minting secrets are not configured on this worker.' },
      503,
      request,
      env
    );
  }

  const sessionId = String(
    url.searchParams.get('session_id') || url.searchParams.get('claim_session_id') || ''
  ).trim();
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    return jsonResponse({ ok: false, error: 'Missing or invalid Stripe session_id.' }, 400, request, env);
  }

  const stripeRes = await fetchImpl(`${STRIPE_API_BASE}/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
    },
  });

  const session = await stripeRes.json().catch(() => null);
  if (!stripeRes.ok || !session?.id) {
    const status = stripeRes.status === 404 ? 404 : 502;
    const errMsg = session?.error?.message || `Unable to retrieve Checkout Session (${stripeRes.status}).`;
    return jsonResponse({ ok: false, error: errMsg }, status, request, env);
  }

  if (session.payment_status !== 'paid') {
    return jsonResponse(
      {
        ok: false,
        status: 'pending',
        message: 'Payment is still processing...',
      },
      202,
      request,
      env
    );
  }

  if (!isSessionForKlemcad(session)) {
    return jsonResponse(
      {
        ok: false,
        error: 'This checkout session does not belong to KlemCAD.',
      },
      403,
      request,
      env
    );
  }

  const skuDef = resolveSkuFromStripeSession(session);
  if (!skuDef) {
    return jsonResponse(
      {
        ok: false,
        error: 'Unable to determine a valid KlemCAD license SKU for this checkout session.',
      },
      403,
      request,
      env
    );
  }

  const allowPerpetualTestLicenses =
    String(env?.ALLOW_PERPETUAL_TEST_LICENSES || '').trim().toLowerCase() === 'true';
  const payload = await buildDeterministicLicensePayloadFromStripeSession(session, {
    allowPerpetualTestLicenses,
  });
  const { token } = await signOfflineLicensePayload(payload, env.KLEMCAD_OFFLINE_PRIVATE_KEY_HEX);

  const wantDownload =
    url.searchParams.get('download') === '1' || url.searchParams.get('download') === 'true';
  if (wantDownload) {
    return new Response(token, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${LICENSE_FILENAME}"`,
        'Cache-Control': 'no-store',
        ...buildCorsHeaders(request, env),
      },
    });
  }

  return jsonResponse(
    {
      ok: true,
      status: 'ready',
      token,
      licenseKey: token,
      filename: LICENSE_FILENAME,
      payload,
    },
    200,
    request,
    env
  );
}

async function handleStripeWebhook(request, env, fetchImpl, options = {}) {
  if (!env?.STRIPE_WEBHOOK_SECRET || !env?.KLEMCAD_OFFLINE_PRIVATE_KEY_HEX) {
    return jsonResponse({ ok: false, error: 'Webhook secrets are not configured.' }, 503, request, env);
  }

  const sigHeader = request.headers.get('Stripe-Signature') || '';
  const rawBody = await request.text();

  try {
    await verifyStripeWebhookSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET, {
      nowSeconds: options.nowSeconds ?? Math.floor(Date.now() / 1000),
      toleranceSeconds: 300,
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message }, 400, request, env);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid webhook JSON payload.' }, 400, request, env);
  }

  if (
    event?.type !== 'checkout.session.completed' &&
    event?.type !== 'checkout.session.async_payment_succeeded'
  ) {
    return jsonResponse({ ok: true, ignored: true, type: event?.type || 'unknown' }, 200, request, env);
  }

  const session = event?.data?.object;
  if (!session || session.payment_status !== 'paid') {
    return jsonResponse({ ok: true, ignored: true, reason: 'payment_not_paid' }, 200, request, env);
  }

  if (!isSessionForKlemcad(session)) {
    return jsonResponse(
      {
        ok: true,
        ignored: true,
        reason: 'product_mismatch',
        product: String(session?.metadata?.product || session?.metadata?.app || 'unknown'),
      },
      200,
      request,
      env
    );
  }

  const skuDef = resolveSkuFromStripeSession(session);
  if (!skuDef) {
    return jsonResponse(
      {
        ok: true,
        ignored: true,
        reason: 'unknown_sku',
        sku: String(session?.metadata?.sku || session?.metadata?.plan || ''),
      },
      200,
      request,
      env
    );
  }
  const allowPerpetualTestLicenses =
    String(env?.ALLOW_PERPETUAL_TEST_LICENSES || '').trim().toLowerCase() === 'true';
  const payload = await buildDeterministicLicensePayloadFromStripeSession(session, {
    allowPerpetualTestLicenses,
  });
  const { token } = await signOfflineLicensePayload(payload, env.KLEMCAD_OFFLINE_PRIVATE_KEY_HEX);

  let emailed = false;
  if (env.RESEND_API_KEY && payload.holder_email) {
    const siteOrigin = String(env.SITE_ORIGIN || DEFAULT_SITE_ORIGIN);
    const fromEmail = String(env.FROM_EMAIL || DEFAULT_FROM_EMAIL);
    const bccEmail = String(env.BCC_EMAIL ?? DEFAULT_BCC_EMAIL).trim();
    const { subject, text, html } = buildLicenseEmailContent({
      payload,
      token,
      skuDef,
      sessionId: session.id,
      siteOrigin,
      isTestMode: isTestStripeSession(session),
    });

    const emailBody = {
      from: fromEmail,
      to: [payload.holder_email],
      reply_to: DEFAULT_REPLY_TO_EMAIL,
      subject,
      html,
      text,
      attachments: [
        {
          filename: LICENSE_FILENAME,
          content: base64EncodeUtf8(token),
        },
      ],
    };
    if (bccEmail && bccEmail.toLowerCase() !== String(payload.holder_email || '').trim().toLowerCase()) {
      emailBody.bcc = [bccEmail];
    }

    const resendRes = await fetchImpl(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(emailBody),
    });

    if (!resendRes.ok) {
      const resendErr = await resendRes.text().catch(() => '');
      return jsonResponse(
        {
          ok: false,
          error: `Resend email delivery failed (HTTP ${resendRes.status}): ${resendErr.slice(0, 240)}`,
        },
        502,
        request,
        env
      );
    }
    emailed = true;
  }

  return jsonResponse(
    {
      ok: true,
      emailed,
      licenseId: payload.license_id,
      tier: payload.tier,
      filename: LICENSE_FILENAME,
    },
    200,
    request,
    env
  );
}

export function createWorkerHandler({ fetchImpl = (...args) => fetch(...args), nowSeconds, now } = {}) {
  return {
    async fetch(request, env) {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: buildCorsHeaders(request, env),
        });
      }

      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';

      try {
        if (request.method === 'GET' && pathname === '/health') {
          return await handleHealth(request, env);
        }
        if (request.method === 'POST' && pathname === '/checkout') {
          return await handleCheckout(request, env, fetchImpl);
        }
        if (request.method === 'GET' && pathname === '/claim') {
          return await handleClaim(request, url, env, fetchImpl);
        }
        if (request.method === 'POST' && pathname === '/subscribe') {
          return await handleSubscribe(request, env, fetchImpl, now ? { now } : {});
        }
        if (request.method === 'POST' && pathname === '/webhook/stripe') {
          return await handleStripeWebhook(request, env, fetchImpl, { nowSeconds });
        }
        return jsonResponse({ ok: false, error: 'Not found' }, 404, request, env);
      } catch (err) {
        console.error('worker: unhandled error', err);
        return jsonResponse(
          { ok: false, error: err?.message || 'Internal worker error' },
          500,
          request,
          env
        );
      }
    },
  };
}

const defaultWorker = createWorkerHandler();
export default defaultWorker;
