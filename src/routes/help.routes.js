// Rutas de ayuda / contactos operaciones.
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const helpController = require('../controllers/helpController');
const { requireAuth } = require('../middleware/auth');
const { privateCache } = require('../middleware/cacheHeaders');

const router = Router();

// GET /api/help/contacts
router.get(
  '/contacts',
  requireAuth,
  privateCache(120),
  asyncHandler(helpController.contacts)
);

module.exports = router;
