// Auth del paciente: cédula + patient_portal_password (texto plano en Integracorp).
const crypto = require('crypto');
const patientService = require('../services/patientService');
const { signPatientToken } = require('../middleware/auth');
const { badRequest, unauthorized, forbidden } = require('../utils/errors');
const { ok } = require('../utils/response');

/**
 * Comparación en tiempo constante para evitar timing attacks.
 */
function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) {
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

async function login(req, res) {
  const identityCard = String(req.body?.nro_identificacion || req.body?.identityCard || '').trim();
  const email = String(req.body?.email || '').trim();
  const password = String(
    req.body?.password ?? req.body?.patient_portal_password ?? ''
  );

  if (!identityCard && !email) {
    throw badRequest('Debes enviar nro_identificacion (cédula) o email');
  }

  if (identityCard && (identityCard.length < 6 || identityCard.length > 30)) {
    throw badRequest('La cédula debe tener entre 6 y 30 caracteres');
  }

  if (!password || password.length < 4 || password.length > 100) {
    throw badRequest('Debes enviar tu clave del portal (password)');
  }

  let patient = null;
  if (identityCard) {
    patient = await patientService.findByIdentityCard(identityCard);
    if (!patient || !safeEqual(String(patient.nro_identificacion || '').trim(), identityCard)) {
      throw unauthorized('Credenciales inválidas');
    }
  } else {
    patient = await patientService.findByEmail(email);
    if (!patient) {
      throw unauthorized('Credenciales inválidas');
    }
  }

  const storedPassword = String(patient.patient_portal_password || '').trim();

  if (!storedPassword) {
    throw unauthorized(
      'Tu cuenta aún no tiene una clave del portal. Contacta a Operaciones por WhatsApp para activarla.'
    );
  }

  if (!safeEqual(storedPassword, password)) {
    throw unauthorized('Credenciales inválidas');
  }

  if (Number(patient.patient_portal_authorized) !== 1) {
    throw forbidden(
      'Tu acceso al portal del paciente debe ser autorizado por el equipo de operaciones de TuDrGroup.'
    );
  }

  const token = signPatientToken(patient);

  return ok(res, {
    token,
    token_type: 'Bearer',
    expires_in: process.env.JWT_EXPIRES_IN || '8h',
    patient: patientService.toPublicPatient(patient),
  });
}

async function me(req, res) {
  return ok(res, {
    patient: patientService.toPublicPatient(req.patient),
  });
}

async function logout(req, res) {
  // JWT es stateless: el cliente debe descartar el token.
  return ok(res, {
    message: 'Sesión cerrada. Descarta el token en el cliente.',
  });
}

module.exports = { login, me, logout };
