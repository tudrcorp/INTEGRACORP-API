// Servicio de envío masivo de correos con pool SMTP y reintentos.
const nodemailer = require('nodemailer');
const env = require('../config/env');

let transporter;
let lastVerifiedAt = 0;

// Ventana durante la cual se da por buena la última verificación SMTP.
const VERIFY_TTL_MS = 5 * 60 * 1000;

function isTransientSmtpError(error) {
  const code = String(error?.code || '').toUpperCase();
  const message = String(error?.message || '').toLowerCase();

  return (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNECTION' ||
    code === 'ESOCKET' ||
    code === 'EPIPE' ||
    message.includes('econnreset') ||
    message.includes('connection closed') ||
    message.includes('socket closed') ||
    message.includes('unexpected socket close')
  );
}

// Fallos que invalidan al remitente entero, no a un destinatario concreto: seguir
// intentando el resto del lote solo suma rechazos y, sobre todo, más intentos de login
// (Gmail responde 454 «Too many login attempts» y bloquea la cuenta un buen rato).
function isSenderBlockedError(error) {
  const code = String(error?.code || '').toUpperCase();
  const response = String(error?.response || error?.message || '').toLowerCase();

  return (
    code === 'EAUTH' ||
    response.includes('5.4.5') ||
    response.includes('daily user sending limit') ||
    response.includes('sending limit exceeded') ||
    response.includes('too many login attempts') ||
    response.includes('invalid login') ||
    response.includes('bandwidth') ||
    response.includes('ancho de banda') ||
    response.includes('unusual usage') ||
    response.includes('uso inusual') ||
    response.includes('web upload') ||
    response.includes('cargas por medio de la web')
  );
}

function normalizeAddress(address) {
  return String(address || '')
    .trim()
    .toLowerCase()
    .replace(/^<|>$/g, '');
}

function formatSmtpRejection(error, info) {
  const response = String(
    error?.response || error?.message || info?.response || ''
  ).trim();

  if (
    /550/.test(response) ||
    /does not exist|user unknown|no such user|mailbox unavailable/i.test(
      response
    )
  ) {
    return `El buzón no existe o fue rechazado por el proveedor (SMTP 550). ${response}`.trim();
  }

  return response || 'Destinatario rechazado por el servidor SMTP';
}

function interpretSendMailResult(recipient, info) {
  const normalizedRecipient = normalizeAddress(recipient);
  const accepted = (info?.accepted || []).map(normalizeAddress);
  const rejected = (info?.rejected || []).map(normalizeAddress);
  const rejectedErrors = Array.isArray(info?.rejectedErrors)
    ? info.rejectedErrors
    : [];

  if (rejected.includes(normalizedRecipient)) {
    const error =
      rejectedErrors.find(
        (item) =>
          normalizeAddress(item?.recipient || item?.address) ===
          normalizedRecipient
      ) || rejectedErrors[0];

    return {
      ok: false,
      reason: formatSmtpRejection(error, info),
    };
  }

  if (accepted.length > 0 && !accepted.includes(normalizedRecipient)) {
    return {
      ok: false,
      reason: formatSmtpRejection(rejectedErrors[0], info),
    };
  }

  if (accepted.length === 0 && rejected.length > 0) {
    return {
      ok: false,
      reason: formatSmtpRejection(rejectedErrors[0], info),
    };
  }

  return { ok: true };
}

function resetTransporter() {
  if (!transporter) {
    return;
  }

  try {
    transporter.close();
  } catch {
    // Ignorar errores al cerrar un transporte ya inválido.
  }

  transporter = undefined;
  lastVerifiedAt = 0;
}

// Crea (o reutiliza) el transporte SMTP con pool acotado para Gmail/SMTP.
function getTransporter() {
  if (transporter) {
    return transporter;
  }

  if (!env.smtp.host || !env.smtp.user) {
    const error = new Error('Configuración SMTP incompleta');
    error.status = 503;
    error.reason =
      'Define MAIL_HOST, MAIL_USERNAME y MAIL_PASSWORD en el archivo .env';
    throw error;
  }

  const maxConnections = 1;

  transporter = nodemailer.createTransport({
    pool: true,
    maxConnections,
    maxMessages: Number(process.env.EMAIL_MAX_MESSAGES_PER_CONNECTION) || 100,
    rateDelta: 1000,
    rateLimit: 1,
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    requireTLS: env.smtp.requireTls,
    auth: {
      user: env.smtp.user,
      pass: env.smtp.password,
    },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 45_000,
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
    },
  });

  transporter.on('error', (error) => {
    // Reabrir el pool ante un bloqueo del remitente dispara un AUTH nuevo por cada
    // mensaje pendiente: justo la ráfaga que provoca el 454. En ese caso se conserva
    // el transporte y se deja que el lote aborte.
    if (isSenderBlockedError(error)) {
      return;
    }

    resetTransporter();
  });

  return transporter;
}

