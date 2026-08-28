// Pool MySQL optimizado para alta concurrencia.
// Exporta `pool` (compat legacy con ?) y `query`/`queryAll` (named placeholders portal).
const fs = require('fs');
const mysql = require('mysql2/promise');
const path = require('path');
const env = require('./env');

function storageRoots() {
  const roots = [env.storage.root, ...(env.storage.extraRoots || [])]
    .map((root) => path.resolve(String(root)))
    .filter(Boolean);
  return [...new Set(roots)];
}

function resolveStoragePath(...segments) {
  const relative = path.join(...segments.map(String));
  const roots = storageRoots();

  for (const root of roots) {
    const absolute = path.resolve(root, relative);
    if (fs.existsSync(absolute)) {
      return absolute;
    }
  }

  return path.resolve(roots[0] || path.resolve(env.storage.root), relative);
}

const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  waitForConnections: true,
  connectionLimit: env.db.connectionLimit,
  queueLimit: env.db.queueLimit,
  connectTimeout: env.db.connectTimeout,
  namedPlaceholders: true,
  dateStrings: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
  charset: 'utf8mb4',
});

async function testConnection() {
  const connection = await pool.getConnection();
  try {
    await connection.ping();
  } finally {
    connection.release();
  }
}

async function query(sql, params = {}) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

async function queryAll(entries) {
  const results = await Promise.all(
    entries.map(async ([key, sql, params]) => [key, await query(sql, params || {})])
  );
  return Object.fromEntries(results);
}

module.exports = {
  pool,
  testConnection,
  query,
  queryAll,
  storageRoots,
  resolveStoragePath,
};
