// Rutas de agencias: GET /api/agencies
const { Router } = require('express');
const { listAgencies } = require('../controllers/agencies.controller');

const router = Router();

router.get('/', listAgencies);

module.exports = router;
