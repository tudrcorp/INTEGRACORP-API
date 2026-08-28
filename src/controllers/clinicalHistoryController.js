// Historia clínica (último registro del paciente), alta inicial y descarga PDF.
const clinicalHistoryService = require('../services/clinicalHistoryService');
const clinicalHistoryPdfService = require('../services/clinicalHistoryPdfService');
const { ok, created } = require('../utils/response');

async function show(req, res) {
  const history = await clinicalHistoryService.getLatestHistory(req.patient.id);

  return ok(res, {
    isPatient: true,
    history,
  });
}

/**
 * Alta inicial desde el wizard obligatorio del portal del paciente.
 */
async function store(req, res) {
  const history = await clinicalHistoryService.createHistory(req.patient.id, req.body || {});

  return created(res, {
    isPatient: true,
    history,
  }, {
    message: 'Historia clínica registrada correctamente.',
  });
}

/**
 * Genera y descarga el PDF detallado. Toda la carga de render ocurre aquí (API).
 */
async function downloadPdf(req, res) {
  await clinicalHistoryPdfService.streamClinicalHistoryPdf(req.patient, res);
}

module.exports = { show, store, downloadPdf };
