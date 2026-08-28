// Orquestación de envíos WhatsApp: normalización, armado de mensajes y encolado.
const env = require('../config/env');
const whatsappQueue = require('./whatsappDispatchQueue.service');
const ultramsg = require('./ultramsg.client');
const { resolveImageSource } = require('./whatsappImageResolver.service');

const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;

function isDryRun(value) {
  if (value === true || value === 1 || value === '1') {
    return true;
  }

  return typeof value === 'string' && value.toLowerCase() === 'true';
}

// Normaliza teléfonos venezolanos comunes (0414...) a formato internacional sin "+".
function normalizePhone(rawPhone) {
  let phone = String(rawPhone ?? '').replace(/\s+/g, '');

  if (phone.startsWith('+')) {
    phone = phone.slice(1);
  }

  if (phone.startsWith('00')) {
    phone = phone.slice(2);
  }

  if (phone.startsWith('0') && phone.length === 11) {
    phone = `58${phone.slice(1)}`;
  }

  if (!PHONE_PATTERN.test(`+${phone}`)) {
    const error = new Error('Teléfono inválido');
    error.status = 400;
    error.reason = `Formato inválido: ${rawPhone}`;
    throw error;
  }

  return phone;
}

function parseRecipients(rawRecipients, maxRecipients) {
  if (!Array.isArray(rawRecipients)) {
    const error = new Error('Destinatarios inválidos');
    error.status = 400;
    error.reason = 'El campo recipients debe ser un arreglo de teléfonos';
    throw error;
  }

  const uniquePhones = [];
  const seen = new Set();

  for (const rawPhone of rawRecipients) {
    const phone = normalizePhone(rawPhone);

    if (seen.has(phone)) {
      continue;
    }

    seen.add(phone);
    uniquePhones.push(phone);
  }

  if (uniquePhones.length === 0) {
    const error = new Error('Destinatarios requeridos');
    error.status = 400;
    error.reason = 'Debes enviar al menos un teléfono válido';
    throw error;
  }

  if (uniquePhones.length > maxRecipients) {
    const error = new Error('Lote demasiado grande');
    error.status = 400;
    error.reason = `Máximo ${maxRecipients} teléfonos por lote`;
    throw error;
  }

  return uniquePhones;
}

function buildMessageBody({ title, copy }) {
  const parts = [];

  if (title?.trim()) {
    parts.push(title.trim());
  }

  if (copy?.trim()) {
    parts.push(copy.trim());
  }

  const body = parts.join('\n\n').trim();

  if (!body) {
    const error = new Error('Contenido requerido');
    error.status = 400;
    error.reason = 'Debes enviar title o copy con el mensaje';
    throw error;
  }

  if (body.length > 4096) {
    const error = new Error('Mensaje demasiado largo');
    error.status = 400;
    error.reason = 'El mensaje supera el límite de 4096 caracteres de WhatsApp';
    throw error;
  }

  return body;
}

function buildImageCaption({ title, copy }) {
  const caption = buildMessageBody({ title, copy });

  if (caption.length > 1024) {
    const error = new Error('Caption demasiado largo');
    error.status = 400;
    error.reason = 'El caption con imagen supera el límite de 1024 caracteres';
    throw error;
  }

  return caption;
}

function buildReferenceId(payload) {
  const parts = [
    payload.notification_id ? `n${payload.notification_id}` : null,
    payload.batch_number ? `b${payload.batch_number}` : null,
    payload.sent_by_id ? `u${payload.sent_by_id}` : null,
  ].filter(Boolean);

  return parts.join('-').slice(0, 120);
}

function resolvePriority(isTest) {
  return isTest ? env.ultramsg.testPriority : env.ultramsg.defaultPriority;
}

async function enqueueMessageBatch({
  recipients,
  title,
  copy,
  attachmentUrl,
  attachmentBase64,
  notificationId,
  batchNumber,
  sentById,
  isTest,
}) {
  const phones = parseRecipients(recipients, env.ultramsg.maxBatchSize);
  const resolvedImage = await resolveImageSource({
    attachmentUrl: attachmentUrl ?? null,
    attachmentBase64: attachmentBase64 ?? null,
  });
  const body = resolvedImage
    ? buildImageCaption({ title, copy })
    : buildMessageBody({ title, copy });
  const priority = resolvePriority(isTest);
  const referenceId = buildReferenceId({
    notification_id: notificationId,
    batch_number: batchNumber,
    sent_by_id: sentById,
  });

  const tasks = phones.map((phone) => ({
    to: phone,
    body,
    imageUrl: resolvedImage,
    priority,
    referenceId: `${referenceId}-${phone}`,
  }));

  whatsappQueue.enqueueTasks(tasks);

  return {
    queued: tasks.length,
    total: tasks.length,
    batch_number: batchNumber ?? null,
    queue: whatsappQueue.getQueueStats(),
    image_resolved: Boolean(resolvedImage),
  };
}

async function sendImmediateMessage({
  phone,
  title,
  copy,
  attachmentUrl,
  attachmentBase64,
  notificationId,
  sentById,
  isTest,
}) {
  const to = normalizePhone(phone);
  const priority = resolvePriority(isTest);
  const referenceId = buildReferenceId({
    notification_id: notificationId,
    sent_by_id: sentById,
  });
  const resolvedImage = await resolveImageSource({ attachmentUrl, attachmentBase64 });

  if (resolvedImage) {
    const caption = buildImageCaption({ title, copy });
    await ultramsg.sendImageMessage({
      to,
      image: resolvedImage,
      caption,
      priority,
      referenceId,
    });
  } else {
    const body = buildMessageBody({ title, copy });
    await ultramsg.sendChatMessage({
      to,
      body,
      priority,
      referenceId,
    });
  }

  return { sent: 1, total: 1, to };
}

async function getWhatsAppStatus() {
  const payload = await ultramsg.getInstanceStatus();

  return {
    provider: 'ultramsg',
    status: payload?.status?.accountStatus?.status
      ?? payload?.accountStatus?.status
      ?? payload?.status
      ?? 'unknown',
    raw: payload,
    queue: whatsappQueue.getQueueStats(),
  };
}

module.exports = {
  isDryRun,
  normalizePhone,
  parseRecipients,
  enqueueMessageBatch,
  sendImmediateMessage,
  getWhatsAppStatus,
};
