// Métricas de afiliaciones (individuales + corporativas).
const { pool } = require('../config/database');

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

// Endpoint: GET /api/metrics/afiliaciones/status-comparison
async function getAfiliacionesStatusComparison(req, res, next) {
  try {
    const bounds = monthBounds(new Date());
    const year = bounds.current.year;
    const throughMonth = bounds.current.month;

    const [currentCounts, previousCounts, yearBuckets] = await Promise.all([
      countAffiliationsInRange(bounds.current.start, bounds.current.endExclusive),
      countAffiliationsInRange(bounds.previous.start, bounds.previous.endExclusive),
      monthlyAffiliationBucketsForYear(year, throughMonth),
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
        individual: buildComparison(currentCounts.individual, previousCounts.individual),
        corporate: buildComparison(currentCounts.corporate, previousCounts.corporate),
        year_series: {
          year,
          labels: MONTH_LABELS_ES.slice(0, throughMonth),
          individual: yearBuckets.individual,
          corporate: yearBuckets.corporate,
        },
      },
      meta: {
        module: 'afiliaciones',
        source: 'affiliations + affiliation_corporates',
        date_field: 'created_at',
        definition: 'Altas de afiliaciones registradas en el periodo (individuales y corporativas)',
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

async function countAffiliationsInRange(startDate, endExclusiveDate) {
  const [[[individualRow]], [[corporateRow]]] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total
       FROM affiliations
       WHERE DATE(created_at) >= ?
         AND DATE(created_at) < ?`,
      [startDate, endExclusiveDate]
    ),
    pool.query(
      `SELECT COUNT(*) AS total
       FROM affiliation_corporates
       WHERE DATE(created_at) >= ?
         AND DATE(created_at) < ?`,
      [startDate, endExclusiveDate]
    ),
  ]);

  return {
    individual: Number(individualRow?.total ?? 0),
    corporate: Number(corporateRow?.total ?? 0),
  };
}

async function monthlyAffiliationBucketsForYear(year, throughMonth) {
  const start = `${year}-01-01`;
  const endExclusive = toSqlDate(new Date(year, throughMonth, 1));

  const [[individualRows], [corporateRows]] = await Promise.all([
    pool.query(
      `SELECT MONTH(created_at) AS month_num, COUNT(*) AS total
       FROM affiliations
       WHERE DATE(created_at) >= ?
         AND DATE(created_at) < ?
       GROUP BY MONTH(created_at)`,
      [start, endExclusive]
    ),
    pool.query(
      `SELECT MONTH(created_at) AS month_num, COUNT(*) AS total
       FROM affiliation_corporates
       WHERE DATE(created_at) >= ?
         AND DATE(created_at) < ?
       GROUP BY MONTH(created_at)`,
      [start, endExclusive]
    ),
  ]);

  const individualByMonth = new Map(
    (individualRows ?? []).map((row) => [Number(row.month_num), Number(row.total ?? 0)])
  );
  const corporateByMonth = new Map(
    (corporateRows ?? []).map((row) => [Number(row.month_num), Number(row.total ?? 0)])
  );

  const individual = [];
  const corporate = [];

  for (let month = 1; month <= throughMonth; month += 1) {
    individual.push(individualByMonth.get(month) ?? 0);
    corporate.push(corporateByMonth.get(month) ?? 0);
  }

  return { individual, corporate };
}

// Endpoint: GET /api/metrics/afiliaciones/by-month?kind=individual|corporate
async function getAfiliacionesByMonth(req, res, next) {
  try {
    const kind = resolveAffiliationKind(req.query.kind);
    if (!kind) {
      return res.status(422).json({
        success: false,
        message: 'El parámetro kind debe ser individual o corporate.',
      });
    }

    const bounds = monthBounds(new Date());
    const year = bounds.current.year;
    const throughMonth = bounds.current.month;
    const values = await monthlyAffiliationValuesForKind(kind, year, throughMonth);
    const total = values.reduce((sum, value) => sum + value, 0);
    const peak = peakFromValues(values);

    res.json({
      success: true,
      data: {
        kind,
        year,
        through_month: throughMonth,
        labels: MONTH_LABELS_ES.slice(0, throughMonth),
        values,
        total,
        peak_month: peak.index >= 0 ? peak.index + 1 : null,
        peak_label: peak.index >= 0 ? MONTH_LABELS_ES[peak.index] : null,
        peak_total: peak.value,
      },
      meta: {
        module: 'afiliaciones',
        source: affiliationTableForKind(kind),
        date_field: 'created_at',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/afiliaciones/by-day?kind=individual|corporate&year=&month=
async function getAfiliacionesByDay(req, res, next) {
  try {
    const kind = resolveAffiliationKind(req.query.kind);
    if (!kind) {
      return res.status(422).json({
        success: false,
        message: 'El parámetro kind debe ser individual o corporate.',
      });
    }

    const now = new Date();
    const year = Number.parseInt(String(req.query.year ?? now.getFullYear()), 10);
    const month = Number.parseInt(String(req.query.month ?? now.getMonth() + 1), 10);

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(422).json({
        success: false,
        message: 'El parámetro year no es válido.',
      });
    }

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(422).json({
        success: false,
        message: 'El parámetro month debe estar entre 1 y 12.',
      });
    }

    const start = toSqlDate(new Date(year, month - 1, 1));
    const endExclusive = toSqlDate(new Date(year, month, 1));
    const daysInMonth = new Date(year, month, 0).getDate();
    const table = affiliationTableForKind(kind);

    const [rows] = await pool.query(
      `SELECT DAY(created_at) AS day_num, COUNT(*) AS total
       FROM ${table}
       WHERE DATE(created_at) >= ?
         AND DATE(created_at) < ?
       GROUP BY DAY(created_at)`,
      [start, endExclusive]
    );

    const byDay = new Map(
      (rows ?? []).map((row) => [Number(row.day_num), Number(row.total ?? 0)])
    );

    const labels = [];
    const values = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      labels.push(String(day).padStart(2, '0'));
      values.push(byDay.get(day) ?? 0);
    }

    const total = values.reduce((sum, value) => sum + value, 0);
    const peak = peakFromValues(values);

    res.json({
      success: true,
      data: {
        kind,
        year,
        month,
        month_label: MONTH_LABELS_ES[month - 1],
        start,
        end_exclusive: endExclusive,
        labels,
        values,
        total,
        peak_day: peak.index >= 0 ? peak.index + 1 : null,
        peak_label: peak.index >= 0 ? labels[peak.index] : null,
        peak_total: peak.value,
      },
      meta: {
        module: 'afiliaciones',
        source: table,
        date_field: 'created_at',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

const TRACKED_PLANS = [
  { plan_id: 1, code: 'TDEC-PL-0001', label: 'Plan Inicial' },
  { plan_id: 2, code: 'TDEC-PL-0002', label: 'Plan Ideal' },
  { plan_id: 3, code: 'TDEC-PL-0003', label: 'Plan Especial' },
];

// Endpoint: GET /api/metrics/afiliaciones/by-plan-month
// Combina afiliaciones individuales + corporativas por plan (Inicial / Ideal / Especial).
async function getAfiliacionesByPlanMonth(req, res, next) {
  try {
    const bounds = monthBounds(new Date());
    const year = bounds.current.year;
    const throughMonth = bounds.current.month;
    const start = `${year}-01-01`;
    const endExclusive = toSqlDate(new Date(year, throughMonth, 1));
    const planIds = TRACKED_PLANS.map((plan) => plan.plan_id);

    const [[individualRows], [corporateRows]] = await Promise.all([
      pool.query(
        `SELECT MONTH(created_at) AS month_num, plan_id, COUNT(*) AS total
         FROM affiliations
         WHERE plan_id IN (?, ?, ?)
           AND DATE(created_at) >= ?
           AND DATE(created_at) < ?
         GROUP BY MONTH(created_at), plan_id`,
        [...planIds, start, endExclusive]
      ),
      pool.query(
        `SELECT MONTH(ac.created_at) AS month_num, acp.plan_id, COUNT(*) AS total
         FROM afilliation_corporate_plans acp
         INNER JOIN affiliation_corporates ac
           ON ac.id = acp.affiliation_corporate_id
         WHERE acp.plan_id IN (?, ?, ?)
           AND DATE(ac.created_at) >= ?
           AND DATE(ac.created_at) < ?
         GROUP BY MONTH(ac.created_at), acp.plan_id`,
        [...planIds, start, endExclusive]
      ),
    ]);

    const seriesByPlan = new Map(
      TRACKED_PLANS.map((plan) => [
        plan.plan_id,
        {
          ...plan,
          values: Array.from({ length: throughMonth }, () => 0),
        },
      ])
    );

    const applyRows = (rows) => {
      (rows ?? []).forEach((row) => {
        const planId = Number(row.plan_id);
        const monthNum = Number(row.month_num);
        const total = Number(row.total ?? 0);
        const series = seriesByPlan.get(planId);

        if (!series || monthNum < 1 || monthNum > throughMonth) {
          return;
        }

        series.values[monthNum - 1] += total;
      });
    };

    applyRows(individualRows);
    applyRows(corporateRows);

    const plans = TRACKED_PLANS.map((plan) => {
      const series = seriesByPlan.get(plan.plan_id);
      const values = series?.values ?? Array.from({ length: throughMonth }, () => 0);
      const total = values.reduce((sum, value) => sum + value, 0);

      return {
        plan_id: plan.plan_id,
        code: plan.code,
        label: plan.label,
        values,
        total,
      };
    });

    const ranked = [...plans].sort((left, right) => {
      if (right.total !== left.total) {
        return right.total - left.total;
      }

      return left.plan_id - right.plan_id;
    });

    const mostDemanded = ranked[0] ?? null;
    const leastDemanded = ranked[ranked.length - 1] ?? null;
    const grandTotal = plans.reduce((sum, plan) => sum + plan.total, 0);

    res.json({
      success: true,
      data: {
        scope: 'combined',
        year,
        through_month: throughMonth,
        labels: MONTH_LABELS_ES.slice(0, throughMonth),
        plans,
        total: grandTotal,
        most_demanded: mostDemanded
          ? {
              plan_id: mostDemanded.plan_id,
              label: mostDemanded.label,
              total: mostDemanded.total,
            }
          : null,
        least_demanded: leastDemanded
          ? {
              plan_id: leastDemanded.plan_id,
              label: leastDemanded.label,
              total: leastDemanded.total,
            }
          : null,
      },
      meta: {
        module: 'afiliaciones',
        individual_source: 'affiliations.plan_id',
        corporate_source: 'afilliation_corporate_plans.plan_id',
        date_field: 'created_at',
        plan_ids: planIds,
        definition:
          'Demanda mensual del año en curso: afiliaciones individuales + planes corporativos (Inicial, Ideal, Especial)',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/afiliaciones/by-plan-amount?kind=individual|corporate
// Stock ACTIVA: total US$ (cuota del periodo) por Plan Inicial / Ideal / Especial.
async function getAfiliacionesByPlanAmount(req, res, next) {
  try {
    const kind = resolveAffiliationKind(req.query.kind);
    if (!kind) {
      return res.status(422).json({
        success: false,
        message: 'El parámetro kind debe ser individual o corporate.',
      });
    }

    const plans = await fetchPlanAmountsForKind(kind);
    const totalAmount = Number(
      plans.reduce((sum, plan) => sum + plan.amount, 0).toFixed(2)
    );
    const totalCount = plans.reduce((sum, plan) => sum + plan.count, 0);
    const ranked = [...plans].sort((left, right) => {
      if (right.amount !== left.amount) {
        return right.amount - left.amount;
      }

      return left.plan_id - right.plan_id;
    });

    res.json({
      success: true,
      data: {
        kind,
        currency: 'USD',
        scope: 'active_stock',
        plans,
        total_amount: totalAmount,
        total_count: totalCount,
        top_plan: ranked[0]
          ? {
              plan_id: ranked[0].plan_id,
              label: ranked[0].label,
              amount: ranked[0].amount,
            }
          : null,
      },
      meta: {
        module: 'afiliaciones',
        status: 'ACTIVA',
        amount_field: kind === 'individual' ? 'affiliations.total_amount' : 'afilliation_corporate_plans.period_subtotal',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

// Endpoint: GET /api/metrics/afiliaciones/by-plan-amount-combined
// Stock ACTIVA: US$ por plan × tipo (individual / corporativa) en un solo payload.
async function getAfiliacionesByPlanAmountCombined(req, res, next) {
  try {
    const [individualPlans, corporatePlans] = await Promise.all([
      fetchPlanAmountsForKind('individual'),
      fetchPlanAmountsForKind('corporate'),
    ]);

    const kindMeta = {
      individual: { key: 'individual', label: 'Individual', short_label: 'Ind.' },
      corporate: { key: 'corporate', label: 'Corporativa', short_label: 'Corp.' },
    };

    const segments = [];
    for (const kind of ['individual', 'corporate']) {
      const plans = kind === 'individual' ? individualPlans : corporatePlans;
      const meta = kindMeta[kind];

      for (const plan of plans) {
        const planShort = String(plan.label || 'Plan')
          .replace(/^Plan\s+/i, '')
          .trim();

        segments.push({
          kind: meta.key,
          kind_label: meta.label,
          plan_id: plan.plan_id,
          code: plan.code,
          plan_label: plan.label,
          label: `${meta.short_label} ${planShort}`,
          amount: plan.amount,
          count: plan.count,
        });
      }
    }

    const sumAmount = (plans) =>
      Number(plans.reduce((sum, plan) => sum + plan.amount, 0).toFixed(2));
    const sumCount = (plans) => plans.reduce((sum, plan) => sum + plan.count, 0);

    const byKind = {
      individual: {
        total_amount: sumAmount(individualPlans),
        total_count: sumCount(individualPlans),
      },
      corporate: {
        total_amount: sumAmount(corporatePlans),
        total_count: sumCount(corporatePlans),
      },
    };

    const totalAmount = Number(
      (byKind.individual.total_amount + byKind.corporate.total_amount).toFixed(2)
    );
    const totalCount = byKind.individual.total_count + byKind.corporate.total_count;

    const ranked = [...segments].sort((left, right) => {
      if (right.amount !== left.amount) {
        return right.amount - left.amount;
      }

      return String(left.label).localeCompare(String(right.label), 'es');
    });

    res.json({
      success: true,
      data: {
        currency: 'USD',
        scope: 'active_stock',
        segments,
        by_kind: byKind,
        total_amount: totalAmount,
        total_count: totalCount,
        top_segment: ranked[0]
          ? {
              kind: ranked[0].kind,
              kind_label: ranked[0].kind_label,
              plan_id: ranked[0].plan_id,
              plan_label: ranked[0].plan_label,
              label: ranked[0].label,
              amount: ranked[0].amount,
            }
          : null,
      },
      meta: {
        module: 'afiliaciones',
        status: 'ACTIVA',
        definition:
          'Total US$ activo por plan, separado en individual y corporativa (Inicial, Ideal, Especial)',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

async function fetchPlanAmountsForKind(kind) {
  const planIds = TRACKED_PLANS.map((plan) => plan.plan_id);
  const amountByPlan = new Map(TRACKED_PLANS.map((plan) => [plan.plan_id, 0]));
  const countByPlan = new Map(TRACKED_PLANS.map((plan) => [plan.plan_id, 0]));

  if (kind === 'individual') {
    const [rows] = await pool.query(
      `SELECT plan_id,
              COUNT(*) AS affiliations_count,
              COALESCE(SUM(total_amount), 0) AS total_amount
       FROM affiliations
       WHERE status = 'ACTIVA'
         AND plan_id IN (?, ?, ?)
       GROUP BY plan_id`,
      planIds
    );

    (rows ?? []).forEach((row) => {
      const planId = Number(row.plan_id);
      if (!amountByPlan.has(planId)) {
        return;
      }
      amountByPlan.set(planId, Number(row.total_amount ?? 0));
      countByPlan.set(planId, Number(row.affiliations_count ?? 0));
    });
  } else {
    const [rows] = await pool.query(
      `SELECT acp.plan_id,
              COUNT(*) AS affiliations_count,
              COALESCE(SUM(
                CASE COALESCE(acp.payment_frequency, ac.payment_frequency)
                  WHEN 'ANUAL' THEN acp.subtotal_anual
                  WHEN 'SEMESTRAL' THEN acp.subtotal_biannual
                  WHEN 'TRIMESTRAL' THEN acp.subtotal_quarterly
                  WHEN 'MENSUAL' THEN COALESCE(acp.subtotal_monthly, acp.subtotal_anual / 12)
                  ELSE acp.subtotal_anual
                END
              ), 0) AS total_amount
       FROM afilliation_corporate_plans acp
       INNER JOIN affiliation_corporates ac
         ON ac.id = acp.affiliation_corporate_id
       WHERE ac.status = 'ACTIVA'
         AND acp.plan_id IN (?, ?, ?)
       GROUP BY acp.plan_id`,
      planIds
    );

    (rows ?? []).forEach((row) => {
      const planId = Number(row.plan_id);
      if (!amountByPlan.has(planId)) {
        return;
      }
      amountByPlan.set(planId, Number(row.total_amount ?? 0));
      countByPlan.set(planId, Number(row.affiliations_count ?? 0));
    });
  }

  return TRACKED_PLANS.map((plan) => {
    const amount = Number(Number(amountByPlan.get(plan.plan_id) ?? 0).toFixed(2));
    const count = countByPlan.get(plan.plan_id) ?? 0;

    return {
      plan_id: plan.plan_id,
      code: plan.code,
      label: plan.label,
      amount,
      count,
    };
  });
}

function resolveAffiliationKind(rawKind) {
  const kind = String(rawKind ?? '')
    .trim()
    .toLowerCase();

  if (kind === 'individual' || kind === 'corporate') {
    return kind;
  }

  return null;
}

function affiliationTableForKind(kind) {
  return kind === 'corporate' ? 'affiliation_corporates' : 'affiliations';
}

async function monthlyAffiliationValuesForKind(kind, year, throughMonth) {
  const buckets = await monthlyAffiliationBucketsForYear(year, throughMonth);

  return kind === 'corporate' ? buckets.corporate : buckets.individual;
}

function peakFromValues(values) {
  let peakIndex = -1;
  let peakValue = 0;

  values.forEach((value, index) => {
    if (value > peakValue) {
      peakValue = value;
      peakIndex = index;
    }
  });

  return { index: peakIndex, value: peakValue };
}

// Endpoint: GET /api/metrics/afiliaciones/by-state
// Stock ACTIVA: total de afiliaciones individuales + corporativas por estado.
async function getAfiliacionesByState(req, res, next) {
  try {
    const limitRaw = Number.parseInt(String(req.query.limit ?? 8), 10);
    const limit = Number.isInteger(limitRaw)
      ? Math.min(Math.max(limitRaw, 3), 20)
      : 8;

    const [rows] = await pool.query(
      `SELECT
         x.state_id,
         COALESCE(s.definition, 'Sin estado') AS state,
         SUM(x.affiliations_count) AS total
       FROM (
         SELECT
           state_id_ti AS state_id,
           COUNT(*) AS affiliations_count
         FROM affiliations
         WHERE status = 'ACTIVA'
         GROUP BY state_id_ti

         UNION ALL

         SELECT
           state_id AS state_id,
           COUNT(*) AS affiliations_count
         FROM affiliation_corporates
         WHERE status = 'ACTIVA'
         GROUP BY state_id
       ) x
       LEFT JOIN states s ON s.id = x.state_id
       GROUP BY x.state_id, COALESCE(s.definition, 'Sin estado')
       ORDER BY total DESC, state ASC`
    );

    const allStates = (rows ?? []).map((row) => ({
      state_id:
        row.state_id === null || row.state_id === undefined
          ? null
          : Number(row.state_id),
      label: String(row.state || 'Sin estado'),
      count: Number(row.total ?? 0),
      is_other: false,
    }));

    const totalCount = allStates.reduce((sum, item) => sum + item.count, 0);
    const topStates = allStates.slice(0, limit);
    const rest = allStates.slice(limit);
    const othersCount = rest.reduce((sum, item) => sum + item.count, 0);

    const states = [...topStates];
    if (othersCount > 0) {
      states.push({
        state_id: null,
        label: 'Otros',
        count: othersCount,
        is_other: true,
      });
    }

    const topState = allStates[0]
      ? {
          state_id: allStates[0].state_id,
          label: allStates[0].label,
          count: allStates[0].count,
        }
      : null;

    res.json({
      success: true,
      data: {
        scope: 'active_stock',
        metric: 'count',
        states,
        total_count: totalCount,
        states_count: allStates.length,
        states_shown: topStates.length,
        others_count: othersCount,
        top_state: topState,
      },
      meta: {
        module: 'afiliaciones',
        status: 'ACTIVA',
        individual_source: 'affiliations.state_id_ti',
        corporate_source: 'affiliation_corporates.state_id',
        limit,
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAfiliacionesStatusComparison,
  getAfiliacionesByMonth,
  getAfiliacionesByDay,
  getAfiliacionesByPlanMonth,
  getAfiliacionesByPlanAmount,
  getAfiliacionesByPlanAmountCombined,
  getAfiliacionesByState,
};
