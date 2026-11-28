# TimeTracker architecture

```mermaid
flowchart LR
 Browser[React Web] --> Gateway[Gateway :9090]
 Gateway --> Core[Core Service]
 Gateway --> Time[Time Service]
 Core --> CoreDB[(MariaDB Core)]
 Time --> TimeDB[(MariaDB Time)]
 Time --> Outbox[(Time DB outbox)]
 Outbox -->|publisher confirms and retry| MQ{{RabbitMQ topic}}
 MQ --> Reporting[Reporting Service]
 Reporting --> ReportDB[(MariaDB Reporting)]
 MQ --> Notifications[Notifications Service]
 Notifications --> JSONL[(Persistent JSONL)]
 Time -->|membership REST + service token, cached TTL| Core
 Core -->|dashboard, reports, summaries| Time
```

Core owns identity and workspace membership. Time owns the time-entry database. Entry changes and outbox events commit in the same Time DB transaction; the relay publishes persistent events and marks them sent only after broker confirmation. Reporting commits its event projection before acknowledging. Notifications persists each `event_id` before acknowledging. The membership cache has a configurable TTL; if it expires while Core is unavailable, Time returns JSON 503.

## Propriétés visées
- Interface publique REST via Gateway; cookie JWT maintenu sur le même domaine.
- Identités simples entre bases, sans clés étrangères cross-service.
- Reporting asynchrone et notifications persistées.
- Core's dashboard, reports, and summaries query time data through the internal Time Service API.
- This diagram describes the code paths; live Docker/RabbitMQ behavior still requires the student's experiments. See `rapport-final.md` and `requirements-matrix.md`.
