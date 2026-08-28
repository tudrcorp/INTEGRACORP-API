// Rutas del catálogo de endpoints: GET /api/endpoints
const { Router } = require('express');
const { listEndpoints } = require('../controllers/endpoints.controller');

const router = Router();

router.get('/', listEndpoints);

module.exports = router;
