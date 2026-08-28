// Servicio de pacientes de telemedicina (tabla telemedicine_patients).
// Usado por auth y por el resto de endpoints (ownership).
const { query } = require('../config/database');
const cache = require('../cache/memoryCache');
const env = require('../config/env');

// patient_portal_password se lee solo para auth; nunca se expone en toPublicPatient.
const PATIENT_COLUMNS = `
  id,
  full_name,
  nro_identificacion,
  patient_portal_password,
  patient_portal_authorized,
  email,
  phone,
  phone_contact,
  address,
  birth_date,
  sex,
  age,
  afilliation_corporate_id,
  afilliation_id
`;

/**
 * Busca paciente por cédula exacta (login principal del portal).
 */
async function findByIdentityCard(identityCard) {
  const nro = String(identityCard || '').trim();
  if (!nro) {
    return null;
  }

  const rows = await query(
    `SELECT ${PATIENT_COLUMNS}
     FROM telemedicine_patients
     WHERE nro_identificacion = :nro
     LIMIT 1`,
    { nro }
  );

  return rows[0] || null;
}

/**
 * Fallback de login por email (case-insensitive).
 */
async function findByEmail(email) {
  const value = String(email || '').trim().toLowerCase();
  if (!value) {
    return null;
  }

  const rows = await query(
    `SELECT ${PATIENT_COLUMNS}
     FROM telemedicine_patients
     WHERE LOWER(email) = :email
     LIMIT 1`,
    { email: value }
  );

  return rows[0] || null;
}

/**
 * Carga paciente por id con caché corta (auth en cada request).
 */
async function findById(id) {
  const patientId = Number(id);
  if (!patientId) {
    return null;
  }

  return cache.wrap(`patient:${patientId}`, Math.min(env.cache.profileTtlSeconds, 30), async () => {
    const rows = await query(
      `SELECT ${PATIENT_COLUMNS}
       FROM telemedicine_patients
       WHERE id = :id
       LIMIT 1`,
      { id: patientId }
    );
    return rows[0] || null;
  });
}

/**
 * Invalida caché del paciente tras mutaciones relevantes.
 */
function invalidatePatientCache(patientId) {
  cache.del(`patient:${patientId}`);
  cache.del(`profile:${patientId}`);
}

/**
 * Payload público mínimo para /auth/me (sin clave ni datos sensibles extras).
 */
function toPublicPatient(patient) {
  if (!patient) {
    return null;
  }

  return {
    id: patient.id,
    full_name: patient.full_name,
    nro_identificacion: patient.nro_identificacion,
    email: patient.email,
    phone: patient.phone,
    phone_contact: patient.phone_contact,
    address: patient.address,
    birth_date: patient.birth_date,
    sex: patient.sex,
    age: patient.age,
    afilliation_corporate_id: patient.afilliation_corporate_id,
    afilliation_id: patient.afilliation_id,
    patient_portal_authorized: Number(patient.patient_portal_authorized) === 1,
  };
}

module.exports = {
  findByIdentityCard,
  findByEmail,
  findById,
  invalidatePatientCache,
  toPublicPatient,
};
