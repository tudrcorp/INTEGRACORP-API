// Quality Control por caso: formulario in-app 1:1 (caso ↔ cuestionario).
const { query } = require('../config/database');
const { badRequest, forbidden, notFound } = require('../utils/errors');

const SATISFACTION = [
  'Totalmente satisfecho',
  'Satisfecho',
  'Neutro',
  'Insatisfecho',
  'Totalmente insatisfecho',
];

const CONTACT_CHANNELS = [
  'Correo Electrónico',
  'Mensaje de WhatsApp',
  'Llamada Telefónica',
  'Other',
];

const SERVICES = [
  'TELEMEDICINA',
  'ATENCIÓN MÉDICA DOMICILIARIA',
  'ESTUDIOS DE IMAGEN',
  'LABORATORIOS',
  'CONSULTA ESPECIALIZADA',
  'ENTREGA DE MEDICAMENTOS',
  'FISIOTERAPIAS',
  'ATENCIÓN DE EMERGENCIA',
  'HOME CARE',
  'Other',
];

function requireIn(value, list, label) {
  if (!list.includes(String(value || ''))) {
    throw badRequest(`${label} inválido`);
  }
}

function normalizeAnswers(raw = {}, patient = {}) {
  const serviceDate = String(raw.service_date || '').trim();
  const identity = String(raw.patient_identity_card || patient.nro_identificacion || '').trim();
  const fullName = String(raw.patient_full_name || patient.full_name || '').trim();
  const contactChannel = String(raw.contact_channel || '').trim();
  const contactOther = String(raw.contact_channel_other || '').trim();
  const serviceReceived = String(raw.service_received || '').trim();
  const serviceOther = String(raw.service_received_other || '').trim();
  const ratingChannels = String(raw.rating_attention_channels || '').trim();
  const ratingTime = String(raw.rating_response_time || '').trim();
  const ratingMedical = String(raw.rating_medical_service || '').trim();
  const ratingOverall = String(raw.rating_overall_satisfaction || '').trim();
  const suggestions = String(raw.suggestions || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
    throw badRequest('Indica la fecha del servicio (YYYY-MM-DD)');
  }
  if (identity.length < 6 || identity.length > 30) {
    throw badRequest('Indica una cédula válida');
  }
  if (fullName.length < 3 || fullName.length > 160) {
    throw badRequest('Indica el nombre completo del paciente');
  }

  requireIn(contactChannel, CONTACT_CHANNELS, 'Canal de contacto');
  if (contactChannel === 'Other' && contactOther.length < 2) {
    throw badRequest('Describe el otro canal de contacto');
  }

  requireIn(serviceReceived, SERVICES, 'Servicio recibido');
  if (serviceReceived === 'Other' && serviceOther.length < 2) {
    throw badRequest('Describe el otro servicio recibido');
  }

  requireIn(ratingChannels, SATISFACTION, 'Calificación de canales');
  requireIn(ratingTime, SATISFACTION, 'Calificación de tiempo de respuesta');
  requireIn(ratingMedical, SATISFACTION, 'Calificación del servicio médico');
  requireIn(ratingOverall, SATISFACTION, 'Satisfacción general');

  if (suggestions.length > 2000) {
    throw badRequest('La sugerencia es demasiado larga');
  }

  return {
    service_date: serviceDate,
    patient_identity_card: identity,
    patient_full_name: fullName,
    contact_channel: contactChannel,
    contact_channel_other: contactChannel === 'Other' ? contactOther : null,
    service_received: serviceReceived,
    service_received_other: serviceReceived === 'Other' ? serviceOther : null,
    rating_attention_channels: ratingChannels,
    rating_response_time: ratingTime,
    rating_medical_service: ratingMedical,
    rating_overall_satisfaction: ratingOverall,
    suggestions: suggestions || null,
  };
}

async function assertOwnedCase(patientId, caseId) {
  const id = Number(caseId);
  if (!Number.isFinite(id) || id <= 0) {
    throw badRequest('Caso inválido');
  }

  const rows = await query(
    `SELECT id, code, created_at, updated_at
     FROM telemedicine_cases
     WHERE id = :id AND telemedicine_patient_id = :patientId
     LIMIT 1`,
    { id, patientId: Number(patientId) }
  );

  if (!rows[0]) {
    throw notFound('Caso no encontrado');
  }

  return rows[0];
}

