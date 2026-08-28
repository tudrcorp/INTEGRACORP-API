// Rutas de proveedores: GET /api/suppliers
const { Router } = require('express');
const { listSuppliers } = require('../controllers/suppliers.controller');

const router = Router();

router.get('/', listSuppliers);

module.exports = router;
