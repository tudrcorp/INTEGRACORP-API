// Controlador de médicos de telemedicina (tabla: telemedicine_doctors).
// Endpoint: GET /api/telemedicine-doctors?page=1
//
// Relacionado con suppliers mediante supplier_id.
// Solo se incluye el nombre del proveedor (suppliers.name) en la respuesta.
const { pool } = require('../config/database');

// Cantidad de registros por página en todas las listas paginadas.
const PAGE_SIZE = 10;

async function listTelemedicineDoctors(req, res, next) {
  try {
    // Página solicitada por el cliente (?page=2). Si no viene, usamos la 1.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;

    // Contamos el total de registros para calcular la paginación.
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM telemedicine_doctors'
    );

    // Consultamos los datos con LEFT JOIN a suppliers para obtener el nombre del proveedor.
    const [rows] = await pool.query(
      `SELECT
        td.id,
        td.full_name,
        td.nro_identificacion,
        td.email,
        td.phone,
        td.specialty,
        td.supplier_id,
        s.name AS supplier_name
       FROM telemedicine_doctors td
       LEFT JOIN suppliers s ON s.id = td.supplier_id
       ORDER BY td.full_name ASC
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

module.exports = { listTelemedicineDoctors };
