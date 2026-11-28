'use strict';

const { query } = require('../db/pool');

const COLUMNS = `id, order_id, provider_shipment_id, courier, tracking_no, status,
                 shipped_at, delivered_at, returned_at, created_at, updated_at`;

async function findByProviderId(providerShipmentId, db) {
  const { rows } = await query(
    `SELECT ${COLUMNS} FROM shipments WHERE provider_shipment_id = $1 ORDER BY id LIMIT 1`,
    [providerShipmentId],
    db,
  );
  return rows[0] || null;
}

async function insert(shipment, db) {
  const {
    orderId, providerShipmentId, courier, trackingNo, status,
    shippedAt = null, deliveredAt = null, returnedAt = null, at,
  } = shipment;
  const { rows } = await query(
    `INSERT INTO shipments
       (order_id, provider_shipment_id, courier, tracking_no, status,
        shipped_at, delivered_at, returned_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
     RETURNING ${COLUMNS}`,
    [orderId, providerShipmentId, courier, trackingNo, status,
      shippedAt, deliveredAt, returnedAt, at],
    db,
  );
  return rows[0];
}

async function markCreated(id, { courier, trackingNo, shippedAt, at }, db) {
  const { rows } = await query(
    `UPDATE shipments
     SET status = 'created', courier = $2, tracking_no = $3, shipped_at = $4, updated_at = $5
     WHERE id = $1
     RETURNING ${COLUMNS}`,
    [id, courier, trackingNo, shippedAt, at],
    db,
  );
  return rows[0] || null;
}

async function markDelivered(id, { deliveredAt, at }, db) {
  const { rows } = await query(
    `UPDATE shipments SET status = 'delivered', delivered_at = $2, updated_at = $3
     WHERE id = $1
     RETURNING ${COLUMNS}`,
    [id, deliveredAt, at],
    db,
  );
  return rows[0] || null;
}

async function markReturned(id, { returnedAt, at }, db) {
  const { rows } = await query(
    `UPDATE shipments SET status = 'returned', returned_at = $2, updated_at = $3
     WHERE id = $1
     RETURNING ${COLUMNS}`,
    [id, returnedAt, at],
    db,
  );
  return rows[0] || null;
}

async function listByOrderId(orderId, db) {
  const { rows } = await query(
    `SELECT ${COLUMNS} FROM shipments WHERE order_id = $1 ORDER BY id`,
    [orderId],
    db,
  );
  return rows;
}

module.exports = {
  findByProviderId,
  insert,
  markCreated,
  markDelivered,
  markReturned,
  listByOrderId,
};
