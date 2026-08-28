// CRUD de recordatorios del paciente (patient_reminders + historial de deliveries).
const { query } = require('../config/database');
const { parseJsonArray, toMysqlJson } = require('../utils/jsonFields');
const {
  normalizePhoneForWhatsApp,
  formatDisplayPhone,
} = require('../utils/whatsapp');
const { badRequest, forbidden, notFound } = require('../utils/errors');

const TYPES = {
  CHRONIC: 'chronic_treatment',
  SPECIFIC: 'specific_treatment',
  APPOINTMENT: 'appointment',
};

const DAY_LABELS = {
  0: 'Dom',
  1: 'Lun',
  2: 'Mar',
  3: 'Mié',
  4: 'Jue',
  5: 'Vie',
  6: 'Sáb',
};

function mapReminder(row) {
  const scheduleDays = parseJsonArray(row.schedule_days).map(Number);
  const scheduleTimes = parseJsonArray(row.schedule_times);
  const leadMinutes = parseJsonArray(row.lead_minutes).map(Number);

  const channels = [];
  if (row.channel_whatsapp) channels.push('WhatsApp');
  if (row.channel_in_app) channels.push('In-app');
  if (row.channel_sms) channels.push('SMS');
  if (row.channel_push) channels.push('Push');

  return {
    id: row.id,
    type: row.type,
    title: row.title,
    notes: row.notes,
    medicine_name: row.medicine_name,
    dosage: row.dosage,
    appointment_at: row.appointment_at,
    location: row.location,
    doctor_name: row.doctor_name,
    schedule_times: scheduleTimes,
    schedule_days: scheduleDays,
    schedule_days_labels: scheduleDays.map((d) => DAY_LABELS[d]).filter(Boolean),
    starts_on: row.starts_on,
    ends_on: row.ends_on,
    lead_minutes: leadMinutes,
    channel_whatsapp: Boolean(row.channel_whatsapp),
    channel_in_app: Boolean(row.channel_in_app),
    channel_sms: Boolean(row.channel_sms),
    channel_push: Boolean(row.channel_push),
    channels,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function normalizeTimes(value) {
  let items = value;
  if (typeof value === 'string') {
    items = value.split(/[\s,;]+/);
  }
  if (!Array.isArray(items)) {
    return [];
  }

  const times = [];
  for (const item of items) {
    const text = String(item || '').trim();
    const match = text.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (match) {
      times.push(`${String(match[1]).padStart(2, '0')}:${match[2]}`);
    }
  }
  return [...new Set(times)];
}

function normalizeDays(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return [...new Set(value.map(Number).filter((d) => d >= 0 && d <= 6))];
}

function normalizeLeads(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return [...new Set(value.map(Number).filter((n) => n >= 0 && n <= 10080))];
}

function toBool(value) {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
}

/**
 * Valida y normaliza el payload de create/update.
 */
function validatePayload(body, patient) {
  const type = String(body.type || '').trim();
  if (!Object.values(TYPES).includes(type)) {
    throw badRequest('Tipo de recordatorio inválido');
  }

  const title = String(body.title || '').trim();
  if (title.length < 3 || title.length > 120) {
    throw badRequest('El título debe tener entre 3 y 120 caracteres');
  }

  const channelWhatsapp = toBool(body.channel_whatsapp);
  const channelInApp = toBool(body.channel_in_app);
  const channelSms = toBool(body.channel_sms);
  const channelPush = toBool(body.channel_push);

  if (![channelWhatsapp, channelInApp, channelSms, channelPush].some(Boolean)) {
    throw badRequest('Activa al menos un canal de notificación');
  }

  if (channelWhatsapp) {
    const phone = normalizePhoneForWhatsApp(patient.phone || patient.phone_contact);
    if (!phone) {
      throw badRequest('Para usar WhatsApp necesitas un teléfono válido en tu perfil');
    }
  }

  const scheduleTimes = normalizeTimes(body.schedule_times);
  const scheduleDays = normalizeDays(body.schedule_days);
  const leadMinutes = normalizeLeads(body.lead_minutes);

  if (type === TYPES.APPOINTMENT) {
    if (!body.appointment_at) {
      throw badRequest('Indica la fecha y hora de la cita');
    }
    if (new Date(body.appointment_at).getTime() <= Date.now()) {
      throw badRequest('La cita debe ser en el futuro');
    }
    if (!leadMinutes.length) {
      throw badRequest('Elige con cuánta anticipación quieres el aviso');
    }
  }

  if (type === TYPES.CHRONIC || type === TYPES.SPECIFIC) {
    if (!scheduleTimes.length) {
      throw badRequest('Agrega al menos una hora de alarma');
    }
    if (!scheduleDays.length) {
      throw badRequest('Selecciona al menos un día de la semana');
    }
  }

  if (type === TYPES.SPECIFIC && !body.ends_on) {
    throw badRequest('Indica hasta cuándo aplica este tratamiento');
  }

  return {
    type,
    title,
    notes: body.notes ? String(body.notes).trim().slice(0, 500) : null,
    medicine_name: body.medicine_name ? String(body.medicine_name).trim().slice(0, 120) : null,
    dosage: body.dosage ? String(body.dosage).trim().slice(0, 80) : null,
    appointment_at: type === TYPES.APPOINTMENT ? body.appointment_at : null,
    location: body.location ? String(body.location).trim().slice(0, 160) : null,
    doctor_name: body.doctor_name ? String(body.doctor_name).trim().slice(0, 120) : null,
    schedule_times:
      type === TYPES.CHRONIC || type === TYPES.SPECIFIC ? toMysqlJson(scheduleTimes) : null,
    schedule_days:
      type === TYPES.CHRONIC || type === TYPES.SPECIFIC ? toMysqlJson(scheduleDays) : null,
    starts_on: body.starts_on || null,
    ends_on: body.ends_on || null,
    lead_minutes: type === TYPES.APPOINTMENT ? toMysqlJson(leadMinutes) : null,
    channel_whatsapp: channelWhatsapp ? 1 : 0,
    channel_in_app: channelInApp ? 1 : 0,
    channel_sms: channelSms ? 1 : 0,
    channel_push: channelPush ? 1 : 0,
  };
}

async function findOwnedReminder(reminderId, patientId) {
  const rows = await query(
    `SELECT * FROM patient_reminders
     WHERE id = :id AND telemedicine_patient_id = :patientId
     LIMIT 1`,
    { id: reminderId, patientId }
  );
  return rows[0] || null;
}

async function listForPatient(patient) {
  const [reminders, history] = await Promise.all([
    query(
      `SELECT *
       FROM patient_reminders
       WHERE telemedicine_patient_id = :patientId
       ORDER BY is_active DESC, updated_at DESC`,
      { patientId: patient.id }
    ),
    query(
      `SELECT d.*, r.title AS reminder_title, r.type AS reminder_type
       FROM patient_notification_deliveries d
       LEFT JOIN patient_reminders r ON r.id = d.patient_reminder_id
       WHERE d.telemedicine_patient_id = :patientId
         AND d.channel IN ('in_app', 'whatsapp')
         AND d.status IN ('sent', 'failed', 'skipped')
       ORDER BY d.scheduled_for DESC
       LIMIT 20`,
      { patientId: patient.id }
    ),
  ]);

  const mapped = reminders.map(mapReminder);
  const chronic = mapped.filter((r) => r.type === TYPES.CHRONIC);
  const specific = mapped.filter((r) => r.type === TYPES.SPECIFIC);
  const appointments = mapped.filter((r) => r.type === TYPES.APPOINTMENT);

  const phone = normalizePhoneForWhatsApp(patient.phone || patient.phone_contact);

  return {
    has_phone: phone !== null,
    phone_display: formatDisplayPhone(patient.phone || patient.phone_contact),
    chronic,
    specific,
    appointments,
    history: history.map((row) => ({
      id: row.id,
      channel: row.channel,
      status: row.status,
      scheduled_for: row.scheduled_for,
      sent_at: row.sent_at,
      reminder_id: row.patient_reminder_id,
      reminder_title: row.reminder_title,
      reminder_type: row.reminder_type,
      provider_response: row.provider_response,
    })),
    counts: {
      chronic: chronic.length,
      specific: specific.length,
      appointments: appointments.length,
      active: mapped.filter((r) => r.is_active).length,
    },
    day_labels: DAY_LABELS,
  };
}

async function create(patient, body) {
  const payload = validatePayload(body, patient);

  const result = await query(
    `INSERT INTO patient_reminders
      (telemedicine_patient_id, type, title, notes, medicine_name, dosage,
       appointment_at, location, doctor_name, schedule_times, schedule_days,
       starts_on, ends_on, lead_minutes, channel_whatsapp, channel_in_app,
       channel_sms, channel_push, is_active, created_at, updated_at)
     VALUES
      (:patientId, :type, :title, :notes, :medicine_name, :dosage,
       :appointment_at, :location, :doctor_name, :schedule_times, :schedule_days,
       :starts_on, :ends_on, :lead_minutes, :channel_whatsapp, :channel_in_app,
       :channel_sms, :channel_push, 1, NOW(), NOW())`,
    { patientId: patient.id, ...payload }
  );

  const created = await findOwnedReminder(result.insertId, patient.id);
  return mapReminder(created);
}

async function update(patient, reminderId, body) {
  const existing = await findOwnedReminder(reminderId, patient.id);
  if (!existing) {
    throw notFound('Recordatorio no encontrado');
  }

  const payload = validatePayload({ ...body, type: body.type || existing.type }, patient);

  await query(
    `UPDATE patient_reminders SET
      type = :type,
      title = :title,
      notes = :notes,
      medicine_name = :medicine_name,
      dosage = :dosage,
      appointment_at = :appointment_at,
      location = :location,
      doctor_name = :doctor_name,
      schedule_times = :schedule_times,
      schedule_days = :schedule_days,
      starts_on = :starts_on,
      ends_on = :ends_on,
      lead_minutes = :lead_minutes,
      channel_whatsapp = :channel_whatsapp,
      channel_in_app = :channel_in_app,
      channel_sms = :channel_sms,
      channel_push = :channel_push,
      updated_at = NOW()
     WHERE id = :id AND telemedicine_patient_id = :patientId`,
    { ...payload, id: reminderId, patientId: patient.id }
  );

  const updated = await findOwnedReminder(reminderId, patient.id);
  return mapReminder(updated);
}

async function destroy(patient, reminderId) {
  const existing = await findOwnedReminder(reminderId, patient.id);
  if (!existing) {
    throw notFound('Recordatorio no encontrado');
  }

  await query(
    `DELETE FROM patient_reminders
     WHERE id = :id AND telemedicine_patient_id = :patientId`,
    { id: reminderId, patientId: patient.id }
  );

  return { id: reminderId, deleted: true };
}

async function toggle(patient, reminderId) {
  const existing = await findOwnedReminder(reminderId, patient.id);
  if (!existing) {
    throw notFound('Recordatorio no encontrado');
  }

  const activating = !existing.is_active;
  const resetStart =
    activating &&
    (existing.type === TYPES.CHRONIC || existing.type === TYPES.SPECIFIC);

  await query(
    `UPDATE patient_reminders SET
      is_active = :isActive,
      starts_on = CASE WHEN :resetStart = 1 THEN CURDATE() ELSE starts_on END,
      updated_at = NOW()
     WHERE id = :id AND telemedicine_patient_id = :patientId`,
    {
      isActive: activating ? 1 : 0,
      resetStart: resetStart ? 1 : 0,
      id: reminderId,
      patientId: patient.id,
    }
  );

  const updated = await findOwnedReminder(reminderId, patient.id);
  return mapReminder(updated);
}

module.exports = {
  TYPES,
  DAY_LABELS,
  listForPatient,
  create,
  update,
  destroy,
  toggle,
};
