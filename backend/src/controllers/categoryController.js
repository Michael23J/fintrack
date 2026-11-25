const categoryService = require('../services/categoryService');
const audit = require('../services/auditService');

async function list(req, res) {
  res.json({ data: await categoryService.list(req.user.id, req.validated.query) });
}

async function create(req, res) {
  const category = await categoryService.create(req.user.id, req.validated.body);
  res.status(201).location(`/api/categories/${category.id}`).json({ data: category });
}

async function rename(req, res) {
  res.json({ data: await categoryService.rename(req.user.id, req.validated.params.id, req.validated.body) });
}

async function remove(req, res) {
  const { id } = req.validated.params;
  await categoryService.remove(req.user.id, id);
  await audit.record('category.delete', { userId: req.user.id, entityType: 'category', entityId: id, req });
  res.status(204).end();
}

module.exports = { list, create, rename, remove };
