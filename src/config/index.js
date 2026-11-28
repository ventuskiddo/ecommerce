'use strict';

require('dotenv').config();

const isTest = process.env.NODE_ENV === 'test';

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  databaseUrl: isTest
    ? process.env.TEST_DATABASE_URL || 'postgres://shop:shop@localhost:5432/shop_test'
    : process.env.DATABASE_URL || 'postgres://shop:shop@localhost:5432/shop',
  poolMax: Number(process.env.PG_POOL_MAX || 20),
  webhookCallbackToken: process.env.WEBHOOK_CALLBACK_TOKEN || 'dev-webhook-token-local',
};

module.exports = config;
