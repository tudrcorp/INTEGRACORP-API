// Controlador de envío masivo de correos.
// Endpoint: POST /api/emails/bulk
const { sendBulkEmails } = require('../services/email.service');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Interpreta dry_run desde multipart/form-data o JSON.
function isDryRun(value) {
  if (value === true || value === 1 || value === '1') {
    return true;
  }

  return typeof value === 'string' && value.toLowerCase() === 'true';
}

// Normaliza la lista de destinatarios desde JSON o texto separado por comas.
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

// POST /api/emails/bulk
// Recibe multipart/form-data: recipients, copy, subject (opcional) e image (opcional).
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
      });
    }

    const result = await sendBulkEmails({
      recipients,
      subject,
      copy,
      imageFile,
      logoFile,
    });

    if (result.failed === 0) {
      return res.status(200).json({
        success: true,
        message:
          'El servidor SMTP aceptó el envío. Si el buzón no existe, el proveedor puede rebotar el correo después (p. ej. SMTP 550).',
        sent: result.sent,
        total: result.total,
        delivery: 'smtp_accepted',
        delivery_note: result.delivery_note,
      });
    }

    if (result.sent === 0) {
      return res.status(502).json({
        success: false,
        error: 'No se pudo enviar ningún correo',
        reason: result.failures[0]?.reason || 'Error SMTP',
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

module.exports = { sendBulkEmailCampaign };
