const budgetService = require('../services/budgetService');
const audit = require('../services/auditService');

async function list(req, res) {
  const { month, items } = await budgetService.list(req.user.id, req.validated.query);
  res.json({ data: items, meta: { month } });
}

async function get(req, res) {
  res.json({ data: await budgetService.get(req.user.id, req.validated.params.id) });
}

async function create(req, res) {
  const budget = await budgetService.create(req.user.id, req.validated.body);
  res.status(201).location(`/api/budgets/${budget.id}`).json({ data: budget });
}

async function update(req, res) {
  res.json({ data: await budgetService.update(req.user.id, req.validated.params.id, req.validated.body) });
}

async function remove(req, res) {
  const { id } = req.validated.params;
  await budgetService.remove(req.user.id, id);
  await audit.record('budget.delete', { userId: req.user.id, entityType: 'budget', entityId: id, req });
  res.status(204).end();
}

module.exports = { list, get, create, update, remove };
