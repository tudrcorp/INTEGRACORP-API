// Envío por WhatsApp de la orden de servicio generada por Integracorp (Operaciones).
// Si falta service_order_pdf_path, lo regenera vía artisan de Integracorp (mismo PDF del panel).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { query, resolveStoragePath } = require('../config/database');
const env = require('../config/env');
const ultramsg = require('./ultramsg.client');
const {
  normalizePhoneForWhatsApp,
  formatDisplayPhone,
} = require('../utils/whatsapp');
const { badRequest, forbidden, notFound } = require('../utils/errors');

const execFileAsync = promisify(execFile);

function integracorpStorageBaseUrl() {
  if (env.integracorp?.storageBaseUrl) {
    return String(env.integracorp.storageBaseUrl).replace(/\/+$/, '');
  }
  if (env.integracorp?.url) {
    return `${String(env.integracorp.url).replace(/\/+$/, '')}/storage`;
  }
  return '';
}

function safeFilename(orderNumber) {
  const safe = String(orderNumber || 'orden')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `orden-servicio-${safe || 'orden'}.pdf`;
}

function resolvePhone(patient, requestedPhone) {
  const raw = String(requestedPhone || '').trim();
  if (raw) {
    const normalized = normalizePhoneForWhatsApp(raw);
    if (!normalized) {
      throw badRequest('Indica un teléfono válido para WhatsApp');
    }
    return { normalized, display: formatDisplayPhone(raw), source: 'custom' };
  }

  const fromProfile = normalizePhoneForWhatsApp(patient.phone || patient.phone_contact);
  if (!fromProfile) {
    throw badRequest(
      'No tienes un teléfono válido en tu perfil. Indica otro número para enviar la orden.'
    );
  }

  return {
    normalized: fromProfile,
    display: formatDisplayPhone(patient.phone || patient.phone_contact),
    source: 'profile',
  };
}

function resolveIntegracorpPdfUrl(relativePath) {
  const relative = String(relativePath || '').replace(/^\/+/, '');
  if (!relative) {
    return null;
  }

  // Preferencia: archivo local/NFS → URL pública de Integracorp.
  try {
    const absolute = resolveStoragePath(relative);
    if (fs.existsSync(absolute) && fs.statSync(absolute).size > 100) {
      const base = integracorpStorageBaseUrl();
      if (base) {
        return `${base}/${relative}`;
      }
    }
  } catch {
    // Continúa con URL remota.
  }

  const base = integracorpStorageBaseUrl();
  if (!base) {
    return null;
  }

  return `${base}/${relative}`;
}

function resolveIntegracorpAppPath() {
  const configured = String(env.integracorp?.appPath || process.env.INTEGRACORP_APP_PATH || '').trim();
  if (configured && fs.existsSync(path.join(configured, 'artisan'))) {
    return configured;
  }

  // Fallback local Herd: hermano de integracorp-api.
  const sibling = path.resolve(__dirname, '../../../Herd/integracorp');
  if (fs.existsSync(path.join(sibling, 'artisan'))) {
    return sibling;
  }

  return null;
}

async function loadOwnedOrder(patient, appointmentId) {
  const id = Number(appointmentId);
  const patientId = Number(patient?.id);

  if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(patientId) || patientId <= 0) {
    throw notFound('Cita no encontrada');
  }

  const rows = await query(
    `SELECT
       oma.id AS appointment_id,
       oma.telemedicine_patient_id,
       oma.appointment_at,
       oso.id AS order_id,
       oso.order_number,
       oso.service_type,
       oso.service_order_pdf_path,
       s.name AS supplier_name,
       s.razon_social AS supplier_razon_social,
       oma.supplier_external,
       tc.code AS case_code,
       tp.full_name AS patient_name
     FROM operation_medical_appointments AS oma
     INNER JOIN operation_service_orders AS oso
       ON oso.id = oma.operation_service_order_id
     LEFT JOIN suppliers AS s
       ON s.id = oma.supplier_id
     LEFT JOIN telemedicine_cases AS tc
       ON tc.id = oma.telemedicine_case_id
     LEFT JOIN telemedicine_patients AS tp
       ON tp.id = oma.telemedicine_patient_id
     WHERE oma.id = :id
     LIMIT 1`,
    { id }
  );

  const row = rows[0];
  if (!row) {
    throw notFound('Cita u orden de servicio no encontrada');
  }

  if (Number(row.telemedicine_patient_id) !== patientId) {
    throw forbidden('No puedes enviar esta orden de servicio');
  }

  return row;
}

