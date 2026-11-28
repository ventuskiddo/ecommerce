'use strict';

const orderRepo = require('../repositories/orderRepo');
const shipmentRepo = require('../repositories/shipmentRepo');
const inventoryService = require('./inventoryService');
const HttpError = require('../utils/HttpError');
const clock = require('../utils/clock');

async function requireOrder(orderNo) {
  const order = await orderRepo.findByOrderNo(orderNo);
  if (!order) throw HttpError.notFound(`Order ${orderNo} not found`);
  return order;
}

/**
 * shipment.created — courier picked up the parcel.
 */
async function handleCreated(data, at = clock.now()) {
  const order = await requireOrder(data.order_no);
  const shippedAt = data.occurred_at || at;
  const existing = await shipmentRepo.findByProviderId(data.shipment_id);

  if (existing) {
    // Provider re-issued the label: refresh courier details.
    await shipmentRepo.markCreated(
      existing.id,
      { courier: data.courier, trackingNo: data.tracking_no, shippedAt, at },
    );
  } else {
    await shipmentRepo.insert({
      orderId: order.id,
      providerShipmentId: data.shipment_id,
      courier: data.courier,
      trackingNo: data.tracking_no,
      status: 'created',
      shippedAt,
      at,
    });
  }
  await orderRepo.updateStatus(order.id, 'shipped', at);
}

/**
 * shipment.delivered — parcel reached the customer.
 */
async function handleDelivered(data, at = clock.now()) {
  const order = await requireOrder(data.order_no);
  const deliveredAt = data.occurred_at || at;
  const existing = await shipmentRepo.findByProviderId(data.shipment_id);

  if (existing) {
    await shipmentRepo.markDelivered(existing.id, { deliveredAt, at });
  } else {
    await shipmentRepo.insert({
      orderId: order.id,
      providerShipmentId: data.shipment_id,
      courier: data.courier,
      trackingNo: data.tracking_no,
      status: 'delivered',
      deliveredAt,
      at,
    });
  }
  await orderRepo.updateStatus(order.id, 'delivered', at);
}

/**
 * shipment.returned — parcel came back to the warehouse; restock it.
 */
async function handleReturned(data, at = clock.now()) {
  const order = await requireOrder(data.order_no);
  const returnedAt = data.occurred_at || at;
  const existing = await shipmentRepo.findByProviderId(data.shipment_id);

  if (existing) {
    await shipmentRepo.markReturned(existing.id, { returnedAt, at });
  } else {
    await shipmentRepo.insert({
      orderId: order.id,
      providerShipmentId: data.shipment_id,
      courier: data.courier,
      trackingNo: data.tracking_no,
      status: 'returned',
      returnedAt,
      at,
    });
  }
  await orderRepo.updateStatus(order.id, 'returned', at);
  await inventoryService.restockOrder(order.id, 'restock_return', at);
}

module.exports = { handleCreated, handleDelivered, handleReturned };
