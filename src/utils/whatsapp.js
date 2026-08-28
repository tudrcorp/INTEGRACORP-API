// Utilidades de teléfono/WhatsApp alineadas con CorporateWhatsApp del portal Laravel.

function normalizePhoneForWhatsApp(phone) {
  if (!phone || !String(phone).trim()) {
    return null;
  }

  let digits = String(phone).replace(/\D+/g, '');
  if (!digits) {
    return null;
  }

  if (digits.startsWith('58') && digits.length === 12) {
    return `+${digits}`;
  }

  if (digits.startsWith('0') && digits.length === 11) {
    return `+58${digits.slice(1)}`;
  }

  if (digits.startsWith('4') && digits.length === 10) {
    return `+58${digits}`;
  }

  if (digits.startsWith('58') && digits.length > 12) {
    return `+${digits}`;
  }

  return digits.startsWith('+') ? digits : `+${digits}`;
}

function buildWaMeUrl(phone, message = null) {
  const normalized = normalizePhoneForWhatsApp(phone);
  if (!normalized) {
    return null;
  }

  const digits = normalized.replace(/^\+/, '');
  let url = `https://wa.me/${digits}`;
  const text = String(message || '').trim();

  if (text) {
    url += `?text=${encodeURIComponent(text)}`;
  }

  return url;
}

function formatDisplayPhone(phone) {
  const normalized = normalizePhoneForWhatsApp(phone);
  if (!normalized) {
    return '';
  }

  const digits = normalized.replace(/^\+/, '');
  if (digits.length === 12 && digits.startsWith('58')) {
    const local = digits.slice(2);
    return `+58 ${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`;
  }

  return normalized;
}

module.exports = {
  normalizePhoneForWhatsApp,
  buildWaMeUrl,
  formatDisplayPhone,
};
