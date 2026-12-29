/**
 * =========================================================================
 * Cloudflare Worker (Static Assets + API Proxy) — RumahHRD
 * Melayani:
 *   - /api/rumahhrd  -> proxy aman ke Google Apps Script (Database CV Iki)
 *   - /*             -> static assets dari folder ./public (index.html)
 * =========================================================================
 * Environment Variables di Cloudflare Worker (Settings > Variables and Secrets):
 * - APPS_SCRIPT_URL : https://script.google.com/macros/s/XXXX/exec
 * - API_SECRET      : sama persis dengan Script Property API_SECRET di Apps Script
 * - ADMIN_API_KEY   : token rahasia khusus login Panel Admin
 * - ALLOWED_ORIGINS : https://rumahhrd.com,https://www.rumahhrd.com,https://rumahhrd-portal.rizkyadipranata04.workers.dev
 * =========================================================================
 */

const ADMIN_ACTIONS = new Set(['admin_list_orders', 'admin_set_order_status']);

function safeEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  if (!sA || sA.length !== sB.length) return false;
  let diff = 0;
  for (let i = 0; i < sA.length; i++) {
    diff |= sA.charCodeAt(i) ^ sB.charCodeAt(i);
  }
  return diff === 0;
}

function buildCorsHeaders(request, env) {
  const allowed = String(env.ALLOWED_ORIGINS || 'https://rumahhrd.com,https://www.rumahhrd.com')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key',
    'Vary': 'Origin'
  };
  if (
    origin &&
    (allowed.includes(origin) || origin.endsWith('.workers.dev') || origin.endsWith('.pages.dev') || origin.startsWith('http://localhost'))
  ) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResp(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers });
}

async function handleApi(request, env) {
  const headers = buildCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (request.method === 'GET') {
    if (!env.APPS_SCRIPT_URL) {
      return jsonResp({ ok: false, error: 'APPS_SCRIPT_URL belum diatur di Cloudflare' }, 500, headers);
    }
    try {
      const url = new URL(request.url);
      const action = url.searchParams.get('action') === 'public_catalog' ? 'public_catalog' : 'health';
      const upstream = await fetch(`${env.APPS_SCRIPT_URL}?action=${encodeURIComponent(action)}`);
      const data = await upstream.json();
      return jsonResp(data, upstream.ok ? 200 : 502, headers);
    } catch (_) {
      return jsonResp({ ok: false, error: 'Gagal menghubungi Apps Script' }, 502, headers);
    }
  }

  if (request.method !== 'POST') {
    return jsonResp({ ok: false, error: 'Method tidak didukung' }, 405, headers);
  }

  if (!env.APPS_SCRIPT_URL || !env.API_SECRET) {
    return jsonResp({ ok: false, error: 'Env APPS_SCRIPT_URL / API_SECRET belum lengkap' }, 500, headers);
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResp({ ok: false, error: 'Body JSON tidak valid' }, 400, headers);
  }

  const action = String(body.action || '').trim();
  if (!action) {
    return jsonResp({ ok: false, error: 'Field action wajib diisi' }, 400, headers);
  }

  // RBAC Server-Side: abaikan role dari browser, verifikasi token Admin di Worker
  let verifiedRole = 'USER';
  if (ADMIN_ACTIONS.has(action)) {
    const adminKey = request.headers.get('X-Admin-Key') || '';
    if (!safeEqual(adminKey, env.ADMIN_API_KEY)) {
      return jsonResp({ ok: false, error: 'Akses Admin ditolak (X-Admin-Key tidak valid)' }, 403, headers);
    }
    verifiedRole = 'ADMIN';
  }

  try {
    const upstream = await fetch(env.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...body,
        role: verifiedRole,
        api_secret: env.API_SECRET
      })
    });
    const data = await upstream.json();
    return jsonResp(data, data.ok ? 200 : 400, headers);
  } catch (_) {
    return jsonResp({ ok: false, error: 'Gagal meneruskan request ke Google Sheets' }, 502, headers);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/rumahhrd' || url.pathname === '/api/rumahhrd/') {
      return handleApi(request, env);
    }
    return env.ASSETS.fetch(request);
  }
};