// Controlador de proveedores (tabla: suppliers).
// Endpoint: GET /api/suppliers?page=1
const { pool } = require('../config/database');

// Campos que se devuelven en la respuesta, en el orden deseado.
const SUPPLIER_FIELDS = [
  'name',
  'status_convenio',
  'status_sistema',
  'rif',
  'razon_social',
  'personal_phone',
  'local_phone',
  'correo_principal',
];

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listSuppliers(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;
    const fields = SUPPLIER_FIELDS.join(', ');

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM suppliers'
    );

    // Consultamos los datos de la página actual, ordenados por nombre.
    const [rows] = await pool.query(
      `SELECT ${fields}
       FROM suppliers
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

module.exports = { listSuppliers };
