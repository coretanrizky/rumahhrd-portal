/**
 * =========================================================================
 * RumahHRD Backend API — Google Apps Script (Database CV Iki)
 * Spreadsheet ID : 1sJjy8_7io3sR947IEs0C58EzMFK5FxINPJgeUUU9OUc
 * =========================================================================
 * CARA SETUP KEAMANAN (WAJIB):
 * 1. Buka Apps Script > Project Settings > Script Properties.
 * 2. Tambahkan properti berikut:
 *    - SPREADSHEET_ID : 1sJjy8_7io3sR947IEs0C58EzMFK5FxINPJgeUUU9OUc
 *    - API_SECRET     : string acak panjang (minimal 32 karakter)
 *    - ADMIN_EMAILS   : rizkyadipranata04@gmail.com (pisahkan koma jika >1)
 * 3. Deploy > New deployment > Web app:
 *    - Execute as : Me
 *    - Who has access : Anyone (API tetap terkunci lewat API_SECRET dari Vercel)
 * 4. Triggers > Add Trigger:
 *    - Function : autoPurgeExpired
 *    - Event source : Time-driven > Every hour
 * =========================================================================
 */

const TAB = {
  ORDERS: 'orders_cv',
  USERS: 'users',
  AUDIT: 'audit_logs',
  CONFIG: 'config',
  LOWONGAN: 'lowongan',
  PERUSAHAAN: 'perusahaan',
  LAMARAN: 'lamaran',
  TRANSAKSI: 'transaksi'
};

function getProp_(key, fallback = '') {
  return PropertiesService.getScriptProperties().getProperty(key) || fallback;
}

function getSpreadsheet_() {
  const id = getProp_('SPREADSHEET_ID', '1sJjy8_7io3sR947IEs0C58EzMFK5FxINPJgeUUU9OUc');
  return SpreadsheetApp.openById(id);
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function readSheetObjects_(ss, sheetName) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh) return [];
  const data = sh.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data[0].map(h => String(h).trim());
  return data.slice(1).map((row, idx) => {
    const obj = { _row: idx + 2 };
    headers.forEach((h, i) => { obj[h] = row[i]; });
    return obj;
  });
}

function getConfigMap_(ss) {
  const rows = readSheetObjects_(ss, TAB.CONFIG);
  const cfg = {
    compress_max_kb: 500,
    signed_url_ttl_sec: 90,
    locked_ttl_hours: 48,
    unlocked_ttl_days: 7,
    max_download_per_24h: 3,
    allow_self_payment_unlock: 'FALSE'
  };
  rows.forEach(r => {
    const k = String(r.key || r.config_key || '').trim();
    const v = r.value ?? r.config_value;
    if (k && v !== undefined && v !== '') cfg[k] = v;
  });
  return cfg;
}

function appendAudit_(ss, actor, role, action, targetId, note) {
  const sh = ss.getSheetByName(TAB.AUDIT);
  if (!sh) return;
  const logId = 'LOG-' + new Date().getTime();
  sh.appendRow([logId, new Date().toISOString(), actor, role, action, targetId, note]);
}

function isAuthorizedSecret_(incoming) {
  const expected = getProp_('API_SECRET');
  if (!expected) return false;
  return String(incoming || '') === expected;
}

function isAdminEmail_(email) {
  const raw = getProp_('ADMIN_EMAILS', '');
  const allowed = raw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return email && allowed.includes(String(email).trim().toLowerCase());
}

// =========================================================================
// GET — Public read-only catalog (zero PII)
// =========================================================================
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'health';
    if (action === 'health') {
      return jsonOut_({ ok: true, service: 'rumahhrd-gas-api', ts: new Date().toISOString() });
    }
    const ss = getSpreadsheet_();
    if (action === 'public_catalog') {
      const lowongan = readSheetObjects_(ss, TAB.LOWONGAN).map(r => {
        delete r._row;
        return r;
      });
      const perusahaan = readSheetObjects_(ss, TAB.PERUSAHAAN).map(r => {
        delete r._row;
        return r;
      });
      return jsonOut_({ ok: true, lowongan, perusahaan });
    }
    return jsonOut_({ ok: false, error: 'Unknown GET action' });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

