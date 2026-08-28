// CRUD de recordatorios / notificaciones del paciente.
const remindersService = require('../services/remindersService');
const { ok, created } = require('../utils/response');

async function index(req, res) {
  const data = await remindersService.listForPatient(req.patient);
  return ok(res, data);
}

async function store(req, res) {
  const data = await remindersService.create(req.patient, req.body || {});
  return created(res, data, { message: 'Recordatorio creado correctamente.' });
}

async function update(req, res) {
  const data = await remindersService.update(
    req.patient,
    Number(req.params.id),
    req.body || {}
  );
  return ok(res, data, { message: 'Recordatorio actualizado.' });
}

async function destroy(req, res) {
  const data = await remindersService.destroy(req.patient, Number(req.params.id));
  return ok(res, data, { message: 'Recordatorio eliminado.' });
}

async function toggle(req, res) {
  const data = await remindersService.toggle(req.patient, Number(req.params.id));
  return ok(res, data, {
    message: data.is_active
      ? 'Recordatorio activado. El ciclo reinicia desde hoy.'
      : 'Recordatorio pausado.',
  });
}

module.exports = { index, store, update, destroy, toggle };