async function ensureServiceOrderPdfPath(orderId) {
  const id = Number(orderId);
  if (!Number.isFinite(id) || id <= 0) {
    throw badRequest('Orden de servicio inválida');
  }

  const appPath = resolveIntegracorpAppPath();
  if (!appPath) {
    throw badRequest(
      'No se pudo regenerar el PDF: falta INTEGRACORP_APP_PATH (ruta al Laravel de Integracorp).'
    );
  }

  try {
    await execFileAsync(
      process.env.PHP_BINARY || 'php',
      ['artisan', 'operation-service-orders:ensure-pdf', String(id)],
      {
        cwd: appPath,
        timeout: env.integracorp?.downloadTimeoutMs || 30_000,
        env: process.env,
      }
    );
  } catch (error) {
    const detail = String(error?.stderr || error?.stdout || error?.message || '').trim();
    throw badRequest(
      detail
        ? `No se pudo generar el PDF de la orden: ${detail.slice(0, 400)}`
        : 'No se pudo generar el PDF de la orden de servicio.'
    );
  }

  const rows = await query(
    `SELECT service_order_pdf_path
     FROM operation_service_orders
     WHERE id = :id
     LIMIT 1`,
    { id }
  );

  const relativePath = String(rows[0]?.service_order_pdf_path || '').trim();
  if (!relativePath) {
    throw badRequest('La orden existe pero no se pudo persistir el PDF.');
  }

  return relativePath;
}

function buildCaption(row) {
  const supplier =
    String(row.supplier_name || '').trim() ||
    String(row.supplier_razon_social || '').trim() ||
    String(row.supplier_external || '').trim() ||
    '—';

  const lines = [
    '📄 *Orden de servicio*',
    `N.º: ${row.order_number || `#${row.order_id}`}`,
    `Paciente: ${row.patient_name || '—'}`,
  ];

  if (row.appointment_at) {
    lines.push(`Cita: ${row.appointment_at}`);
  }
  if (row.case_code) {
    lines.push(`Caso: ${String(row.case_code).toUpperCase()}`);
  }
  lines.push(`Proveedor: ${supplier}`);
  lines.push('');
  lines.push('Documento generado por Operaciones TDG.');

  return lines.join('\n').slice(0, 1024);
}

/**
 * Envía por WhatsApp el PDF de la OS que generó Integracorp (panel Operaciones).
 *
 * @param {{ id: number, phone?: string, phone_contact?: string, full_name?: string }} patient
 * @param {number|string} appointmentId
 * @param {{ phone?: string }} body
 */
async function sendServiceOrderWhatsApp(patient, appointmentId, body = {}) {
  const row = await loadOwnedOrder(patient, appointmentId);
  let relativePath = String(row.service_order_pdf_path || '').trim();

  if (!relativePath) {
    relativePath = await ensureServiceOrderPdfPath(row.order_id);
    row.service_order_pdf_path = relativePath;
  }

  const documentUrl = resolveIntegracorpPdfUrl(relativePath);
  if (!documentUrl) {
    throw badRequest(
      'No se pudo resolver la URL pública del PDF de Integracorp. Verifica INTEGRACORP_URL / storage.'
    );
  }

  const phone = resolvePhone(patient, body.phone);
  const filename = safeFilename(row.order_number);
  const caption = buildCaption(row);

  const digits = phone.normalized.replace(/^\+/, '');

  await ultramsg.sendDocumentMessage({
    to: digits,
    document: documentUrl,
    filename,
    caption,
  });

  return {
    sent: true,
    phone: phone.normalized,
    phone_display: phone.display,
    phone_source: phone.source,
    order_number: row.order_number || null,
    document_url: documentUrl,
    filename,
  };
}

module.exports = {
  sendServiceOrderWhatsApp,
  loadOwnedOrder,
  ensureServiceOrderPdfPath,
};
