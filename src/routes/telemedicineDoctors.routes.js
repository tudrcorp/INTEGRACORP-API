// Rutas de médicos de telemedicina: GET /api/telemedicine-doctors
const { Router } = require('express');
const { listTelemedicineDoctors } = require('../controllers/telemedicineDoctors.controller');

const router = Router();

router.get('/', listTelemedicineDoctors);

module.exports = router;
