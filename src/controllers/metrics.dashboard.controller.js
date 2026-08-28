// Métricas del dashboard Metrics: actividad nacional por estado (YTD YoY).
const { pool } = require('../config/database');

const VENEZUELA_COUNTRY_ID = 189;

const GEO_KEY_CORRECTIONS = {
  Bolivar: 'Bolívar',
  Anzoategui: 'Anzoátegui',
  Merida: 'Mérida',
  Tachira: 'Táchira',
  Guarico: 'Guárico',
  Falcon: 'Falcón',
  'Nva Esparta': 'Nueva Esparta',
  'Nueva esparta': 'Nueva Esparta',
  Df: 'Distrito Capital',
  DF: 'Distrito Capital',
  Capital: 'Distrito Capital',
  'Distrito federal': 'Distrito Capital',
  'Distrito Federal': 'Distrito Capital',
  Vargas: 'La Guaira',
  'La guaira': 'La Guaira',
};

function toSqlDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ytdBounds(baseDate = new Date()) {
  const currentYear = baseDate.getFullYear();
  const throughMonth = baseDate.getMonth() + 1;
  const currentStart = new Date(currentYear, 0, 1);
  const currentEndExclusive = new Date(currentYear, throughMonth, 1);
  const previousYear = currentYear - 1;
  const previousStart = new Date(previousYear, 0, 1);
  const previousEndExclusive = new Date(previousYear, throughMonth, 1);

  return {
    current: {
      year: currentYear,
      through_month: throughMonth,
      start: toSqlDate(currentStart),
      end_exclusive: toSqlDate(currentEndExclusive),
    },
    previous: {
      year: previousYear,
      through_month: throughMonth,
      start: toSqlDate(previousStart),
      end_exclusive: toSqlDate(previousEndExclusive),
    },
  };
}

function normalizeGeoKey(definition) {
  const raw = String(definition ?? '').trim();
  if (raw === '') {
    return 'Sin estado';
  }

  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  const titled = ascii.replace(/\b\w/g, (c) => c.toUpperCase());

  if (GEO_KEY_CORRECTIONS[titled]) {
    return GEO_KEY_CORRECTIONS[titled];
  }

  if (GEO_KEY_CORRECTIONS[raw]) {
    return GEO_KEY_CORRECTIONS[raw];
  }

  // Restore common accents for display/match with map geo_key.
  const accented = {
    Bolivar: 'Bolívar',
    Anzoategui: 'Anzoátegui',
    Merida: 'Mérida',
    Tachira: 'Táchira',
    Guarico: 'Guárico',
    Falcon: 'Falcón',
  };

  return accented[titled] ?? titled;
}

function emptyMetrics() {
  return {
    agents: 0,
    agencies: 0,
    affiliations_count: 0,
    affiliations_amount: 0,
  };
}

function emptyProviders() {
  return {
    juridical: 0,
    natural: 0,
    total: 0,
  };
}

async function countJuridicalProvidersByState() {
  const [rows] = await pool.query(
    `SELECT
       sp.state_id,
       COUNT(*) AS total
     FROM suppliers sp
     INNER JOIN states s ON s.id = sp.state_id
     WHERE s.country_id = ?
       AND UPPER(TRIM(sp.status_sistema)) = 'AFILIADO'
     GROUP BY sp.state_id`,
    [VENEZUELA_COUNTRY_ID]
  );

  return rows ?? [];
}

async function countNaturalProvidersByStateLabel() {
  const [rows] = await pool.query(
    `SELECT
       state,
       COUNT(*) AS total
     FROM doctor_nurses
     WHERE UPPER(TRIM(status_sistema)) = 'ACTIVO'
       AND state IS NOT NULL
       AND TRIM(state) != ''
     GROUP BY state`
  );

  return rows ?? [];
}

function buildProvidersByStateId(stateRows, juridicalRows, naturalRows) {
  const byStateId = new Map();

  stateRows.forEach((row) => {
    byStateId.set(Number(row.id), emptyProviders());
  });

  (juridicalRows ?? []).forEach((row) => {
    const stateId = Number(row.state_id);
    if (!byStateId.has(stateId)) {
      return;
    }
    const bucket = byStateId.get(stateId);
    bucket.juridical += Number(row.total ?? 0);
    bucket.total = bucket.juridical + bucket.natural;
  });

  const statesByGeoKey = new Map();
  stateRows.forEach((row) => {
    const geoKey = normalizeGeoKey(String(row.definition ?? ''));
    statesByGeoKey.set(normalizeMatchKey(geoKey), Number(row.id));
    statesByGeoKey.set(normalizeMatchKey(String(row.definition ?? '')), Number(row.id));
  });

  (naturalRows ?? []).forEach((row) => {
    const matchKey = normalizeMatchKey(String(row.state ?? ''));
    const stateId = statesByGeoKey.get(matchKey);
    if (stateId === undefined) {
      return;
    }
    const bucket = byStateId.get(stateId) ?? emptyProviders();
    bucket.natural += Number(row.total ?? 0);
    bucket.total = bucket.juridical + bucket.natural;
    byStateId.set(stateId, bucket);
  });

  return byStateId;
}

