// Controlador de notificaciones WhatsApp vía Ultramsg.
// Endpoints: POST /api/notifications/mass/send-batch, /mass/send, /birthday/test
//            GET  /api/notifications/whatsapp/status
const cluster = require('cluster');
const whatsappService = require('../services/whatsapp.service');

/**
 * En modo cluster la cola in-memory solo corre en el worker WHATSAPP_WORKER=1.
 * En single-process siempre se permite.
 */
function assertWhatsappQueueWorker(res) {
  if (!cluster.isWorker) {
    return null;
  }
  if (process.env.WHATSAPP_WORKER === '1') {
    return null;
  }
  return res.status(503).json({
    success: false,
    error: 'Worker sin cola WhatsApp',
    reason:
      'Este worker de cluster no procesa envíos masivos. Reintenta o usa npm start (single-process) / el worker primario.',
  });
}

function rejectUnsupportedChannel(channel, res) {
  if (channel === 'sms') {
    return res.status(501).json({
      success: false,
      error: 'Canal no disponible',
      reason: 'SMS aún no está configurado. Usa WhatsApp.',
    });
  }

  if (channel !== 'whatsapp') {
    return res.status(400).json({
      success: false,
      error: 'Canal inválido',
      reason: 'Solo se admite channel=whatsapp',
    });
  }

  return null;
}

// POST /api/notifications/mass/send-batch — hasta 50 teléfonos por lote (202 Accepted).
async function sendMassBatch(req, res, next) {
  try {
    const queueRejected = assertWhatsappQueueWorker(res);
    if (queueRejected) {
      return queueRejected;
    }

    const channel = String(req.body.channel ?? 'whatsapp').toLowerCase();
    const rejected = rejectUnsupportedChannel(channel, res);

    if (rejected) {
      return rejected;
    }

    const recipients = req.body.recipients ?? req.body.phones ?? [];

    if (whatsappService.isDryRun(req.body.dry_run)) {
      const phones = whatsappService.parseRecipients(
        recipients,
        require('../config/env').ultramsg.maxBatchSize,
      );

      return res.status(200).json({
        success: true,
        dry_run: true,
        accepted: true,
        queued: phones.length,
        total: phones.length,
        message: 'Simulación de lote sin encolar mensajes reales',
        recipients: phones,
      });
    }

    const result = await whatsappService.enqueueMessageBatch({
      recipients,
      title: req.body.title,
      copy: req.body.copy,
      attachmentUrl: req.body.attachment_url ?? null,
      attachmentBase64: req.body.attachment_base64 ?? null,
      notificationId: req.body.notification_id ?? null,
      batchNumber: req.body.batch_number ?? null,
      sentById: req.body.sent_by_id ?? null,
      isTest: false,
    });

    return res.status(202).json({
      success: true,
      accepted: true,
      message: 'Lote encolado para envío progresivo por WhatsApp',
      queued: result.queued,
      total: result.total,
      batch_number: result.batch_number,
      queue: result.queue,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        reason: error.reason || error.message,
      });
    }

    return next(error);
  }
}

// POST /api/notifications/mass/send — envío unitario (compatibilidad con marketing).
async function sendMassSingle(req, res, next) {
  try {
    const channel = String(req.body.channel ?? 'whatsapp').toLowerCase();
    const rejected = rejectUnsupportedChannel(channel, res);

    if (rejected) {
      return rejected;
    }

    const phone = req.body.phone;

    if (!phone) {
      return res.status(400).json({
        success: false,
        error: 'Teléfono requerido',
        reason: 'Debes enviar el campo phone',
      });
    }

    if (whatsappService.isDryRun(req.body.dry_run)) {
      return res.status(200).json({
        success: true,
        dry_run: true,
        message: 'Simulación realizada sin enviar WhatsApp',
        sent: 1,
        total: 1,
        phone: whatsappService.normalizePhone(phone),
      });
    }

    const result = await whatsappService.sendImmediateMessage({
      phone,
      title: req.body.title,
      copy: req.body.copy,
      attachmentUrl: req.body.attachment_url ?? null,
      notificationId: req.body.notification_id ?? null,
      sentById: req.body.sent_by_id ?? null,
      isTest: Boolean(req.body.is_test),
    });

    return res.status(200).json({
      success: true,
      message: 'Mensaje enviado',
      sent: result.sent,
      total: result.total,
      phone: result.to,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        reason: error.reason || error.message,
      });
    }

    return next(error);
  }
}

// POST /api/notifications/birthday/test — prueba individual o compartir inscripción.
async function sendBirthdayTest(req, res, next) {
  try {
    const channel = String(req.body.channel ?? 'whatsapp').toLowerCase();
    const rejected = rejectUnsupportedChannel(channel, res);

    if (rejected) {
      return rejected;
    }

    const phone = req.body.phone;

    if (!phone) {
      return res.status(400).json({
        success: false,
        error: 'Teléfono requerido',
        reason: 'Debes enviar el campo phone',
      });
    }

    if (whatsappService.isDryRun(req.body.dry_run)) {
      return res.status(200).json({
        success: true,
        dry_run: true,
        message: 'Simulación de envío de prueba',
        sent: 1,
        total: 1,
      });
    }

    const result = await whatsappService.sendImmediateMessage({
      phone,
      title: null,
      copy: req.body.copy,
      attachmentUrl: req.body.image_url ?? null,
      attachmentBase64: req.body.image_base64 ?? null,
      notificationId: req.body.notification_id ?? null,
      sentById: req.body.sent_by_id ?? null,
      isTest: Boolean(req.body.is_test ?? true),
    });

    return res.status(200).json({
      success: true,
      message: 'Mensaje de prueba enviado',
      sent: result.sent,
      total: result.total,
      phone: result.to,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        reason: error.reason || error.message,
      });
    }

    return next(error);
  }
}

// GET /api/notifications/whatsapp/status — estado de la instancia Ultramsg.
async function getWhatsAppStatus(req, res, next) {
  try {
    const status = await whatsappService.getWhatsAppStatus();

    return res.status(200).json({
      success: true,
      ...status,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        reason: error.reason || error.message,
      });
    }

    return next(error);
  }
}

module.exports = {
  sendMassBatch,
  sendMassSingle,
  sendBirthdayTest,
  getWhatsAppStatus,
};
