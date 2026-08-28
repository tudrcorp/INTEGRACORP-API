// Rutas HTTP de autenticación del paciente.
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { loginLimiter } = require('../middleware/rateLimit');
const { noStore } = require('../middleware/cacheHeaders');

const router = Router();

// POST /api/auth/login — cédula + clave del portal (rate limit estricto).
router.post('/login', loginLimiter, noStore, asyncHandler(authController.login));

// GET /api/auth/me — paciente del token actual.
router.get('/me', requireAuth, noStore, asyncHandler(authController.me));

// POST /api/auth/logout — cierre lógico de sesión.
router.post('/logout', requireAuth, noStore, asyncHandler(authController.logout));

module.exports = router;
