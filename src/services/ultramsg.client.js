// Cliente HTTP de bajo nivel para la API de Ultramsg (WhatsApp).
const env = require('../config/env');

function buildApiUrl(path) {
  const base = env.ultramsg.apiUrl.replace(/\/$/, '');
  const instanceId = env.ultramsg.instanceId.replace(/^\//, '');
  return `${base}/${instanceId}${path}`;
}

function ensureConfigured() {
  if (!env.ultramsg.instanceId || !env.ultramsg.token) {
    const error = new Error('Ultramsg no está configurado');
    error.status = 503;
    error.reason =
      'Define ULTRAMSG_INSTANCE_ID y ULTRAMSG_TOKEN en el archivo .env del API';
    throw error;
  }
}

async function postForm(path, fields) {
  ensureConfigured();

  const body = new URLSearchParams({
    token: env.ultramsg.token,
    ...fields,
  });

  const response = await fetch(buildApiUrl(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error('Ultramsg rechazó la solicitud');
    error.status = 502;
    error.reason =
      payload?.error || payload?.message || JSON.stringify(payload) || response.statusText;
    throw error;
  }

  if (payload?.error) {
    const error = new Error('Ultramsg rechazó la solicitud');
    error.status = 502;
    error.reason =
      typeof payload.error === 'string'
        ? payload.error
        : JSON.stringify(payload.error);
    throw error;
  }

  if (payload?.sent === 'false' || payload?.sent === false) {
    const error = new Error('Ultramsg no pudo enviar el mensaje');
    error.status = 502;
    error.reason = payload?.message || JSON.stringify(payload);
    throw error;
  }

  return payload;
}

async function getJson(path, query = {}) {
  ensureConfigured();

  const params = new URLSearchParams({
    token: env.ultramsg.token,
    ...query,
  });

  const response = await fetch(`${buildApiUrl(path)}?${params.toString()}`, {
    method: 'GET',
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error('Ultramsg rechazó la consulta');
    error.status = 502;
    error.reason =
      payload?.error || payload?.message || JSON.stringify(payload) || response.statusText;
    throw error;
  }

  return payload;
}

async function sendChatMessage({ to, body, priority, referenceId }) {
  return postForm('/messages/chat', {
    to,
    body,
    priority: String(priority ?? env.ultramsg.defaultPriority),
    referenceId: referenceId ?? '',
  });
}

async function sendImageMessage({ to, image, caption, priority, referenceId }) {
  return postForm('/messages/image', {
    to,
    image,
    caption,
    priority: String(priority ?? env.ultramsg.defaultPriority),
    referenceId: referenceId ?? '',
  });
}

async function sendDocumentMessage({ to, document, filename, caption, priority, referenceId }) {
  return postForm('/messages/document', {
    to,
    document,
    filename: filename || 'documento.pdf',
    caption: caption || '',
    priority: String(priority ?? env.ultramsg.defaultPriority),
    referenceId: referenceId ?? '',
  });
}

async function getInstanceStatus() {
  return getJson('/instance/status');
}

module.exports = {
  sendChatMessage,
  sendImageMessage,
  sendDocumentMessage,
  getInstanceStatus,
};
