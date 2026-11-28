'use strict';

const crypto = require('crypto');
const config = require('../config');
const HttpError = require('../utils/HttpError');

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/**
 * Providers authenticate webhook calls with a shared x-callback-token header.
 */
function verifyCallbackToken(req, res, next) {
  const token = req.get('x-callback-token');
  if (!token || !safeEqual(token, config.webhookCallbackToken)) {
    return next(HttpError.unauthorized('Invalid callback token'));
  }
  return next();
}

module.exports = verifyCallbackToken;
