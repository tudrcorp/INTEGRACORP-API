// Middleware final: convierte cualquier error en JSON uniforme.
const { HttpError } = require('../utils/errors');
const env = require('../config/env');

function errorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  const message =
    status === 500 && env.isProduction
      ? 'Error interno del servidor'
      : err.message || 'Error interno del servidor';

  if (status >= 500) {
    console.error(`[${req.requestId || '-'}]`, err);
  }

  res.status(status).json({
    success: false,
    error: message,
    ...(err.reason && { reason: err.reason }),
    ...(err.details && { details: err.details }),
    ...(req.requestId && { requestId: req.requestId }),
    ...(!env.isProduction && err.stack && !(err instanceof HttpError) && { stack: err.stack }),
  });
}

module.exports = errorHandler;
