// Configuración centralizada de variables de entorno.
require('dotenv').config({ override: true });

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function parseOrigins(raw) {
  return String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function resolveMailUser() {
  const username = process.env.MAIL_USERNAME || process.env.SMTP_USER || '';
  if (username.includes('@')) {
    return username;
  }
  return process.env.MAIL_FROM_ADDRESS || username;
}

function buildMailFrom() {
  if (process.env.SMTP_FROM && !process.env.MAIL_FROM_NAME) {
    return process.env.SMTP_FROM;
  }
  const name = (process.env.MAIL_FROM_NAME || 'Integracorp').replace(/"/g, '');
  const address =
    process.env.MAIL_FROM_ADDRESS ||
    resolveMailUser() ||
    process.env.SMTP_FROM ||
    '';
  return `"${name}" <${address}>`;
}

function resolveMailSecure() {
  const encryption = (
    process.env.MAIL_ENCRYPTION ||
    process.env.SMTP_SECURE ||
    ''
  )
    .toString()
    .toLowerCase();
  return encryption === 'ssl' || encryption === 'true';
}

function resolveRequireTls() {
  const encryption = (process.env.MAIL_ENCRYPTION || '').toString().toLowerCase();
  return encryption === 'tls';
}

function resolveEmailProvider() {
  const raw = String(process.env.EMAIL_PROVIDER || '').trim().toLowerCase();

  if (raw === 'smtp' || raw === 'mailchimp') {
    return raw;
  }

  return process.env.MAILCHIMP_TRANSACTIONAL_API_KEY ? 'mailchimp' : 'smtp';
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: (process.env.NODE_ENV || 'development') === 'production',
  port: Number(process.env.PORT) || 4000,
  enableCluster: toBool(process.env.ENABLE_CLUSTER, false),

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'produccion_bk_db',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 25,
    queueLimit: Number(process.env.DB_QUEUE_LIMIT) || 100,
    connectTimeout: Number(process.env.DB_CONNECT_TIMEOUT_MS) || 10000,
  },

  // Clave para métricas, emails, WhatsApp y listados internos.
  apiKey: String(process.env.INTEGRACORP_API_KEY || '').trim(),

  jwt: {
    secret: process.env.JWT_SECRET || 'dev-only-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  },

  corsOrigins: parseOrigins(
    process.env.CORS_ORIGINS ||
      'http://localhost:8000,http://portal-paciente.test,http://integracorp.test'
  ),

  rateLimit: {
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
    max: Number(process.env.RATE_LIMIT_MAX) || 120,
    loginWindowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || 900_000,
    loginMax: Number(process.env.LOGIN_RATE_LIMIT_MAX) || 20,
  },

  cache: {
    helpTtlSeconds: Number(process.env.CACHE_TTL_HELP_SECONDS) || 120,
    catalogsTtlSeconds: Number(process.env.CACHE_TTL_CATALOGS_SECONDS) || 300,
    profileTtlSeconds: Number(process.env.CACHE_TTL_PROFILE_SECONDS) || 60,
  },

  storage: {
    root: process.env.STORAGE_ROOT || './storage/uploads',
    extraRoots: String(process.env.STORAGE_EXTRA_ROOTS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    maxBytes: Number(process.env.UPLOAD_MAX_BYTES) || 10 * 1024 * 1024,
    publicBaseUrl: process.env.PUBLIC_STORAGE_BASE_URL || '',
  },

  integracorp: {
    url: String(process.env.INTEGRACORP_URL || 'https://integracorp.tudrgroup.com').replace(
      /\/+$/,
      ''
    ),
    storageBaseUrl: String(
      process.env.INTEGRACORP_STORAGE_BASE_URL || process.env.PUBLIC_STORAGE_BASE_URL || ''
    ).replace(/\/+$/, ''),
    appPath: String(process.env.INTEGRACORP_APP_PATH || '').trim(),
    downloadTimeoutMs: Number(process.env.INTEGRACORP_DOWNLOAD_TIMEOUT_MS) || 30_000,
  },

  smtp: {
    host: process.env.MAIL_HOST || process.env.SMTP_HOST || '',
    port: Number(process.env.MAIL_PORT || process.env.SMTP_PORT) || 587,
    secure: resolveMailSecure(),
    requireTls: resolveRequireTls(),
    user: resolveMailUser(),
    password: process.env.MAIL_PASSWORD || process.env.SMTP_PASSWORD || '',
    from: buildMailFrom(),
  },
  emailProvider: resolveEmailProvider(),
  mailchimp: {
    apiKey: String(process.env.MAILCHIMP_API_KEY || '').trim(),
    serverPrefix: String(process.env.MAILCHIMP_SERVER_PREFIX || '').trim(),
    audienceId: String(process.env.MAILCHIMP_AUDIENCE_ID || '').trim(),
    fromName: String(process.env.MAILCHIMP_FROM_NAME || process.env.MAIL_FROM_NAME || 'TU DR. GROUP').replace(
      /"/g,
      ''
    ),
    fromEmail: String(
      process.env.MAILCHIMP_FROM_EMAIL || process.env.MAIL_FROM_ADDRESS || ''
    ).trim(),
    replyTo: String(
      process.env.MAILCHIMP_REPLY_TO ||
        process.env.MAILCHIMP_FROM_EMAIL ||
        process.env.MAIL_FROM_ADDRESS ||
        ''
    ).trim(),
    transactionalApiKey: String(process.env.MAILCHIMP_TRANSACTIONAL_API_KEY || '').trim(),
    webhookSecret: String(process.env.MAILCHIMP_WEBHOOK_SECRET || '').trim(),
  },
  // Tope 1: Gmail/Workspace corta por ancho de banda si hay envíos en paralelo.
  emailBatchConcurrency: Math.min(Math.max(Number(process.env.EMAIL_BATCH_CONCURRENCY) || 1, 1), 1),
  emailSendPauseMs: Math.max(0, Number(process.env.EMAIL_SEND_PAUSE_MS) || 1500),
  emailMaxImageSize: Number(process.env.EMAIL_MAX_IMAGE_SIZE) || 10 * 1024 * 1024,

  ultramsg: {
    apiUrl: process.env.ULTRAMSG_API_URL || 'https://api.ultramsg.com',
    instanceId: process.env.ULTRAMSG_INSTANCE_ID || '',
    token: process.env.ULTRAMSG_TOKEN || '',
    maxBatchSize: Number(process.env.ULTRAMSG_MAX_BATCH_SIZE) || 50,
    messageDelayMs: Number(process.env.ULTRAMSG_MESSAGE_DELAY_MS) || 4500,
    defaultPriority: Number(process.env.ULTRAMSG_DEFAULT_PRIORITY) || 10,
    testPriority: Number(process.env.ULTRAMSG_TEST_PRIORITY) || 0,
  },

  qualitySurvey: {
    formUrl:
      String(process.env.QUALITY_SURVEY_FORM_URL || '').trim() ||
      'https://forms.gle/5BwEtmETuFKtzcHK6',
  },

  // En cluster, solo el worker marcado procesa colas WhatsApp in-memory.
  whatsappWorker: toBool(process.env.WHATSAPP_WORKER, false),
};

module.exports = env;
