// Documentos: listado, casos, subida y descarga segura.
const https = require('https');
const http = require('http');
const { URL } = require('url');
const documentsService = require('../services/documentsService');
const env = require('../config/env');
const { ok, created } = require('../utils/response');
const { badRequest, notFound } = require('../utils/errors');

async function index(req, res) {
  const data = await documentsService.buildDocumentsPayload(req.patient);
  return ok(res, data);
}

async function cases(req, res) {
  const data = await documentsService.listCases(req.patient.id);
  return ok(res, data);
}

async function store(req, res) {
  if (!req.file) {
    throw badRequest('Debes adjuntar el archivo en el campo document_file');
  }

  const data = await documentsService.storeUploadedDocument(
    req.patient,
    req.body || {},
    req.file
  );

  return created(res, data, {
    message: data.telemedicine_case_id
      ? 'Documento cargado correctamente. Ya puedes verlo en el caso seleccionado.'
      : 'Documento cargado correctamente. Lo encontrarás en documentos generales.',
  });
}

function pipeRemoteDownload(remoteUrl, downloadName, res) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(remoteUrl);
    } catch (error) {
      reject(notFound('URL remota de documento inválida'));
      return;
    }

    const host = parsed.hostname.toLowerCase();
    const isLocalHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.test') ||
      host.endsWith('.local');

    const transport = parsed.protocol === 'http:' ? http : https;
    const request = transport.get(
      remoteUrl,
      {
        timeout: env.integracorp.downloadTimeoutMs,
        headers: { Accept: '*/*' },
        // Herd/.test usa certificados locales no firmados por CA pública.
        rejectUnauthorized: !isLocalHost,
      },
      (upstream) => {
        if (upstream.statusCode && upstream.statusCode >= 300 && upstream.statusCode < 400 && upstream.headers.location) {
          upstream.resume();
          pipeRemoteDownload(upstream.headers.location, downloadName, res).then(resolve).catch(reject);
          return;
        }

        if (!upstream.statusCode || upstream.statusCode >= 400) {
          upstream.resume();
          reject(notFound('Archivo no disponible en Integracorp'));
          return;
        }

        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader(
          'Content-Type',
          upstream.headers['content-type'] || 'application/octet-stream'
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${String(downloadName).replace(/"/g, '')}"`
        );
        if (upstream.headers['content-length']) {
          res.setHeader('Content-Length', upstream.headers['content-length']);
        }

        upstream.pipe(res);
        upstream.on('error', reject);
        res.on('finish', resolve);
      }
    );

    request.on('timeout', () => {
      request.destroy();
      reject(notFound('Tiempo de espera agotado al descargar desde Integracorp'));
    });
    request.on('error', reject);
  });
}

async function download(req, res) {
  const { source, id } = req.params;
  const { absolute, downloadName, remoteUrl } = await documentsService.resolveDownload(
    req.patient,
    source,
    id
  );

  // Evita caché de archivos clínicos en proxies compartidos.
  res.setHeader('Cache-Control', 'private, no-store');

  if (absolute) {
    return res.download(absolute, downloadName);
  }

  if (remoteUrl) {
    await pipeRemoteDownload(remoteUrl, downloadName, res);
    return undefined;
  }

  throw notFound('Archivo no disponible en storage');
}

module.exports = { index, cases, store, download };
