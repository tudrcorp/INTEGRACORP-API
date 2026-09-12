// Router principal de la API bajo /api.
const { Router } = require('express');
const { requireApiKey } = require('../middleware/apiKey');

const healthRoutes = require('./health.routes');
const endpointsRoutes = require('./endpoints.routes');
const metricsRoutes = require('./metrics.routes');
const emailRoutes = require('./email.routes');
const {
  handleMailchimpWebhook,
  handleMailchimpWebhookGet,
} = require('../controllers/email.controller');
const notificationsRoutes = require('./notifications.routes');
const affiliatesRoutes = require('./affiliates.routes');
const affiliateCorporatesRoutes = require('./affiliateCorporates.routes');
const agenciesRoutes = require('./agencies.routes');
const agentsRoutes = require('./agents.routes');
const rrhhColaboradoresRoutes = require('./rrhhColaboradores.routes');
const telemedicineDoctorsRoutes = require('./telemedicineDoctors.routes');
const suppliersRoutes = require('./suppliers.routes');
const doctorNursesRoutes = require('./doctorNurses.routes');
const travelAgenciesRoutes = require('./travelAgencies.routes');
const travelAgentsRoutes = require('./travelAgents.routes');

// Portal del Paciente (mismas URLs que portal-paciente-api)
const authRoutes = require('./auth.routes');
const profileRoutes = require('./profile.routes');
const clinicalHistoryRoutes = require('./clinicalHistory.routes');
const documentsRoutes = require('./documents.routes');
const casesRoutes = require('./cases.routes');
const remindersRoutes = require('./reminders.routes');
const appointmentsRoutes = require('./appointments.routes');
const helpRoutes = require('./help.routes');

const router = Router();

// Públicos
router.use('/health', healthRoutes);
router.get('/emails/mailchimp/webhook', handleMailchimpWebhookGet);
router.post('/emails/mailchimp/webhook', handleMailchimpWebhook);

// Internos: requieren X-API-Key
router.use('/endpoints', requireApiKey, endpointsRoutes);
router.use('/metrics', requireApiKey, metricsRoutes);
router.use('/emails', requireApiKey, emailRoutes);
router.use('/notifications', requireApiKey, notificationsRoutes);
router.use('/affiliates', requireApiKey, affiliatesRoutes);
router.use('/affiliate-corporates', requireApiKey, affiliateCorporatesRoutes);
router.use('/agencies', requireApiKey, agenciesRoutes);
router.use('/agents', requireApiKey, agentsRoutes);
router.use('/rrhh-colaboradores', requireApiKey, rrhhColaboradoresRoutes);
router.use('/telemedicine-doctors', requireApiKey, telemedicineDoctorsRoutes);
router.use('/suppliers', requireApiKey, suppliersRoutes);
router.use('/doctor-nurses', requireApiKey, doctorNursesRoutes);
router.use('/travel-agencies', requireApiKey, travelAgenciesRoutes);
router.use('/travel-agents', requireApiKey, travelAgentsRoutes);

// Portal paciente: JWT en rutas protegidas (login público con rate limit propio)
router.use('/auth', authRoutes);
router.use('/me', profileRoutes);
router.use('/clinical-history', clinicalHistoryRoutes);
router.use('/documents', documentsRoutes);
router.use('/cases', casesRoutes);
router.use('/reminders', remindersRoutes);
router.use('/appointments', appointmentsRoutes);
router.use('/help', helpRoutes);

module.exports = router;
