// Controlador de agencias de viajes (tabla: travel_agencies).
// Endpoint: GET /api/travel-agencies?page=1
const { pool } = require('../config/database');

// Campos que se devuelven en la respuesta, en el orden deseado.
const TRAVEL_AGENCY_FIELDS = [
  'id',
  'fechaIngreso',
  'representante',
  'FechaNacimientoRepresentante',
  'name',
  'typeIdentification',
  'numberIdentification',
  'phone',
  'phoneAdditional',
  'email',
  'userInstagram',
];

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listTravelAgencies(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;
    const fields = TRAVEL_AGENCY_FIELDS.join(', ');

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM travel_agencies'
    );

    // Consultamos los datos de la página actual.
    // La edad (age) se calcula desde FechaNacimientoRepresentante (formato DD/MM/YYYY).
    const [rows] = await pool.query(
      `SELECT ${fields},
        TIMESTAMPDIFF(
          YEAR,
          STR_TO_DATE(FechaNacimientoRepresentante, '%d/%m/%Y'),
          CURDATE()
        ) AS age
       FROM travel_agencies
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

module.exports = { listTravelAgencies };
