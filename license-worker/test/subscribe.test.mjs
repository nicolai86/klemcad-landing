import assert from 'node:assert/strict';
import test from 'node:test';

import { createWorkerHandler } from '../src/index.mjs';
import {
  CASL_SENDER_LINES,
  buildConfirmationEmailContent,
  normalizeEmail,
  subscribeIdempotencyKey,
} from '../src/subscribe.mjs';

const AUDIENCE = 'aud_klemcad_test_123';
const FIXED_NOW = new Date('2026-12-26T07:00:00Z');

function baseEnv(overrides = {}) {
  return {
    SITE_ORIGIN: 'https://klemcad.com',
    RESEND_API_KEY: 're_test_mock',
    RESEND_AUDIENCE_ID: AUDIENCE,
    ...overrides,
  };
}

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function mockResend(routes = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const pathname = new URL(url).pathname;
    const key = `${init.method} ${pathname}`;
    calls.push({ key, url, init, body: init.body ? JSON.parse(init.body) : undefined });
    const handler = routes[key] || routes[`${init.method} *`];
    if (handler) return handler();
    if (key === 'POST /emails') return jsonRes({ id: 'em_1' });
    if (key === 'POST /contacts') return jsonRes({ object: 'contact', id: 'ct_1' }, 201);
    throw new Error(`unexpected fetch ${key}`);
  };
  return { calls, fetchImpl };
}

function subscribeRequest(body, { origin = 'https://klemcad.com', ip = '203.0.113.7' } = {}) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip };
  if (origin) headers.Origin = origin;
  return new Request('https://license.klemcad.com/subscribe', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function silenceConsole(fn) {
  const orig = { error: console.error, log: console.log };
  const logs = { error: [], log: [] };
  console.error = (...a) => logs.error.push(a.join(' '));
  console.log = (...a) => logs.log.push(a.join(' '));
  try {
    return { result: await fn(), logs };
  } finally {
    console.error = orig.error;
    console.log = orig.log;
  }
}

test('normalizeEmail trims, lowercases the domain, and rejects junk', () => {
  assert.equal(normalizeEmail('  Controls+Panel@Shop.CA '), 'Controls+Panel@shop.ca');
  assert.equal(normalizeEmail('a@b'), null);
  assert.equal(normalizeEmail('no-at-sign.com'), null);
  assert.equal(normalizeEmail('two@@shop.ca'), null);
  assert.equal(normalizeEmail('spaces in@shop.ca'), null);
  assert.equal(normalizeEmail('x@-bad.ca'), null);
  assert.equal(normalizeEmail(`${'a'.repeat(65)}@shop.ca`), null);
  assert.equal(normalizeEmail(`a@${'b'.repeat(250)}.ca`), null);
  assert.equal(normalizeEmail(42), null);
});

test('transactional email is factual, links tutorials/changelog, has CASL footer, and zero em-dashes', () => {
  const { subject, text, html } = buildConfirmationEmailContent();
  assert.equal(subject, 'Your KlemCAD links and tutorials');
  assert.ok(text.includes('https://klemcad.com/tutorial/'));
  assert.ok(html.includes('https://klemcad.com/changelog.html'));
  assert.ok(!/discount|\$|sale/i.test(text), 'no promotional pricing content');
  for (const line of CASL_SENDER_LINES) {
    assert.ok(text.includes(line));
    assert.ok(html.includes(line));
  }
  assert.ok(!/\u2014|\x26mdash;|\x26#8212;/.test(text + html), 'no em-dashes');
});

test('POST /subscribe without consent sends one email with an idempotency key and never touches the audience', async () => {
  const { calls, fetchImpl } = mockResend();
  const worker = createWorkerHandler({ fetchImpl, now: () => FIXED_NOW });
  const res = await worker.fetch(
    subscribeRequest({ email: ' Controls@Shop.CA ', consent: false, source: 'home-mobile', os: 'windows' }),
    baseEnv()
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, emailed: true, subscribed: false });
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://klemcad.com');

  assert.deepEqual(calls.map((c) => c.key), ['POST /emails']);
  const send = calls[0];
  assert.equal(send.init.headers.Authorization, 'Bearer re_test_mock');
  const expectedKey = await subscribeIdempotencyKey('Controls@shop.ca', FIXED_NOW);
  assert.equal(send.init.headers['Idempotency-Key'], expectedKey);
  assert.match(expectedKey, /^klemcad-info-[0-9a-f]{64}$/);
  assert.deepEqual(send.body.to, ['Controls@shop.ca']);
  assert.equal(send.body.from, 'KlemCAD <contact@klemcad.com>');
  assert.equal(send.body.reply_to, 'contact@klemcad.com');

  assert.equal(await subscribeIdempotencyKey('controls@shop.ca', new Date('2026-12-26T23:59:59Z')), expectedKey);
  assert.notEqual(await subscribeIdempotencyKey('controls@shop.ca', new Date('2026-12-27T00:00:01Z')), expectedKey);
});

test('POST /subscribe with consent adds contact to audience with consent proof properties', async () => {
  const { calls, fetchImpl } = mockResend();
  const worker = createWorkerHandler({ fetchImpl, now: () => FIXED_NOW });
  const { result: res, logs } = await silenceConsole(() =>
    worker.fetch(subscribeRequest({ email: 'owner@panelshop.ca', consent: true, source: 'pricing' }), baseEnv())
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, emailed: true, subscribed: true });
  assert.deepEqual(calls.map((c) => c.key), ['POST /emails', 'POST /contacts']);
  const contact = calls[1].body;
  assert.equal(contact.email, 'owner@panelshop.ca');
  assert.equal(contact.unsubscribed, false);
  assert.deepEqual(contact.segments, [{ id: AUDIENCE }]);
  assert.deepEqual(contact.properties, {
    consent_source: 'pricing',
    consent_at: '2026-12-26T07:00:00.000Z',
    consent_wording: 'v1-2026-12-26',
  });
  const record = JSON.parse(logs.log.find((l) => l.includes('klemcad_consent')));
  assert.equal(record.source, 'pricing');
  assert.match(record.emailSha256, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(record).includes('owner@panelshop.ca'));
});

