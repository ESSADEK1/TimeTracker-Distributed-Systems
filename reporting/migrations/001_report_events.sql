CREATE TABLE IF NOT EXISTS report_events (
	 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
	 event_id CHAR(36) NOT NULL,
 event_type VARCHAR(80) NOT NULL,
 entry_id BIGINT NOT NULL,
 workspace_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 project_id BIGINT NULL,
 minutes INT NOT NULL,
 started_at DATETIME(6) NOT NULL,
	 ended_at DATETIME(6) NULL,
 received_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
	 UNIQUE KEY uq_report_event_id (event_id),
	 KEY idx_report_entry (entry_id),
 KEY idx_report_workspace_project (workspace_id, project_id),
 KEY idx_report_workspace_date (workspace_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS time_entry_projection (
	 entry_id BIGINT NOT NULL PRIMARY KEY,
	 workspace_id BIGINT NOT NULL,
	 user_id BIGINT NOT NULL,
	 project_id BIGINT NULL,
	 minutes INT NOT NULL,
	 started_at DATETIME(6) NOT NULL,
	 ended_at DATETIME(6) NULL,
	 deleted BOOLEAN NOT NULL DEFAULT FALSE,
	 KEY idx_projection_workspace_project (workspace_id, project_id),
	 KEY idx_projection_workspace_date (workspace_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
