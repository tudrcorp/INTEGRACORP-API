// Citas médicas operativas del paciente autenticado.
const appointmentsService = require('../services/appointmentsService');
const appointmentsWhatsAppService = require('../services/appointmentsWhatsAppService');
const { ok, created } = require('../utils/response');

async function index(req, res) {
  const data = await appointmentsService.listForPatient(req.patient);
  return ok(res, data);
}

async function sendServiceOrderWhatsApp(req, res) {
  const data = await appointmentsWhatsAppService.sendServiceOrderWhatsApp(
    req.patient,
    req.params.id,
    req.body || {}
  );
  return created(res, data, { message: 'Orden de servicio enviada por WhatsApp.' });
}

module.exports = { index, sendServiceOrderWhatsApp };
