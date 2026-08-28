// Rutas de recordatorios del paciente.
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const remindersController = require('../controllers/remindersController');
const { requireAuth } = require('../middleware/auth');
const { noStore } = require('../middleware/cacheHeaders');

const router = Router();

router.use(requireAuth, noStore);

// GET /api/reminders
router.get('/', asyncHandler(remindersController.index));
// POST /api/reminders
router.post('/', asyncHandler(remindersController.store));
// PUT /api/reminders/:id
router.put('/:id', asyncHandler(remindersController.update));
// PATCH /api/reminders/:id/toggle
router.patch('/:id/toggle', asyncHandler(remindersController.toggle));
// DELETE /api/reminders/:id
router.delete('/:id', asyncHandler(remindersController.destroy));

module.exports = router;
