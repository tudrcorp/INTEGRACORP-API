// Rutas de agentes: GET /api/agents
const { Router } = require('express');
const { listAgents } = require('../controllers/agents.controller');

const router = Router();

router.get('/', listAgents);

module.exports = router;
