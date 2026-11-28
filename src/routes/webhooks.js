'use strict';

const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const verifyCallbackToken = require('../middleware/verifyCallbackToken');
const webhookController = require('../controllers/webhookController');

const router = Router();

router.use(verifyCallbackToken);
router.post('/payments', asyncHandler(webhookController.payments));
router.post('/shipping', asyncHandler(webhookController.shipping));

module.exports = router;
