'use strict';

const { Router } = require('express');
const productRoutes = require('./products');
const orderRoutes = require('./orders');
const webhookRoutes = require('./webhooks');

const router = Router();

router.get('/health', (req, res) => res.status(200).json({ ok: true }));
router.use('/products', productRoutes);
router.use('/orders', orderRoutes);
router.use('/webhooks', webhookRoutes);

module.exports = router;
