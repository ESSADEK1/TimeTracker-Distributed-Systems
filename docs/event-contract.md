# Event contract

Events are published by the Time Service to the topic exchange `timetracker.events`. Each message is persistent JSON that was first stored in the Time Service **outbox**, in the same transaction as the entry change.

## Routing keys

| Routing key | Emitted when |
|---|---|
| `time_entry.created` | A manual entry is created, or a timer is started |
| `timer.stopped` | A running timer is stopped |
| `time_entry.deleted` | An entry is deleted |

The `event_type` field must equal the AMQP routing key.

## Envelope

```json
{
  "event_id": "stable UUID, generated once and persisted in the outbox",
  "event_type": "timer.stopped",
  "occurred_at": "2026-11-28T16:03:12Z",
  "request_id": "optional correlation ID from the gateway",
  "data": {
    "entryId": 1,
    "workspaceId": 1,
    "userId": 1,
    "projectId": null,
    "taskId": null,
    "minutes": 1,
    "startAt": "2026-11-28T16:02:10Z",
    "endAt": "2026-11-28T16:03:12Z"
  }
}
```

`data` also carries display snapshots (user name and colour, project, client and task names, hourly rate, description, billable flag, tags) so consumers do not need to call back into Core or Time.

## Topology (`rabbitmq/definitions.json`)

| Object | Purpose |
|---|---|
| Exchange `timetracker.events` (topic, durable) | Entry point for all events |
| Queue `reporting` (durable) | Bound to the three routing keys; consumed by Reporting |
| Queue `notifications` (durable) | Bound to the same routing keys; consumed by Notifications |
| Exchange `timetracker.events.dlx` (direct) and queue `dead-letter` | Receives rejected (poison) messages |

## Consumer rules

- Validate the required IDs and that the routing key matches `event_type`.
- Persist first, acknowledge afterwards.
- Deduplicate on `event_id`; a repeated event is a no-op.
- Reject invalid payloads without requeue so they land in the dead-letter queue. Transient errors (for example a database outage) are requeued.
