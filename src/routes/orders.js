'use strict';

const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const orderController = require('../controllers/orderController');

const router = Router();

router.post('/', asyncHandler(orderController.create));
router.get('/', asyncHandler(orderController.list));
router.get('/:orderNo', asyncHandler(orderController.show));

module.exports = router;
