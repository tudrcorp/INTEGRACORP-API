// Controlador de colaboradores RRHH (tabla: rrhh_colaboradors).
// Endpoint: GET /api/rrhh-colaboradores?page=1
const { pool } = require('../config/database');

// Campos que se devuelven en la respuesta, en el orden deseado.
const RRHH_COLABORADOR_FIELDS = [
  'id',
  'fullName',
  'sexo',
  'fechaNacimiento',
  'fechaIngreso',
  'telefono',
  'telefonoCorporativo',
  'emailCorporativo',
  'emailAlternativo',
  'emailPersonal',
];

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listRrhhColaboradores(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;
    const fields = RRHH_COLABORADOR_FIELDS.join(', ');

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM rrhh_colaboradors'
    );

    // Consultamos los datos de la página actual.
    // La edad (age) se calcula en SQL a partir de fechaNacimiento (formato DD/MM/YYYY).
    const [rows] = await pool.query(
      `SELECT ${fields},
        TIMESTAMPDIFF(
          YEAR,
          STR_TO_DATE(fechaNacimiento, '%d/%m/%Y'),
          CURDATE()
        ) AS age
       FROM rrhh_colaboradors
       ORDER BY fullName ASC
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

module.exports = { listRrhhColaboradores };
