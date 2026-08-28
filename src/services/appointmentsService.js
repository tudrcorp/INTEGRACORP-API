// Citas médicas operativas (operation_medical_appointments).
// Fuente: panel de operaciones TDG — solo lectura para el paciente autenticado.
const { query } = require('../config/database');
const {
  buildWaMeUrl,
  formatDisplayPhone,
  normalizePhoneForWhatsApp,
} = require('../utils/whatsapp');

const ACTIVE_STATUSES = ['SCHEDULED', 'RESCHEDULED'];

const STATUS_LABELS = {
  SCHEDULED: 'Agendada',
  RESCHEDULED: 'Reprogramada',
};

const SERVICE_TYPE_LABELS = {
  LABORATORIOS: 'Laboratorios',
  IMAGENOLOGIA: 'Imagenología',
  ESPECIALISTA: 'Especialista',
};

function formatServiceType(serviceType) {
  const key = String(serviceType || '')
    .trim()
    .toUpperCase();
  return SERVICE_TYPE_LABELS[key] || (serviceType ? String(serviceType) : null);
}

function formatStatus(status) {
  const key = String(status || '')
    .trim()
    .toUpperCase();
  return STATUS_LABELS[key] || (status ? String(status) : null);
}

function supplierLabel(row) {
  const candidates = [
    row.supplier_name,
    row.supplier_razon_social,
    row.supplier_external,
    row.order_supplier_external,
  ];

  for (const candidate of candidates) {
    const value = String(candidate || '').trim();
    if (value) {
      return value;
    }
  }

  return null;
}

function resolveSupplierPhone(row) {
  const candidates = [
    row.supplier_notify_phone,
    row.supplier_personal_phone,
    row.supplier_local_phone,
  ];

  for (const candidate of candidates) {
    const normalized = normalizePhoneForWhatsApp(candidate);
    if (normalized) {
      return {
        raw: String(candidate).trim(),
        normalized,
        display: formatDisplayPhone(candidate),
      };
    }
  }

  return null;
}

function appointmentTitle(row) {
  const serviceType = formatServiceType(row.service_type);
  if (serviceType) {
    return serviceType;
  }

  const description = String(row.order_description || '').trim();
  if (description) {
    return description;
  }

  return 'Cita médica';
}

function whatsappMessage(patient, row, title) {
  const patientName = String(patient?.full_name || '').trim();
  const when = String(row.appointment_at || '').trim();
  const supplier = supplierLabel(row);

  const parts = [
    patientName
      ? `Hola, soy ${patientName}, paciente del portal.`
      : 'Hola, soy paciente del portal.',
    `Consulto sobre mi cita de ${title}${when ? ` agendada para el ${when}` : ''}.`,
  ];

  if (supplier) {
    parts.push(`Proveedor: ${supplier}.`);
  }

  return parts.join(' ');
}

function mapAppointment(row, patient = null) {
  const supplier = supplierLabel(row);
  const caseCode = row.case_code ? String(row.case_code).trim().toUpperCase() : null;
  const serviceType = formatServiceType(row.service_type);
  const status = String(row.status || '').trim().toUpperCase();
  const title = appointmentTitle(row);
  const phone = resolveSupplierPhone(row);
  const waMessage = whatsappMessage(patient, row, title);

  return {
    id: row.id,
    source: 'operations',
    appointment_at: row.appointment_at,
    previous_appointment_at: row.previous_appointment_at || null,
    status,
    status_label: formatStatus(status),
    title,
    service_type: row.service_type || null,
    service_type_label: serviceType,
    order_number: row.order_number || null,
    order_description: row.order_description || null,
    service_order_id: row.order_id || row.operation_service_order_id || null,
    can_download_service_order: false,
    can_send_service_order: Boolean(row.order_id || row.operation_service_order_id),
    has_service_order_pdf: Boolean(String(row.service_order_pdf_path || '').trim()),
    supplier_name: supplier,
    location: supplier,
    doctor_name: null,
    case_id: row.telemedicine_case_id || null,
    case_code: caseCode,
    telemedicine_patient_id: row.telemedicine_patient_id,
    supplier_phone: phone?.normalized || null,
    supplier_phone_display: phone?.display || null,
    supplier_whatsapp_url: phone ? buildWaMeUrl(phone.raw, waMessage) : null,
  };
}

/**
 * Lista citas operativas del paciente (agendadas / reprogramadas).
 * Si la tabla aún no existe en el entorno, devuelve [] sin tumbar el portal.
 *
 * @param {{ id: number, full_name?: string }} patient
 * @returns {Promise<{ appointments: Array<object>, upcoming_count: number }>}
 */
async function listForPatient(patient) {
  const patientId = Number(patient?.id);
  if (!Number.isFinite(patientId) || patientId <= 0) {
    return {
      appointments: [],
      upcoming_count: 0,
      patient_phone: null,
      patient_phone_display: null,
    };
  }

  let rows;
  try {
    rows = await query(
      `SELECT
         oma.id,
         oma.telemedicine_patient_id,
         oma.telemedicine_case_id,
         oma.appointment_at,
         oma.previous_appointment_at,
         oma.status,
         oma.supplier_external,
         oma.supplier_notify_phone,
         oso.id AS order_id,
         oso.order_number,
         oso.service_type,
         oso.description AS order_description,
         oso.supplier_external AS order_supplier_external,
         oso.service_order_pdf_path,
         s.name AS supplier_name,
         s.razon_social AS supplier_razon_social,
         s.personal_phone AS supplier_personal_phone,
         s.local_phone AS supplier_local_phone,
         tc.code AS case_code
       FROM operation_medical_appointments AS oma
       LEFT JOIN operation_service_orders AS oso
         ON oso.id = oma.operation_service_order_id
       LEFT JOIN suppliers AS s
         ON s.id = oma.supplier_id
       LEFT JOIN telemedicine_cases AS tc
         ON tc.id = oma.telemedicine_case_id
       WHERE oma.telemedicine_patient_id = :patientId
         AND oma.status IN (${ACTIVE_STATUSES.map((s) => `'${s}'`).join(', ')})
       ORDER BY oma.appointment_at ASC`,
      { patientId }
    );
  } catch (error) {
    // Tabla ausente o migración pendiente: no romper el dashboard.
    if (error && (error.code === 'ER_NO_SUCH_TABLE' || error.errno === 1146)) {
      return {
        appointments: [],
        upcoming_count: 0,
        patient_phone: null,
        patient_phone_display: null,
      };
    }
    throw error;
  }

  const appointments = (rows || []).map((row) => mapAppointment(row, patient));
  const now = Date.now();
  const upcoming_count = appointments.filter((item) => {
    if (!item.appointment_at) {
      return false;
    }
    return new Date(item.appointment_at).getTime() >= now;
  }).length;

  const patientPhoneRaw = patient.phone || patient.phone_contact || null;
  const patientPhone = normalizePhoneForWhatsApp(patientPhoneRaw);

  return {
    appointments,
    upcoming_count,
    patient_phone: patientPhone,
    patient_phone_display: patientPhone ? formatDisplayPhone(patientPhoneRaw) : null,
  };
}

module.exports = {
  listForPatient,
  ACTIVE_STATUSES,
  mapAppointment,
};
