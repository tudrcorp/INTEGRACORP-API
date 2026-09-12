// Rutas de correo: bulk (Transactional/SMTP), campañas Marketing y webhooks.
const { Router } = require('express');
const {
  sendBulkEmailCampaign,
  sendMarketingCampaign,
  showMarketingCampaign,
  mailchimpStatus,
  listEmailEvents,
} = require('../controllers/email.controller');
const { uploadCampaignFiles } = require('../middleware/upload');

const router = Router();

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
router.post('/campaigns', sendMarketingCampaign);
router.get('/campaigns/:campaignId', showMarketingCampaign);
router.get('/mailchimp/status', mailchimpStatus);
router.get('/events', listEmailEvents);

module.exports = router;
