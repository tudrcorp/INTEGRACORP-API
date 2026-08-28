// Rutas de afiliados corporativos: GET /api/affiliate-corporates
const { Router } = require('express');
const { listAffiliateCorporates } = require('../controllers/affiliateCorporates.controller');

const router = Router();

router.get('/', listAffiliateCorporates);

module.exports = router;
