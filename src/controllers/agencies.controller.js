// Controlador de agencias (tabla: agencies).
// Endpoint: GET /api/agencies?page=1
const { pool } = require('../config/database');

// Campos que se devuelven en la respuesta, en el orden deseado.
const AGENCY_FIELDS = [
  'id',
  'code',
  'agency_type_id',
  'rif',
  'name_corporative',
  'ci_responsable',
  'email',
  'phone',
  'user_instagram',
  'name_contact_2',
  'email_contact_2',
  'phone_contact_2',
];

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listAgencies(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;
    const fields = AGENCY_FIELDS.join(', ');

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM agencies'
    );

    // Consultamos los datos de la página actual, ordenados por nombre corporativo.
    const [rows] = await pool.query(
      `SELECT ${fields}
       FROM agencies
       ORDER BY name_corporative ASC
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

module.exports = { listAgencies };
