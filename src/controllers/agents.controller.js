// Controlador de agentes (tabla: agents).
// Endpoint: GET /api/agents?page=1
//
// Nota: algunos campos de la BD tienen nombres distintos a los de la respuesta.
// Se usan alias SQL para mantener una estructura uniforme con el resto de endpoints.
const { pool } = require('../config/database');

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listAgents(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM agents'
    );

    // Consultamos los datos de la página actual con alias de columnas:
    //   code                   → AGT-000 + id (ej: id 367 → AGT-000367)
    //   agent_type_id          → agency_type_id
    //   name                   → name_corporative
    //   ci                     → ci_responsable
    // La edad (age) se calcula desde birth_date (formato YYYY-MM-DD).
    const [rows] = await pool.query(
      `SELECT
        id,
        CONCAT('AGT-000', id) AS code,
        agent_type_id AS agency_type_id,
        rif,
        name AS name_corporative,
        ci AS ci_responsable,
        birth_date,
        email,
        phone,
        user_instagram,
        name_contact_2,
        email_contact_2,
        phone_contact_2,
        TIMESTAMPDIFF(
          YEAR,
          STR_TO_DATE(birth_date, '%Y-%m-%d'),
          CURDATE()
        ) AS age
       FROM agents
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

module.exports = { listAgents };