// =========================================================================
// POST — Protected mutations & role-gated endpoints (called via Vercel proxy)
// =========================================================================
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!isAuthorizedSecret_(body.api_secret)) {
      return jsonOut_({ ok: false, error: 'UNAUTHORIZED_SECRET' });
    }

    lock.waitLock(10000);
    const ss = getSpreadsheet_();
    const cfg = getConfigMap_(ss);
    const action = String(body.action || '');
    const actor = String(body.actor_email || 'anonymous');
    const isAdmin = body.role === 'ADMIN' && isAdminEmail_(actor);

    // 1. User: Buat Order CV / Lamaran baru (status awal SELALU LOCKED)
    if (action === 'create_order') {
      const sh = ss.getSheetByName(TAB.ORDERS);
      if (!sh) return jsonOut_({ ok: false, error: 'Sheet orders_cv tidak ditemukan' });
      const now = new Date();
      const lockedHours = Number(cfg.locked_ttl_hours || 48);
      const expiresAt = new Date(now.getTime() + lockedHours * 3600 * 1000);
      const orderId = 'CV-' + now.getFullYear() + '-' + String(Math.floor(1000 + Math.random() * 9000));
      const nama = String(body.nama || '').trim().slice(0, 120);
      const tpl = String(body.template_id || 'cv09_01').slice(0, 40);
      const consent = body.uu_pdp_consent === true;

      if (!nama) return jsonOut_({ ok: false, error: 'Nama wajib diisi' });
      if (!consent) return jsonOut_({ ok: false, error: 'Persetujuan UU PDP wajib dicentang' });

      sh.appendRow([
        orderId,
        actor,
        nama,
        tpl,
        'LOCKED',          // status_kunci
        0,                 // download_count
        'ACTIVE',          // storage_status
        now.toISOString(), // created_at
        expiresAt.toISOString() // expires_at
      ]);
      appendAudit_(ss, actor, 'USER', 'CREATE_ORDER', orderId, `tpl=${tpl};consent=TRUE`);
      return jsonOut_({
        ok: true,
        order_id: orderId,
        status: 'LOCKED',
        expires_at: expiresAt.toISOString()
      });
    }

    // 2. User: Cek status order (tanpa membocorkan link file asli jika LOCKED)
    if (action === 'check_order_status') {
      const orderId = String(body.order_id || '').trim();
      const orders = readSheetObjects_(ss, TAB.ORDERS);
      const found = orders.find(o => String(o.order_id || o.id) === orderId);
      if (!found) return jsonOut_({ ok: false, error: 'ORDER_NOT_FOUND' });
      const status = String(found.status_kunci || found.status || 'LOCKED');
      const dlCount = Number(found.download_count || 0);
      const maxDl = Number(cfg.max_download_per_24h || 3);
      return jsonOut_({
        ok: true,
        order_id: orderId,
        status,
        storage_status: String(found.storage_status || 'ACTIVE'),
        downloads_left: status === 'UNLOCKED' ? Math.max(0, maxDl - dlCount) : 0
      });
    }

    // 3. User: Request unduh PDF (wajib UNLOCKED & kuota masih tersedia)
    if (action === 'request_download') {
      const orderId = String(body.order_id || '').trim();
      const sh = ss.getSheetByName(TAB.ORDERS);
      const orders = readSheetObjects_(ss, TAB.ORDERS);
      const found = orders.find(o => String(o.order_id || o.id) === orderId);
      if (!found) return jsonOut_({ ok: false, error: 'ORDER_NOT_FOUND' });
      if (String(found.storage_status || 'ACTIVE') === 'PURGED') {
        return jsonOut_({ ok: false, error: 'FILE_PURGED_EXPIRED' });
      }
      if (String(found.status_kunci || found.status) !== 'UNLOCKED') {
        appendAudit_(ss, actor, 'USER', 'BLOCKED_DOWNLOAD', orderId, 'Attempted while LOCKED');
        return jsonOut_({ ok: false, error: 'ORDER_LOCKED_PAYMENT_REQUIRED' });
      }
      const dlCount = Number(found.download_count || 0);
      const maxDl = Number(cfg.max_download_per_24h || 3);
      if (dlCount >= maxDl) {
        return jsonOut_({ ok: false, error: 'DOWNLOAD_QUOTA_EXCEEDED' });
      }
      // Increment kolom download_count (sesuaikan indeks kolom jika header berbeda)
      const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
      const colDl = headers.indexOf('download_count') + 1;
      if (colDl > 0) sh.getRange(found._row, colDl).setValue(dlCount + 1);
      appendAudit_(ss, actor, 'USER', 'DOWNLOAD_GRANTED', orderId, `count=${dlCount + 1}/${maxDl}`);
      return jsonOut_({
        ok: true,
        order_id: orderId,
        downloads_left: Math.max(0, maxDl - (dlCount + 1)),
        signed_url_ttl_sec: Number(cfg.signed_url_ttl_sec || 90)
      });
    }

    // 4. User: Hak hapus data pribadi (UU PDP)
    if (action === 'delete_my_data') {
      const orderId = String(body.order_id || '').trim();
      const sh = ss.getSheetByName(TAB.ORDERS);
      const orders = readSheetObjects_(ss, TAB.ORDERS);
      const found = orders.find(o => String(o.order_id || o.id) === orderId && String(o.email || o.owner_email || '').toLowerCase() === actor.toLowerCase());
      if (!found) return jsonOut_({ ok: false, error: 'ORDER_NOT_FOUND_OR_FORBIDDEN' });
      const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
      const colStorage = headers.indexOf('storage_status') + 1;
      if (colStorage > 0) sh.getRange(found._row, colStorage).setValue('PURGED');
      appendAudit_(ss, actor, 'USER', 'UU_PDP_DELETE', orderId, 'User requested erasure');
      return jsonOut_({ ok: true, order_id: orderId, storage_status: 'PURGED' });
    }

    // 5. ADMIN ONLY: List semua order CV
    if (action === 'admin_list_orders') {
      if (!isAdmin) return jsonOut_({ ok: false, error: 'FORBIDDEN_ADMIN_ONLY' });
      const orders = readSheetObjects_(ss, TAB.ORDERS).map(r => { delete r._row; return r; });
      return jsonOut_({ ok: true, orders });
    }

    // 6. ADMIN ONLY: Unlock / Lock order setelah verifikasi pembayaran QRIS
    if (action === 'admin_set_order_status') {
      if (!isAdmin) return jsonOut_({ ok: false, error: 'FORBIDDEN_ADMIN_ONLY' });
      const orderId = String(body.order_id || '').trim();
      const nextStatus = body.status === 'UNLOCKED' ? 'UNLOCKED' : 'LOCKED';
      const sh = ss.getSheetByName(TAB.ORDERS);
      const orders = readSheetObjects_(ss, TAB.ORDERS);
      const found = orders.find(o => String(o.order_id || o.id) === orderId);
      if (!found) return jsonOut_({ ok: false, error: 'ORDER_NOT_FOUND' });

      const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
      const colStatus = (headers.indexOf('status_kunci') !== -1 ? headers.indexOf('status_kunci') : headers.indexOf('status')) + 1;
      const colExp = headers.indexOf('expires_at') + 1;
      if (colStatus > 0) sh.getRange(found._row, colStatus).setValue(nextStatus);
      if (nextStatus === 'UNLOCKED' && colExp > 0) {
        const exp = new Date(Date.now() + Number(cfg.unlocked_ttl_days || 7) * 86400 * 1000);
        sh.getRange(found._row, colExp).setValue(exp.toISOString());
      }
      appendAudit_(ss, actor, 'ADMIN', 'SET_STATUS', orderId, `status=${nextStatus}`);
      return jsonOut_({ ok: true, order_id: orderId, status: nextStatus });
    }

    return jsonOut_({ ok: false, error: 'UNKNOWN_ACTION' });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

// =========================================================================
// TIME-DRIVEN TRIGGER: Auto-Purge berkas kedaluwarsa (UU PDP Compliance)
// Pasang trigger tiap 1 jam di menu Apps Script > Triggers
// =========================================================================
function autoPurgeExpired() {
  const ss = getSpreadsheet_();
  const sh = ss.getSheetByName(TAB.ORDERS);
  if (!sh) return;
  const rows = readSheetObjects_(ss, TAB.ORDERS);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
  const colStorage = headers.indexOf('storage_status') + 1;
  if (colStorage <= 0) return;

  const nowMs = Date.now();
  let purgedCount = 0;
  rows.forEach(r => {
    const storage = String(r.storage_status || 'ACTIVE');
    const expStr = r.expires_at;
    if (storage === 'PURGED' || !expStr) return;
    const expMs = new Date(expStr).getTime();
    if (!isNaN(expMs) && nowMs > expMs) {
      sh.getRange(r._row, colStorage).setValue('PURGED');
      purgedCount++;
    }
  });
  if (purgedCount > 0) {
    appendAudit_(ss, 'system@trigger', 'SYSTEM', 'AUTO_PURGE', 'BATCH', `purged=${purgedCount}`);
  }
}
