// MySQL puede devolver JSON como string o ya parseado según driver/versión.
// Normalizamos a arrays/objetos seguros para no romper el frontend.

function parseJson(value, fallback = null) {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }

  if (typeof value === 'object') {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function parseJsonArray(value) {
  const parsed = parseJson(value, []);
  return Array.isArray(parsed) ? parsed : [];
}

function toMysqlJson(value) {
  if (value === null || value === undefined) {
    return null;
  }

  return JSON.stringify(value);
}

module.exports = { parseJson, parseJsonArray, toMysqlJson };
