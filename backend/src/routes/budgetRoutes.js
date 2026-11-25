const express = require('express');
const validate = require('../middleware/validate');
const { idParam } = require('../validators/common');
const { listBudgetsQuery, createBudgetBody, updateBudgetBody } = require('../validators/budgetValidators');
const budgetController = require('../controllers/budgetController');

const router = express.Router();

router.get('/', validate({ query: listBudgetsQuery }), budgetController.list);
router.post('/', validate({ body: createBudgetBody }), budgetController.create);
router.get('/:id', validate({ params: idParam }), budgetController.get);
router.patch('/:id', validate({ params: idParam, body: updateBudgetBody }), budgetController.update);
router.delete('/:id', validate({ params: idParam }), budgetController.remove);

module.exports = router;
