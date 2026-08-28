// Cola global en memoria con envío secuencial y pausa entre mensajes.
// Evita saturar Ultramsg/WhatsApp en campañas masivas (10k+ destinatarios).
const env = require('../config/env');
const ultramsg = require('./ultramsg.client');

const queue = [];
let processing = false;
let processedCount = 0;
let failedCount = 0;

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function processQueue() {
  if (processing) {
    return;
  }

  processing = true;

  while (queue.length > 0) {
    const task = queue.shift();

    try {
      if (task.imageUrl) {
        await ultramsg.sendImageMessage({
          to: task.to,
          image: task.imageUrl,
          caption: task.body,
          priority: task.priority,
          referenceId: task.referenceId,
        });
      } else {
        await ultramsg.sendChatMessage({
          to: task.to,
          body: task.body,
          priority: task.priority,
          referenceId: task.referenceId,
        });
      }

      processedCount += 1;
    } catch (error) {
      failedCount += 1;
      console.error('[whatsapp-queue] Error al enviar mensaje:', {
        to: task.to,
        referenceId: task.referenceId,
        reason: error.reason || error.message,
      });
    }

    if (queue.length > 0) {
      await sleep(env.ultramsg.messageDelayMs);
    }
  }

  processing = false;
}

function enqueueTasks(tasks) {
  queue.push(...tasks);
  void processQueue();
}

function getQueueStats() {
  return {
    pending: queue.length,
    processing,
    processed: processedCount,
    failed: failedCount,
  };
}

module.exports = {
  enqueueTasks,
  getQueueStats,
};
