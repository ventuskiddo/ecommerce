'use strict';

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgres://shop:shop@localhost:5432/shop_test';
process.env.WEBHOOK_CALLBACK_TOKEN = process.env.WEBHOOK_CALLBACK_TOKEN || 'test-webhook-token';
