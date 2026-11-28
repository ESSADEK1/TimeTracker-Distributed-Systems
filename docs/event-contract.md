# Event contract

Exchange: `timetracker.events` (topic). Each message is persistent JSON stored in Time Service's outbox in the same transaction as the related entry change.

Current routing keys:

- `time_entry.created`
- `timer.stopped`
- `time_entry.deleted`

Envelope:

```json
{
  "event_id": "stable UUID generated once and persisted in the outbox",
  "event_type": "timer.stopped",
  "occurred_at": "UTC timestamp",
  "request_id": "optional correlation ID",
  "data": {
    "entryId": 1,
    "workspaceId": 1,
    "userId": 1,
    "projectId": null,
    "taskId": null,
    "minutes": 1,
    "startAt": "UTC timestamp",
    "endAt": "UTC timestamp"
  }
}
```

The full data object also carries the time-entry display snapshots used by consumers. The `event_type` must equal the AMQP routing key. Consumers validate required IDs and routes, commit before ACK, and deduplicate by `event_id`. Invalid/poison events are rejected without requeue and go to the configured DLQ. Broker behavior is configured in `rabbitmq/definitions.json` but has not been exercised live in this preparation session.
