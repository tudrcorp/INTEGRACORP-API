// Rutas de perfil del paciente.
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const profileController = require('../controllers/profileController');
const { requireAuth } = require('../middleware/auth');
const { privateCache } = require('../middleware/cacheHeaders');

const router = Router();

// GET /api/me/profile
router.get(
  '/profile',
  requireAuth,
  privateCache(60),
  asyncHandler(profileController.show)
);

module.exports = router;
