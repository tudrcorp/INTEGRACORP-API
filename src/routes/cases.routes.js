// Lista ligera de casos (selector de upload).
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const documentsController = require('../controllers/documentsController');
const { requireAuth } = require('../middleware/auth');
const { privateCache } = require('../middleware/cacheHeaders');

const router = Router();

// GET /api/cases
router.get('/', requireAuth, privateCache(30), asyncHandler(documentsController.cases));

module.exports = router;
