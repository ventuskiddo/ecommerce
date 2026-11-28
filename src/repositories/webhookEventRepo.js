'use strict';

const { query } = require('../db/pool');

async function isProcessed(source, eventId, db) {
  const { rows } = await query(
    `SELECT 1 FROM webhook_events
     WHERE source = $1 AND event_id = $2 AND processed_at IS NOT NULL
     LIMIT 1`,
    [source, eventId],
    db,
  );
  return rows.length > 0;
}

async function insert({ source, eventId, eventType, payload, receivedAt, processedAt = null }, db) {
  const { rows } = await query(
    `INSERT INTO webhook_events (source, event_id, event_type, payload, received_at, processed_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, source, event_id, event_type, received_at, processed_at`,
    [source, eventId, eventType, payload, receivedAt, processedAt],
    db,
  );
  return rows[0];
}

module.exports = { isProcessed, insert };
