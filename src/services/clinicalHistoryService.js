// Historia clínica del paciente (telemedicine_history_patients).
const { query } = require('../config/database');
const { conflict, badRequest } = require('../utils/errors');

const BOOLEAN_FLAGS = [
  'tension_alta',
  'presion_arterial_alta',
  'asma',
  'cardiacos',
  'gastritis_ulceras',
  'enfermedad_autoimmune',
  'trombosis_embooleanas',
  'trombosis_venosa',
  'embooleania_pulmonar',
  'fracturas',
  'cancer',
  'tranfusiones_sanguineas',
  'transfusiones_sanguineas',
  'tiroides',
  'hepatitis',
  'moretones_frecuentes',
  'psiquiatricas',
  'covid',
  'diabetes',
  'diabetes_mellitus',
  'alteraciones_coagulacion',
  'coagulacion_anormal',
  'vih',
  'neurologia',
  'ansiedad_angustia',
  'lupus',
  'tiene_cateter_venoso',
  'varices_piernas',
  'insuficiencia_arterial',
  'sangrado_cirugias_previas',
  'sangrado_cepillado_dental',
  'tension_alta_app',
  'diabetes_app',
  'asma_app',
  'cardiacos_app',
  'gastritis_ulceras_app',
  'enfermedad_autoimmune_app',
  'vih_app',
  'trombosis_embooleanas_app',
  'fracturas_app',
  'cancer_app',
  'tranfusiones_sanguineas_app',
  'tiroides_app',
  'hepatitis_app',
  'moretones_frecuentes_app',
  'transfusiones_sanguineas_app',
  'psiquiatricas_app',
  'covid_app',
  'tabaco',
  'alcohol',
  'drogas',
  'vacunas_recientes',
];

const TEXT_FIELDS = [
  'allergies',
  'observations_allergies',
  'history_surgical',
  'observations_pathological',
  'observations_personal',
  'observations_not_pathological',
  'medications_supplements',
  'observations_medication',
  'observations_ginecologica',
  'edad_primera_menstruation',
  'fecha_ultima_regla',
];

const INT_FIELDS = [
  'numero_embarazos',
  'numero_partos',
  'numero_abortos',
  'cesareas',
];

/**
 * Observaciones de tablas satélite vinculadas a un registro de historia.
 */
async function getRelatedSectionObservations(historyId, patientId) {
  if (!historyId) {
    return {
      family: null,
      pathological: null,
      surgical: null,
      gynecological: null,
      no_pathological: null,
    };
  }

  const pickLatest = async (table) => {
    const rows = await query(
      `SELECT observations
       FROM ${table}
       WHERE telemedicine_history_patient_id = :historyId
          OR telemedicine_patient_id = :patientId
       ORDER BY updated_at DESC, id DESC
       LIMIT 1`,
      { historyId, patientId }
    );

    const value = rows[0]?.observations;
    if (value == null) {
      return null;
    }

    const text = String(value).trim();
    return text === '' ? null : text;
  };

  const [family, pathological, surgical, gynecological, no_pathological] = await Promise.all([
    pickLatest('family_histories'),
    pickLatest('pathological_histories'),
    pickLatest('surgical_histories'),
    pickLatest('gynecological_histories'),
    pickLatest('no_pathological_histories'),
  ]);

  return { family, pathological, surgical, gynecological, no_pathological };
}

/**
 * Devuelve el historial más reciente del paciente o null si no hay,
 * más observaciones de secciones satélite (familiares, etc.).
 */
async function getLatestHistory(patientId) {
  const rows = await query(
    `SELECT *
     FROM telemedicine_history_patients
     WHERE telemedicine_patient_id = :patientId
     ORDER BY updated_at DESC, id DESC
     LIMIT 1`,
    { patientId }
  );

  const history = rows[0] || null;
  if (!history) {
    return null;
  }

  const sections = await getRelatedSectionObservations(history.id, patientId);

  return {
    ...history,
    section_family_observations: sections.family,
    section_pathological_observations: sections.pathological,
    section_surgical_observations: sections.surgical,
    section_gynecological_observations: sections.gynecological,
    section_no_pathological_observations: sections.no_pathological,
  };
}

function nullableText(value) {
  if (value == null) {
    return null;
  }
  const text = String(value).trim();
  return text === '' ? null : text;
}

function nullableInt(value) {
  if (value == null || value === '') {
    return null;
  }
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) ? n : null;
}

function toBool(value) {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value === 1;
  }
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();
  return ['1', 'true', 'on', 'yes', 'si', 'sí'].includes(normalized);
}

/**
 * allergies tiene CHECK json_valid(): guardar siempre JSON (array de strings).
 */
function encodeAllergiesJson(value, noAllergies = false) {
  if (toBool(noAllergies)) {
    return '[]';
  }

  if (value == null || value === '') {
    return '[]';
  }

  if (Array.isArray(value)) {
    const items = value.map((item) => String(item).trim()).filter(Boolean);
    return JSON.stringify(items);
  }

  const text = String(value).trim();
  if (!text || text === 'Ninguna conocida') {
    return '[]';
  }

  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) {
      return JSON.stringify(parsed.map((item) => String(item).trim()).filter(Boolean));
    }
  } catch {
    // Texto libre del wizard → un ítem (o varios separados por coma).
  }

  const items = text
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  return JSON.stringify(items.length ? items : [text]);
}

/**
 * Alta inicial de historia clínica desde el wizard del portal.
 * Ownership: siempre el paciente del JWT.
 */
async function createHistory(patientId, payload = {}) {
  const id = Number(patientId);
  if (!id) {
    throw badRequest('Paciente inválido');
  }

  const existing = await getLatestHistory(id);
  if (existing) {
    throw conflict('Ya tienes una historia clínica registrada.');
  }

  const allergies = encodeAllergiesJson(payload.allergies, payload.no_allergies);

  // La tabla exige code (único) y created_by (NOT NULL).
  const code =
    nullableText(payload.code) ||
    `HIS-P${id}-${Date.now().toString(36).toUpperCase()}`;
  const createdBy =
    nullableText(payload.created_by) || 'Portal del Paciente';

  const row = {
    telemedicine_patient_id: id,
    code,
    created_by: createdBy,
    history_date: nullableText(payload.history_date) || new Date().toISOString().slice(0, 10),
    allergies,
  };

  for (const field of TEXT_FIELDS) {
    if (field === 'allergies') {
      continue;
    }
    row[field] = nullableText(payload[field]);
  }

  for (const field of INT_FIELDS) {
    row[field] = nullableInt(payload[field]);
  }

  for (const flag of BOOLEAN_FLAGS) {
    row[flag] = toBool(payload[flag]) ? 1 : 0;
  }

  const columns = Object.keys(row);
  const placeholders = columns.map((col) => `:${col}`).join(', ');
  const columnSql = columns.map((col) => `\`${col}\``).join(', ');

  const result = await query(
    `INSERT INTO telemedicine_history_patients (${columnSql}, created_at, updated_at)
     VALUES (${placeholders}, NOW(), NOW())`,
    row
  );

  const insertId = result?.insertId;
  if (!insertId) {
    // Fallback: releer último registro del paciente.
    return getLatestHistory(id);
  }

  const rows = await query(
    `SELECT *
     FROM telemedicine_history_patients
     WHERE id = :id
     LIMIT 1`,
    { id: insertId }
  );

  return rows[0] || getLatestHistory(id);
}

module.exports = {
  getLatestHistory,
  getRelatedSectionObservations,
  createHistory,
  BOOLEAN_FLAGS,
};
