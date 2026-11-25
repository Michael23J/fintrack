const healthService = require('../services/healthService');

// Used by Render (and by us) to check the app is up AND can reach the database.
// Like every controller it only deals with HTTP; the database check lives in the
// service/repository layers (defect D-02, Phase 7: it used to query the pool directly).
async function health(req, res) {
  if (await healthService.isDatabaseReachable()) {
    res.json({ status: 'ok', database: 'ok', time: new Date().toISOString() });
  } else {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
}

module.exports = { health };
