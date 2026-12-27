// POST /subscribe: email capture for KlemCAD v1.0 launch notices and desktop links.
//
// Single opt-in with an explicit consent checkbox:
//   * Visitors receive ONE factual transactional email (links + quick-start info).
//     A Resend Idempotency-Key derived from sha256(email|UTC date) caps delivery to
//     one email per address per day.
//   * Only visitors who tick the consent checkbox (`consent: true`) are added to the
//     Resend audience (segment) RESEND_AUDIENCE_ID. Addresses without consent are never stored.
//
// CASL: every email identifies the sender and carries the Canadian mailing address.

import { escapeHtml, isAllowedOrigin, jsonResponse } from './http.mjs';

const RESEND_API_BASE = 'https://api.resend.com';
const DEFAULT_SUBSCRIBE_FROM_EMAIL = 'KlemCAD <contact@klemcad.com>';
const REPLY_TO_EMAIL = 'contact@klemcad.com';
const TUTORIALS_URL = 'https://klemcad.com/tutorial/';
const CHANGELOG_URL = 'https://klemcad.com/changelog.html';

export const SUBSCRIBE_SOURCES = Object.freeze([
  'home-mobile',
  'early-access',
  'download-desktop',
  'pricing',
]);
export const SUBSCRIBE_OS = Object.freeze(['windows', 'macos', 'linux']);

// Proof of consent (CASL): exact checkbox wording shown on klemcad.com, versioned.
export const CONSENT_WORDING_VERSION = 'v1-2026-12-26';
export const CONSENT_WORDING =
  'Email me KlemCAD v1.0 release updates and launch pricing notices. Unsubscribe anytime.';

export const CASL_SENDER_LINES = Object.freeze([
  'Raphael Randschau, KlemCAD',
  '12560 Dome Creek Road, Dome Creek, BC V0J 1H0, Canada',
]);

const MAX_EMAIL_LENGTH = 254;
const MAX_LOCAL_PART_LENGTH = 64;
const LOCAL_PART_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Trim, lowercase the domain, and validate. Returns the normalized address or null.
 */
export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EMAIL_LENGTH) return null;
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1).toLowerCase();
  if (local.length > MAX_LOCAL_PART_LENGTH) return null;
  if (!LOCAL_PART_RE.test(local) || !DOMAIN_RE.test(domain)) return null;
  return `${local}@${domain}`;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** One transactional email per address per UTC day. */
export async function subscribeIdempotencyKey(email, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  return `klemcad-info-${await sha256Hex(`${email.toLowerCase()}|${day}`)}`;
}

/**
 * Plain, factual transactional email. Independent of `os`, `source`, and time so
 * an idempotent retry sends a byte-identical payload.
 */
