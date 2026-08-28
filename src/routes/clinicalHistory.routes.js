// Rutas de historia clínica.
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const clinicalHistoryController = require('../controllers/clinicalHistoryController');
const { requireAuth } = require('../middleware/auth');
const { privateCache, noStore } = require('../middleware/cacheHeaders');

const router = Router();

// GET /api/clinical-history
router.get(
  '/',
  requireAuth,
  privateCache(60),
  asyncHandler(clinicalHistoryController.show)
);

// POST /api/clinical-history — alta inicial (wizard portal)
router.post(
  '/',
  requireAuth,
  noStore,
  asyncHandler(clinicalHistoryController.store)
);

// GET /api/clinical-history/pdf — generación y descarga del PDF (sin caché)
router.get(
  '/pdf',
  requireAuth,
  asyncHandler(clinicalHistoryController.downloadPdf)
);

module.exports = router;
