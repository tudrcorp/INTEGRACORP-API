const qualitySurveyService = require('../services/qualitySurveyService');
const { ok } = require('../utils/response');

async function show(req, res) {
  const data = await qualitySurveyService.getStatus(req.patient, req.params.caseId);
  return ok(res, data);
}

async function complete(req, res) {
  const data = await qualitySurveyService.markCompleted(
    req.patient,
    req.params.caseId,
    req.body || {}
  );

  return ok(res, data, {
    message: 'Cuestionario de control de calidad guardado. Ya puedes ver los documentos del caso.',
  });
}

module.exports = { show, complete };
