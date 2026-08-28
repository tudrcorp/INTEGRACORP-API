// Rutas de documentos del Portal del Paciente.
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const documentsController = require('../controllers/documentsController');
const { requireAuth } = require('../middleware/auth');
const { upload } = require('../middleware/uploadPatientDocument');
const { privateCache, noStore } = require('../middleware/cacheHeaders');

const router = Router();

router.get('/', requireAuth, privateCache(30), asyncHandler(documentsController.index));

router.post(
  '/',
  requireAuth,
  noStore,
  upload.single('document_file'),
  asyncHandler(documentsController.store)
);

router.get(
  '/:source/:id/download',
  requireAuth,
  noStore,
  asyncHandler(documentsController.download)
);

module.exports = router;
