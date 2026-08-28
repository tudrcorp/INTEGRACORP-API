// Controlador de agentes de viajes (tabla: travel_agents).
// Endpoint: GET /api/travel-agents?page=1
const { pool } = require('../config/database');

// Campos que se devuelven en la respuesta, en el orden deseado.
const TRAVEL_AGENT_FIELDS = [
  'id',
  'name',
  'email',
  'phone',
  'fechaNacimiento',
];

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listTravelAgents(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;
    const fields = TRAVEL_AGENT_FIELDS.join(', ');

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM travel_agents'
    );

    // Consultamos los datos de la página actual.
    // La edad (age) se calcula desde fechaNacimiento (formato YYYY-MM-DD).
    const [rows] = await pool.query(
      `SELECT ${fields},
        TIMESTAMPDIFF(
          YEAR,
          STR_TO_DATE(fechaNacimiento, '%Y-%m-%d'),
          CURDATE()
        ) AS age
       FROM travel_agents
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

module.exports = { listTravelAgents };
