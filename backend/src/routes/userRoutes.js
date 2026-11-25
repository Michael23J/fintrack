const express = require('express');
const validate = require('../middleware/validate');
const { updateProfileBody, changePasswordBody, deleteAccountBody } = require('../validators/userValidators');
const userController = require('../controllers/userController');

const router = express.Router(); // requireAuth is applied in routes/index.js

router.patch('/me', validate({ body: updateProfileBody }), userController.updateProfile);
router.put('/me/password', validate({ body: changePasswordBody }), userController.changePassword);
router.delete('/me', validate({ body: deleteAccountBody }), userController.deleteProfile);

module.exports = router;
