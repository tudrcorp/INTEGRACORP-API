// Controlador de médicos y enfermeras a domicilio (tabla: doctor_nurses).
// Endpoint: GET /api/doctor-nurses?page=1
const { pool } = require('../config/database');

// Campos que se devuelven en la respuesta, en el orden deseado.
const DOCTOR_NURSE_FIELDS = [
  'id',
  'name',
  'rif',
  'razon_social',
  'personal_phone',
  'local_phone',
  'correo_principal',
];

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listDoctorNurses(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;
    const fields = DOCTOR_NURSE_FIELDS.join(', ');

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM doctor_nurses'
    );

    // Consultamos los datos de la página actual, ordenados por nombre.
    const [rows] = await pool.query(
      `SELECT ${fields}
       FROM doctor_nurses
       ORDER BY name ASC
       LIMIT ? OFFSET ?`,
      [PAGE_SIZE, offset]
    );

    const totalPages = Math.ceil(total / PAGE_SIZE) || 1;

    res.json({
      success: true,
      pagination: {
        page,
        limit: PAGE_SIZE,
        total,
        totalPages,
      },
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { listDoctorNurses };
