const express = require('express');
const validate = require('../middleware/validate');
const { idParam } = require('../validators/common');
const {
  listTransactionsQuery, createTransactionBody, updateTransactionBody,
} = require('../validators/transactionValidators');
const transactionController = require('../controllers/transactionController');

const router = express.Router();

router.get('/', validate({ query: listTransactionsQuery }), transactionController.list);
router.post('/', validate({ body: createTransactionBody }), transactionController.create);
router.get('/:id', validate({ params: idParam }), transactionController.get);
router.patch('/:id', validate({ params: idParam, body: updateTransactionBody }), transactionController.update);
router.delete('/:id', validate({ params: idParam }), transactionController.remove);

module.exports = router;
