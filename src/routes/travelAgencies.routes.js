// Rutas de agencias de viajes: GET /api/travel-agencies
const { Router } = require('express');
const { listTravelAgencies } = require('../controllers/travelAgencies.controller');

const router = Router();

router.get('/', listTravelAgencies);

module.exports = router;
