#!/usr/bin/env node
// Analyze Cloudflare traffic for klemcad.com (or any zone) using the Cloudflare GraphQL Analytics API.
// Zero external dependencies (uses Node.js built-in fetch).
//
// Usage:
//   node scripts/analyze-cf-traffic.mjs [options]
//
// Options:
//   --domain <host>     Zone domain (default: klemcad.com)
//   --days <N>          Daily lookback window in days (default: 7)
//   --hours <N>         Hourly & adaptive lookback window in hours (default: 48)
//   --top <N>           Max rows per breakdown table (default: 15)
//   --env-file <path>   Explicit .env file (default: auto-loads ./.env.prod or ../.env.prod)
//   --json              Emit machine-readable JSON instead of formatted tables
//   -h, --help          Show this help

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const CF_REST_API = 'https://api.cloudflare.com/client/v4';
const CF_GRAPHQL_API = 'https://api.cloudflare.com/client/v4/graphql';

function parseArgs(argv) {
  const opts = {
    domain: 'klemcad.com',
    days: 7,
    hours: 48,
    top: 15,
    envFile: null,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--domain' || arg === '-d') {
      opts.domain = String(argv[++i] || '').trim();
    } else if (arg.startsWith('--domain=')) {
      opts.domain = arg.slice('--domain='.length).trim();
    } else if (arg === '--days') {
      opts.days = Number.parseInt(argv[++i], 10);
    } else if (arg.startsWith('--days=')) {
      opts.days = Number.parseInt(arg.slice('--days='.length), 10);
    } else if (arg === '--hours') {
      opts.hours = Number.parseInt(argv[++i], 10);
    } else if (arg.startsWith('--hours=')) {
      opts.hours = Number.parseInt(arg.slice('--hours='.length), 10);
    } else if (arg === '--top') {
      opts.top = Number.parseInt(argv[++i], 10);
    } else if (arg.startsWith('--top=')) {
      opts.top = Number.parseInt(arg.slice('--top='.length), 10);
    } else if (arg === '--env-file') {
      opts.envFile = argv[++i];
    } else if (arg.startsWith('--env-file=')) {
      opts.envFile = arg.slice('--env-file='.length);
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}. Run with --help for usage.`);
    }
  }
  if (!Number.isFinite(opts.days) || opts.days < 1 || opts.days > 90) {
    throw new Error('--days must be an integer between 1 and 90.');
  }
  if (!Number.isFinite(opts.hours) || opts.hours < 1 || opts.hours > 168) {
    throw new Error('--hours must be an integer between 1 and 168.');
  }
  if (!Number.isFinite(opts.top) || opts.top < 1 || opts.top > 100) {
    throw new Error('--top must be an integer between 1 and 100.');
  }
  return opts;
}

function printHelp() {
  console.log(`Cloudflare Traffic Analyzer for klemcad.com

Usage:
  node scripts/analyze-cf-traffic.mjs [options]

Options:
  --domain <host>     Cloudflare zone name (default: klemcad.com)
  --days <N>          Daily lookback window in days (default: 7, max: 90)
  --hours <N>         Hourly & adaptive lookback window in hours (default: 48, max: 168)
  --top <N>           Rows to show per breakdown table (default: 15)
  --env-file <path>   Path to .env file (default: ./.env.prod, ../.env.prod)
  --json              Output structured JSON instead of formatted tables
  -h, --help          Show this help message

Environment Variables:
  CLOUDFLARE_ANALYTICS_TOKEN  Preferred token (Account/Zone Analytics:Read)
  CLOUDFLARE_API_TOKEN        Fallback token (also used for Zone ID lookup if needed)
  CLOUDFLARE_ZONE_ID          Optional zone ID (skips /zones lookup)
`);
}

function loadEnvFile(explicitPath) {
  const candidates = explicitPath
    ? [path.resolve(explicitPath)]
    : [
        path.join(REPO_ROOT, '.env.prod'),
        path.join(REPO_ROOT, '..', '.env.prod'),
      ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const content = fs.readFileSync(candidate, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const stripped = line.startsWith('export ') ? line.slice('export '.length).trim() : line;
      const eqIdx = stripped.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = stripped.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let val = stripped.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      } else {
        const commentIdx = val.indexOf(' #');
        if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
    return candidate;
  }
  return null;
}

async function cfRest(endpoint, token) {
  const res = await fetch(`${CF_REST_API}${endpoint}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && body.success !== false, status: res.status, body };
}

