// Campañas de correo masivo vía Mailchimp Marketing API.
const mailchimp = require('@mailchimp/mailchimp_marketing');
const env = require('../config/env');
const eventStore = require('./mailchimpEventStore');

const MEMBER_CHUNK = 500;
const SEGMENT_ADD_CHUNK = 500;

function requireMarketingConfig() {
  if (!env.mailchimp.apiKey || !env.mailchimp.serverPrefix || !env.mailchimp.audienceId) {
    const error = new Error('Mailchimp Marketing no está configurado');
    error.status = 503;
    error.reason =
      'Define MAILCHIMP_API_KEY, MAILCHIMP_SERVER_PREFIX y MAILCHIMP_AUDIENCE_ID en el archivo .env';
    throw error;
  }

  if (!env.mailchimp.fromEmail) {
    const error = new Error('Remitente de Mailchimp incompleto');
    error.status = 503;
    error.reason = 'Define MAILCHIMP_FROM_EMAIL (o MAIL_FROM_ADDRESS) en el archivo .env';
    throw error;
  }
}

function client() {
  requireMarketingConfig();
  mailchimp.setConfig({
    apiKey: env.mailchimp.apiKey,
    server: env.mailchimp.serverPrefix,
  });
  return mailchimp;
}

function chunk(items, size) {
  const chunks = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function mailchimpError(error, fallbackStatus = 502) {
  const status = Number(error?.status || error?.response?.status) || fallbackStatus;
  const detail =
    error?.response?.body?.detail ||
    error?.response?.text ||
    error?.detail ||
    error?.message ||
    'Error de Mailchimp Marketing';
  const wrapped = new Error(error?.title || error?.message || 'Error de Mailchimp Marketing');
  wrapped.status = status === 429 ? 429 : status;
  wrapped.reason = typeof detail === 'string' ? detail : JSON.stringify(detail);
  return wrapped;
}

async function withRetry(operation, attempts = 3) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const status = Number(error?.status || error?.response?.status);

      if (status !== 429 || attempt === attempts) {
        throw mailchimpError(error, status || 502);
      }

      await new Promise((resolve) => {
        setTimeout(resolve, 500 * attempt);
      });
    }
  }

  throw mailchimpError(lastError);
}

async function pingMarketing() {
  const api = client();
  const response = await withRetry(() => api.ping.get());

  return {
    ok: Boolean(response?.health_status),
    health_status: response?.health_status || null,
  };
}

async function upsertMembers(api, emails) {
  let synced = 0;
  const errors = [];

  for (const group of chunk(emails, MEMBER_CHUNK)) {
    const result = await withRetry(() =>
      api.lists.batchListMembers(env.mailchimp.audienceId, {
        members: group.map((email) => ({
          email_address: email,
          email_type: 'html',
          status: 'subscribed',
          status_if_new: 'subscribed',
        })),
        update_existing: true,
      })
    );

    synced += Number(result?.updated_members?.length || 0) + Number(result?.new_members?.length || 0);

    (result?.errors || []).forEach((item) => {
      errors.push({
        email: item?.email_address || item?.email || '',
        reason: item?.error || item?.error_code || 'Error al sincronizar contacto',
      });
    });
  }

  return { synced, errors };
}

async function createStaticSegment(api, emails, title) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `TDG ${String(title || 'masiva').slice(0, 40)} ${stamp}`.slice(0, 100);
  const firstChunk = emails.slice(0, SEGMENT_ADD_CHUNK);

  const segment = await withRetry(() =>
    api.lists.createSegment(env.mailchimp.audienceId, {
      name,
      static_segment: firstChunk,
    })
  );

  const remaining = emails.slice(SEGMENT_ADD_CHUNK);

  for (const group of chunk(remaining, SEGMENT_ADD_CHUNK)) {
    await withRetry(() =>
      api.lists.batchSegmentMembers(
        {
          members_to_add: group,
        },
        env.mailchimp.audienceId,
        segment.id
      )
    );
  }

  return segment;
}

