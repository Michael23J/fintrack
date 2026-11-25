const express = require('express');
const validate = require('../middleware/validate');
const { summaryQuery, analyticsQuery } = require('../validators/dashboardValidators');
const dashboardController = require('../controllers/dashboardController');

const router = express.Router();

router.get('/summary', validate({ query: summaryQuery }), dashboardController.summary);
router.get('/analytics', validate({ query: analyticsQuery }), dashboardController.analytics);

module.exports = router;
