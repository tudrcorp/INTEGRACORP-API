// Rutas de verificación de salud:
//   GET /api/health    → estado de la API
//   GET /api/health/db → estado de la conexión a MySQL
const { Router } = require('express');
const { getHealth, getDbHealth } = require('../controllers/health.controller');

const router = Router();

router.get('/', getHealth);
router.get('/db', getDbHealth);

module.exports = router;
