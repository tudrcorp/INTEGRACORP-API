// Cabeceras Cache-Control para que el navegador/CDN del portal
// pueda reutilizar respuestas GET privadas sin pegarle siempre al API.

/**
 * Caché privada corta (solo el cliente del paciente autenticado).
 */
function privateCache(seconds = 30) {
  return function cacheMiddleware(req, res, next) {
    res.setHeader(
      'Cache-Control',
      `private, max-age=${seconds}, stale-while-revalidate=${Math.max(seconds, 60)}`
    );
    next();
  };
}

/**
 * Sin caché (mutaciones o datos muy sensibles en tiempo real).
 */
function noStore(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  next();
}

module.exports = { privateCache, noStore };
