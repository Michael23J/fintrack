const express = require('express');
const validate = require('../middleware/validate');
const { idParam } = require('../validators/common');
const { listAccountsQuery, createAccountBody, updateAccountBody } = require('../validators/accountValidators');
const accountController = require('../controllers/accountController');

const router = express.Router();

router.get('/', validate({ query: listAccountsQuery }), accountController.list);
router.post('/', validate({ body: createAccountBody }), accountController.create);
router.get('/:id', validate({ params: idParam }), accountController.get);
router.patch('/:id', validate({ params: idParam, body: updateAccountBody }), accountController.update);
router.delete('/:id', validate({ params: idParam }), accountController.remove);

module.exports = router;
