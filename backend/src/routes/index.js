// All API routes, mounted under /api in app.js.
// Public routes come first; everything after requireAuth needs a logged-in session.
const express = require('express');
const requireAuth = require('../middleware/requireAuth');
const { health } = require('../controllers/healthController');

const router = express.Router();

router.get('/health', health);
router.use('/auth', require('./authRoutes'));

router.use('/users', requireAuth, require('./userRoutes'));
router.use('/accounts', requireAuth, require('./accountRoutes'));
router.use('/categories', requireAuth, require('./categoryRoutes'));
router.use('/transactions', requireAuth, require('./transactionRoutes'));
router.use('/budgets', requireAuth, require('./budgetRoutes'));
router.use('/dashboard', requireAuth, require('./dashboardRoutes'));

module.exports = router;
