const transactionService = require('../services/transactionService');
const audit = require('../services/auditService');
const { toCsv } = require('../utils/csv');
const { todayUtc } = require('../utils/dates');

async function list(req, res) {
  const { items, meta } = await transactionService.list(req.user.id, req.validated.query);
  res.json({ data: items, meta });
}

// Columns of the exported file. Amounts stay the exact strings from PostgreSQL ("45000.00").
const CSV_COLUMNS = [
  { header: 'Date', value: (tx) => tx.occurredOn },
  { header: 'Type', value: (tx) => tx.type },
  { header: 'Amount', value: (tx) => tx.amount },
  { header: 'Currency', value: (tx) => tx.currency },
  { header: 'Account', value: (tx) => tx.account.name },
  { header: 'Category', value: (tx) => tx.category.name },
  { header: 'Description', value: (tx) => tx.description },
];

// The only endpoint that answers with CSV instead of JSON; errors are still JSON.
async function exportCsv(req, res) {
  const items = await transactionService.listForExport(req.user.id, req.validated.query);
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="fintrack-transactions-${todayUtc()}.csv"`,
  });
  res.send(toCsv(CSV_COLUMNS, items));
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

module.exports = {
  list, exportCsv, get, create, update, remove,
};
