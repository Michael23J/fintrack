const dashboardService = require('../services/dashboardService');

async function summary(req, res) {
  res.json({ data: await dashboardService.summary(req.user.id, req.validated.query) });
}

async function analytics(req, res) {
  res.json({ data: await dashboardService.analytics(req.user.id, req.validated.query) });
}

module.exports = { summary, analytics };
