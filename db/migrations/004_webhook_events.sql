-- 004_webhook_events.sql
-- Log of every webhook delivery we accepted, used to skip already-processed events.

CREATE TABLE webhook_events (
  id           BIGSERIAL PRIMARY KEY,
  -- payment | shipping
  source       TEXT        NOT NULL,
  event_id     TEXT        NOT NULL,
  event_type   TEXT        NOT NULL,
  payload      JSONB       NOT NULL,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

-- TODO: make this UNIQUE once the old duplicate rows are cleaned up
CREATE INDEX idx_webhook_events_source_event_id ON webhook_events (source, event_id);
