// Rutas de citas médicas operativas (lectura + envío OS por WhatsApp).
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const appointmentsController = require('../controllers/appointmentsController');
const { requireAuth } = require('../middleware/auth');
const { noStore } = require('../middleware/cacheHeaders');

const router = Router();

router.use(requireAuth, noStore);

// GET /api/appointments
router.get('/', asyncHandler(appointmentsController.index));
// POST /api/appointments/:id/service-order/whatsapp
router.post(
  '/:id/service-order/whatsapp',
  asyncHandler(appointmentsController.sendServiceOrderWhatsApp)
);

module.exports = router;
