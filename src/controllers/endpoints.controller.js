// Devuelve el catálogo enriquecido de endpoints.
// Endpoint: GET /api/endpoints (requiere X-API-Key).
const catalog = require('../config/endpointsCatalog');

async function listEndpoints(req, res, next) {
  try {
    res.json({
      success: true,
      name: catalog.name,
      version: catalog.version,
      description: catalog.description,
      auth: catalog.auth,
      conventions: catalog.conventions,
      docs: catalog.docs,
      count: catalog.ENDPOINTS_CATALOG.length,
      data: catalog.ENDPOINTS_CATALOG,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { listEndpoints };