function normalizeMatchKey(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^vargas$/, 'la guaira')
    .replace(/^df$/, 'distrito capital')
    .replace(/^distrito federal$/, 'distrito capital');
}

function sumProviders(items) {
  return items.reduce(
    (acc, item) => ({
      juridical: acc.juridical + item.juridical,
      natural: acc.natural + item.natural,
      total: acc.total + item.total,
    }),
    emptyProviders()
  );
}

function percentDelta(current, previous) {
  const currentValue = Number(current ?? 0);
  const previousValue = Number(previous ?? 0);

  if (previousValue === 0) {
    return currentValue > 0 ? null : 0;
  }

  return Number((((currentValue - previousValue) / previousValue) * 100).toFixed(1));
}

function buildDelta(current, previous) {
  return {
    agents_pct: percentDelta(current.agents, previous.agents),
    agencies_pct: percentDelta(current.agencies, previous.agencies),
    affiliations_count_pct: percentDelta(
      current.affiliations_count,
      previous.affiliations_count
    ),
    affiliations_amount_pct: percentDelta(
      current.affiliations_amount,
      previous.affiliations_amount
    ),
  };
}

function mergeIntoMap(target, rows, fieldMap) {
  (rows ?? []).forEach((row) => {
    const stateId =
      row.state_id === null || row.state_id === undefined
        ? null
        : Number(row.state_id);

    if (stateId === null || Number.isNaN(stateId)) {
      return;
    }

    if (!target.has(stateId)) {
      target.set(stateId, emptyMetrics());
    }

    const bucket = target.get(stateId);
    Object.entries(fieldMap).forEach(([source, dest]) => {
      const value = Number(row[source] ?? 0);
      bucket[dest] = Number(
        (dest === 'affiliations_amount'
          ? Number((bucket[dest] + value).toFixed(2))
          : bucket[dest] + value
        ).toFixed(dest === 'affiliations_amount' ? 2 : 0)
      );
    });
  });
}

async function countAgentsByStateInRange(startDate, endExclusiveDate) {
  const [rows] = await pool.query(
    `SELECT
       a.state_id,
       COUNT(*) AS total
     FROM agents a
     INNER JOIN states s ON s.id = a.state_id
     WHERE s.country_id = ?
       AND DATE(a.created_at) >= ?
       AND DATE(a.created_at) < ?
     GROUP BY a.state_id`,
    [VENEZUELA_COUNTRY_ID, startDate, endExclusiveDate]
  );

  return rows ?? [];
}

async function countAgenciesByStateInRange(startDate, endExclusiveDate) {
  const [rows] = await pool.query(
    `SELECT
       a.state_id,
       COUNT(*) AS total
     FROM agencies a
     INNER JOIN states s ON s.id = a.state_id
     WHERE s.country_id = ?
       AND DATE(a.created_at) >= ?
       AND DATE(a.created_at) < ?
     GROUP BY a.state_id`,
    [VENEZUELA_COUNTRY_ID, startDate, endExclusiveDate]
  );

  return rows ?? [];
}

async function countIndividualAffiliationsByStateInRange(startDate, endExclusiveDate) {
  const [rows] = await pool.query(
    `SELECT
       af.state_id_ti AS state_id,
       COUNT(*) AS affiliations_count,
       COALESCE(SUM(af.total_amount), 0) AS affiliations_amount
     FROM affiliations af
     INNER JOIN states s ON s.id = af.state_id_ti
     WHERE s.country_id = ?
       AND DATE(af.created_at) >= ?
       AND DATE(af.created_at) < ?
     GROUP BY af.state_id_ti`,
    [VENEZUELA_COUNTRY_ID, startDate, endExclusiveDate]
  );

  return rows ?? [];
}

async function countCorporateAffiliationsByStateInRange(startDate, endExclusiveDate) {
  const [rows] = await pool.query(
    `SELECT
       ac.state_id AS state_id,
       COUNT(DISTINCT ac.id) AS affiliations_count,
       COALESCE(SUM(
         CASE COALESCE(acp.payment_frequency, ac.payment_frequency)
           WHEN 'ANUAL' THEN acp.subtotal_anual
           WHEN 'SEMESTRAL' THEN acp.subtotal_biannual
           WHEN 'TRIMESTRAL' THEN acp.subtotal_quarterly
           WHEN 'MENSUAL' THEN COALESCE(acp.subtotal_monthly, acp.subtotal_anual / 12)
           ELSE acp.subtotal_anual
         END
       ), 0) AS affiliations_amount
     FROM affiliation_corporates ac
     INNER JOIN states s ON s.id = ac.state_id
     LEFT JOIN afilliation_corporate_plans acp
       ON acp.affiliation_corporate_id = ac.id
     WHERE s.country_id = ?
       AND DATE(ac.created_at) >= ?
       AND DATE(ac.created_at) < ?
     GROUP BY ac.state_id`,
    [VENEZUELA_COUNTRY_ID, startDate, endExclusiveDate]
  );

  return rows ?? [];
}

