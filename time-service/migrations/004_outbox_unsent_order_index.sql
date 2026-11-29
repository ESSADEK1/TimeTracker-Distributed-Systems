ALTER TABLE outbox_events
 ADD INDEX IF NOT EXISTS idx_outbox_unsent_order(sent_at,created_at,outbox_id);
