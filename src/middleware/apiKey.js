// Autenticación por API Key para rutas internas (métricas, emails, WhatsApp, listados).
const crypto = require('crypto');
const env = require('../config/env');
const { unauthorized } = require('../utils/errors');

function extractApiKey(req) {
  const headerKey = req.get('x-api-key');
  if (headerKey) {
    return String(headerKey).trim();
  }

  const auth = req.get('authorization') || '';
  const match = auth.match(/^ApiKey\s+(.+)$/i);
  if (match) {
    return match[1].trim();
  }

  return '';
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) {
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function requireApiKey(req, res, next) {
  if (!env.apiKey) {
    return next(
      unauthorized(
        'INTEGRACORP_API_KEY no configurada en el servidor. Define la clave en .env.'
      )
    );
  }

  const provided = extractApiKey(req);
  if (!provided || !safeEqual(provided, env.apiKey)) {
    return next(unauthorized('API Key inválida o ausente. Envía el header X-API-Key.'));
  }

  return next();
}

module.exports = { requireApiKey, extractApiKey };
