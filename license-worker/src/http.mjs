export const DEFAULT_SITE_ORIGIN = 'https://klemcad.com';

export function isAllowedOrigin(origin, env) {
  if (!origin) return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  const configuredOrigin = String(env?.SITE_ORIGIN || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
  if (origin === configuredOrigin) return true;

  if (parsed.protocol === 'https:') {
    const host = parsed.hostname.toLowerCase();
    if (host === 'klemcad.com' || host.endsWith('.klemcad.com') || host.endsWith('.pages.dev')) {
      return true;
    }
  }

  if (parsed.protocol === 'http:') {
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return true;
    }
  }

  return false;
}

export function buildCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const fallbackOrigin = String(env?.SITE_ORIGIN || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
  const allowOrigin = isAllowedOrigin(origin, env) ? origin : fallbackOrigin;

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Stripe-Signature',
    'Access-Control-Expose-Headers': 'Content-Disposition',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function jsonResponse(body, status, request, env, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildCorsHeaders(request, env),
      ...extraHeaders,
    },
  });
}

export function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}
