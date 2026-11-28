'use strict';

const webhookService = require('../services/webhookService');
const HttpError = require('../utils/HttpError');

function parseEnvelope(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw HttpError.badRequest('Webhook body must be a JSON object');
  }
  const { id, type, data } = body;
  if (typeof id !== 'string' || id === '') throw HttpError.badRequest('id is required');
  if (typeof type !== 'string' || type === '') throw HttpError.badRequest('type is required');
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw HttpError.badRequest('data must be an object');
  }
  return body;
}

function handlerFor(source) {
  return async (req, res) => {
    const envelope = parseEnvelope(req.body);
    const status = await webhookService.processEvent(source, envelope);
    res.status(200).json({ status });
  };
}

module.exports = {
  payments: handlerFor('payment'),
  shipping: handlerFor('shipping'),
};
