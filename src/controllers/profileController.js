// Endpoint de perfil del paciente autenticado.
const profileService = require('../services/profileService');
const { ok } = require('../utils/response');

async function show(req, res) {
  const data = await profileService.getProfile(req.patient);
  return ok(res, data);
}

module.exports = { show };