test('existing contact counts as success: updated and attached to the segment', async () => {
  const { calls, fetchImpl } = mockResend({
    'POST /contacts': () => jsonRes({ name: 'validation_error', message: 'Contact already exists' }, 409),
    'PATCH *': () => jsonRes({ object: 'contact', id: 'ct_1' }),
    [`POST /contacts/owner%40panelshop.ca/segments/${AUDIENCE}`]: () =>
      jsonRes({ name: 'validation_error', message: 'Contact already exists in segment' }, 422),
  });
  const worker = createWorkerHandler({ fetchImpl, now: () => FIXED_NOW });
  const { result: res } = await silenceConsole(() =>
    worker.fetch(
      subscribeRequest({ email: 'owner@panelshop.ca', consent: true, source: 'early-access', os: 'macos' }),
      baseEnv()
    )
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, emailed: true, subscribed: true });
  assert.deepEqual(calls.map((c) => c.key), [
    'POST /emails',
    'POST /contacts',
    'PATCH /contacts/owner%40panelshop.ca',
    `POST /contacts/owner%40panelshop.ca/segments/${AUDIENCE}`,
  ]);
});

test('honeypot returns ok and does nothing', async () => {
  const { calls, fetchImpl } = mockResend();
  const worker = createWorkerHandler({ fetchImpl });
  const res = await worker.fetch(
    subscribeRequest({ email: 'bot@spam.com', consent: true, source: 'pricing', website: 'http://spam' }),
    baseEnv()
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(calls.length, 0);
});

test('validation: bad email, unknown source, bad os, pricing without consent, bad JSON -> 400', async () => {
  const { calls, fetchImpl } = mockResend();
  const worker = createWorkerHandler({ fetchImpl });
  const cases = [
    [{ email: 'not-an-email', consent: false, source: 'home-mobile' }, /valid email/],
    [{ email: 'controls@shop.ca', consent: false, source: 'newsletter' }, /Unknown source/],
    [{ email: 'controls@shop.ca', consent: false, source: 'home-mobile', os: 'beos' }, /Unknown os/],
    [{ email: 'controls@shop.ca', consent: false, source: 'pricing' }, /Tick the checkbox/],
    [{ email: 'controls@shop.ca', consent: false, source: 'early-access' }, /Tick the checkbox/],
  ];
  for (const [body, pattern] of cases) {
    const res = await worker.fetch(subscribeRequest(body), baseEnv());
    assert.equal(res.status, 400, JSON.stringify(body));
    const json = await res.json();
    assert.equal(json.ok, false);
    assert.match(json.error, pattern);
  }
  const { result: badJson } = await silenceConsole(() => worker.fetch(subscribeRequest('{nope'), baseEnv()));
  assert.equal(badJson.status, 400);
  assert.equal(calls.length, 0);
});

test('disallowed or missing Origin -> 403', async () => {
  const { calls, fetchImpl } = mockResend();
  const worker = createWorkerHandler({ fetchImpl });
  const body = { email: 'victim@example.com', consent: false, source: 'home-mobile' };
  for (const origin of ['https://evil.example', null]) {
    const res = await worker.fetch(subscribeRequest(body, { origin }), baseEnv());
    assert.equal(res.status, 403);
    assert.equal((await res.json()).ok, false);
  }
  assert.equal(calls.length, 0);
});

test('missing RESEND_API_KEY or missing audience with consent -> 503', async () => {
  const { calls, fetchImpl } = mockResend();
  const worker = createWorkerHandler({ fetchImpl });
  for (const [body, env] of [
    [{ email: 'controls@shop.ca', consent: false, source: 'home-mobile' }, baseEnv({ RESEND_API_KEY: '' })],
    [{ email: 'controls@shop.ca', consent: true, source: 'pricing' }, baseEnv({ RESEND_AUDIENCE_ID: '' })],
  ]) {
    const { result: res } = await silenceConsole(() => worker.fetch(subscribeRequest(body), env));
    assert.equal(res.status, 503);
  }
  assert.equal(calls.length, 0);
});

test('per-IP rate limit binding: keyed on CF-Connecting-IP, 429 when exceeded', async () => {
  const { calls, fetchImpl } = mockResend();
  const seenKeys = [];
  const env = baseEnv({
    SUBSCRIBE_RATE_LIMITER: {
      limit: async ({ key }) => {
        seenKeys.push(key);
        return { success: seenKeys.length <= 1 };
      },
    },
  });
  const worker = createWorkerHandler({ fetchImpl });
  const body = { email: 'controls@shop.ca', consent: false, source: 'home-mobile' };
  const first = await worker.fetch(subscribeRequest(body, { ip: '198.51.100.9' }), env);
  assert.equal(first.status, 200);
  const second = await worker.fetch(subscribeRequest(body, { ip: '198.51.100.9' }), env);
  assert.equal(second.status, 429);
  assert.equal(second.headers.get('Retry-After'), '60');
  assert.deepEqual(seenKeys, ['subscribe:198.51.100.9', 'subscribe:198.51.100.9']);
  assert.equal(calls.length, 1);
});
