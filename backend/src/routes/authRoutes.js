const express = require('express');
const validate = require('../middleware/validate');
const requireAuth = require('../middleware/requireAuth');
const { registerBody, loginBody } = require('../validators/authValidators');
const authController = require('../controllers/authController');

const router = express.Router();

router.post('/register', validate({ body: registerBody }), authController.register);
router.post('/login', validate({ body: loginBody }), authController.login);
router.post('/logout', authController.logout); // safe to call even when not logged in
router.get('/me', requireAuth, authController.me);

module.exports = router;