// Verifica que el servidor SMTP responda antes de enviar.
// El resultado se recuerda unos minutos: cada verify() abre conexión y autentica, así
// que hacerlo por cada lote multiplicaba los intentos de login contra Gmail.
async function verifySmtpConnection({ force = false } = {}) {
  const mailer = getTransporter();

  if (!force && Date.now() - lastVerifiedAt < VERIFY_TTL_MS) {
    return;
  }

  await mailer.verify();
  lastVerifiedAt = Date.now();
}

async function sendMailWithRetry(mailOptions, attempts = 2) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const info = await getTransporter().sendMail(mailOptions);
      const interpretation = interpretSendMailResult(mailOptions.to, info);

      if (!interpretation.ok) {
        const error = new Error(interpretation.reason);
        error.code = 'EENVELOPE';
        error.responseCode = 550;
        error.rejected = info?.rejected || [mailOptions.to];
        error.rejectedErrors = info?.rejectedErrors || [];
        throw error;
      }

      return info;
    } catch (error) {
      lastError = error;

      if (!isTransientSmtpError(error) || attempt === attempts) {
        throw error;
      }

      resetTransporter();
      await new Promise((resolve) => {
        setTimeout(resolve, 400 * attempt);
      });
    }
  }

  throw lastError;
}

// Convierte saltos de línea del copy en HTML cuando no trae etiquetas.
function buildHtmlBody(copy, hasImage) {
  const text = copy || '';
  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(text);
  const body = looksLikeHtml
    ? text
    : text.replace(/\r?\n/g, '<br>');

  if (!hasImage) {
    return body || '<p>&nbsp;</p>';
  }

  if (looksLikeHtml && body.includes('cid:campaign-image')) {
    return body;
  }

  return `${body}<br><br><img src="cid:campaign-image" alt="Imagen de campaña" style="max-width:100%;height:auto;" />`;
}

// Construye el texto plano del correo como respaldo.
function buildTextBody(copy) {
  return copy || ' ';
}

// Arma los adjuntos embebidos del correo (logo e imagen de campaña opcionales).
function buildAttachments(logoFile, imageFile) {
  const attachments = [];

  if (logoFile) {
    attachments.push({
      filename: logoFile.originalname || 'logo-tdg.png',
      content: logoFile.buffer,
      cid: 'company-logo',
    });
  }

  if (imageFile) {
    attachments.push({
      filename: imageFile.originalname || 'imagen-campana',
      content: imageFile.buffer,
      cid: 'campaign-image',
    });
  }

  return attachments;
}

async function sendSmtpEmails({ recipients, subject, copy, imageFile, logoFile }) {
  await verifySmtpConnection();

  const attachments = buildAttachments(logoFile, imageFile);
  const html = buildHtmlBody(copy, Boolean(imageFile));
  const text = buildTextBody(copy);
  const concurrency = 1;
  const pauseMs = Math.max(0, Number(env.emailSendPauseMs) || 1500);

  const failures = [];
  let sent = 0;

  for (let index = 0; index < recipients.length; index += concurrency) {
    const batch = recipients.slice(index, index + concurrency);

    const results = await Promise.allSettled(
      batch.map((to) =>
        sendMailWithRetry({
          from: env.smtp.from,
          to,
          subject,
          text,
          html,
          attachments,
        })
      )
    );

    let senderBlockedReason = null;

    results.forEach((result, batchIndex) => {
      const recipient = batch[batchIndex];

      if (result.status === 'fulfilled') {
        sent += 1;
        return;
      }

      if (isSenderBlockedError(result.reason) && !senderBlockedReason) {
        senderBlockedReason =
          result.reason?.response || result.reason?.message || 'Envío bloqueado por el proveedor';
      }

      failures.push({
        email: recipient,
        reason: result.reason?.message || 'Error desconocido al enviar',
      });
    });

    // Cuota agotada o autenticación bloqueada: el resto del lote fallaría igual y cada
    // intento añade otro login. Se corta aquí y se reportan los pendientes tal cual,
    // para que el panel reintente exactamente esas direcciones más tarde.
    if (senderBlockedReason) {
      recipients.slice(index + concurrency).forEach((pending) => {
        failures.push({
          email: pending,
          reason: senderBlockedReason,
        });
      });

      break;
    }

    // Pausa entre correos: Gmail Workspace corta por ancho de banda si el lote
    // sale en ráfaga (HTML + logo/imagen por destinatario).
    if (index + concurrency < recipients.length && pauseMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, pauseMs);
      });
    }
  }

  return {
    total: recipients.length,
    sent,
    failed: failures.length,
    failures,
    // SMTP acepta mensajes que luego pueden rebotar (p. ej. 550 asíncrono de Gmail).
    delivery_note:
      'accepted_by_smtp_not_guaranteed_inbox_delivery',
  };
}

async function sendBulkEmails(options) {
  if (env.emailProvider === 'mailchimp') {
    const { sendTransactionalEmails } = require('./emailTransactional.service');

    return sendTransactionalEmails(options);
  }

  return sendSmtpEmails(options);
}

module.exports = {
  sendBulkEmails,
  sendSmtpEmails,
  verifySmtpConnection,
  resetTransporter,
  interpretSendMailResult,
  formatSmtpRejection,
  isSenderBlockedError,
};
