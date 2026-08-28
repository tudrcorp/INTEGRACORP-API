// Métricas de agentes de corretaje.
// Endpoint: GET /api/metrics/corretaje/agents
const { pool } = require('../config/database');

// agent_type_id:
//   2 → AGENTE (Agente Superior)
//   3 → SUB-AGENTE
const AGENT_TYPE_SUPERIOR = 2;
const AGENT_TYPE_SUBAGENT = 3;

async function getCorretajeAgentsMetrics(req, res, next) {
  try {
    const [[row]] = await pool.query(
      `SELECT
        COUNT(*) AS total_registered,
        SUM(CASE WHEN status = 'ACTIVO' THEN 1 ELSE 0 END) AS total_active,
        SUM(CASE WHEN agent_type_id = ? THEN 1 ELSE 0 END) AS total_superiors,
        SUM(CASE WHEN agent_type_id = ? THEN 1 ELSE 0 END) AS total_subagents
       FROM agents`,
      [AGENT_TYPE_SUPERIOR, AGENT_TYPE_SUBAGENT]
    );

    res.json({
      success: true,
      data: {
        total_registered: Number(row?.total_registered ?? 0),
        total_active: Number(row?.total_active ?? 0),
        total_superiors: Number(row?.total_superiors ?? 0),
        total_subagents: Number(row?.total_subagents ?? 0),
      },
      meta: {
        module: 'negocios.corretaje.agentes',
        source: 'agents',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agents/by-state
// Agentes con status ACTIVO agrupados por estado geográfico.
async function getCorretajeAgentsByState(req, res, next) {
  try {
    const [rows] = await pool.query(
      `SELECT
        a.state_id,
        COALESCE(s.definition, 'Sin estado') AS state,
        COUNT(*) AS total
       FROM agents a
       LEFT JOIN states s ON s.id = a.state_id
       WHERE a.status = 'ACTIVO'
       GROUP BY a.state_id, COALESCE(s.definition, 'Sin estado')
       ORDER BY total DESC, state ASC`
    );

    const items = (rows ?? []).map((row) => ({
      state_id: row.state_id === null || row.state_id === undefined ? null : Number(row.state_id),
      state: String(row.state ?? 'Sin estado'),
      total: Number(row.total ?? 0),
    }));

    const totalActive = items.reduce((sum, item) => sum + item.total, 0);

    res.json({
      success: true,
      data: {
        items,
        total_active: totalActive,
      },
      meta: {
        module: 'negocios.corretaje.agentes',
        source: 'agents',
        filter: { status: 'ACTIVO' },
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agents/by-active-affiliations
// Ranking de agentes por afiliaciones ACTIVA individuales + corporativas (agent_id no nulo).
async function getCorretajeAgentsByActiveAffiliations(req, res, next) {
  try {
    const limitRaw = Number.parseInt(String(req.query.limit ?? '20'), 10);
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(limitRaw, 5), 50)
      : 20;

    const [[totals]] = await pool.query(
      `SELECT
        (
          SELECT COUNT(*)
          FROM affiliations af
          WHERE af.agent_id IS NOT NULL
            AND af.status = 'ACTIVA'
        ) AS total_individual,
        (
          SELECT COUNT(*)
          FROM affiliation_corporates ac
          WHERE ac.agent_id IS NOT NULL
            AND TRIM(ac.agent_id) <> ''
            AND ac.status = 'ACTIVA'
        ) AS total_corporate,
        (
          SELECT COUNT(*) FROM (
            SELECT af.agent_id AS agent_id
            FROM affiliations af
            WHERE af.agent_id IS NOT NULL
              AND af.status = 'ACTIVA'
            UNION
            SELECT CAST(ac.agent_id AS UNSIGNED) AS agent_id
            FROM affiliation_corporates ac
            WHERE ac.agent_id IS NOT NULL
              AND TRIM(ac.agent_id) <> ''
              AND ac.agent_id REGEXP '^[0-9]+$'
              AND ac.status = 'ACTIVA'
          ) agents_with_active
        ) AS total_agents`
    );

    const [rows] = await pool.query(
      `SELECT
        ag.id AS agent_id,
        ag.name AS agent_name,
        ag.code_agent,
        COALESCE(ind.total, 0) AS total_individual,
        COALESCE(corp.total, 0) AS total_corporate,
        COALESCE(ind.total, 0) + COALESCE(corp.total, 0) AS total
       FROM agents ag
       LEFT JOIN (
         SELECT af.agent_id, COUNT(*) AS total
         FROM affiliations af
         WHERE af.agent_id IS NOT NULL
           AND af.status = 'ACTIVA'
         GROUP BY af.agent_id
       ) ind ON ind.agent_id = ag.id
       LEFT JOIN (
         SELECT CAST(ac.agent_id AS UNSIGNED) AS agent_id, COUNT(*) AS total
         FROM affiliation_corporates ac
         WHERE ac.agent_id IS NOT NULL
           AND TRIM(ac.agent_id) <> ''
           AND ac.agent_id REGEXP '^[0-9]+$'
           AND ac.status = 'ACTIVA'
         GROUP BY CAST(ac.agent_id AS UNSIGNED)
       ) corp ON corp.agent_id = ag.id
       WHERE COALESCE(ind.total, 0) + COALESCE(corp.total, 0) > 0
       ORDER BY total DESC, ag.name ASC
       LIMIT ?`,
      [limit]
    );

    const items = (rows ?? []).map((row) => {
      const totalIndividual = Number(row.total_individual ?? 0);
      const totalCorporate = Number(row.total_corporate ?? 0);

      return {
        agent_id: Number(row.agent_id),
        agent_name: String(row.agent_name ?? 'Sin nombre').trim() || 'Sin nombre',
        code_agent:
          row.code_agent === null || row.code_agent === undefined || String(row.code_agent).trim() === ''
            ? null
            : String(row.code_agent).trim(),
        total_individual: totalIndividual,
        total_corporate: totalCorporate,
        total: totalIndividual + totalCorporate,
      };
    });

    const totalIndividual = Number(totals?.total_individual ?? 0);
    const totalCorporate = Number(totals?.total_corporate ?? 0);

    res.json({
      success: true,
      data: {
        items,
        total_affiliations: totalIndividual + totalCorporate,
        total_individual_affiliations: totalIndividual,
        total_corporate_affiliations: totalCorporate,
        total_agents: Number(totals?.total_agents ?? 0),
        limit,
      },
      meta: {
        module: 'negocios.corretaje.agentes',
        source: 'affiliations+affiliation_corporates',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NOT NULL',
        },
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agents/by-active-affiliation-amount
// Ranking de agentes por SUM(total_amount) de afiliaciones ACTIVA con agent_id.
async function getCorretajeAgentsByActiveAffiliationAmount(req, res, next) {
  try {
    const limitRaw = Number.parseInt(String(req.query.limit ?? '20'), 10);
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(limitRaw, 5), 50)
      : 20;

    const [[totals]] = await pool.query(
      `SELECT
        COUNT(*) AS total_affiliations,
        COUNT(DISTINCT af.agent_id) AS total_agents,
        COALESCE(SUM(af.total_amount), 0) AS total_amount
       FROM affiliations af
       WHERE af.agent_id IS NOT NULL
         AND af.status = 'ACTIVA'`
    );

    const [rows] = await pool.query(
      `SELECT
        ag.id AS agent_id,
        ag.name AS agent_name,
        ag.code_agent,
        COUNT(*) AS affiliations_count,
        COALESCE(SUM(af.total_amount), 0) AS total_amount
       FROM affiliations af
       INNER JOIN agents ag ON ag.id = af.agent_id
       WHERE af.agent_id IS NOT NULL
         AND af.status = 'ACTIVA'
       GROUP BY ag.id, ag.name, ag.code_agent
       HAVING COALESCE(SUM(af.total_amount), 0) > 0
       ORDER BY total_amount DESC, ag.name ASC
       LIMIT ${limit}`
    );

    const items = (rows ?? []).map((row) => ({
      agent_id: Number(row.agent_id),
      agent_name: String(row.agent_name ?? 'Sin nombre').trim() || 'Sin nombre',
      code_agent:
        row.code_agent === null || row.code_agent === undefined || String(row.code_agent).trim() === ''
          ? null
          : String(row.code_agent).trim(),
      affiliations_count: Number(row.affiliations_count ?? 0),
      total_amount: Number(Number(row.total_amount ?? 0).toFixed(2)),
    }));

    res.json({
      success: true,
      data: {
        items,
        total_affiliations: Number(totals?.total_affiliations ?? 0),
        total_agents: Number(totals?.total_agents ?? 0),
        total_amount: Number(Number(totals?.total_amount ?? 0).toFixed(2)),
        limit,
      },
      meta: {
        module: 'negocios.corretaje.agentes',
        source: 'affiliations.total_amount',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NOT NULL',
        },
        currency: 'USD',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/corretaje/agents/sales-by-state
// Tendencia de ventas (SUM total_amount) de afiliaciones ACTIVA
// agrupadas por estado del agente (24 estados de Venezuela).
const VENEZUELA_COUNTRY_ID = 189;

async function getCorretajeAgentsSalesByState(req, res, next) {
  try {
    const [[totals]] = await pool.query(
      `SELECT
        COUNT(af.id) AS total_affiliations,
        COUNT(DISTINCT af.agent_id) AS total_agents,
        COALESCE(SUM(af.total_amount), 0) AS total_amount
       FROM affiliations af
       INNER JOIN agents ag ON ag.id = af.agent_id
       INNER JOIN states s ON s.id = ag.state_id
       WHERE af.agent_id IS NOT NULL
         AND af.status = 'ACTIVA'
         AND s.country_id = ?`,
      [VENEZUELA_COUNTRY_ID]
    );

    const [rows] = await pool.query(
      `SELECT
        s.id AS state_id,
        s.definition AS state,
        COUNT(af.id) AS affiliations_count,
        COALESCE(SUM(af.total_amount), 0) AS total_amount
       FROM states s
       LEFT JOIN agents ag ON ag.state_id = s.id
       LEFT JOIN affiliations af
         ON af.agent_id = ag.id
        AND af.agent_id IS NOT NULL
        AND af.status = 'ACTIVA'
       WHERE s.country_id = ?
       GROUP BY s.id, s.definition
       ORDER BY s.definition ASC`,
      [VENEZUELA_COUNTRY_ID]
    );

    const items = (rows ?? []).map((row) => ({
      state_id: Number(row.state_id),
      state: String(row.state ?? 'Sin estado'),
      affiliations_count: Number(row.affiliations_count ?? 0),
      total_amount: Number(Number(row.total_amount ?? 0).toFixed(2)),
    }));

    const ranked = [...items].sort((a, b) => b.total_amount - a.total_amount);
    const top = ranked[0] ?? null;

    res.json({
      success: true,
      data: {
        items,
        total_affiliations: Number(totals?.total_affiliations ?? 0),
        total_agents: Number(totals?.total_agents ?? 0),
        total_amount: Number(Number(totals?.total_amount ?? 0).toFixed(2)),
        states_count: items.length,
        top_state: top
          ? {
              state_id: top.state_id,
              state: top.state,
              affiliations_count: top.affiliations_count,
              total_amount: top.total_amount,
            }
          : null,
      },
      meta: {
        module: 'negocios.corretaje.agentes',
        source: 'affiliations.total_amount',
        group_by: 'agents.state_id',
        filter: {
          status: 'ACTIVA',
          agent_id: 'NOT NULL',
          country_id: VENEZUELA_COUNTRY_ID,
        },
        currency: 'USD',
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

async function countAgentsRegisteredInRange(agentTypeId, startDate, endExclusiveDate) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS total
     FROM agents
     WHERE agent_type_id = ?
       AND DATE(created_at) >= ?
       AND DATE(created_at) < ?`,
    [agentTypeId, startDate, endExclusiveDate]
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

async function monthlyAgentRegistrationsForYear(agentTypeId, year, throughMonth) {
  const start = `${year}-01-01`;
  const endExclusive = toSqlDate(new Date(year, throughMonth, 1));

  const [rows] = await pool.query(
    `SELECT
      MONTH(created_at) AS month_num,
      COUNT(*) AS total
     FROM agents
     WHERE agent_type_id = ?
       AND DATE(created_at) >= ?
       AND DATE(created_at) < ?
     GROUP BY MONTH(created_at)`,
    [agentTypeId, start, endExclusive]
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

// Endpoint: GET /api/metrics/corretaje/agents/registration-comparison
// Captación SUPERIORES/SUBAGENTES: mes en curso vs mes anterior + serie mensual del año.
async function getCorretajeAgentsRegistrationComparison(req, res, next) {
  try {
    const bounds = monthBounds(new Date());
    const year = bounds.current.year;
    const throughMonth = bounds.current.month;

    const [
      superiorsCurrent,
      superiorsPrevious,
      subagentsCurrent,
      subagentsPrevious,
      superiorsYear,
      subagentsYear,
    ] = await Promise.all([
      countAgentsRegisteredInRange(
        AGENT_TYPE_SUPERIOR,
        bounds.current.start,
        bounds.current.endExclusive
      ),
      countAgentsRegisteredInRange(
        AGENT_TYPE_SUPERIOR,
        bounds.previous.start,
        bounds.previous.endExclusive
      ),
      countAgentsRegisteredInRange(
        AGENT_TYPE_SUBAGENT,
        bounds.current.start,
        bounds.current.endExclusive
      ),
      countAgentsRegisteredInRange(
        AGENT_TYPE_SUBAGENT,
        bounds.previous.start,
        bounds.previous.endExclusive
      ),
      monthlyAgentRegistrationsForYear(AGENT_TYPE_SUPERIOR, year, throughMonth),
      monthlyAgentRegistrationsForYear(AGENT_TYPE_SUBAGENT, year, throughMonth),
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
        superiors: buildComparison(superiorsCurrent, superiorsPrevious),
        subagents: buildComparison(subagentsCurrent, subagentsPrevious),
        year_series: buildYearSeries(year, throughMonth, {
          superiors: superiorsYear,
          subagents: subagentsYear,
        }),
      },
      meta: {
        module: 'negocios.corretaje.agentes',
        source: 'agents',
        date_field: 'created_at',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getCorretajeAgentsMetrics,
  getCorretajeAgentsByState,
  getCorretajeAgentsByActiveAffiliations,
  getCorretajeAgentsByActiveAffiliationAmount,
  getCorretajeAgentsSalesByState,
  getCorretajeAgentsRegistrationComparison,
};
