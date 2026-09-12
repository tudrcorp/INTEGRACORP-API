// Rate limiting en memoria por IP (por worker).
// Protege login y el API general ante abuso / bots.
const rateLimit = require('express-rate-limit');
const env = require('../config/env');

// Límite general: muchas lecturas del portal por minuto.
const apiLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  skip(req) {
    const url = req.originalUrl || req.url || '';

    return url.includes('/emails/mailchimp/webhook');
  },
  message: {
    success: false,
    error: 'Demasiadas peticiones. Intenta de nuevo en unos segundos.',
  },
});

// Límite estricto de login: evita fuerza bruta de cédulas.
const loginLimiter = rateLimit({
  windowMs: env.rateLimit.loginWindowMs,
  max: env.rateLimit.loginMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Demasiados intentos de inicio de sesión. Espera unos minutos.',
  },
});

module.exports = { apiLimiter, loginLimiter };
