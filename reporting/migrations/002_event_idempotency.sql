ALTER TABLE report_events
 ADD COLUMN IF NOT EXISTS event_id CHAR(36) NULL,
 MODIFY COLUMN ended_at DATETIME(6) NULL,
 DROP INDEX IF EXISTS uq_report_event;

CREATE UNIQUE INDEX IF NOT EXISTS uq_report_event_id ON report_events(event_id);
