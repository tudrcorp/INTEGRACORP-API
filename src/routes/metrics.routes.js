// Rutas de métricas/KPI para el panel INTEGRACORP Metrics.
const { Router } = require('express');
const {
  getCorretajeAgentsMetrics,
  getCorretajeAgentsByState,
  getCorretajeAgentsByActiveAffiliations,
  getCorretajeAgentsByActiveAffiliationAmount,
  getCorretajeAgentsSalesByState,
  getCorretajeAgentsRegistrationComparison,
} = require('../controllers/metrics.corretajeAgents.controller');
const {
  getCorretajeAgenciesMetrics,
  getCorretajeAgenciesRegistrationComparison,
  getCorretajeAgenciesByState,
  getCorretajeAgenciesByActiveAffiliations,
  getCorretajeAgenciesByActiveCorporateAffiliations,
  getCorretajeAgenciesByActiveAffiliationsByAgency,
  getCorretajeAgenciesByActiveCorporateAffiliationsByAgency,
  getCorretajeAgenciesByActiveAffiliationAmount,
} = require('../controllers/metrics.corretajeAgencies.controller');
const {
  getCotizacionesStatusComparison,
  getCotizacionesByAgent,
  getCotizacionesByAgency,
} = require('../controllers/metrics.cotizaciones.controller');
const {
  getAfiliacionesStatusComparison,
  getAfiliacionesByMonth,
  getAfiliacionesByDay,
  getAfiliacionesByPlanMonth,
  getAfiliacionesByPlanAmount,
  getAfiliacionesByPlanAmountCombined,
  getAfiliacionesByState,
} = require('../controllers/metrics.afiliaciones.controller');
const {
  getVenezuelaByState,
} = require('../controllers/metrics.dashboard.controller');
const {
  getAdministracionSalesComparison,
} = require('../controllers/metrics.administracion.controller');

const router = Router();

router.get('/dashboard/venezuela-by-state', getVenezuelaByState);
router.get('/administracion/sales-comparison', getAdministracionSalesComparison);

router.get('/corretaje/agents', getCorretajeAgentsMetrics);
router.get('/corretaje/agents/by-state', getCorretajeAgentsByState);
router.get(
  '/corretaje/agents/by-active-affiliations',
  getCorretajeAgentsByActiveAffiliations
);
router.get(
  '/corretaje/agents/by-active-affiliation-amount',
  getCorretajeAgentsByActiveAffiliationAmount
);
router.get('/corretaje/agents/sales-by-state', getCorretajeAgentsSalesByState);
router.get(
  '/corretaje/agents/registration-comparison',
  getCorretajeAgentsRegistrationComparison
);
router.get('/corretaje/agencies', getCorretajeAgenciesMetrics);
router.get(
  '/corretaje/agencies/registration-comparison',
  getCorretajeAgenciesRegistrationComparison
);
router.get('/corretaje/agencies/by-state', getCorretajeAgenciesByState);
router.get(
  '/corretaje/agencies/by-active-affiliations',
  getCorretajeAgenciesByActiveAffiliations
);
router.get(
  '/corretaje/agencies/by-active-affiliations/by-agency',
  getCorretajeAgenciesByActiveAffiliationsByAgency
);
router.get(
  '/corretaje/agencies/by-active-corporate-affiliations',
  getCorretajeAgenciesByActiveCorporateAffiliations
);
router.get(
  '/corretaje/agencies/by-active-corporate-affiliations/by-agency',
  getCorretajeAgenciesByActiveCorporateAffiliationsByAgency
);
router.get(
  '/corretaje/agencies/by-active-affiliation-amount',
  getCorretajeAgenciesByActiveAffiliationAmount
);
router.get(
  '/cotizaciones/status-comparison',
  getCotizacionesStatusComparison
);
router.get('/cotizaciones/by-agent', getCotizacionesByAgent);
router.get('/cotizaciones/by-agency', getCotizacionesByAgency);
router.get(
  '/afiliaciones/status-comparison',
  getAfiliacionesStatusComparison
);
router.get('/afiliaciones/by-month', getAfiliacionesByMonth);
router.get('/afiliaciones/by-day', getAfiliacionesByDay);
router.get('/afiliaciones/by-plan-month', getAfiliacionesByPlanMonth);
router.get('/afiliaciones/by-plan-amount', getAfiliacionesByPlanAmount);
router.get('/afiliaciones/by-plan-amount-combined', getAfiliacionesByPlanAmountCombined);
router.get('/afiliaciones/by-state', getAfiliacionesByState);

module.exports = router;
