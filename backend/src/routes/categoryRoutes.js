const express = require('express');
const validate = require('../middleware/validate');
const { idParam } = require('../validators/common');
const { listCategoriesQuery, createCategoryBody, updateCategoryBody } = require('../validators/categoryValidators');
const categoryController = require('../controllers/categoryController');

const router = express.Router();

router.get('/', validate({ query: listCategoriesQuery }), categoryController.list);
router.post('/', validate({ body: createCategoryBody }), categoryController.create);
router.patch('/:id', validate({ params: idParam, body: updateCategoryBody }), categoryController.rename);
router.delete('/:id', validate({ params: idParam }), categoryController.remove);

module.exports = router;
