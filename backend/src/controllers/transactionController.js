const transactionService = require('../services/transactionService');
const audit = require('../services/auditService');

async function list(req, res) {
  const { items, meta } = await transactionService.list(req.user.id, req.validated.query);
  res.json({ data: items, meta });
}

async function get(req, res) {
  res.json({ data: await transactionService.get(req.user.id, req.validated.params.id) });
}

async function create(req, res) {
  const transaction = await transactionService.create(req.user.id, req.validated.body);
  res.status(201).location(`/api/transactions/${transaction.id}`).json({ data: transaction });
}

async function update(req, res) {
  res.json({ data: await transactionService.update(req.user.id, req.validated.params.id, req.validated.body) });
}

async function remove(req, res) {
  const { id } = req.validated.params;
  await transactionService.remove(req.user.id, id);
  await audit.record('transaction.delete', { userId: req.user.id, entityType: 'transaction', entityId: id, req });
  res.status(204).end();
}

module.exports = { list, get, create, update, remove };
