// Health checks para balanceadores y monitoreo.
const { pool, testConnection } = require('../config/database');
const env = require('../config/env');

async function getHealth(req, res, next) {
  try {
    res.json({
      success: true,
      data: {
        status: 'ok',
        service: 'integracorp-api',
        uptime_seconds: Math.round(process.uptime()),
        pid: process.pid,
        port: env.port,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getDbHealth(req, res, next) {
  try {
    const started = Date.now();
    await testConnection();
    const [rows] = await pool.query('SELECT DATABASE() AS current_database');

    res.json({
      success: true,
      data: {
        status: 'ok',
        database: 'connected',
        current_database: rows[0]?.current_database,
        host: env.db.host,
        latency_ms: Date.now() - started,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    error.status = 503;
    error.message = 'No se pudo conectar a MySQL';
    next(error);
  }
}

module.exports = { getHealth, getDbHealth };
