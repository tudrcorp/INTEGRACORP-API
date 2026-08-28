// Rutas de colaboradores RRHH: GET /api/rrhh-colaboradores
const { Router } = require('express');
const { listRrhhColaboradores } = require('../controllers/rrhhColaboradores.controller');

const router = Router();

router.get('/', listRrhhColaboradores);

module.exports = router;
