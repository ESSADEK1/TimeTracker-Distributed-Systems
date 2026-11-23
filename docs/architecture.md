# Architecture

TimeTracker uses a hybrid distributed architecture with seven Docker Compose services. The browser communicates with the React frontend, Go API Gateway and central Go API over HTTP. The main API owns core business behavior and primary records. It publishes persistent AMQP events through RabbitMQ to independent Reporting and Notifications consumers.

Reporting owns a projection schema on the shared MariaDB server and serves workspace-scoped summaries; the main API authenticates and proxies report queries. Notifications writes consumed event records to JSON Lines storage. The system is single-host and does not claim host-level high availability.

See the [logical architecture diagram](architecture-final.svg) and [editable Mermaid source](architecture-final.mmd). The earlier architecture draft is retained under `reference-drafts/`.
