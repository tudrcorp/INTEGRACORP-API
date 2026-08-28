// Envuelve controladores async para que los errores lleguen al errorHandler
// sin try/catch repetido en cada ruta.
function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
