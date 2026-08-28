// Perfil del paciente + afiliación (corporativa o individual).
// Réplica la lógica de MyProfileController del portal Laravel.
const { query } = require('../config/database');
const cache = require('../cache/memoryCache');
const env = require('../config/env');

function displayValue(value) {
  const text = String(value ?? '').trim();
  return text === '' ? 'No disponible' : text;
}

function line(label, value, type = 'text', icon = 'minus') {
  const display = displayValue(value);
  return {
    label,
    value: display,
    type,
    icon,
    isMissing: display === 'No disponible',
  };
}

/**
 * Intenta leer de tablas locales y, si fallan, del esquema respaldo_administracion.
 */
async function firstFromTables(tableNames, buildSql, params) {
  for (const table of tableNames) {
    try {
      const sql = buildSql(table);
      const rows = await query(sql, params);
      if (rows[0]) {
        return rows[0];
      }
    } catch {
      // Tabla/esquema ausente en este entorno: probamos el siguiente.
    }
  }
  return null;
}

async function resolveAffiliation(patient) {
  const corporateId = Number(patient.afilliation_corporate_id || 0);
  const individualId = Number(patient.afilliation_id || 0);

  if (corporateId > 0) {
    const corporate = await firstFromTables(
      ['affiliation_corporates', 'respaldo_administracion.affiliation_corporates'],
      (table) => `SELECT * FROM ${table} WHERE id = :id LIMIT 1`,
      { id: corporateId }
    );

    if (corporate) {
      let member = null;
      if (patient.nro_identificacion) {
        member = await firstFromTables(
          ['affiliate_corporates', 'respaldo_administracion.affiliate_corporates'],
          (table) =>
            `SELECT * FROM ${table}
             WHERE affiliation_corporate_id = :corporateId
               AND nro_identificacion = :nro
             LIMIT 1`,
          { corporateId, nro: patient.nro_identificacion }
        );
      } else if (patient.email) {
        member = await firstFromTables(
          ['affiliate_corporates', 'respaldo_administracion.affiliate_corporates'],
          (table) =>
            `SELECT * FROM ${table}
             WHERE affiliation_corporate_id = :corporateId
               AND email = :email
             LIMIT 1`,
          { corporateId, email: patient.email }
        );
      }

      return {
        type: 'corporativa',
        title: 'Afiliación corporativa',
        data: [
          line('Código de afiliación', corporate.code, 'text', 'identification'),
          line('Estatus', corporate.status, 'text', 'shield-check'),
          line('Empresa', corporate.name_corporate, 'text', 'building-office'),
          line('RIF', corporate.rif, 'text', 'credit-card'),
          line('Tipo de afiliación', corporate.affiliation_type, 'text', 'briefcase'),
          line('Fecha de afiliación', corporate.date_affiliation, 'text', 'calendar-days'),
          line('Contacto de empresa', corporate.full_name_contact, 'text', 'user-circle'),
          line('Teléfono de contacto', corporate.phone_contact, 'phone', 'phone'),
          line('Correo de contacto', corporate.email_contact, 'email', 'envelope'),
        ],
        member: member
          ? [
              line(
                'Afiliado corporativo',
                `${member.first_name || ''} ${member.last_name || ''}`.trim(),
                'text',
                'user-circle'
              ),
              line('Documento afiliado', member.nro_identificacion, 'text', 'finger-print'),
              line('Cargo', member.position_company, 'text', 'briefcase'),
              line('Plan', member.plan_id, 'text', 'identification'),
              line('Cobertura', member.coverage_id, 'text', 'shield-check'),
            ]
          : null,
      };
    }
  }

  if (individualId > 0) {
    const individual = await firstFromTables(
      ['affiliations', 'respaldo_administracion.affiliations'],
      (table) => `SELECT * FROM ${table} WHERE id = :id LIMIT 1`,
      { id: individualId }
    );

    if (individual) {
      return {
        type: 'individual',
        title: 'Afiliación individual',
        data: [
          line('Código de afiliación', individual.code, 'text', 'identification'),
          line('Estatus', individual.status, 'text', 'shield-check'),
          line('Tipo de afiliación', individual.affiliation_type, 'text', 'briefcase'),
          line('Plan', individual.plan_id, 'text', 'identification'),
          line('Cobertura', individual.coverage_id, 'text', 'shield-check'),
          line('Frecuencia de pago', individual.payment_frequency, 'text', 'credit-card'),
          line('Fecha de activación', individual.activated_at, 'text', 'calendar-days'),
          line('Fecha efectiva', individual.effective_date, 'text', 'calendar-days'),
          line('Titular pagador', individual.full_name_payer, 'text', 'user-circle'),
          line('Correo pagador', individual.email_payer, 'email', 'envelope'),
        ],
        member: null,
      };
    }
  }

  return null;
}

/**
 * Arma la respuesta de perfil lista para la UI del portal.
 */
async function getProfile(patient) {
  return cache.wrap(`profile:${patient.id}`, env.cache.profileTtlSeconds, async () => {
    const affiliation = await resolveAffiliation(patient);

    return {
      isPatient: true,
      patient: [
        line('Nombre completo', patient.full_name, 'text', 'user-circle'),
        line('Documento de Identificación', patient.nro_identificacion, 'text', 'finger-print'),
        line('Correo electrónico', patient.email, 'email', 'envelope'),
        line('Teléfono principal', patient.phone, 'phone', 'phone'),
        line('Teléfono alterno', patient.phone_contact, 'phone', 'device-phone-mobile'),
        line('Dirección', patient.address, 'text', 'map-pin'),
        line('Fecha de nacimiento', patient.birth_date, 'text', 'cake'),
        line('Sexo', patient.sex, 'text', 'users'),
        line('Edad', patient.age, 'text', 'calendar-days'),
      ],
      affiliation,
      overview: {
        name: displayValue(patient.full_name),
        document: displayValue(patient.nro_identificacion),
        email: displayValue(patient.email),
        phone: displayValue(patient.phone),
        affiliationBadge: affiliation?.type || 'externo',
        affiliationTitle: affiliation?.title || 'Paciente externo',
      },
    };
  });
}

module.exports = { getProfile };