async function findSurvey(patientId, caseId) {
  const rows = await query(
    `SELECT id, telemedicine_patient_id, telemedicine_case_id, status, form_url, source, answers, completed_at
     FROM patient_case_quality_surveys
     WHERE telemedicine_patient_id = :patientId
       AND telemedicine_case_id = :caseId
     LIMIT 1`,
    { patientId: Number(patientId), caseId: Number(caseId) }
  );

  return rows[0] || null;
}

async function isCompleted(patientId, caseId) {
  const survey = await findSurvey(patientId, caseId);
  return Boolean(survey && survey.status === 'completed' && survey.completed_at);
}

async function completedCaseIds(patientId) {
  try {
    const rows = await query(
      `SELECT telemedicine_case_id
       FROM patient_case_quality_surveys
       WHERE telemedicine_patient_id = :patientId
         AND status = 'completed'
         AND completed_at IS NOT NULL`,
      { patientId: Number(patientId) }
    );

    return new Set(rows.map((row) => Number(row.telemedicine_case_id)));
  } catch (error) {
    if (error && (error.code === 'ER_NO_SUCH_TABLE' || error.errno === 1146)) {
      return new Set();
    }
    throw error;
  }
}

function parseAnswers(raw) {
  if (!raw) {
    return null;
  }
  if (typeof raw === 'object') {
    return raw;
  }
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

async function getStatus(patient, caseId) {
  const owned = await assertOwnedCase(patient.id, caseId);
  const survey = await findSurvey(patient.id, caseId);
  const completed = Boolean(survey && survey.status === 'completed' && survey.completed_at);

  return {
    telemedicine_case_id: Number(owned.id),
    case_code: owned.code || `CASO-${owned.id}`,
    completed,
    completed_at: survey?.completed_at || null,
    source: survey?.source || null,
    answers: parseAnswers(survey?.answers),
    options: {
      satisfaction: SATISFACTION,
      contact_channels: CONTACT_CHANNELS,
      services: SERVICES,
    },
    defaults: {
      service_date: String(owned.updated_at || owned.created_at || '')
        .slice(0, 10),
      patient_identity_card: patient.nro_identificacion || '',
      patient_full_name: patient.full_name || '',
    },
  };
}

async function markCompleted(patient, caseId, body = {}) {
  const owned = await assertOwnedCase(patient.id, caseId);
  const existing = await findSurvey(patient.id, caseId);

  if (existing && existing.status === 'completed' && existing.completed_at) {
    return getStatus(patient, caseId);
  }

  const answers = normalizeAnswers(body, patient);
  const answersJson = JSON.stringify(answers);

  if (existing) {
    await query(
      `UPDATE patient_case_quality_surveys
       SET status = 'completed',
           source = 'portal_form',
           answers = :answers,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE id = :id`,
      { id: existing.id, answers: answersJson }
    );
  } else {
    await query(
      `INSERT INTO patient_case_quality_surveys
        (telemedicine_patient_id, telemedicine_case_id, status, form_url, source, answers, completed_at, created_at, updated_at)
       VALUES
        (:patientId, :caseId, 'completed', NULL, 'portal_form', :answers, NOW(), NOW(), NOW())`,
      {
        patientId: Number(patient.id),
        caseId: Number(owned.id),
        answers: answersJson,
      }
    );
  }

  return getStatus(patient, caseId);
}

async function assertCompletedForCase(patientId, caseId) {
  if (!caseId) {
    return;
  }

  const done = await isCompleted(patientId, caseId);
  if (!done) {
    throw forbidden(
      'Debes completar el cuestionario de control de calidad de este caso antes de descargar documentos.'
    );
  }
}

module.exports = {
  SATISFACTION,
  CONTACT_CHANNELS,
  SERVICES,
  getStatus,
  markCompleted,
  isCompleted,
  completedCaseIds,
  assertCompletedForCase,
  assertOwnedCase,
  normalizeAnswers,
};