async function createAndSendCampaign({
  recipients,
  subject,
  copy,
  title,
  dryRun = false,
}) {
  const api = client();
  const uniqueRecipients = [...new Set(recipients.map((email) => String(email).trim()).filter(Boolean))];

  if (uniqueRecipients.length === 0) {
    const error = new Error('Destinatarios requeridos');
    error.status = 400;
    error.reason = 'Debes enviar al menos un correo en el campo recipients';
    throw error;
  }

  if (!copy) {
    const error = new Error('Contenido requerido');
    error.status = 400;
    error.reason = 'Debes enviar el HTML de la campaña en el campo copy';
    throw error;
  }

  const { synced, errors: syncErrors } = await upsertMembers(api, uniqueRecipients);
  const segment = await createStaticSegment(api, uniqueRecipients, title || subject);

  const campaign = await withRetry(() =>
    api.campaigns.create({
      type: 'regular',
      recipients: {
        list_id: env.mailchimp.audienceId,
        segment_opts: {
          saved_segment_id: segment.id,
        },
      },
      settings: {
        subject_line: subject,
        title: String(title || subject).slice(0, 100),
        from_name: env.mailchimp.fromName,
        reply_to: env.mailchimp.replyTo || env.mailchimp.fromEmail,
      },
    })
  );

  await withRetry(() =>
    api.campaigns.setContent(campaign.id, {
      html: copy,
    })
  );

  const checklist = await withRetry(() => api.campaigns.getSendChecklist(campaign.id));

  if (!checklist?.is_ready) {
    const failing = (checklist?.items || [])
      .filter((item) => item?.is_passing === false)
      .map((item) => item?.heading || item?.details)
      .filter(Boolean);

    const error = new Error('La campaña no supera el checklist de Mailchimp');
    error.status = 422;
    error.reason = failing.join(' | ') || 'Checklist incompleto (falta baja, dominio o dirección física).';
    error.checklist = checklist;
    error.campaign_id = campaign.id;
    throw error;
  }

  if (dryRun) {
    return {
      success: true,
      dry_run: true,
      campaign_id: campaign.id,
      segment_id: segment.id,
      synced,
      total: uniqueRecipients.length,
      sent: 0,
      failed: syncErrors.length,
      failures: syncErrors,
      delivery: 'mailchimp_campaign',
      delivery_note: 'dry_run_campaign_created_not_sent',
      message: 'Campaña creada en Mailchimp sin enviarse (dry_run).',
    };
  }

  await withRetry(() => api.campaigns.send(campaign.id));

  return {
    success: true,
    campaign_id: campaign.id,
    segment_id: segment.id,
    synced,
    total: uniqueRecipients.length,
    sent: uniqueRecipients.length,
    failed: syncErrors.length,
    failures: syncErrors,
    delivery: 'mailchimp_campaign',
    delivery_note: 'queued_by_mailchimp_campaign',
    message: 'Campaña aceptada por Mailchimp. La entrega al buzón se confirma después vía reporte o webhook.',
  };
}

async function getCampaignReport(campaignId) {
  const api = client();
  let report = null;

  try {
    report = await withRetry(() => api.reports.getCampaignReport(campaignId));
  } catch (error) {
    if (Number(error.status) !== 404) {
      throw error;
    }
  }

  let campaign = null;

  try {
    campaign = await withRetry(() => api.campaigns.get(campaignId));
  } catch (error) {
    if (Number(error.status) !== 404) {
      throw error;
    }
  }

  const events = eventStore.forCampaign(campaignId);
  const fromEvents = tallyWebhookEvents(events);

  return {
    campaign_id: campaignId,
    status: campaign?.status || null,
    emails_sent: report?.emails_sent ?? campaign?.emails_sent ?? 0,
    opens: Math.max(report?.opens?.unique ?? 0, fromEvents.opens),
    clicks: Math.max(report?.clicks?.unique_clicks ?? 0, fromEvents.clicks),
    bounces: {
      hard: Math.max(report?.bounces?.hard_bounces ?? 0, fromEvents.hardBounces),
      soft: Math.max(report?.bounces?.soft_bounces ?? 0, fromEvents.softBounces),
    },
    unsubscribed: Math.max(report?.unsubscribed ?? 0, fromEvents.unsubscribed),
    report,
    events,
  };
}

function tallyWebhookEvents(events) {
  const types = (Array.isArray(events) ? events : []).map((event) => String(event?.type || '').toLowerCase());
  const countExact = (...needles) => types.filter((type) => needles.includes(type)).length;

  return {
    opens: countExact('open'),
    clicks: countExact('click'),
    hardBounces: countExact('hard_bounce', 'hard-bounce', 'cleaned', 'rejected'),
    softBounces: countExact('soft_bounce', 'soft-bounce'),
    unsubscribed: countExact('unsubscribe', 'unsub'),
  };
}

module.exports = {
  createAndSendCampaign,
  getCampaignReport,
  pingMarketing,
  requireMarketingConfig,
};
