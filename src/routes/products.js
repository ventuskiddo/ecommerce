'use strict';

const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const productController = require('../controllers/productController');

const router = Router();

router.get('/', asyncHandler(productController.list));

module.exports = router;
