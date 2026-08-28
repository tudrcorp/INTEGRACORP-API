// Rutas de envío masivo de correos: POST /api/emails/bulk
const { Router } = require('express');
const { sendBulkEmailCampaign } = require('../controllers/email.controller');
const { uploadCampaignFiles } = require('../middleware/upload');

const router = Router();

// Multer procesa la imagen; errores de tamaño se manejan aquí.
function handleUpload(req, res, next) {
  uploadCampaignFiles(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        error: 'Imagen demasiado grande',
        reason: error.message,
      });
    }

    return res.status(400).json({
      success: false,
      error: 'Error al procesar la imagen',
      reason: error.message,
    });
  });
}

router.post('/bulk', handleUpload, sendBulkEmailCampaign);

module.exports = router;
