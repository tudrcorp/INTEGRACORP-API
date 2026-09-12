// Controlador de envío de correos (Transactional / SMTP y campañas Marketing).
const crypto = require('crypto');
const env = require('../config/env');
const { sendBulkEmails } = require('../services/email.service');
const {
  createAndSendCampaign,
  getCampaignReport,
  pingMarketing,
} = require('../services/mailchimpMarketing.service');
const { pingTransactional } = require('../services/emailTransactional.service');
const eventStore = require('../services/mailchimpEventStore');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isDryRun(value) {
  if (value === true || value === 1 || value === '1') {
    return true;
  }

  return typeof value === 'string' && value.toLowerCase() === 'true';
}

function parseRecipients(rawRecipients) {
  if (!rawRecipients) {
    return [];
  }

  let parsed = rawRecipients;

  if (typeof rawRecipients === 'string') {
    const trimmed = rawRecipients.trim();

    if (trimmed.startsWith('[')) {
      parsed = JSON.parse(trimmed);
    } else {
      parsed = trimmed.split(',').map((email) => email.trim());
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error('El campo recipients debe ser un arreglo de correos');
  }

  const uniqueRecipients = [...new Set(parsed.map((email) => String(email).trim()))]
    .filter(Boolean);

  const invalidEmails = uniqueRecipients.filter((email) => !EMAIL_REGEX.test(email));

  if (invalidEmails.length > 0) {
    const error = new Error('Hay correos con formato inválido');
    error.status = 400;
    error.reason = `Correos inválidos: ${invalidEmails.join(', ')}`;
    throw error;
  }

  return uniqueRecipients;
}

function deliveryLabel() {
  return env.emailProvider === 'mailchimp' ? 'mailchimp_transactional' : 'smtp_accepted';
}

function successMessage() {
  if (env.emailProvider === 'mailchimp') {
    return 'Mailchimp Transactional aceptó el envío. Si el buzón no existe, el proveedor puede rebotar el correo después.';
  }

  return 'El servidor SMTP aceptó el envío. Si el buzón no existe, el proveedor puede rebotar el correo después (p. ej. SMTP 550).';
}

function timingSafeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function webhookSecretIsValid(req) {
  if (!env.mailchimp.webhookSecret) {
    return false;
  }

  const provided = req.query.secret || req.headers['x-mailchimp-webhook-secret'] || '';

  return timingSafeEqual(provided, env.mailchimp.webhookSecret);
}

function normalizeMarketingWebhook(body) {
  const type = String(body?.type || '').trim();
  const data = body?.data || {};
  const email = data.email || data.email_address || '';
  const campaignId = data.campaign_id || data.id || '';

  if (!type && !email) {
    return null;
  }

  return {
    source: 'marketing',
    type,
    email,
    campaign_id: campaignId || null,
    fired_at: body.fired_at || new Date().toISOString(),
    data,
  };
}

function normalizeMandrillEvents(raw) {
  let parsed = raw;

  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed.map((item) => ({
    source: 'transactional',
    type: item?.event || item?.msg?.state || 'unknown',
    email: item?.msg?.email || item?.email || '',
    campaign_id: item?.msg?.metadata?.campaign_id || null,
    message_id: item?._id || item?.msg?._id || null,
    fired_at: item?.ts
      ? new Date(Number(item.ts) * 1000).toISOString()
      : new Date().toISOString(),
    data: item,
  }));
}

async function sendBulkEmailCampaign(req, res, next) {
  try {
    let recipients;

    try {
      recipients = parseRecipients(req.body.recipients);
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: 'Destinatarios inválidos',
        reason: error.reason || error.message,
      });
    }

    if (recipients.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Destinatarios requeridos',
        reason: 'Debes enviar al menos un correo en el campo recipients',
      });
    }

    const copy = req.body.copy ?? '';
    const subject = req.body.subject?.trim() || 'Integracorp';
    const imageFile = req.files?.image?.[0] ?? null;
    const logoFile = req.files?.logo?.[0] ?? null;
    const attachmentFile = req.files?.attachment?.[0] ?? null;

    if (!copy && !imageFile) {
      return res.status(400).json({
        success: false,
        error: 'Contenido requerido',
        reason: 'Debes enviar al menos copy o image en la solicitud',
      });
    }

    if (isDryRun(req.body.dry_run)) {
      return res.status(200).json({
        success: true,
        dry_run: true,
        message: 'Simulación realizada sin enviar correos',
        sent: recipients.length,
        total: recipients.length,
        subject,
        recipients,
        has_image: Boolean(imageFile),
        has_logo: Boolean(logoFile),
        copy_length: copy.length,
        provider: env.emailProvider,
      });
    }

    const result = await sendBulkEmails({
      recipients,
      subject,
      copy,
      imageFile,
      logoFile,
      attachmentFile,
    });

    if (result.failed === 0) {
      return res.status(200).json({
        success: true,
        message: successMessage(),
        sent: result.sent,
        total: result.total,
        delivery: deliveryLabel(),
        delivery_note: result.delivery_note,
      });
    }

    if (result.sent === 0) {
      return res.status(502).json({
        success: false,
        error: 'No se pudo enviar ningún correo',
        reason: result.failures[0]?.reason || 'Error de correo',
        failures: result.failures,
      });
    }

    return res.status(207).json({
      success: false,
      error: 'Envío parcial',
      reason: `Se enviaron ${result.sent} de ${result.total} correos`,
      sent: result.sent,
      total: result.total,
      failed: result.failed,
      failures: result.failures,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        reason: error.reason || error.message,
      });
    }

    next(error);
  }
}

