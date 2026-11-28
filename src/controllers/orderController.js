'use strict';

const orderService = require('../services/orderService');
const HttpError = require('../utils/HttpError');

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

function isPositiveInt(value) {
  return Number.isInteger(value) && value > 0;
}

function parseCheckoutBody(body) {
  if (!body || typeof body !== 'object') throw HttpError.badRequest('Request body is required');

  const { customerId, items } = body;
  if (!isPositiveInt(customerId)) throw HttpError.badRequest('customerId must be a positive integer');
  if (!Array.isArray(items) || items.length === 0) {
    throw HttpError.badRequest('items must be a non-empty array');
  }

  const parsed = items.map((item, index) => {
    if (!item || typeof item.sku !== 'string' || item.sku.trim() === '') {
      throw HttpError.badRequest(`items[${index}].sku is required`);
    }
    if (!isPositiveInt(item.qty)) {
      throw HttpError.badRequest(`items[${index}].qty must be a positive integer`);
    }
    return { sku: item.sku.trim(), qty: item.qty };
  });

  return { customerId, items: parsed };
}

function parseListQuery(query) {
  const limit = query.limit === undefined ? DEFAULT_LIMIT : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw HttpError.badRequest(`limit must be an integer between 1 and ${MAX_LIMIT}`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw HttpError.badRequest('offset must be a non-negative integer');
  }
  const status = typeof query.status === 'string' && query.status !== '' ? query.status : null;
  return { status, limit, offset };
}

async function create(req, res) {
  const input = parseCheckoutBody(req.body);
  const detail = await orderService.checkout(input);
  res.status(201).json(detail);
}

async function list(req, res) {
  const orders = await orderService.listOrders(parseListQuery(req.query));
  res.status(200).json(orders);
}

async function show(req, res) {
  const detail = await orderService.getByOrderNo(req.params.orderNo);
  res.status(200).json(detail);
}

module.exports = { create, list, show };
