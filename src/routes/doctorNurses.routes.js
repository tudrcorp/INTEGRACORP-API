// Rutas de médicos y enfermeras: GET /api/doctor-nurses
const { Router } = require('express');
const { listDoctorNurses } = require('../controllers/doctorNurses.controller');

const router = Router();

router.get('/', listDoctorNurses);

module.exports = router;