async function cfGraphQL(query, variables, token) {
  const res = await fetch(CF_GRAPHQL_API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  return {
    ok: res.ok && (!body.errors || body.errors.length === 0),
    status: res.status,
    data: body.data || null,
    errors: body.errors || (res.ok ? [] : [{ message: `HTTP ${res.status}` }]),
  };
}

async function resolveZone(domain, tokens) {
  const envZoneId = String(process.env.CLOUDFLARE_ZONE_ID || '').trim();
  if (envZoneId) {
    return { id: envZoneId, name: domain, plan: 'unknown' };
  }
  const errors = [];
  for (const { label, token } of tokens) {
    const resp = await cfRest(`/zones?name=${encodeURIComponent(domain)}`, token);
    if (resp.ok && Array.isArray(resp.body?.result) && resp.body.result.length > 0) {
      const z = resp.body.result[0];
      return {
        id: z.id,
        name: z.name,
        status: z.status,
        plan: z.plan?.name || 'unknown',
        accountId: z.account?.id || null,
      };
    }
    const errMsg = resp.body?.errors?.map((e) => e.message).join('; ') || `HTTP ${resp.status}`;
    errors.push(`${label}: ${errMsg}`);
  }
  throw new Error(`Could not resolve Cloudflare zone "${domain}" (${errors.join(' | ')})`);
}

function isoDateDaysAgo(days) {
  const d = new Date(Date.now() - days * 86400_000);
  return d.toISOString().slice(0, 10);
}

function isoTimestampHoursAgo(hours) {
  const d = new Date(Date.now() - hours * 3600_000);
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

async function queryDailyAndHourly(zoneId, days, hours, token) {
  const dateGeq = isoDateDaysAgo(days);
  const dateLeq = isoDateDaysAgo(0);
  const dtGeq = isoTimestampHoursAgo(hours);
  const dtLeq = isoTimestampHoursAgo(0);

  const query = `
    query ZoneTrafficSummary(
      $zoneTag: string!
      $dateGeq: Date!
      $dateLeq: Date!
      $dtGeq: Time!
      $dtLeq: Time!
    ) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          daily: httpRequests1dGroups(
            limit: 90
            orderBy: [date_ASC]
            filter: { date_geq: $dateGeq, date_leq: $dateLeq }
          ) {
            dimensions { date }
            sum {
              requests
              pageViews
              cachedRequests
              threats
              bytes
              countryMap { clientCountryName requests threats }
              responseStatusMap { edgeResponseStatus requests }
              contentTypeMap { edgeResponseContentTypeName requests }
              browserMap { uaBrowserFamily pageViews }
            }
            uniq { uniques }
          }
          hourly: httpRequests1hGroups(
            limit: 168
            orderBy: [datetime_ASC]
            filter: { datetime_geq: $dtGeq, datetime_leq: $dtLeq }
          ) {
            dimensions { datetime }
            sum {
              requests
              pageViews
              cachedRequests
              threats
            }
            uniq { uniques }
          }
        }
      }
    }
  `;

  const resp = await cfGraphQL(
    query,
    { zoneTag: zoneId, dateGeq, dateLeq, dtGeq, dtLeq },
    token
  );
  if (!resp.ok && !resp.data?.viewer?.zones?.[0]) {
    return { ok: false, errors: resp.errors, daily: [], hourly: [] };
  }
  const zone = resp.data?.viewer?.zones?.[0] || {};
  return {
    ok: true,
    errors: resp.errors,
    daily: zone.daily || [],
    hourly: zone.hourly || [],
  };
}

async function querySingleAdaptive(
  zoneId,
  alias,
  dimensionsExpr,
  hours,
  limit,
  token,
  extraFilter = ''
) {
  // Cloudflare Free plan limits httpRequestsAdaptiveGroups lookback to 24h (86400s).
  const windows = hours > 24 ? [hours, 24] : [hours];
  const filterClause = extraFilter
    ? `datetime_geq: $dtGeq, datetime_leq: $dtLeq, ${extraFilter}`
    : `datetime_geq: $dtGeq, datetime_leq: $dtLeq`;
  const query = `
    query Adaptive_${alias}($zoneTag: string!, $dtGeq: Time!, $dtLeq: Time!, $limit: Int!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          rows: httpRequestsAdaptiveGroups(
            limit: $limit
            orderBy: [count_DESC]
            filter: { ${filterClause} }
          ) {
            count
            dimensions { ${dimensionsExpr} }
          }
        }
      }
    }
  `;
  let lastError = null;
  for (const w of windows) {
    const resp = await cfGraphQL(
      query,
      {
        zoneTag: zoneId,
        dtGeq: isoTimestampHoursAgo(w),
        dtLeq: isoTimestampHoursAgo(0),
        limit,
      },
      token
    );
    const rows = resp.data?.viewer?.zones?.[0]?.rows;
    if (Array.isArray(rows) && (!resp.errors || resp.errors.length === 0)) {
      return { ok: true, windowHours: w, rows };
    }
    lastError = resp.errors?.map((e) => e.message).join('; ') || `HTTP ${resp.status}`;
    // If field access is denied, no need to retry shorter window
    if (/does not have access|cannot query field|unknown field/i.test(lastError)) {
      break;
    }
  }
  return { ok: false, windowHours: hours, rows: [], error: lastError };
}

async function queryAdaptiveGroups(zoneId, hours, top, token) {
  const limit = Math.max(top, 25);
  const [byPath, by404, byReferer, byHost, byAsnDesc, byUserAgent, byCountry, byMethod, byStatus] =
    await Promise.all([
      querySingleAdaptive(zoneId, 'byPath', 'clientRequestPath edgeResponseStatus', hours, limit, token),
      querySingleAdaptive(
        zoneId,
        'by404',
        'clientRequestHTTPHost clientRequestPath',
        hours,
        limit,
        token,
        'edgeResponseStatus: 404'
      ),
      querySingleAdaptive(zoneId, 'byReferer', 'clientRefererHost', hours, limit, token),
      querySingleAdaptive(zoneId, 'byHost', 'clientRequestHTTPHost', hours, limit, token),
      querySingleAdaptive(zoneId, 'byAsnDesc', 'clientAsn clientASNDescription', hours, limit, token),
      querySingleAdaptive(zoneId, 'byUserAgent', 'userAgent', hours, limit, token),
      querySingleAdaptive(zoneId, 'byCountry', 'clientCountryName', hours, limit, token),
      querySingleAdaptive(zoneId, 'byMethod', 'clientRequestHTTPMethodName', hours, 10, token),
      querySingleAdaptive(zoneId, 'byStatus', 'edgeResponseStatus', hours, 15, token),
    ]);

  let byAsn = byAsnDesc;
  if (!byAsn.ok) {
    byAsn = await querySingleAdaptive(zoneId, 'byAsn', 'clientAsn', hours, limit, token);
  }

  const results = { byPath, by404, byReferer, byHost, byAsn, byUserAgent, byCountry, byMethod, byStatus };
  const okEntries = Object.values(results).filter((r) => r.ok);
  const windowHours = okEntries.length > 0 ? Math.min(...okEntries.map((r) => r.windowHours)) : hours;
  const unavailable = Object.entries(results)
    .filter(([, r]) => !r.ok)
    .map(([k, r]) => `${k}: ${r.error}`);

  return {
    ok: okEntries.length > 0,
    windowHours,
    unavailable,
    byPath: byPath.rows,
    by404: by404.rows,
    byReferer: byReferer.rows,
    byHost: byHost.rows,
    byAsn: byAsn.rows,
    byUserAgent: byUserAgent.rows,
    byCountry: byCountry.rows,
    byMethod: byMethod.rows,
    byStatus: byStatus.rows,
  };
}

async function queryRumAnalytics(accountId, domain, hours, top, token) {
  if (!accountId) return { ok: false, reason: 'no accountId' };
  const windows = hours > 24 ? [hours, 24] : [hours];
  const query = `
    query RumBreakdown($accountTag: string!, $dtGeq: Time!, $dtLeq: Time!, $host: string!, $limit: Int!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          byReferer: rumPageloadEventsAdaptiveGroups(
            limit: $limit
            orderBy: [sum_visits_DESC]
            filter: { datetime_geq: $dtGeq, datetime_leq: $dtLeq, requestHost: $host }
          ) {
            count
            sum { visits }
            dimensions { refererHost }
          }
          byPath: rumPageloadEventsAdaptiveGroups(
            limit: $limit
            orderBy: [sum_visits_DESC]
            filter: { datetime_geq: $dtGeq, datetime_leq: $dtLeq, requestHost: $host }
          ) {
            count
            sum { visits }
            dimensions { requestPath }
          }
          byCountry: rumPageloadEventsAdaptiveGroups(
            limit: $limit
            orderBy: [sum_visits_DESC]
            filter: { datetime_geq: $dtGeq, datetime_leq: $dtLeq, requestHost: $host }
          ) {
            count
            sum { visits }
            dimensions { countryName }
          }
        }
      }
    }
  `;
  for (const w of windows) {
    const resp = await cfGraphQL(
      query,
      {
        accountTag: accountId,
        dtGeq: isoTimestampHoursAgo(w),
        dtLeq: isoTimestampHoursAgo(0),
        host: domain,
        limit: top,
      },
      token
    );
    const acc = resp.data?.viewer?.accounts?.[0];
    if (acc && (!resp.errors || resp.errors.length === 0)) {
      const totalVisits = (acc.byPath || []).reduce((a, r) => a + (r.sum?.visits || 0), 0);
      return {
        ok: totalVisits > 0,
        windowHours: w,
        totalVisits,
        byReferer: acc.byReferer || [],
        byPath: acc.byPath || [],
        byCountry: acc.byCountry || [],
      };
    }
  }
  return { ok: false };
}

async function queryFirewallEvents(zoneId, hours, top, token) {
  const windows = hours > 24 ? [hours, 24] : [hours];
  const query = `
    query FirewallSummary(
      $zoneTag: string!
      $dtGeq: Time!
      $dtLeq: Time!
      $limit: Int!
    ) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          events: firewallEventsAdaptiveGroups(
            limit: $limit
            orderBy: [count_DESC]
            filter: { datetime_geq: $dtGeq, datetime_leq: $dtLeq }
          ) {
            count
            dimensions { action source clientCountryName clientAsn clientRequestPath }
          }
        }
      }
    }
  `;
  for (const w of windows) {
    const resp = await cfGraphQL(
      query,
      {
        zoneTag: zoneId,
        dtGeq: isoTimestampHoursAgo(w),
        dtLeq: isoTimestampHoursAgo(0),
        limit: top,
      },
      token
    );
    const events = resp.data?.viewer?.zones?.[0]?.events;
    if (Array.isArray(events)) {
      return { ok: true, windowHours: w, events };
    }
  }
  return { ok: false, events: [] };
}

function aggregateMap(dailyRows, mapKey, dimKey, valKey) {
  const totals = new Map();
  for (const row of dailyRows) {
    const list = row.sum?.[mapKey] || [];
    for (const item of list) {
      const k = String(item[dimKey] ?? '(none)');
      totals.set(k, (totals.get(k) || 0) + (Number(item[valKey]) || 0));
    }
  }
  return [...totals.entries()]
    .map(([key, value]) => ({ key, value }))
    .sort((a, b) => b.value - a.value);
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('en-US');
}

function fmtPct(part, total) {
  if (!total) return '0.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

function padRight(str, len) {
  const s = String(str);
  return s.length >= len ? s.slice(0, len) : s + ' '.repeat(len - s.length);
}

function padLeft(str, len) {
  const s = String(str);
  return s.length >= len ? s : ' '.repeat(len - s.length) + s;
}

function bar(value, max, width = 24) {
  if (!max || !value) return '';
  const n = Math.max(1, Math.round((value / max) * width));
  return '#'.repeat(n);
}

function printSection(title) {
  console.log(`\n=== ${title} ===`);
}

function printTable(headers, rows, rightAlignCols = new Set()) {
  if (!rows.length) {
    console.log('  (no data)');
    return;
  }
  const widths = headers.map((h, idx) =>
    Math.max(
      h.length,
      ...rows.map((r) => String(r[idx] ?? '').length)
    )
  );
  const headerLine = headers
    .map((h, i) => (rightAlignCols.has(i) ? padLeft(h, widths[i]) : padRight(h, widths[i])))
    .join('  ');
  console.log(`  ${headerLine}`);
  console.log(`  ${widths.map((w) => '-'.repeat(w)).join('  ')}`);
  for (const r of rows) {
    const line = r
      .map((cell, i) => (rightAlignCols.has(i) ? padLeft(cell, widths[i]) : padRight(cell, widths[i])))
      .join('  ');
    console.log(`  ${line}`);
  }
}

function classifyUserAgent(ua) {
  const s = String(ua || '').toLowerCase();
  if (!s) return 'empty-ua';
  if (/gptbot|chatgpt|oai-searchbot|claudebot|anthropic|perplexitybot|bytespider|ccbot|meta-externalagent|amazonbot|applebot-extended/.test(s)) {
    return 'ai-crawler';
  }
  if (/googlebot|bingbot|duckduckbot|yandexbot|baiduspider|slurp|sogou|exabot|petalbot|ahrefsbot|semrushbot|mj12bot|dotbot|seznambot/.test(s)) {
    return 'search-seo-bot';
  }
  if (/facebookexternalhit|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp/.test(s)) {
    return 'social-preview-bot';
  }
  if (/curl|wget|python-requests|python-urllib|httpx|aiohttp|go-http-client|libwww|scrapy|zgrab|censys|shodan|nmap|masscan|nikto|nuclei|okhttp|axios|node-fetch|headlesschrome/.test(s)) {
    return 'script-scanner-bot';
  }
  if (/bot|crawler|spider|monitor|uptime|pingdom|statuscake|datadog|lighthouse|pagespeed/.test(s)) {
    return 'other-bot';
  }
  if (/mozilla\/5\.0/.test(s) && /(chrome|safari|firefox|edg|opera)/.test(s)) {
    return 'browser-ua';
  }
  return 'other-client';
}

function truncate(str, max = 80) {
  const s = String(str ?? '');
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}

function isProbePath(p) {
  const s = String(p || '').toLowerCase();
  return (
    /wp-login|wp-admin|wp-content|wp-includes|xmlrpc\.php|\.env|\.git|phpmyadmin|admin\.php|config\.php|shell|boaform|cgi-bin|\.aws|actuator|solr|eval-stdin|vendor\/phpunit|autodiscover|__vite-browser/.test(s)
  );
}

function buildDiagnosis(daily, adaptive, rum) {
  const notes = [];
  const totalReq = daily.reduce((acc, r) => acc + (r.sum?.requests || 0), 0);
  const totalPv = daily.reduce((acc, r) => acc + (r.sum?.pageViews || 0), 0);

  if (totalReq > 0) {
    const pvRatio = (totalPv / totalReq) * 100;
    notes.push(
      `Period total: ${fmtNum(totalReq)} requests, ${fmtNum(totalPv)} HTML pageViews (${pvRatio.toFixed(1)}% of requests).`
    );
  }

  // Spike day detection
  if (daily.length >= 2) {
    const sorted = [...daily].sort((a, b) => (b.sum?.requests || 0) - (a.sum?.requests || 0));
    const peak = sorted[0];
    const median = sorted[Math.floor(sorted.length / 2)];
    const peakReq = peak.sum?.requests || 0;
    const medReq = median.sum?.requests || 0;
    if (peakReq > 0) {
      const mult = medReq > 0 ? `${(peakReq / medReq).toFixed(1)}x median` : 'peak day';
      notes.push(
        `Peak day: ${peak.dimensions.date} with ${fmtNum(peakReq)} requests, ${fmtNum(peak.sum?.pageViews || 0)} pageViews, ${fmtNum(peak.uniq?.uniques || 0)} unique IPs (${mult}).`
      );
    }
  }

  if (adaptive?.ok) {
    const uaBuckets = new Map();
    let uaTotal = 0;
    for (const row of adaptive.byUserAgent || []) {
      const bucket = classifyUserAgent(row.dimensions?.userAgent);
      uaBuckets.set(bucket, (uaBuckets.get(bucket) || 0) + row.count);
      uaTotal += row.count;
    }
    if (uaTotal > 0) {
      const breakdown = [...uaBuckets.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k}: ${fmtPct(v, uaTotal)} (${fmtNum(v)})`)
        .join(', ');
      notes.push(`Adaptive sample (${adaptive.windowHours}h) UA classification: ${breakdown}.`);
    }

    let probeCount = 0;
    let status4xx = 0;
    let pathTotal = 0;
    for (const row of adaptive.byPath || []) {
      pathTotal += row.count;
      if (isProbePath(row.dimensions?.clientRequestPath)) probeCount += row.count;
      const st = Number(row.dimensions?.edgeResponseStatus || 0);
      if (st >= 400 && st < 500) status4xx += row.count;
    }
    if (probeCount > 0) {
      notes.push(
        `Vulnerability/CMS scanner probes detected in top paths: ${fmtNum(probeCount)} requests (${fmtPct(probeCount, pathTotal)} of top paths).`
      );
    }
    if (status4xx > 0 && pathTotal > 0) {
      notes.push(
        `4xx responses in top paths: ${fmtNum(status4xx)} (${fmtPct(status4xx, pathTotal)} of top paths).`
      );
    }

    if (rum?.ok) {
      const refMap = new Map();
      let referredVisits = 0;
      for (const row of rum.byReferer || []) {
        const host = String(row.dimensions?.refererHost || '').trim();
        const visits = Number(row.sum?.visits || 0);
        if (!host || visits <= 0) continue;
        // Group subdomains like lm.facebook.com / l.facebook.com / m.facebook.com under facebook.com
        const parts = host.split('.');
        const root = parts.length >= 2 ? parts.slice(-2).join('.') : host;
        refMap.set(root, (refMap.get(root) || 0) + visits);
        referredVisits += visits;
      }
      const topGrouped = [...refMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k, v]) => `${k} (${fmtNum(v)} visits, ${fmtPct(v, referredVisits)} of referred)`)
        .join(', ');
      if (topGrouped) {
        notes.push(
          `Real browser visits (RUM, ${rum.windowHours}h): ${fmtNum(rum.totalVisits)} total; top referer sources: ${topGrouped}.`
        );
      }
      const topLanding = (rum.byPath || [])
        .filter((r) => (r.sum?.visits || 0) > 0)
        .slice(0, 3)
        .map((r) => `${r.dimensions?.requestPath || '/'} (${fmtNum(r.sum.visits)} visits)`)
        .join(', ');
      if (topLanding) {
        notes.push(`Top real-browser landing paths (RUM): ${topLanding}.`);
      }
    } else if ((adaptive.byReferer || []).length > 0) {
      const nonEmptyRefs = adaptive.byReferer.filter(
        (r) => r.dimensions?.clientRefererHost && r.dimensions.clientRefererHost !== ''
      );
      if (nonEmptyRefs.length > 0) {
        const topRefs = nonEmptyRefs
          .slice(0, 5)
          .map((r) => `${r.dimensions.clientRefererHost} (${fmtNum(r.count)})`)
          .join(', ');
        notes.push(`Top non-empty referers: ${topRefs}.`);
      } else {
        notes.push('Referers are overwhelmingly empty (typical of direct visits, bots, crawlers, or scanners).');
      }
    }
  } else {
    notes.push(
      'Adaptive request-level breakdown (paths/ASNs/referers/UAs) was unavailable on this token/plan; showing 1d/1h zone aggregates.'
    );
  }

  return notes;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const loadedEnvPath = loadEnvFile(opts.envFile);

  const analyticsToken = String(process.env.CLOUDFLARE_ANALYTICS_TOKEN || '').trim();
  const apiToken = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();

  const candidateTokens = [];
  if (analyticsToken) candidateTokens.push({ label: 'CLOUDFLARE_ANALYTICS_TOKEN', token: analyticsToken });
  if (apiToken && apiToken !== analyticsToken) {
    candidateTokens.push({ label: 'CLOUDFLARE_API_TOKEN', token: apiToken });
  }

  if (candidateTokens.length === 0) {
    console.error(
      'Error: Neither CLOUDFLARE_ANALYTICS_TOKEN nor CLOUDFLARE_API_TOKEN is set (and no .env.prod was found).'
    );
    process.exit(1);
  }

  const zone = await resolveZone(opts.domain, candidateTokens);

  // Pick a working GraphQL token (prefer CLOUDFLARE_ANALYTICS_TOKEN)
  let gqlToken = candidateTokens[0].token;
  let gqlTokenLabel = candidateTokens[0].label;
  let summary = await queryDailyAndHourly(zone.id, opts.days, opts.hours, gqlToken);
  if (!summary.ok && candidateTokens.length > 1) {
    const fallback = await queryDailyAndHourly(
      zone.id,
      opts.days,
      opts.hours,
      candidateTokens[1].token
    );
    if (fallback.ok) {
      summary = fallback;
      gqlToken = candidateTokens[1].token;
      gqlTokenLabel = candidateTokens[1].label;
    }
  }

  if (!summary.ok) {
    console.error(
      `Cloudflare GraphQL query failed: ${summary.errors.map((e) => e.message).join('; ')}`
    );
    process.exit(1);
  }

  const [adaptive, firewall, rum] = await Promise.all([
    queryAdaptiveGroups(zone.id, opts.hours, opts.top, gqlToken),
    queryFirewallEvents(zone.id, opts.hours, opts.top, gqlToken),
    queryRumAnalytics(zone.accountId, zone.name, opts.hours, opts.top, gqlToken),
  ]);

  const countries1d = aggregateMap(summary.daily, 'countryMap', 'clientCountryName', 'requests');
  const statuses1d = aggregateMap(summary.daily, 'responseStatusMap', 'edgeResponseStatus', 'requests');
  const contentTypes1d = aggregateMap(summary.daily, 'contentTypeMap', 'edgeResponseContentTypeName', 'requests');
  const browsers1d = aggregateMap(summary.daily, 'browserMap', 'uaBrowserFamily', 'pageViews');
  const diagnosis = buildDiagnosis(summary.daily, adaptive, rum);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          zone,
          envFile: loadedEnvPath,
          tokenUsed: gqlTokenLabel,
          options: opts,
          diagnosis,
          daily: summary.daily,
          hourly: summary.hourly,
          aggregates1d: {
            countries: countries1d.slice(0, opts.top),
            statuses: statuses1d.slice(0, opts.top),
            contentTypes: contentTypes1d.slice(0, opts.top),
            browsers: browsers1d.slice(0, opts.top),
          },
          adaptive,
          rum,
          firewall,
        },
        null,
        2
      )
    );
    return;
  }

  console.log(`Cloudflare Traffic Report: ${zone.name}`);
  console.log(`Zone ID: ${zone.id} | Plan: ${zone.plan} | Token: ${gqlTokenLabel}`);
  if (loadedEnvPath) console.log(`Env file: ${loadedEnvPath}`);

  printSection('Spike Diagnosis');
  for (const note of diagnosis) {
    console.log(`  - ${note}`);
  }

  printSection(`Daily Traffic (last ${opts.days} days)`);
  const maxDailyReq = Math.max(0, ...summary.daily.map((r) => r.sum?.requests || 0));
  printTable(
    ['Date', 'Requests', 'PageViews', 'Uniques', 'Cached%', 'Threats', 'Chart'],
    summary.daily.map((r) => {
      const req = r.sum?.requests || 0;
      const pv = r.sum?.pageViews || 0;
      const uniq = r.uniq?.uniques || 0;
      const cached = r.sum?.cachedRequests || 0;
      const threats = r.sum?.threats || 0;
      return [
        r.dimensions.date,
        fmtNum(req),
        fmtNum(pv),
        fmtNum(uniq),
        fmtPct(cached, req),
        fmtNum(threats),
        bar(req, maxDailyReq, 22),
      ];
    }),
    new Set([1, 2, 3, 4, 5])
  );

  if (summary.hourly.length > 0) {
    printSection(`Hourly Traffic (last ${opts.hours}h, showing active hours)`);
    const maxHrReq = Math.max(0, ...summary.hourly.map((r) => r.sum?.requests || 0));
    const activeHours = summary.hourly.filter((r) => (r.sum?.requests || 0) > 0);
    const displayHours = activeHours.slice(-36);
    printTable(
      ['Hour (UTC)', 'Requests', 'PageViews', 'Uniques', 'Threats', 'Chart'],
      displayHours.map((r) => {
        const req = r.sum?.requests || 0;
        return [
          r.dimensions.datetime.replace('T', ' ').replace(':00Z', 'Z'),
          fmtNum(req),
          fmtNum(r.sum?.pageViews || 0),
          fmtNum(r.uniq?.uniques || 0),
          fmtNum(r.sum?.threats || 0),
          bar(req, maxHrReq, 22),
        ];
      }),
      new Set([1, 2, 3, 4])
    );
  }

  const totalReq1d = summary.daily.reduce((a, r) => a + (r.sum?.requests || 0), 0);
  const totalPv1d = summary.daily.reduce((a, r) => a + (r.sum?.pageViews || 0), 0);

  printSection(`HTTP Status Codes (${opts.days}d)`);
  printTable(
    ['Status', 'Requests', 'Share'],
    statuses1d.slice(0, opts.top).map((r) => [r.key, fmtNum(r.value), fmtPct(r.value, totalReq1d)]),
    new Set([1, 2])
  );

  printSection(`Top Countries (${opts.days}d)`);
  printTable(
    ['Country', 'Requests', 'Share'],
    countries1d.slice(0, opts.top).map((r) => [r.key, fmtNum(r.value), fmtPct(r.value, totalReq1d)]),
    new Set([1, 2])
  );

  printSection(`Top Browser Families by PageViews (${opts.days}d)`);
  printTable(
    ['Browser Family', 'PageViews', 'Share'],
    browsers1d.slice(0, opts.top).map((r) => [r.key, fmtNum(r.value), fmtPct(r.value, totalPv1d)]),
    new Set([1, 2])
  );

  printSection(`Content Types (${opts.days}d)`);
  printTable(
    ['Content Type', 'Requests', 'Share'],
    contentTypes1d.slice(0, opts.top).map((r) => [r.key, fmtNum(r.value), fmtPct(r.value, totalReq1d)]),
    new Set([1, 2])
  );

  if (adaptive.ok) {
    if ((adaptive.byPath || []).length > 0) {
      printSection(`Top Request Paths & Status (last ${adaptive.windowHours}h)`);
      printTable(
        ['Requests', 'Status', 'Path'],
        adaptive.byPath.slice(0, opts.top).map((r) => [
          fmtNum(r.count),
          String(r.dimensions?.edgeResponseStatus ?? ''),
          truncate(r.dimensions?.clientRequestPath || '/', 80),
        ]),
        new Set([0, 1])
      );
    }

    if ((adaptive.by404 || []).length > 0) {
      printSection(`Top 404 Host + Paths (last ${adaptive.windowHours}h)`);
      printTable(
        ['404s', 'Hostname', 'Path'],
        adaptive.by404.slice(0, opts.top).map((r) => [
          fmtNum(r.count),
          r.dimensions?.clientRequestHTTPHost || '',
          truncate(r.dimensions?.clientRequestPath || '/', 72),
        ]),
        new Set([0])
      );
    }

    if ((adaptive.byReferer || []).length > 0) {
      printSection(`Top Referer Hosts (last ${adaptive.windowHours}h)`);
      printTable(
        ['Requests', 'Referer Host'],
        adaptive.byReferer.slice(0, opts.top).map((r) => [
          fmtNum(r.count),
          r.dimensions?.clientRefererHost || '(direct / empty)',
        ]),
        new Set([0])
      );
    }

    if ((adaptive.byHost || []).length > 0) {
      printSection(`Top Hostnames (last ${adaptive.windowHours}h)`);
      printTable(
        ['Requests', 'Hostname'],
        adaptive.byHost.slice(0, opts.top).map((r) => [
          fmtNum(r.count),
          r.dimensions?.clientRequestHTTPHost || '(unknown)',
        ]),
        new Set([0])
      );
    }

    if ((adaptive.byAsn || []).length > 0) {
      printSection(`Top ASNs / Networks (last ${adaptive.windowHours}h)`);
      printTable(
        ['Requests', 'ASN', 'Network / Organization'],
        adaptive.byAsn.slice(0, opts.top).map((r) => [
          fmtNum(r.count),
          `AS${r.dimensions?.clientAsn ?? ''}`,
          r.dimensions?.clientASNDescription || '(free plan omits org name)',
        ]),
        new Set([0])
      );
    }

    if ((adaptive.byUserAgent || []).length > 0) {
      printSection(`Top User Agents (last ${adaptive.windowHours}h)`);
      printTable(
        ['Requests', 'Class', 'User-Agent'],
        adaptive.byUserAgent.slice(0, opts.top).map((r) => {
          const ua = r.dimensions?.userAgent || '(empty)';
          return [
            fmtNum(r.count),
            classifyUserAgent(ua),
            ua.length > 90 ? `${ua.slice(0, 87)}...` : ua,
          ];
        }),
        new Set([0])
      );
    }

    if ((adaptive.byMethod || []).length > 0) {
      printSection(`HTTP Methods (last ${adaptive.windowHours}h)`);
      printTable(
        ['Requests', 'Method'],
        adaptive.byMethod.slice(0, 10).map((r) => [
          fmtNum(r.count),
          r.dimensions?.clientRequestHTTPMethodName || '',
        ]),
        new Set([0])
      );
    }
  }

  if (adaptive.unavailable?.length) {
    printSection('Plan-Restricted Adaptive Dimensions');
    for (const msg of adaptive.unavailable) {
      console.log(`  - ${msg}`);
    }
  }

  if (rum.ok) {
    printSection(`Cloudflare Web Analytics / Real Browser Visits (last ${rum.windowHours}h, total: ${fmtNum(rum.totalVisits)})`);
    if (rum.byReferer.length > 0) {
      printTable(
        ['Visits', 'PageLoads', 'Referer Host'],
        rum.byReferer.slice(0, opts.top).map((r) => [
          fmtNum(r.sum?.visits || 0),
          fmtNum(r.count || 0),
          r.dimensions?.refererHost || '(direct / none)',
        ]),
        new Set([0, 1])
      );
    }
    if (rum.byPath.length > 0) {
      console.log('');
      printTable(
        ['Visits', 'PageLoads', 'Path'],
        rum.byPath.slice(0, opts.top).map((r) => [
          fmtNum(r.sum?.visits || 0),
          fmtNum(r.count || 0),
          r.dimensions?.requestPath || '/',
        ]),
        new Set([0, 1])
      );
    }
    if ((rum.byCountry || []).length > 0) {
      console.log('');
      printTable(
        ['Visits', 'PageLoads', 'Country (Real Browsers)'],
        rum.byCountry.slice(0, opts.top).map((r) => [
          fmtNum(r.sum?.visits || 0),
          fmtNum(r.count || 0),
          r.dimensions?.countryName || '(unknown)',
        ]),
        new Set([0, 1])
      );
    }
  }

  if (firewall.ok && firewall.events.length > 0) {
    printSection(`Firewall / WAF Events (last ${firewall.windowHours}h)`);
    printTable(
      ['Count', 'Action', 'Source', 'Country', 'ASN', 'Path'],
      firewall.events.slice(0, opts.top).map((r) => [
        fmtNum(r.count),
        r.dimensions?.action || '',
        r.dimensions?.source || '',
        r.dimensions?.clientCountryName || '',
        r.dimensions?.clientAsn ? `AS${r.dimensions.clientAsn}` : '',
        (r.dimensions?.clientRequestPath || '').slice(0, 48),
      ]),
      new Set([0])
    );
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
