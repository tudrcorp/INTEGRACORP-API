// Errores HTTP tipados para respuestas consistentes en toda la API.

class HttpError extends Error {
  constructor(status, message, extras = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.reason = extras.reason;
    this.details = extras.details;
  }
}

function badRequest(message, details) {
  return new HttpError(400, message, { details });
}

function unauthorized(message = 'No autenticado') {
  return new HttpError(401, message);
}

function forbidden(message = 'No autorizado') {
  return new HttpError(403, message);
}

function notFound(message = 'Recurso no encontrado') {
  return new HttpError(404, message);
}

function conflict(message) {
  return new HttpError(409, message);
}

module.exports = {
  HttpError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
};
