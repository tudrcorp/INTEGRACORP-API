// Contactos del equipo de operaciones (ayuda WhatsApp del portal).
// Cacheado agresivamente: la lista cambia poco y se consulta a menudo.
const { query } = require('../config/database');
const cache = require('../cache/memoryCache');
const env = require('../config/env');
const { buildWaMeUrl, formatDisplayPhone } = require('../utils/whatsapp');

function formatName(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function initialsFromName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const initials = parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
  return initials || '?';
}

function defaultMessage(patientName) {
  const name = String(patientName || '').trim();
  if (!name) {
    return 'Hola, soy paciente del portal. Necesito ayuda con mi atención. ¿Me pueden orientar, por favor?';
  }
  return `Hola, soy ${name}, paciente del portal. Necesito ayuda con mi atención. ¿Me pueden orientar, por favor?`;
}

async function resolveOperationsDepartmentId() {
  try {
    const rows = await query(
      `SELECT id FROM rrhh_departamentos
       WHERE description = 'OPERACIONES'
       LIMIT 1`
    );
    return rows[0]?.id ? Number(rows[0].id) : null;
  } catch {
    return null;
  }
}

/**
 * Lista de contactos únicos por teléfono con link wa.me listo.
 */
async function getContacts(patientName = null) {
  // Cacheamos la lista "cruda"; el mensaje personalizado se aplica después.
  const baseContacts = await cache.wrap(
    'help:operations-contacts',
    env.cache.helpTtlSeconds,
    async () => {
      const departmentId = await resolveOperationsDepartmentId();

      const rows = await query(
        `SELECT colaboradores.id,
                colaboradores.fullName,
                colaboradores.telefonoCorporativo
         FROM rrhh_colaboradors AS colaboradores
         LEFT JOIN users ON users.id = colaboradores.user_id
         WHERE colaboradores.status = 'activo'
           AND colaboradores.telefonoCorporativo IS NOT NULL
           AND colaboradores.telefonoCorporativo != ''
           AND (
             ${departmentId ? 'colaboradores.departmento_id = :departmentId OR' : ''}
             users.departament = 'OPERACIONES'
             OR users.departament LIKE '%"OPERACIONES"%'
           )
         ORDER BY colaboradores.fullName`,
        departmentId ? { departmentId: String(departmentId) } : {}
      );

      const seen = new Set();
      const contacts = [];

      for (const row of rows) {
        const display = formatDisplayPhone(row.telefonoCorporativo);
        if (!display || seen.has(display)) {
          continue;
        }

        // Validamos que el teléfono produzca un wa.me válido.
        const probe = buildWaMeUrl(row.telefonoCorporativo, 'probe');
        if (!probe) {
          continue;
        }

        seen.add(display);
        const name = formatName(row.fullName);
        contacts.push({
          id: Number(row.id),
          name,
          initials: initialsFromName(name),
          phone_display: display,
          phone_raw: row.telefonoCorporativo,
        });
      }

      return contacts;
    }
  );

  const message = defaultMessage(patientName);

  return baseContacts.map((contact) => ({
    id: contact.id,
    name: contact.name,
    initials: contact.initials,
    phone_display: contact.phone_display,
    whatsapp_url: buildWaMeUrl(contact.phone_raw, message),
  }));
}

module.exports = { getContacts };