export function buildConfirmationEmailContent() {
  const subject = 'Your KlemCAD links and tutorials';

  const text = [
    'Here are the KlemCAD links you requested.',
    '',
    `Step-by-step tutorials: ${TUTORIALS_URL}`,
    `Release changelog: ${CHANGELOG_URL}`,
    '',
    'KlemCAD runs natively on macOS, Windows, and Linux with local .ecad files and checks CSA C22.2 No. 14/286, UL 508A, NFPA 79, CEC/NEC, and IEC 60890 rules as you design.',
    '',
    'Questions about a panel build or shop pilot? Reply directly to this email.',
    '',
    'You received this one-time email because this address was entered in a form on klemcad.com.',
    ...CASL_SENDER_LINES,
    REPLY_TO_EMAIL,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#ffffff;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;line-height:1.55;font-size:15px;">
  <div style="max-width:560px;margin:0 auto;">
    <p style="margin:0 0 12px;">Here are the KlemCAD links you requested:</p>
    <ul style="margin:0 0 18px 18px;padding:0;">
      <li style="margin-bottom:6px;"><a href="${TUTORIALS_URL}" style="color:#b45309;font-weight:600;">Step-by-step tutorials</a></li>
      <li style="margin-bottom:6px;"><a href="${CHANGELOG_URL}" style="color:#b45309;font-weight:600;">Release changelog</a></li>
    </ul>
    <p style="margin:0 0 16px;">KlemCAD runs natively on macOS, Windows, and Linux with local <code>.ecad</code> files and checks CSA C22.2 No. 14/286, UL 508A, NFPA 79, CEC/NEC, and IEC 60890 rules as you design.</p>
    <p style="margin:0 0 24px;">Questions about a panel build or shop pilot? Reply directly to this email.</p>
    <p style="margin:0;padding-top:12px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;">
      You received this one-time email because this address was entered in a form on klemcad.com.<br />
      ${CASL_SENDER_LINES.map(escapeHtml).join('<br />\n      ')}<br />
      <a href="mailto:${REPLY_TO_EMAIL}" style="color:#6b7280;">${REPLY_TO_EMAIL}</a>
    </p>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

async function readErrorText(res) {
  try {
    return (await res.text()).slice(0, 240);
  } catch (err) {
    console.error('subscribe: failed to read Resend error body', err);
    return '';
  }
}

function isAlreadyExists(status, bodyText) {
  return status === 409 || /already\s+exist/i.test(bodyText);
}

async function resendRequest(fetchImpl, env, method, path, body, extraHeaders = {}) {
  return fetchImpl(`${RESEND_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function addConsentingContact(fetchImpl, env, email, consentRecord) {
  const audienceId = String(env.RESEND_AUDIENCE_ID).trim();
  const properties = {
    consent_source: consentRecord.source,
    consent_at: consentRecord.consentAt,
    consent_wording: consentRecord.wordingVersion,
  };

  const createRes = await resendRequest(fetchImpl, env, 'POST', '/contacts', {
    email,
    unsubscribed: false,
    properties,
    segments: [{ id: audienceId }],
  });
  if (createRes.ok) return;

  const createErr = await readErrorText(createRes);
  if (!isAlreadyExists(createRes.status, createErr)) {
    throw new Error(`Resend contact create failed (HTTP ${createRes.status}): ${createErr}`);
  }

  const encoded = encodeURIComponent(email);
  const updateRes = await resendRequest(fetchImpl, env, 'PATCH', `/contacts/${encoded}`, {
    unsubscribed: false,
    properties,
  });
  if (!updateRes.ok) {
    const updateErr = await readErrorText(updateRes);
    throw new Error(`Resend contact update failed (HTTP ${updateRes.status}): ${updateErr}`);
  }

  const segRes = await resendRequest(
    fetchImpl,
    env,
    'POST',
    `/contacts/${encoded}/segments/${encodeURIComponent(audienceId)}`
  );
  if (!segRes.ok) {
    const segErr = await readErrorText(segRes);
    if (!isAlreadyExists(segRes.status, segErr)) {
      throw new Error(`Resend segment add failed (HTTP ${segRes.status}): ${segErr}`);
    }
  }
}

async function checkRateLimit(env, request) {
  const limiter = env?.SUBSCRIBE_RATE_LIMITER;
  if (!limiter || typeof limiter.limit !== 'function') return true;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  try {
    const { success } = await limiter.limit({ key: `subscribe:${ip}` });
    return Boolean(success);
  } catch (err) {
    console.error('subscribe: rate limiter error', err);
    return true;
  }
}

export async function handleSubscribe(request, env, fetchImpl, { now = () => new Date() } = {}) {
  const origin = request.headers.get('Origin') || '';
  if (!isAllowedOrigin(origin, env)) {
    return jsonResponse({ ok: false, error: 'Origin not allowed.' }, 403, request, env);
  }

  let body;
  try {
    body = await request.json();
  } catch (err) {
    console.error('subscribe: invalid JSON body', err?.message || err);
    return jsonResponse({ ok: false, error: 'Request body must be valid JSON.' }, 400, request, env);
  }
  if (!body || typeof body !== 'object') {
    return jsonResponse({ ok: false, error: 'Request body must be a JSON object.' }, 400, request, env);
  }

  // Honeypot: bots fill every field. Pretend success, do nothing.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return jsonResponse({ ok: true }, 200, request, env);
  }

  const email = normalizeEmail(body.email);
  if (!email) {
    return jsonResponse(
      { ok: false, error: 'Please enter a valid email address, like you@yourpanelshop.com.' },
      400,
      request,
      env
    );
  }
  const source = String(body.source || '');
  if (!SUBSCRIBE_SOURCES.includes(source)) {
    return jsonResponse(
      { ok: false, error: `Unknown source "${source}". Expected one of: ${SUBSCRIBE_SOURCES.join(', ')}.` },
      400,
      request,
      env
    );
  }
  const consent = body.consent === true;
  if ((source === 'pricing' || source === 'early-access') && !consent) {
    return jsonResponse(
      { ok: false, error: 'Tick the checkbox so we can send you KlemCAD v1.0 release updates.' },
      400,
      request,
      env
    );
  }
  const os = body.os == null || body.os === '' ? null : String(body.os);
  if (os !== null && !SUBSCRIBE_OS.includes(os)) {
    return jsonResponse(
      { ok: false, error: `Unknown os "${os}". Expected one of: ${SUBSCRIBE_OS.join(', ')}.` },
      400,
      request,
      env
    );
  }

  if (!env?.RESEND_API_KEY || (consent && !String(env?.RESEND_AUDIENCE_ID || '').trim())) {
    console.error('subscribe: RESEND_API_KEY or RESEND_AUDIENCE_ID is not configured');
    return jsonResponse({ ok: false, error: 'Email signup is not configured on this worker.' }, 503, request, env);
  }

  if (!(await checkRateLimit(env, request))) {
    return jsonResponse(
      { ok: false, error: 'Too many requests from your network. Please wait a minute and try again.' },
      429,
      request,
      env,
      { 'Retry-After': '60' }
    );
  }

  const nowDate = now();
  const { subject, text, html } = buildConfirmationEmailContent();
  const idempotencyKey = await subscribeIdempotencyKey(email, nowDate);
  const sendRes = await resendRequest(
    fetchImpl,
    env,
    'POST',
    '/emails',
    {
      from: String(env.SUBSCRIBE_FROM_EMAIL || DEFAULT_SUBSCRIBE_FROM_EMAIL),
      to: [email],
      reply_to: REPLY_TO_EMAIL,
      subject,
      html,
      text,
    },
    { 'Idempotency-Key': idempotencyKey }
  );

  let emailed = true;
  let alreadySentToday = false;
  if (!sendRes.ok) {
    const sendErr = await readErrorText(sendRes);
    if (sendRes.status === 409 && /idempot/i.test(sendErr)) {
      emailed = false;
      alreadySentToday = true;
    } else {
      console.error(`subscribe: Resend email send failed (HTTP ${sendRes.status}): ${sendErr}`);
      return jsonResponse(
        { ok: false, error: 'We could not send the email right now. Please try again in a few minutes.' },
        502,
        request,
        env
      );
    }
  }

  let subscribed = false;
  if (consent) {
    const consentRecord = {
      event: 'klemcad_consent',
      emailSha256: await sha256Hex(email.toLowerCase()),
      source,
      os,
      consentAt: nowDate.toISOString(),
      wordingVersion: CONSENT_WORDING_VERSION,
      wording: CONSENT_WORDING,
      audienceId: String(env.RESEND_AUDIENCE_ID).trim(),
    };
    try {
      await addConsentingContact(fetchImpl, env, email, consentRecord);
    } catch (err) {
      console.error(`subscribe: ${err?.message || err}`);
      return jsonResponse(
        {
          ok: false,
          emailed,
          subscribed: false,
          error: emailed
            ? 'We sent your links, but could not save your update signup. Please try again later.'
            : 'We could not save your update signup right now. Please try again later.',
        },
        502,
        request,
        env
      );
    }
    subscribed = true;
    console.log(JSON.stringify(consentRecord));
  }

  const result = { ok: true, emailed, subscribed };
  if (alreadySentToday) result.alreadySentToday = true;
  return jsonResponse(result, 200, request, env);
}
