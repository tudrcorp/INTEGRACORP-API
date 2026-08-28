// Resuelve imágenes para WhatsApp: URLs públicas directas o fetch local → base64.
const https = require('https');
const http = require('http');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]']);
const LOCAL_SUFFIXES = ['.test', '.local'];

function isLocalImageUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();

    if (LOCAL_HOSTS.has(host)) {
      return true;
    }

    return LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

function detectMimeType(buffer, url) {
  if (buffer[0] === 0x89 && buffer[1] === 0x50) {
    return 'image/png';
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    return 'image/jpeg';
  }

  if (buffer[0] === 0x47 && buffer[1] === 0x49) {
    return 'image/gif';
  }

  const pathname = new URL(url).pathname.toLowerCase();

  if (pathname.endsWith('.png')) {
    return 'image/png';
  }

  if (pathname.endsWith('.webp')) {
    return 'image/webp';
  }

  return 'image/jpeg';
}

function fetchBuffer(url) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === 'http:' ? http : https;
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
      path: `${parsed.pathname}${parsed.search}`,
      method: 'GET',
      rejectUnauthorized: !isLocalImageUrl(url),
    };

    const request = client.request(options, (response) => {
      if (response.statusCode && response.statusCode >= 400) {
        reject(Object.assign(new Error('No se pudo descargar la imagen local'), {
          status: 502,
          reason: `HTTP ${response.statusCode} al obtener ${url}`,
        }));

        return;
      }

      const chunks = [];

      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        resolve({
          buffer: Buffer.concat(chunks),
          mimeType: response.headers['content-type']?.split(';')[0]?.trim() || null,
        });
      });
    });

    request.on('error', reject);
    request.end();
  });
}

async function fetchLocalImageAsBase64(url) {
  const { buffer, mimeType } = await fetchBuffer(url);
  const resolvedMimeType = mimeType || detectMimeType(buffer, url);

  return `data:${resolvedMimeType};base64,${buffer.toString('base64')}`;
}

async function resolveImageSource({ attachmentUrl, attachmentBase64 }) {
  if (attachmentBase64) {
    return attachmentBase64;
  }

  if (!attachmentUrl) {
    return null;
  }

  if (!isLocalImageUrl(attachmentUrl)) {
    return attachmentUrl;
  }

  return fetchLocalImageAsBase64(attachmentUrl);
}

module.exports = {
  isLocalImageUrl,
  resolveImageSource,
};
