// Caché en memoria por proceso (rápida, sin red).
// Ideal para catálogos y ayuda operaciones que cambian poco.
// En cluster cada worker tiene su propia caché (aceptable para TTL cortos).

const store = new Map();

/**
 * Obtiene un valor si existe y no ha expirado.
 */
function get(key) {
  const entry = store.get(key);
  if (!entry) {
    return undefined;
  }

  if (entry.expiresAt > 0 && Date.now() > entry.expiresAt) {
    store.delete(key);
    return undefined;
  }

  return entry.value;
}

/**
 * Guarda un valor con TTL en segundos (0 = sin expiración).
 */
function set(key, value, ttlSeconds = 60) {
  const expiresAt = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : 0;
  store.set(key, { value, expiresAt });
  return value;
}

/**
 * Invalida una clave o un prefijo (ej: "profile:123").
 */
function del(keyOrPrefix, { prefix = false } = {}) {
  if (!prefix) {
    store.delete(keyOrPrefix);
    return;
  }

  for (const key of store.keys()) {
    if (key.startsWith(keyOrPrefix)) {
      store.delete(key);
    }
  }
}

/**
 * Patrón get-or-set: evita stampede simple para la misma key en un tick.
 */
async function wrap(key, ttlSeconds, producer) {
  const cached = get(key);
  if (cached !== undefined) {
    return cached;
  }

  const value = await producer();
  set(key, value, ttlSeconds);
  return value;
}

/**
 * Limpia entradas vencidas (llamar ocasionalmente si el proceso vive mucho tiempo).
 */
function sweep() {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (entry.expiresAt > 0 && now > entry.expiresAt) {
      store.delete(key);
    }
  }
}

// Barrido periódico liviano para no crecer sin límite.
setInterval(sweep, 60_000).unref();

module.exports = { get, set, del, wrap, sweep };
