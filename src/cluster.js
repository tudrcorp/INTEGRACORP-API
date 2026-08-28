// Modo cluster: un worker por núcleo CPU.
// Ideal para producción con alta demanda.
// Nota: la cola WhatsApp in-memory solo debe correr en un worker (WHATSAPP_WORKER=1)
// o usar `npm start` (single-process) para campañas masivas.
const cluster = require('cluster');
const os = require('os');
const env = require('./config/env');

const workers = Number(process.env.WEB_CONCURRENCY) || os.cpus().length;

if (cluster.isPrimary) {
  console.log(`Primary ${process.pid} iniciando ${workers} workers...`);

  for (let i = 0; i < workers; i += 1) {
    const workerEnv = i === 0 ? { WHATSAPP_WORKER: '1' } : { WHATSAPP_WORKER: '0' };
    cluster.fork(workerEnv);
  }

  cluster.on('exit', (worker, code, signal) => {
    console.warn(
      `Worker ${worker.process.pid} terminó (code=${code}, signal=${signal}). Reiniciando...`
    );
    const isWhatsapp = worker.process.env && worker.process.env.WHATSAPP_WORKER === '1';
    cluster.fork(isWhatsapp ? { WHATSAPP_WORKER: '1' } : { WHATSAPP_WORKER: '0' });
  });
} else {
  require('./index');
  console.log(
    `Worker ${process.pid} listo (puerto ${env.port}` +
      `${process.env.WHATSAPP_WORKER === '1' ? ', whatsapp-queue' : ''})`
  );
}
