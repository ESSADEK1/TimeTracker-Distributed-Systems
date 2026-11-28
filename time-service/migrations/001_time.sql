CREATE TABLE IF NOT EXISTS time_entries (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 workspace_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 project_id BIGINT NULL,
 task_id BIGINT NULL,
 description TEXT NOT NULL,
 start_at DATETIME(6) NOT NULL,
 end_at DATETIME(6) NULL,
 running_user_id BIGINT GENERATED ALWAYS AS (CASE WHEN end_at IS NULL THEN user_id ELSE NULL END) STORED,
 billable BOOLEAN NOT NULL DEFAULT FALSE,
 tags JSON NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY uq_running_user (running_user_id),
 KEY idx_time_workspace_start (workspace_id,start_at),
 KEY idx_time_user_end (user_id,end_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS outbox_events (
 outbox_id BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
 event_id CHAR(36) NOT NULL PRIMARY KEY,
 routing_key VARCHAR(100) NOT NULL,
 payload JSON NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 sent_at DATETIME(6) NULL,
 KEY idx_outbox_unsent(sent_at,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
