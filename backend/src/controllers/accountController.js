const accountService = require('../services/accountService');
const audit = require('../services/auditService');

async function list(req, res) {
  res.json({ data: await accountService.list(req.user.id, req.validated.query) });
}

async function get(req, res) {
  res.json({ data: await accountService.get(req.user.id, req.validated.params.id) });
}

async function create(req, res) {
  const account = await accountService.create(req.user.id, req.validated.body);
  res.status(201).location(`/api/accounts/${account.id}`).json({ data: account });
}

async function update(req, res) {
  res.json({ data: await accountService.update(req.user.id, req.validated.params.id, req.validated.body) });
}

async function remove(req, res) {
  const { id } = req.validated.params;
  await accountService.remove(req.user.id, id);
  await audit.record('account.delete', { userId: req.user.id, entityType: 'account', entityId: id, req });
  res.status(204).end();
}

module.exports = { list, get, create, update, remove };
