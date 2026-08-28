// Métricas de cotizaciones (individuales + corporativas).
const { pool } = require('../config/database');

const STATUS_EXECUTED = 'EJECUTADA';
const STATUS_ANNULLED = 'ANULADA';
const DEFAULT_BY_AGENT_LIMIT = 25;
const DEFAULT_BY_AGENCY_LIMIT = 25;
const AGENCY_TYPE_MASTER = 1;
const AGENCY_TYPE_GENERAL = 3;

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

// Endpoint: GET /api/metrics/cotizaciones/status-comparison
async function getCotizacionesStatusComparison(req, res, next) {
  try {
    const bounds = monthBounds(new Date());
    const year = bounds.current.year;
    const throughMonth = bounds.current.month;

    const [currentCounts, previousCounts, yearBuckets] = await Promise.all([
      countQuotesInRange(bounds.current.start, bounds.current.endExclusive),
      countQuotesInRange(bounds.previous.start, bounds.previous.endExclusive),
      monthlyQuoteBucketsForYear(year, throughMonth),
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
        created: buildComparison(currentCounts.created, previousCounts.created),
        executed: buildComparison(currentCounts.executed, previousCounts.executed),
        annulled: buildComparison(currentCounts.annulled, previousCounts.annulled),
        year_series: {
          year,
          labels: MONTH_LABELS_ES.slice(0, throughMonth),
          created: yearBuckets.created,
          executed: yearBuckets.executed,
          annulled: yearBuckets.annulled,
        },
      },
      meta: {
        module: 'cotizaciones',
        source: 'individual_quotes + corporate_quotes',
        date_field: 'created_at',
        executed_definition: 'status = EJECUTADA AND related affiliation exists',
        statuses: {
          executed: STATUS_EXECUTED,
          annulled: STATUS_ANNULLED,
        },
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/cotizaciones/by-agent
async function getCotizacionesByAgent(req, res, next) {
  try {
    const limit = Math.min(
      Math.max(Number.parseInt(String(req.query.limit ?? DEFAULT_BY_AGENT_LIMIT), 10) || DEFAULT_BY_AGENT_LIMIT, 1),
      50
    );
    const bounds = monthBounds(new Date());
    const currentRange = dateRangeParams(bounds.current);
    const previousRange = dateRangeParams(bounds.previous);

    const [[totalsCurrent], [totalsPrevious], [rows]] = await Promise.all([
      pool.query(
        `SELECT
          COUNT(*) AS total_quotes,
          SUM(is_executed_with_affiliation) AS total_executed_with_affiliation,
          COUNT(DISTINCT agent_id) AS total_agents
         FROM (${quotesByAgentBaseSql()}) quotes`,
        currentRange
      ),
      pool.query(
        `SELECT
          COUNT(*) AS total_quotes,
          SUM(is_executed_with_affiliation) AS total_executed_with_affiliation
         FROM (${quotesByAgentBaseSql()}) quotes`,
        previousRange
      ),
      pool.query(
        `SELECT
          ag.id AS agent_id,
          ag.name AS agent_name,
          ag.code_agent,
          COUNT(*) AS quotes_total,
          SUM(q.is_executed_with_affiliation) AS executed_with_affiliation,
          COALESCE(prev.quotes_total, 0) AS quotes_total_previous,
          COALESCE(prev.executed_with_affiliation, 0) AS executed_with_affiliation_previous
         FROM (${quotesByAgentBaseSql()}) q
         INNER JOIN agents ag ON ag.id = q.agent_id
         LEFT JOIN (
           SELECT
             pq.agent_id,
             COUNT(*) AS quotes_total,
             SUM(pq.is_executed_with_affiliation) AS executed_with_affiliation
           FROM (${quotesByAgentBaseSql()}) pq
           GROUP BY pq.agent_id
         ) prev ON prev.agent_id = ag.id
         GROUP BY ag.id, ag.name, ag.code_agent, prev.quotes_total, prev.executed_with_affiliation
         ORDER BY quotes_total DESC, ag.name ASC
         LIMIT ?`,
        [...currentRange, ...previousRange, limit]
      ),
    ]);

    const totals = totalsCurrent?.[0] ?? {};
    const previousTotals = totalsPrevious?.[0] ?? {};
    const totalQuotes = Number(totals?.total_quotes ?? 0);
    const totalExecuted = Number(totals?.total_executed_with_affiliation ?? 0);
    const previousQuotes = Number(previousTotals?.total_quotes ?? 0);
    const previousExecuted = Number(previousTotals?.total_executed_with_affiliation ?? 0);

    const items = (rows ?? []).map((row) => {
      const quotesTotal = Number(row.quotes_total ?? 0);
      const executedWithAffiliation = Number(row.executed_with_affiliation ?? 0);
      const quotesPrevious = Number(row.quotes_total_previous ?? 0);
      const executedPrevious = Number(row.executed_with_affiliation_previous ?? 0);

      return {
        agent_id: Number(row.agent_id),
        agent_name: String(row.agent_name ?? 'Sin nombre').trim() || 'Sin nombre',
        code_agent:
          row.code_agent === null || row.code_agent === undefined || String(row.code_agent).trim() === ''
            ? null
            : String(row.code_agent).trim(),
        quotes_total: quotesTotal,
        executed_with_affiliation: executedWithAffiliation,
        remaining: Math.max(quotesTotal - executedWithAffiliation, 0),
        quotes_total_previous: quotesPrevious,
        executed_with_affiliation_previous: executedPrevious,
        quotes_mom: buildComparison(quotesTotal, quotesPrevious),
        executed_mom: buildComparison(executedWithAffiliation, executedPrevious),
      };
    });

    res.json({
      success: true,
      data: {
        current_month: serializeMonthWindow(bounds.current),
        previous_month: serializeMonthWindow(bounds.previous),
        items,
        total_quotes: totalQuotes,
        total_executed_with_affiliation: totalExecuted,
        total_agents: Number(totals?.total_agents ?? 0),
        conversion_rate:
          totalQuotes > 0
            ? Number(((totalExecuted / totalQuotes) * 100).toFixed(1))
            : 0,
        mom: {
          quotes: buildComparison(totalQuotes, previousQuotes),
          executed: buildComparison(totalExecuted, previousExecuted),
        },
        limit,
      },
      meta: {
        module: 'cotizaciones',
        source: 'individual_quotes + corporate_quotes',
        group_by: 'agent_id',
        date_field: 'created_at',
        scope: 'current_month_vs_previous_month',
        executed_definition: 'status = EJECUTADA AND related affiliation exists',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/cotizaciones/by-agency
async function getCotizacionesByAgency(req, res, next) {
  try {
    const limit = Math.min(
      Math.max(Number.parseInt(String(req.query.limit ?? DEFAULT_BY_AGENCY_LIMIT), 10) || DEFAULT_BY_AGENCY_LIMIT, 1),
      50
    );
    const bounds = monthBounds(new Date());
    const currentRange = dateRangeParams(bounds.current);
    const previousRange = dateRangeParams(bounds.previous);
    const agencyTypes = [AGENCY_TYPE_MASTER, AGENCY_TYPE_GENERAL];

    const [[totalsCurrent], [totalsPrevious], [rows]] = await Promise.all([
      pool.query(
        `SELECT
          COUNT(*) AS total_quotes,
          SUM(q.is_executed_with_affiliation) AS total_executed_with_affiliation,
          COUNT(DISTINCT ag.id) AS total_agencies
         FROM (${quotesByAgencyBaseSql()}) q
         INNER JOIN agencies ag ON ag.code = q.code_agency
         WHERE ag.agency_type_id IN (?, ?)`,
        [...currentRange, ...agencyTypes]
      ),
      pool.query(
        `SELECT
          COUNT(*) AS total_quotes,
          SUM(q.is_executed_with_affiliation) AS total_executed_with_affiliation
         FROM (${quotesByAgencyBaseSql()}) q
         INNER JOIN agencies ag ON ag.code = q.code_agency
         WHERE ag.agency_type_id IN (?, ?)`,
        [...previousRange, ...agencyTypes]
      ),
      pool.query(
        `SELECT
          ag.id AS agency_id,
          ag.code AS agency_code,
          ag.name_corporative AS agency_name,
          ag.agency_type_id,
          COUNT(*) AS quotes_total,
          SUM(q.is_executed_with_affiliation) AS executed_with_affiliation,
          COALESCE(prev.quotes_total, 0) AS quotes_total_previous,
          COALESCE(prev.executed_with_affiliation, 0) AS executed_with_affiliation_previous
         FROM (${quotesByAgencyBaseSql()}) q
         INNER JOIN agencies ag ON ag.code = q.code_agency
         LEFT JOIN (
           SELECT
             pag.id AS agency_id,
             COUNT(*) AS quotes_total,
             SUM(pq.is_executed_with_affiliation) AS executed_with_affiliation
           FROM (${quotesByAgencyBaseSql()}) pq
           INNER JOIN agencies pag ON pag.code = pq.code_agency
           WHERE pag.agency_type_id IN (?, ?)
           GROUP BY pag.id
         ) prev ON prev.agency_id = ag.id
         WHERE ag.agency_type_id IN (?, ?)
         GROUP BY
           ag.id,
           ag.code,
           ag.name_corporative,
           ag.agency_type_id,
           prev.quotes_total,
           prev.executed_with_affiliation
         ORDER BY quotes_total DESC, agency_name ASC
         LIMIT ?`,
        [
          ...currentRange,
          ...previousRange,
          ...agencyTypes,
          ...agencyTypes,
          limit,
        ]
      ),
    ]);

    const totals = totalsCurrent?.[0] ?? {};
    const previousTotals = totalsPrevious?.[0] ?? {};
    const totalQuotes = Number(totals?.total_quotes ?? 0);
    const totalExecuted = Number(totals?.total_executed_with_affiliation ?? 0);
    const previousQuotes = Number(previousTotals?.total_quotes ?? 0);
    const previousExecuted = Number(previousTotals?.total_executed_with_affiliation ?? 0);

    const items = (rows ?? []).map((row) => {
      const quotesTotal = Number(row.quotes_total ?? 0);
      const executedWithAffiliation = Number(row.executed_with_affiliation ?? 0);
      const quotesPrevious = Number(row.quotes_total_previous ?? 0);
      const executedPrevious = Number(row.executed_with_affiliation_previous ?? 0);
      const agencyTypeId = Number(row.agency_type_id ?? 0);
      const agencyType =
        agencyTypeId === AGENCY_TYPE_MASTER
          ? 'MASTER'
          : agencyTypeId === AGENCY_TYPE_GENERAL
            ? 'GENERAL'
            : 'OTRO';
      return {
        agency_id: Number(row.agency_id),
        agency_code:
          row.agency_code === null || row.agency_code === undefined || String(row.agency_code).trim() === ''
            ? null
            : String(row.agency_code).trim(),
        agency_name:
          String(row.agency_name ?? '').trim() ||
          String(row.agency_code ?? 'Sin nombre').trim() ||
          'Sin nombre',
        agency_type: agencyType,
        agency_type_id: agencyTypeId,
        quotes_total: quotesTotal,
        executed_with_affiliation: executedWithAffiliation,
        remaining: Math.max(quotesTotal - executedWithAffiliation, 0),
        quotes_total_previous: quotesPrevious,
        executed_with_affiliation_previous: executedPrevious,
        quotes_mom: buildComparison(quotesTotal, quotesPrevious),
        executed_mom: buildComparison(executedWithAffiliation, executedPrevious),
      };
    });

    res.json({
      success: true,
      data: {
        current_month: serializeMonthWindow(bounds.current),
        previous_month: serializeMonthWindow(bounds.previous),
        items,
        total_quotes: totalQuotes,
        total_executed_with_affiliation: totalExecuted,
        total_agencies: Number(totals?.total_agencies ?? 0),
        conversion_rate:
          totalQuotes > 0
            ? Number(((totalExecuted / totalQuotes) * 100).toFixed(1))
            : 0,
        mom: {
          quotes: buildComparison(totalQuotes, previousQuotes),
          executed: buildComparison(totalExecuted, previousExecuted),
        },
        limit,
      },
      meta: {
        module: 'cotizaciones',
        source: 'individual_quotes + corporate_quotes',
        group_by: 'code_agency',
        date_field: 'created_at',
        scope: 'current_month_vs_previous_month',
        agency_types: {
          MASTER: AGENCY_TYPE_MASTER,
          GENERAL: AGENCY_TYPE_GENERAL,
        },
        executed_definition: 'status = EJECUTADA AND related affiliation exists',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

function serializeMonthWindow(window) {
  return {
    year: Number(window.year ?? 0),
    month: Number(window.month ?? 0),
    start: String(window.start ?? ''),
    end_exclusive: String(window.end_exclusive ?? window.endExclusive ?? ''),
  };
}

function dateRangeParams(window) {
  const endExclusive = window.end_exclusive ?? window.endExclusive;
  return [window.start, endExclusive, window.start, endExclusive];
}

function quotesByAgentBaseSql() {
  return `
    SELECT
      iq.agent_id AS agent_id,
      CASE
        WHEN iq.status = '${STATUS_EXECUTED}'
          AND EXISTS (
            SELECT 1
            FROM affiliations af
            WHERE af.individual_quote_id = iq.id
          )
        THEN 1
        ELSE 0
      END AS is_executed_with_affiliation
    FROM individual_quotes iq
    WHERE iq.agent_id IS NOT NULL
      AND DATE(iq.created_at) >= ?
      AND DATE(iq.created_at) < ?

    UNION ALL

    SELECT
      cq.agent_id AS agent_id,
      CASE
        WHEN cq.status = '${STATUS_EXECUTED}'
          AND EXISTS (
            SELECT 1
            FROM affiliation_corporates ac
            WHERE ac.corporate_quote_id = cq.id
          )
        THEN 1
        ELSE 0
      END AS is_executed_with_affiliation
    FROM corporate_quotes cq
    WHERE cq.agent_id IS NOT NULL
      AND DATE(cq.created_at) >= ?
      AND DATE(cq.created_at) < ?
  `;
}

function quotesByAgencyBaseSql() {
  return `
    SELECT
      iq.code_agency AS code_agency,
      CASE
        WHEN iq.status = '${STATUS_EXECUTED}'
          AND EXISTS (
            SELECT 1
            FROM affiliations af
            WHERE af.individual_quote_id = iq.id
          )
        THEN 1
        ELSE 0
      END AS is_executed_with_affiliation
    FROM individual_quotes iq
    WHERE iq.code_agency IS NOT NULL
      AND TRIM(iq.code_agency) <> ''
      AND DATE(iq.created_at) >= ?
      AND DATE(iq.created_at) < ?

    UNION ALL

    SELECT
      cq.code_agency AS code_agency,
      CASE
        WHEN cq.status = '${STATUS_EXECUTED}'
          AND EXISTS (
            SELECT 1
            FROM affiliation_corporates ac
            WHERE ac.corporate_quote_id = cq.id
          )
        THEN 1
        ELSE 0
      END AS is_executed_with_affiliation
    FROM corporate_quotes cq
    WHERE cq.code_agency IS NOT NULL
      AND TRIM(cq.code_agency) <> ''
      AND DATE(cq.created_at) >= ?
      AND DATE(cq.created_at) < ?
  `;
}

function quotesScopedSelectSql() {
  return `
    SELECT
      created_at,
      status,
      CASE
        WHEN status = ?
          AND has_affiliation = 1
        THEN 1
        ELSE 0
      END AS is_executed_with_affiliation
    FROM (
      SELECT
        iq.created_at,
        iq.status,
        CASE
          WHEN EXISTS (
            SELECT 1
            FROM affiliations af
            WHERE af.individual_quote_id = iq.id
          )
          THEN 1
          ELSE 0
        END AS has_affiliation
      FROM individual_quotes iq
      WHERE DATE(iq.created_at) >= ?
        AND DATE(iq.created_at) < ?

      UNION ALL

      SELECT
        cq.created_at,
        cq.status,
        CASE
          WHEN EXISTS (
            SELECT 1
            FROM affiliation_corporates ac
            WHERE ac.corporate_quote_id = cq.id
          )
          THEN 1
          ELSE 0
        END AS has_affiliation
      FROM corporate_quotes cq
      WHERE DATE(cq.created_at) >= ?
        AND DATE(cq.created_at) < ?
    ) scoped
  `;
}

function monthBounds(baseDate = new Date()) {
  const currentStart = new Date(baseDate.getFullYear(), baseDate.getMonth(), 1);
  const nextStart = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 1);
  const previousStart = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 1);
  const previousEnd = currentStart;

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

function toSqlDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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

async function countQuotesInRange(startDate, endExclusiveDate) {
  // Orden de placeholders: outer status (ANULADA) primero, luego subquery (EJECUTADA + fechas).
  const [[row]] = await pool.query(
    `SELECT
      COUNT(*) AS created_total,
      SUM(is_executed_with_affiliation) AS executed_total,
      SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS annulled_total
     FROM (${quotesScopedSelectSql()}) quotes`,
    [
      STATUS_ANNULLED,
      STATUS_EXECUTED,
      startDate,
      endExclusiveDate,
      startDate,
      endExclusiveDate,
    ]
  );

  return {
    created: Number(row?.created_total ?? 0),
    executed: Number(row?.executed_total ?? 0),
    annulled: Number(row?.annulled_total ?? 0),
  };
}

async function monthlyQuoteBucketsForYear(year, throughMonth) {
  const start = `${year}-01-01`;
  const endExclusive = toSqlDate(new Date(year, throughMonth, 1));

  // Orden de placeholders: outer status (ANULADA) primero, luego subquery (EJECUTADA + fechas).
  const [rows] = await pool.query(
    `SELECT
      MONTH(created_at) AS month_num,
      COUNT(*) AS created_total,
      SUM(is_executed_with_affiliation) AS executed_total,
      SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS annulled_total
     FROM (${quotesScopedSelectSql()}) quotes
     GROUP BY MONTH(created_at)`,
    [
      STATUS_ANNULLED,
      STATUS_EXECUTED,
      start,
      endExclusive,
      start,
      endExclusive,
    ]
  );

  const byMonth = new Map(
    (rows ?? []).map((row) => [
      Number(row.month_num),
      {
        created: Number(row.created_total ?? 0),
        executed: Number(row.executed_total ?? 0),
        annulled: Number(row.annulled_total ?? 0),
      },
    ])
  );

  const created = [];
  const executed = [];
  const annulled = [];

  for (let month = 1; month <= throughMonth; month += 1) {
    const bucket = byMonth.get(month) ?? { created: 0, executed: 0, annulled: 0 };
    created.push(bucket.created);
    executed.push(bucket.executed);
    annulled.push(bucket.annulled);
  }

  return { created, executed, annulled };
}

module.exports = {
  getCotizacionesStatusComparison,
  getCotizacionesByAgent,
  getCotizacionesByAgency,
};
