// Multipart para subida de documentos del paciente.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const env = require('../config/env');
const { badRequest } = require('../utils/errors');

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const ALLOWED_EXT = new Set([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.doc',
  '.docx',
]);

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    // Misma convención que Laravel: portal-patient-documents/{patientId}/
    const patientId = req.patient?.id;
    if (!patientId) {
      return cb(badRequest('Paciente no autenticado para subir archivos'));
    }

    const dir = path.resolve(env.storage.root, 'portal-patient-documents', String(patientId));
    ensureDir(dir);
    cb(null, dir);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    // ID único (crypto nativo) + extensión: seguro para filesystem.
    const unique = crypto.randomBytes(16).toString('hex').slice(0, 26);
    cb(null, `${unique}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: env.storage.maxBytes, files: 1 },
  fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(file.mimetype)) {
      return cb(badRequest('Tipo de archivo no permitido. Usa PDF, imagen o Word.'));
    }
    cb(null, true);
  },
});

module.exports = { upload, ALLOWED_EXT };
