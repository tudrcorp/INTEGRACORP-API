// Autenticación JWT Bearer.
// Stateless: cualquier instancia del cluster puede validar el token sin sesión compartida.
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { unauthorized } = require('../utils/errors');
const patientService = require('../services/patientService');

/**
 * Firma un token con el id del paciente (payload mínimo = menos bytes en cada request).
 */
function signPatientToken(patient) {
  return jwt.sign(
    {
      sub: patient.id,
      nro: patient.nro_identificacion,
      typ: 'patient',
    },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn }
  );
}

/**
 * Middleware: exige Authorization: Bearer <token> válido.
 * Adjunta req.patient con los datos esenciales del paciente.
 */
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw unauthorized('Token Bearer requerido');
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwt.secret);
    } catch {
      throw unauthorized('Token inválido o expirado');
    }

    if (payload.typ !== 'patient' || !payload.sub) {
      throw unauthorized('Token no válido para pacientes');
    }

    // Cargamos el paciente (con caché corta) para asegurar que sigue existiendo.
    const patient = await patientService.findById(payload.sub);
    if (!patient) {
      throw unauthorized('Paciente no encontrado');
    }

    req.patient = patient;
    req.auth = payload;
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { requireAuth, signPatientToken };
