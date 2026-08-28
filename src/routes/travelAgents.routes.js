// Rutas de agentes de viajes: GET /api/travel-agents
const { Router } = require('express');
const { listTravelAgents } = require('../controllers/travelAgents.controller');

const router = Router();

router.get('/', listTravelAgents);

module.exports = router;