async function sendMarketingCampaign(req, res, next) {
  try {
    let recipients;

    try {
      recipients = parseRecipients(req.body.recipients);
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: 'Destinatarios inválidos',
        reason: error.reason || error.message,
      });
    }

    const copy = req.body.copy ?? '';
    const subject = req.body.subject?.trim() || 'Integracorp';
    const title = req.body.title?.trim() || subject;

    const result = await createAndSendCampaign({
      recipients,
      subject,
      copy,
      title,
      dryRun: isDryRun(req.body.dry_run),
    });

    return res.status(200).json(result);
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        reason: error.reason || error.message,
        campaign_id: error.campaign_id || null,
        checklist: error.checklist || undefined,
      });
    }

    next(error);
  }
}

async function showMarketingCampaign(req, res, next) {
  try {
    const report = await getCampaignReport(req.params.campaignId);

    return res.status(200).json({
      success: true,
      ...report,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        reason: error.reason || error.message,
      });
    }

    next(error);
  }
}

async function mailchimpStatus(req, res, next) {
  try {
    const marketing = { configured: Boolean(env.mailchimp.apiKey && env.mailchimp.serverPrefix && env.mailchimp.audienceId) };
    const transactional = { configured: Boolean(env.mailchimp.transactionalApiKey) };

    if (marketing.configured) {
      try {
        const ping = await pingMarketing();
        marketing.ok = ping.ok;
        marketing.health_status = ping.health_status;
      } catch (error) {
        marketing.ok = false;
        marketing.reason = error.reason || error.message;
      }
    }

    if (transactional.configured) {
      try {
        const ping = await pingTransactional();
        transactional.ok = ping.ok;
      } catch (error) {
        transactional.ok = false;
        transactional.reason = error.reason || error.message;
      }
    }

    return res.status(200).json({
      success: true,
      provider: env.emailProvider,
      marketing,
      transactional,
    });
  } catch (error) {
    next(error);
  }
}

function handleMailchimpWebhookGet(req, res) {
  if (!webhookSecretIsValid(req)) {
    return res.status(401).json({
      success: false,
      error: 'Webhook no autorizado',
      reason: 'El secreto de MAILCHIMP_WEBHOOK_SECRET no coincide.',
    });
  }

  return res.status(200).send('ok');
}

function handleMailchimpWebhook(req, res, next) {
  try {
    if (!webhookSecretIsValid(req)) {
      return res.status(401).json({
        success: false,
        error: 'Webhook no autorizado',
        reason: 'El secreto de MAILCHIMP_WEBHOOK_SECRET no coincide.',
      });
    }

    const stored = [];
    const mandrillRaw = req.body?.mandrill_events || req.body;

    if (Array.isArray(mandrillRaw) || typeof req.body?.mandrill_events === 'string') {
      stored.push(...normalizeMandrillEvents(mandrillRaw));
    } else {
      const marketingEvent = normalizeMarketingWebhook(req.body);

      if (marketingEvent) {
        stored.push(marketingEvent);
      }
    }

    eventStore.appendMany(stored.filter(Boolean));

    return res.status(200).json({
      success: true,
      stored: stored.length,
    });
  } catch (error) {
    next(error);
  }
}

function listEmailEvents(req, res) {
  const email = req.query.email;
  const campaignId = req.query.campaign_id;
  let events = eventStore.readAll();

  if (email) {
    events = eventStore.forEmail(email);
  }

  if (campaignId) {
    events = events.filter((event) => String(event.campaign_id || '') === String(campaignId));
  }

  return res.status(200).json({
    success: true,
    total: events.length,
    data: events.slice(-200),
  });
}

module.exports = {
  sendBulkEmailCampaign,
  sendMarketingCampaign,
  showMarketingCampaign,
  mailchimpStatus,
  handleMailchimpWebhook,
  handleMailchimpWebhookGet,
  listEmailEvents,
};