async function loadMetricsByState(startDate, endExclusiveDate) {
  const [
    agentRows,
    agencyRows,
    individualRows,
    corporateRows,
  ] = await Promise.all([
    countAgentsByStateInRange(startDate, endExclusiveDate),
    countAgenciesByStateInRange(startDate, endExclusiveDate),
    countIndividualAffiliationsByStateInRange(startDate, endExclusiveDate),
    countCorporateAffiliationsByStateInRange(startDate, endExclusiveDate),
  ]);

  const byState = new Map();
  mergeIntoMap(byState, agentRows, { total: 'agents' });
  mergeIntoMap(byState, agencyRows, { total: 'agencies' });
  mergeIntoMap(byState, individualRows, {
    affiliations_count: 'affiliations_count',
    affiliations_amount: 'affiliations_amount',
  });
  mergeIntoMap(byState, corporateRows, {
    affiliations_count: 'affiliations_count',
    affiliations_amount: 'affiliations_amount',
  });

  return byState;
}

function sumMetrics(items) {
  return items.reduce(
    (acc, item) => ({
      agents: acc.agents + item.agents,
      agencies: acc.agencies + item.agencies,
      affiliations_count: acc.affiliations_count + item.affiliations_count,
      affiliations_amount: Number(
        (acc.affiliations_amount + item.affiliations_amount).toFixed(2)
      ),
    }),
    emptyMetrics()
  );
}

// Endpoint: GET /api/metrics/dashboard/venezuela-by-state
async function getVenezuelaByState(req, res, next) {
  try {
    const bounds = ytdBounds(new Date());

    const [
      stateRows,
      currentByState,
      previousByState,
      juridicalProviderRows,
      naturalProviderRows,
    ] = await Promise.all([
      pool.query(
        `SELECT id, definition
         FROM states
         WHERE country_id = ?
         ORDER BY definition ASC`,
        [VENEZUELA_COUNTRY_ID]
      ).then(([rows]) => rows ?? []),
      loadMetricsByState(bounds.current.start, bounds.current.end_exclusive),
      loadMetricsByState(bounds.previous.start, bounds.previous.end_exclusive),
      countJuridicalProvidersByState(),
      countNaturalProvidersByStateLabel(),
    ]);

    const providersByState = buildProvidersByStateId(
      stateRows,
      juridicalProviderRows,
      naturalProviderRows
    );

    const states = stateRows.map((row) => {
      const stateId = Number(row.id);
      const stateName = String(row.definition ?? 'Sin estado');
      const current = currentByState.get(stateId) ?? emptyMetrics();
      const previous = previousByState.get(stateId) ?? emptyMetrics();
      const providers = providersByState.get(stateId) ?? emptyProviders();

      return {
        state_id: stateId,
        state: stateName,
        geo_key: normalizeGeoKey(stateName),
        current: {
          agents: current.agents,
          agencies: current.agencies,
          affiliations_count: current.affiliations_count,
          affiliations_amount: Number(current.affiliations_amount.toFixed(2)),
        },
        previous: {
          agents: previous.agents,
          agencies: previous.agencies,
          affiliations_count: previous.affiliations_count,
          affiliations_amount: Number(previous.affiliations_amount.toFixed(2)),
        },
        delta: buildDelta(current, previous),
        providers: {
          juridical: providers.juridical,
          natural: providers.natural,
          total: providers.total,
        },
      };
    });

    const totalsCurrent = sumMetrics(states.map((item) => item.current));
    const totalsPrevious = sumMetrics(states.map((item) => item.previous));
    const totalsProviders = sumProviders(states.map((item) => item.providers));

    res.json({
      success: true,
      data: {
        years: {
          current: bounds.current.year,
          previous: bounds.previous.year,
          through_month: bounds.current.through_month,
        },
        totals: {
          current: totalsCurrent,
          previous: totalsPrevious,
          delta: buildDelta(totalsCurrent, totalsPrevious),
          providers: totalsProviders,
        },
        states,
      },
      meta: {
        module: 'dashboard',
        scope: 'ytd_vs_previous_ytd',
        country_id: VENEZUELA_COUNTRY_ID,
        affiliation_geo: 'affiliate_state',
        providers: {
          juridical: {
            table: 'suppliers',
            status_sistema: 'AFILIADO',
            geo: 'suppliers.state_id',
          },
          natural: {
            table: 'doctor_nurses',
            status_sistema: 'ACTIVO',
            geo: 'doctor_nurses.state',
          },
        },
        sources: {
          agents: 'agents.created_at + agents.state_id',
          agencies: 'agencies.created_at + agencies.state_id',
          affiliations_individual: 'affiliations.created_at + affiliations.state_id_ti',
          affiliations_corporate:
            'affiliation_corporates.created_at + affiliation_corporates.state_id',
          providers_juridical: 'suppliers.status_sistema=AFILIADO + suppliers.state_id',
          providers_natural: 'doctor_nurses.status_sistema=ACTIVO + doctor_nurses.state',
        },
        currency: 'USD',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getVenezuelaByState,
};
