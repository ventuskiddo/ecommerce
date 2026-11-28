'use strict';

const config = require('../config');

function notFoundHandler(req, res) {
  res.status(404).json({ error: 'Route not found' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Malformed JSON body from express.json()
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body' });
  }

  const status = err.status || 500;
  if (status >= 500 && config.env !== 'test') {
    console.error(err);
  }

  const body = { error: status >= 500 ? 'Internal server error' : err.message };
  if (err.details !== undefined && status < 500) body.details = err.details;
  return res.status(status).json(body);
}

module.exports = { errorHandler, notFoundHandler };
