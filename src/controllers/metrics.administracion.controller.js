// Métricas de Administración: ventas USD / VES (tabla sales).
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

function toSqlDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function monthBounds(baseDate = new Date()) {
  const currentStart = new Date(baseDate.getFullYear(), baseDate.getMonth(), 1);
  const nextStart = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 1);
  const previousStart = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 1);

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
      endExclusive: toSqlDate(currentStart),
    },
  };
}

function buildMoneyComparison(currentRaw, previousRaw) {
  const current = Number(Number(currentRaw ?? 0).toFixed(2));
  const previous = Number(Number(previousRaw ?? 0).toFixed(2));
  const delta = Number((current - previous).toFixed(2));
  const previousWasZero = previous === 0;

  let percentChange = 0;
  let trend = 'flat';

  if (previousWasZero && current > 0) {
    percentChange = 100;
    trend = 'up';
  } else if (previousWasZero && current === 0) {
    percentChange = 0;
    trend = 'flat';
  } else if (previous > 0 && current === 0) {
    percentChange = -100;
    trend = 'down';
  } else if (previous > 0) {
    percentChange = Number((((current - previous) / previous) * 100).toFixed(1));
    if (percentChange > 0) {
      trend = 'up';
    } else if (percentChange < 0) {
      trend = 'down';
    } else {
      trend = 'flat';
    }
  }

  return {
    current,
    previous,
    delta,
    percent_change: percentChange,
    trend,
    previous_was_zero: previousWasZero,
  };
}

async function sumSalesInRange(startDate, endExclusiveDate) {
  const [[row]] = await pool.query(
    `SELECT
       COALESCE(SUM(total_amount), 0) AS total_usd,
       COALESCE(SUM(pay_amount_ves), 0) AS total_ves
     FROM sales
     WHERE is_payment_link = 0
       AND DATE(created_at) >= ?
       AND DATE(created_at) < ?`,
    [startDate, endExclusiveDate]
  );

  return {
    usd: Number(Number(row?.total_usd ?? 0).toFixed(2)),
    ves: Number(Number(row?.total_ves ?? 0).toFixed(2)),
  };
}

async function monthlySalesBucketsForYear(year, throughMonth) {
  const start = `${year}-01-01`;
  const endExclusive = toSqlDate(new Date(year, throughMonth, 1));

  const [rows] = await pool.query(
    `SELECT
       MONTH(created_at) AS month_num,
       COALESCE(SUM(total_amount), 0) AS total_usd,
       COALESCE(SUM(pay_amount_ves), 0) AS total_ves
     FROM sales
     WHERE is_payment_link = 0
       AND DATE(created_at) >= ?
       AND DATE(created_at) < ?
     GROUP BY MONTH(created_at)`,
    [start, endExclusive]
  );

  const byMonth = new Map(
    (rows ?? []).map((row) => [
      Number(row.month_num),
      {
        usd: Number(Number(row.total_usd ?? 0).toFixed(2)),
        ves: Number(Number(row.total_ves ?? 0).toFixed(2)),
      },
    ])
  );

  const usd = [];
  const ves = [];
  for (let month = 1; month <= throughMonth; month += 1) {
    const bucket = byMonth.get(month) ?? { usd: 0, ves: 0 };
    usd.push(bucket.usd);
    ves.push(bucket.ves);
  }

  return { usd, ves };
}

// Endpoint: GET /api/metrics/administracion/sales-comparison
async function getAdministracionSalesComparison(req, res, next) {
  try {
    const bounds = monthBounds(new Date());
    const year = bounds.current.year;
    const throughMonth = bounds.current.month;

    const [currentTotals, previousTotals, yearBuckets] = await Promise.all([
      sumSalesInRange(bounds.current.start, bounds.current.endExclusive),
      sumSalesInRange(bounds.previous.start, bounds.previous.endExclusive),
      monthlySalesBucketsForYear(year, throughMonth),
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
        usd: buildMoneyComparison(currentTotals.usd, previousTotals.usd),
        ves: buildMoneyComparison(currentTotals.ves, previousTotals.ves),
        year_series: {
          year,
          labels: MONTH_LABELS_ES.slice(0, throughMonth),
          usd: yearBuckets.usd,
          ves: yearBuckets.ves,
        },
      },
      meta: {
        module: 'administracion',
        source: 'sales',
        date_field: 'created_at',
        filter: { is_payment_link: false },
        usd_field: 'total_amount',
        ves_field: 'pay_amount_ves',
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAdministracionSalesComparison,
};
