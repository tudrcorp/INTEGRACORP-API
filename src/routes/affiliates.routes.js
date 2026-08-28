// Rutas de afiliados individuales: GET /api/affiliates
const { Router } = require('express');
const { listAffiliates } = require('../controllers/affiliates.controller');

const router = Router();

router.get('/', listAffiliates);

module.exports = router;
