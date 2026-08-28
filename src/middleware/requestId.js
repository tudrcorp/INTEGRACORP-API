// Asigna un ID por petición para correlacionar logs bajo alta demanda.
const { randomUUID } = require('crypto');

function requestId(req, res, next) {
  const incoming = req.headers['x-request-id'];
  req.requestId = typeof incoming === 'string' && incoming.trim()
    ? incoming.trim().slice(0, 64)
    : randomUUID();

  res.setHeader('X-Request-Id', req.requestId);
  next();
}

module.exports = requestId;
