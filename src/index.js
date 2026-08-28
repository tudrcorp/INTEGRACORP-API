// Punto de entrada single-process (desarrollo o campañas WhatsApp).
const http = require('http');
const app = require('./app');
const env = require('./config/env');
const { testConnection } = require('./config/database');

async function start() {
  try {
    await testConnection();
    console.log(`MySQL conectado: ${env.db.database}@${env.db.host}`);
  } catch (error) {
    console.warn('Advertencia: MySQL no disponible al iniciar.', error.message);
  }

  const server = http.createServer(app);

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 120_000;

  server.listen(env.port, () => {
    console.log(`integracorp-api escuchando en http://localhost:${env.port}`);
    console.log(`Docs portal: http://localhost:${env.port}/docs/index.html`);
    console.log(`Catálogo: http://localhost:${env.port}/docs/endpoints.html`);
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(
        `Error: el puerto ${env.port} ya está en uso. Cambia PORT en .env o detén la otra instancia.`
      );
      process.exit(1);
    }
    throw error;
  });

  const shutdown = (signal) => {
    console.log(`Señal ${signal} recibida. Cerrando...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
