// Contactos de operaciones para la pantalla de ayuda.
const helpService = require('../services/helpService');
const { ok } = require('../utils/response');

async function contacts(req, res) {
  const contactsList = await helpService.getContacts(req.patient?.full_name);
  return ok(res, { contacts: contactsList });
}

module.exports = { contacts };
