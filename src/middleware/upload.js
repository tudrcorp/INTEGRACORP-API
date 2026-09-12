// Middleware para recibir imágenes del correo en memoria (sin escribir en disco).
const multer = require('multer');
const env = require('../config/env');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.emailMaxImageSize,
    files: 3,
  },
});

// Campos opcionales "logo", "image" y "attachment" en multipart/form-data.
const uploadCampaignFiles = upload.fields([
  { name: 'logo', maxCount: 1 },
  { name: 'image', maxCount: 1 },
  { name: 'attachment', maxCount: 1 },
]);

module.exports = { uploadCampaignFiles };
