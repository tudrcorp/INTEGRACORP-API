// Configuración principal de Express.
// Seguridad + alto rendimiento: helmet, compression, CORS, rate limit, requestId.
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const env = require('./config/env');
const routes = require('./routes');
const errorHandler = require('./middleware/errorHandler');
const requestId = require('./middleware/requestId');
const { apiLimiter } = require('./middleware/rateLimit');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(requestId);

app.use(
  helmet({
    contentSecurityPolicy: false,
  })
);

app.use(
  compression({
    threshold: 1024,
    level: 6,
  })
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin) || !env.isProduction) {
        return callback(null, true);
      }
      return callback(new Error(`Origen CORS no permitido: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.use('/api', apiLimiter);

// Catálogo público para la documentación HTML (sin API Key).
// Va antes del static de /docs para que no lo oculte un archivo físico.
app.get('/docs/api-catalog.json', (req, res) => {
  const catalog = require('./config/endpointsCatalog');
  res.set('Cache-Control', env.isProduction ? 'public, max-age=300' : 'no-store');
  res.json({
    success: true,
    name: catalog.name,
    version: catalog.version,
    description: catalog.description,
    auth: catalog.auth,
    conventions: catalog.conventions,
    docs: catalog.docs,
    count: catalog.ENDPOINTS_CATALOG.length,
    data: catalog.ENDPOINTS_CATALOG,
  });
});

// Entrada corta a la documentación HTML.
app.get('/docs', (req, res) => {
  res.redirect(302, '/docs/endpoints.html');
});
app.get('/docs/', (req, res) => {
  res.redirect(302, '/docs/endpoints.html');
});

app.use(
  '/docs',
  express.static(path.join(__dirname, '../public'), {
    maxAge: env.isProduction ? '1h' : 0,
    etag: true,
  })
);

app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Integracorp API',
    docs: {
      portal: '/docs/index.html',
      catalog: '/docs/endpoints.html',
      openapi: '/docs/openapi.json',
      catalogJson: '/docs/api-catalog.json',
      instalacion: '/docs/instalacion.html',
    },
    endpoints: '/api/endpoints',
    health: '/api/health',
  });
});

app.use('/api', routes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Ruta no encontrada',
    requestId: req.requestId,
  });
});

app.use(errorHandler);

module.exports = app;
