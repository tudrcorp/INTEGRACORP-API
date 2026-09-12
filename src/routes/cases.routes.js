// Casos del paciente + Quality Control 1:1 por caso.
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const documentsController = require('../controllers/documentsController');
const qualitySurveyController = require('../controllers/qualitySurveyController');
const { requireAuth } = require('../middleware/auth');
const { privateCache, noStore } = require('../middleware/cacheHeaders');

const router = Router();

router.use(requireAuth);

// GET /api/cases
router.get('/', privateCache(30), asyncHandler(documentsController.cases));

// GET /api/cases/:caseId/quality-survey
router.get(
  '/:caseId/quality-survey',
  noStore,
  asyncHandler(qualitySurveyController.show)
);

// POST /api/cases/:caseId/quality-survey/complete
router.post(
  '/:caseId/quality-survey/complete',
  noStore,
  asyncHandler(qualitySurveyController.complete)
);

module.exports = router;
