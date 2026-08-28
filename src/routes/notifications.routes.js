// Rutas de mensajería WhatsApp (Ultramsg) para el sistema de marketing.
const { Router } = require('express');
const {
  sendMassBatch,
  sendMassSingle,
  sendBirthdayTest,
  getWhatsAppStatus,
} = require('../controllers/notifications.controller');

const router = Router();

router.get('/whatsapp/status', getWhatsAppStatus);
router.post('/mass/send-batch', sendMassBatch);
router.post('/mass/send', sendMassSingle);
router.post('/birthday/test', sendBirthdayTest);

module.exports = router;
