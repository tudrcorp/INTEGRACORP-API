// Envío transaccional vía Mailchimp Transactional (Mandrill).
// Conserva el contrato de sendBulkEmails: sent, total, failed, failures[].
const mailchimpTransactional = require('@mailchimp/mailchimp_transactional');
const env = require('../config/env');

const CHUNK_SIZE = 100;

function requireTransactionalConfig() {
  if (!env.mailchimp.transactionalApiKey) {
    const error = new Error('Mailchimp Transactional no está configurado');
    error.status = 503;
    error.reason =
      'Define MAILCHIMP_TRANSACTIONAL_API_KEY en el archivo .env (add-on Transactional Email / Mandrill).';
    throw error;
  }

  if (!env.mailchimp.fromEmail) {
    const error = new Error('Remitente de Mailchimp incompleto');
    error.status = 503;
    error.reason = 'Define MAILCHIMP_FROM_EMAIL (o MAIL_FROM_ADDRESS) en el archivo .env';
    throw error;
  }
}

function getClient() {
  requireTransactionalConfig();
  return mailchimpTransactional(env.mailchimp.transactionalApiKey);
}

function looksLikeHtml(text) {
  return /<\/?[a-z][\s\S]*>/i.test(text || '');
}

function buildHtmlBody(copy, hasImage) {
  const text = copy || '';
  const body = looksLikeHtml(text) ? text : text.replace(/\r?\n/g, '<br>');

  if (!hasImage) {
    return body || '<p>&nbsp;</p>';
  }

  if (looksLikeHtml(text) && body.includes('cid:campaign-image')) {
    return body;
  }

  return `${body}<br><br><img src="cid:campaign-image" alt="Imagen de campaña" style="max-width:100%;height:auto;" />`;
}

function fileToBase64(file) {
  if (!file?.buffer) {
    return null;
  }

  return file.buffer.toString('base64');
}

function mimeTypeOf(file, fallback) {
  return file?.mimetype || fallback;
}

function buildMandrillImages(logoFile, imageFile) {
  const images = [];

  if (logoFile) {
    images.push({
      type: mimeTypeOf(logoFile, 'image/png'),
      name: 'company-logo',
      content: fileToBase64(logoFile),
    });
  }

  if (imageFile) {
    images.push({
      type: mimeTypeOf(imageFile, 'image/jpeg'),
      name: 'campaign-image',
      content: fileToBase64(imageFile),
    });
  }

  return images;
}

function buildMandrillAttachments(attachmentFile) {
  if (!attachmentFile) {
    return [];
  }

  return [
    {
      type: mimeTypeOf(attachmentFile, 'application/octet-stream'),
      name: attachmentFile.originalname || 'adjunto',
      content: fileToBase64(attachmentFile),
    },
  ];
}

function formatRejectReason(item) {
  const reason = String(item?.reject_reason || item?.status || '').trim();

  if (!reason) {
    return 'Destinatario rechazado por Mailchimp Transactional';
  }

  if (reason === 'invalid-sender' || reason === 'invalid') {
    return `Dirección inválida o remitente no verificado (${reason}).`;
  }

  if (reason === 'hard-bounce' || reason === 'soft-bounce') {
    return `Rebote ${reason}.`;
  }

  return reason;
}

function isAcceptedStatus(status) {
  return status === 'sent' || status === 'queued' || status === 'scheduled';
}

function chunk(items, size) {
  const chunks = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

async function pingTransactional() {
  requireTransactionalConfig();
  const client = getClient();
  const response = await client.users.ping();

  return { ok: response === 'PONG!' || response === 'PONG', response };
}

async function sendTransactionalEmails({
  recipients,
  subject,
  copy,
  imageFile,
  logoFile,
  attachmentFile,
}) {
  const client = getClient();
  const html = buildHtmlBody(copy, Boolean(imageFile));
  const text = copy || ' ';
  const images = buildMandrillImages(logoFile, imageFile);
  const attachments = buildMandrillAttachments(attachmentFile);
  const failures = [];
  let sent = 0;

  for (const group of chunk(recipients, CHUNK_SIZE)) {
    let result;

    try {
      result = await client.messages.send({
        message: {
          from_email: env.mailchimp.fromEmail,
          from_name: env.mailchimp.fromName,
          subject,
          html,
          text,
          to: group.map((email) => ({ email, type: 'to' })),
          images,
          attachments,
          important: false,
          track_opens: true,
          track_clicks: true,
        },
      });
    } catch (error) {
      const reason = error?.response?.data?.message || error?.message || 'Error de Mailchimp Transactional';
      const status = Number(error?.response?.status) || 502;

      if (status === 429) {
        const rateError = new Error('Mailchimp Transactional rechazó el lote por rate limit');
        rateError.status = 429;
        rateError.reason = reason;
        throw rateError;
      }

      group.forEach((email) => {
        failures.push({ email, reason });
      });

      continue;
    }

    const rows = Array.isArray(result) ? result : [];

    rows.forEach((item) => {
      const email = item?.email || '';

      if (isAcceptedStatus(item?.status)) {
        sent += 1;
        return;
      }

      failures.push({
        email,
        reason: formatRejectReason(item),
      });
    });
  }

  return {
    total: recipients.length,
    sent,
    failed: failures.length,
    failures,
    delivery_note: 'accepted_by_mailchimp_transactional_not_guaranteed_inbox_delivery',
  };
}

module.exports = {
  sendTransactionalEmails,
  pingTransactional,
  requireTransactionalConfig,
};
