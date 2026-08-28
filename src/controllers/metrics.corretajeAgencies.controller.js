// Métricas de agencias de corretaje.
// Endpoint: GET /api/metrics/corretaje/agencies
const { pool } = require('../config/database');

// agency_type_id:
//   1 → MASTER
//   3 → GENERAL
const AGENCY_TYPE_MASTER = 1;
const AGENCY_TYPE_GENERAL = 3;

async function getCorretajeAgenciesMetrics(req, res, next) {
  try {
    const [[row]] = await pool.query(
      `SELECT
        COUNT(*) AS total_registered,
        SUM(CASE WHEN status = 'ACTIVO' THEN 1 ELSE 0 END) AS total_active,
        SUM(CASE WHEN agency_type_id = ? THEN 1 ELSE 0 END) AS total_masters,
        SUM(CASE WHEN agency_type_id = ? THEN 1 ELSE 0 END) AS total_generals
       FROM agencies`,
      [AGENCY_TYPE_MASTER, AGENCY_TYPE_GENERAL]
    );

    res.json({
      success: true,
      data: {
        total_registered: Number(row?.total_registered ?? 0),
        total_active: Number(row?.total_active ?? 0),
        total_masters: Number(row?.total_masters ?? 0),
        total_generals: Number(row?.total_generals ?? 0),
      },
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'agencies',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

function monthBounds(baseDate = new Date()) {
  const currentStart = new Date(baseDate.getFullYear(), baseDate.getMonth(), 1);
  const nextStart = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 1);
  const previousStart = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 1);
  const previousEnd = currentStart;

  const toSqlDate = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  return {
    current: {
      year: currentStart.getFullYear(),
      month: currentStart.getMonth() + 1,
      start: toSqlDate(currentStart),
      endExclusive: toSqlDate(nextStart),
    },
    previous: {
      year: previousStart.getFullYear(),
      month: previousStart.getMonth() + 1,
      start: toSqlDate(previousStart),
      endExclusive: toSqlDate(previousEnd),
    },
  };
}

function buildComparison(current, previous) {
  const currentCount = Number(current ?? 0);
  const previousCount = Number(previous ?? 0);
  const delta = currentCount - previousCount;

  let percentChange = 0;
  let trend = 'flat';

  if (previousCount === 0 && currentCount === 0) {
    percentChange = 0;
    trend = 'flat';
  } else if (previousCount === 0 && currentCount > 0) {
    percentChange = 100;
    trend = 'up';
  } else if (previousCount > 0 && currentCount === 0) {
    percentChange = -100;
    trend = 'down';
  } else {
    percentChange = Number((((currentCount - previousCount) / previousCount) * 100).toFixed(1));
    if (percentChange > 0) {
      trend = 'up';
    } else if (percentChange < 0) {
      trend = 'down';
    } else {
      trend = 'flat';
    }
  }

  return {
    current: currentCount,
    previous: previousCount,
    delta,
    percent_change: percentChange,
    trend,
    previous_was_zero: previousCount === 0,
  };
}

async function countAgenciesRegisteredInRange(agencyTypeId, startDate, endExclusiveDate) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM agencies
     WHERE agency_type_id = ?
       AND DATE(created_at) >= ?
       AND DATE(created_at) < ?`,
    [agencyTypeId, startDate, endExclusiveDate]
  );

  return Number(row?.total ?? 0);
}

const MONTH_LABELS_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

function toSqlDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function monthlyAgencyRegistrationsForYear(agencyTypeId, year, throughMonth) {
  const start = `${year}-01-01`;
  const endExclusive = toSqlDate(new Date(year, throughMonth, 1));

  const [rows] = await pool.query(
    `SELECT
      MONTH(created_at) AS month_num,
      COUNT(*) AS total
     FROM agencies
     WHERE agency_type_id = ?
       AND DATE(created_at) >= ?
       AND DATE(created_at) < ?
     GROUP BY MONTH(created_at)`,
    [agencyTypeId, start, endExclusive]
  );

  const byMonth = new Map(
    (rows ?? []).map((row) => [Number(row.month_num), Number(row.total ?? 0)])
  );

  const totals = [];
  for (let month = 1; month <= throughMonth; month += 1) {
    totals.push(byMonth.get(month) ?? 0);
  }

  return totals;
}

function buildYearSeries(year, throughMonth, seriesByKey) {
  return {
    year,
    labels: MONTH_LABELS_ES.slice(0, throughMonth),
    ...seriesByKey,
  };
}

// Endpoint: GET /api/metrics/corretaje/agencies/registration-comparison
// Captación MASTER/GENERAL: mes en curso vs mes anterior + serie mensual del año.
async function getCorretajeAgenciesRegistrationComparison(req, res, next) {
  try {
    const bounds = monthBounds(new Date());
    const year = bounds.current.year;
    const throughMonth = bounds.current.month;

    const [
      masterCurrent,
      masterPrevious,
      generalCurrent,
      generalPrevious,
      masterYear,
      generalYear,
    ] = await Promise.all([
      countAgenciesRegisteredInRange(
        AGENCY_TYPE_MASTER,
        bounds.current.start,
        bounds.current.endExclusive
      ),
      countAgenciesRegisteredInRange(
        AGENCY_TYPE_MASTER,
        bounds.previous.start,
        bounds.previous.endExclusive
      ),
      countAgenciesRegisteredInRange(
        AGENCY_TYPE_GENERAL,
        bounds.current.start,
        bounds.current.endExclusive
      ),
      countAgenciesRegisteredInRange(
        AGENCY_TYPE_GENERAL,
        bounds.previous.start,
        bounds.previous.endExclusive
      ),
      monthlyAgencyRegistrationsForYear(AGENCY_TYPE_MASTER, year, throughMonth),
      monthlyAgencyRegistrationsForYear(AGENCY_TYPE_GENERAL, year, throughMonth),
    ]);

    res.json({
      success: true,
      data: {
        current_month: {
          year: bounds.current.year,
          month: bounds.current.month,
          start: bounds.current.start,
          end_exclusive: bounds.current.endExclusive,
        },
        previous_month: {
          year: bounds.previous.year,
          month: bounds.previous.month,
          start: bounds.previous.start,
          end_exclusive: bounds.previous.endExclusive,
        },
        master: buildComparison(masterCurrent, masterPrevious),
        general: buildComparison(generalCurrent, generalPrevious),
        year_series: buildYearSeries(year, throughMonth, {
          master: masterYear,
          general: generalYear,
        }),
      },
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'agencies',
        date_field: 'created_at',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agencies/by-state
// Agencias ACTIVO MASTER vs GENERAL agrupadas por estado (barras dobles).
async function getCorretajeAgenciesByState(req, res, next) {
  try {
    const [rows] = await pool.query(
      `SELECT
        a.state_id,
        COALESCE(s.definition, 'Sin estado') AS state,
        SUM(CASE WHEN a.agency_type_id = ? THEN 1 ELSE 0 END) AS total_masters,
        SUM(CASE WHEN a.agency_type_id = ? THEN 1 ELSE 0 END) AS total_generals,
        COUNT(*) AS total
       FROM agencies a
       LEFT JOIN states s ON s.id = a.state_id
       WHERE a.status = 'ACTIVO'
         AND a.agency_type_id IN (?, ?)
       GROUP BY a.state_id, COALESCE(s.definition, 'Sin estado')
       ORDER BY total DESC, state ASC`,
      [
        AGENCY_TYPE_MASTER,
        AGENCY_TYPE_GENERAL,
        AGENCY_TYPE_MASTER,
        AGENCY_TYPE_GENERAL,
      ]
    );

    const items = (rows ?? []).map((row) => ({
      state_id: row.state_id === null || row.state_id === undefined ? null : Number(row.state_id),
      state: String(row.state ?? 'Sin estado'),
      total_masters: Number(row.total_masters ?? 0),
      total_generals: Number(row.total_generals ?? 0),
      total: Number(row.total ?? 0),
    }));

    const totalMasters = items.reduce((sum, item) => sum + item.total_masters, 0);
    const totalGenerals = items.reduce((sum, item) => sum + item.total_generals, 0);

    res.json({
      success: true,
      data: {
        items,
        total_active: totalMasters + totalGenerals,
        total_masters: totalMasters,
        total_generals: totalGenerals,
      },
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'agencies',
        filter: {
          status: 'ACTIVO',
          agency_type_id: [AGENCY_TYPE_MASTER, AGENCY_TYPE_GENERAL],
        },
        series: ['masters', 'generals'],
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

async function countActiveAffiliationsByAgencyType(tableName) {
  const [[row]] = await pool.query(
    `SELECT
      SUM(CASE WHEN ag.agency_type_id = ? THEN 1 ELSE 0 END) AS total_masters,
      SUM(CASE WHEN ag.agency_type_id = ? THEN 1 ELSE 0 END) AS total_generals,
      COUNT(*) AS total_affiliations
     FROM ${tableName} af
     INNER JOIN agencies ag ON ag.code = af.code_agency
     WHERE af.status = 'ACTIVA'
       AND af.agent_id IS NULL
       AND af.code_agency = af.owner_code
       AND ag.agency_type_id IN (?, ?)`,
    [
      AGENCY_TYPE_MASTER,
      AGENCY_TYPE_GENERAL,
      AGENCY_TYPE_MASTER,
      AGENCY_TYPE_GENERAL,
    ]
  );

  const totalMasters = Number(row?.total_masters ?? 0);
  const totalGenerals = Number(row?.total_generals ?? 0);
  const totalAffiliations = Number(row?.total_affiliations ?? 0);

  return {
    items: [
      {
        agency_type_id: AGENCY_TYPE_MASTER,
        agency_type: 'MASTER',
        total: totalMasters,
      },
      {
        agency_type_id: AGENCY_TYPE_GENERAL,
        agency_type: 'GENERAL',
        total: totalGenerals,
      },
    ],
    total_masters: totalMasters,
    total_generals: totalGenerals,
    total_affiliations: totalAffiliations,
  };
}

// Endpoint: GET /api/metrics/corretaje/agencies/by-active-affiliations
// Afiliaciones individuales ACTIVA directas de agencia (code_agency = owner_code, agent_id null).
async function getCorretajeAgenciesByActiveAffiliations(req, res, next) {
  try {
    const data = await countActiveAffiliationsByAgencyType('affiliations');

    res.json({
      success: true,
      data,
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'affiliations',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NULL',
          code_agency: 'EQUALS owner_code',
        },
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agencies/by-active-corporate-affiliations
// Afiliaciones corporativas ACTIVA directas de agencia (code_agency = owner_code, agent_id null).
async function getCorretajeAgenciesByActiveCorporateAffiliations(req, res, next) {
  try {
    const data = await countActiveAffiliationsByAgencyType('affiliation_corporates');

    res.json({
      success: true,
      data,
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'affiliation_corporates',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NULL',
          code_agency: 'EQUALS owner_code',
        },
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

function parseAgencyTypeId(raw) {
  const value = Number(raw);
  if (value === AGENCY_TYPE_MASTER || value === AGENCY_TYPE_GENERAL) {
    return value;
  }
  return null;
}

async function listActiveAffiliationsByAgency(tableName, agencyTypeId, limit = 30) {
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 50);

  const [rows] = await pool.query(
    `SELECT
      ag.code AS agency_code,
      COALESCE(NULLIF(TRIM(ag.name_corporative), ''), ag.code) AS agency_name,
      COUNT(*) AS total
     FROM ${tableName} af
     INNER JOIN agencies ag ON ag.code = af.code_agency
     WHERE af.status = 'ACTIVA'
       AND af.agent_id IS NULL
       AND af.code_agency = af.owner_code
       AND ag.agency_type_id = ?
     GROUP BY ag.code, COALESCE(NULLIF(TRIM(ag.name_corporative), ''), ag.code)
     ORDER BY total DESC, agency_name ASC
     LIMIT ${safeLimit}`,
    [agencyTypeId]
  );

  const items = (rows ?? []).map((row) => ({
    agency_code: String(row.agency_code ?? ''),
    agency_name: String(row.agency_name ?? row.agency_code ?? 'Sin nombre'),
    total: Number(row.total ?? 0),
  }));

  return {
    agency_type_id: agencyTypeId,
    agency_type: agencyTypeId === AGENCY_TYPE_MASTER ? 'MASTER' : 'GENERAL',
    items,
    total_affiliations: items.reduce((sum, item) => sum + item.total, 0),
    agencies_count: items.length,
    limit: safeLimit,
  };
}

// Endpoint: GET /api/metrics/corretaje/agencies/by-active-affiliations/by-agency?agency_type_id=1
async function getCorretajeAgenciesByActiveAffiliationsByAgency(req, res, next) {
  try {
    const agencyTypeId = parseAgencyTypeId(req.query.agency_type_id);
    if (agencyTypeId === null) {
      return res.status(422).json({
        success: false,
        message: 'agency_type_id debe ser 1 (MASTER) o 3 (GENERAL).',
      });
    }

    const data = await listActiveAffiliationsByAgency(
      'affiliations',
      agencyTypeId,
      req.query.limit
    );

    res.json({
      success: true,
      data,
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'affiliations',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NULL',
          code_agency: 'EQUALS owner_code',
          agency_type_id: agencyTypeId,
        },
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agencies/by-active-corporate-affiliations/by-agency?agency_type_id=1
async function getCorretajeAgenciesByActiveCorporateAffiliationsByAgency(req, res, next) {
  try {
    const agencyTypeId = parseAgencyTypeId(req.query.agency_type_id);
    if (agencyTypeId === null) {
      return res.status(422).json({
        success: false,
        message: 'agency_type_id debe ser 1 (MASTER) o 3 (GENERAL).',
      });
    }

    const data = await listActiveAffiliationsByAgency(
      'affiliation_corporates',
      agencyTypeId,
      req.query.limit
    );

    res.json({
      success: true,
      data,
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'affiliation_corporates',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NULL',
          code_agency: 'EQUALS owner_code',
          agency_type_id: agencyTypeId,
        },
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agencies/by-active-affiliation-amount
// Ranking de agencias por SUM(total_amount) ACTIVA individuales + corporativas (directas).
async function getCorretajeAgenciesByActiveAffiliationAmount(req, res, next) {
  try {
    const limitRaw = Number.parseInt(String(req.query.limit ?? '20'), 10);
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(limitRaw, 5), 50)
      : 20;

    const [[totals]] = await pool.query(
      `SELECT
        (
          SELECT COALESCE(SUM(af.total_amount), 0)
          FROM affiliations af
          INNER JOIN agencies ag ON ag.code = af.code_agency
          WHERE af.status = 'ACTIVA'
            AND af.agent_id IS NULL
            AND af.code_agency = af.owner_code
            AND ag.agency_type_id IN (?, ?)
        ) AS total_individual_amount,
        (
          SELECT COALESCE(SUM(ac.total_amount), 0)
          FROM affiliation_corporates ac
          INNER JOIN agencies ag ON ag.code = ac.code_agency
          WHERE ac.status = 'ACTIVA'
            AND ac.agent_id IS NULL
            AND ac.code_agency = ac.owner_code
            AND ag.agency_type_id IN (?, ?)
        ) AS total_corporate_amount,
        (
          SELECT COUNT(*) FROM (
            SELECT af.code_agency AS agency_code
            FROM affiliations af
            INNER JOIN agencies ag ON ag.code = af.code_agency
            WHERE af.status = 'ACTIVA'
              AND af.agent_id IS NULL
              AND af.code_agency = af.owner_code
              AND ag.agency_type_id IN (?, ?)
              AND COALESCE(af.total_amount, 0) > 0
            UNION
            SELECT ac.code_agency AS agency_code
            FROM affiliation_corporates ac
            INNER JOIN agencies ag ON ag.code = ac.code_agency
            WHERE ac.status = 'ACTIVA'
              AND ac.agent_id IS NULL
              AND ac.code_agency = ac.owner_code
              AND ag.agency_type_id IN (?, ?)
              AND COALESCE(ac.total_amount, 0) > 0
          ) agencies_with_amount
        ) AS total_agencies`,
      [
        AGENCY_TYPE_MASTER,
        AGENCY_TYPE_GENERAL,
        AGENCY_TYPE_MASTER,
        AGENCY_TYPE_GENERAL,
        AGENCY_TYPE_MASTER,
        AGENCY_TYPE_GENERAL,
        AGENCY_TYPE_MASTER,
        AGENCY_TYPE_GENERAL,
      ]
    );

    const [rows] = await pool.query(
      `SELECT
        ag.code AS agency_code,
        COALESCE(NULLIF(TRIM(ag.name_corporative), ''), ag.code) AS agency_name,
        COALESCE(ind.amount, 0) AS amount_individual,
        COALESCE(corp.amount, 0) AS amount_corporate,
        COALESCE(ind.amount, 0) + COALESCE(corp.amount, 0) AS total_amount,
        COALESCE(ind.affiliations_count, 0) AS individual_count,
        COALESCE(corp.affiliations_count, 0) AS corporate_count
       FROM agencies ag
       LEFT JOIN (
         SELECT
           af.code_agency,
           COALESCE(SUM(af.total_amount), 0) AS amount,
           COUNT(*) AS affiliations_count
         FROM affiliations af
         WHERE af.status = 'ACTIVA'
           AND af.agent_id IS NULL
           AND af.code_agency = af.owner_code
         GROUP BY af.code_agency
       ) ind ON ind.code_agency = ag.code
       LEFT JOIN (
         SELECT
           ac.code_agency,
           COALESCE(SUM(ac.total_amount), 0) AS amount,
           COUNT(*) AS affiliations_count
         FROM affiliation_corporates ac
         WHERE ac.status = 'ACTIVA'
           AND ac.agent_id IS NULL
           AND ac.code_agency = ac.owner_code
         GROUP BY ac.code_agency
       ) corp ON corp.code_agency = ag.code
       WHERE ag.agency_type_id IN (?, ?)
         AND COALESCE(ind.amount, 0) + COALESCE(corp.amount, 0) > 0
       ORDER BY total_amount DESC, agency_name ASC
       LIMIT ?`,
      [AGENCY_TYPE_MASTER, AGENCY_TYPE_GENERAL, limit]
    );

    const items = (rows ?? []).map((row) => {
      const amountIndividual = Number(row.amount_individual ?? 0);
      const amountCorporate = Number(row.amount_corporate ?? 0);

      return {
        agency_code: String(row.agency_code ?? ''),
        agency_name: String(row.agency_name ?? row.agency_code ?? 'Sin nombre').trim() || 'Sin nombre',
        amount_individual: amountIndividual,
        amount_corporate: amountCorporate,
        total_amount: amountIndividual + amountCorporate,
        individual_count: Number(row.individual_count ?? 0),
        corporate_count: Number(row.corporate_count ?? 0),
      };
    });

    const totalIndividualAmount = Number(totals?.total_individual_amount ?? 0);
    const totalCorporateAmount = Number(totals?.total_corporate_amount ?? 0);

    res.json({
      success: true,
      data: {
        items,
        total_amount: totalIndividualAmount + totalCorporateAmount,
        total_individual_amount: totalIndividualAmount,
        total_corporate_amount: totalCorporateAmount,
        total_agencies: Number(totals?.total_agencies ?? 0),
        limit,
      },
      meta: {
        module: 'negocios.corretaje.agencias',
        source: 'affiliations+affiliation_corporates',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NULL',
          code_agency: 'EQUALS owner_code',
          agency_type_id: [AGENCY_TYPE_MASTER, AGENCY_TYPE_GENERAL],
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
  getCorretajeAgenciesMetrics,
  getCorretajeAgenciesRegistrationComparison,
  getCorretajeAgenciesByState,
  getCorretajeAgenciesByActiveAffiliations,
  getCorretajeAgenciesByActiveCorporateAffiliations,
  getCorretajeAgenciesByActiveAffiliationsByAgency,
  getCorretajeAgenciesByActiveCorporateAffiliationsByAgency,
  getCorretajeAgenciesByActiveAffiliationAmount,
};
