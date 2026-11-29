# UML and architecture diagrams

Sources are Mermaid text files (`.mmd`, versioned and diff-able). Rendered `.svg` and `.png` files sit next to them
and can be inserted directly into the report and slides.

| # | Diagram | Type | What it shows |
|---|---|---|---|
| 1 | [01-component-architecture](01-component-architecture.png) | Component | Services, databases and every communication path (REST, internal REST, AMQP) |
| 2 | [02-deployment](02-deployment.png) | Deployment | Containers, published ports (all bound to 127.0.0.1), internal network and named volumes |
| 3 | [03-sequence-timer-stop](03-sequence-timer-stop.png) | Sequence | Main scenario: timer stop, membership check, transactional outbox, relay, consumers |
| 4 | [04-sequence-broker-outage](04-sequence-broker-outage.png) | Sequence | Failure scenario F1: RabbitMQ down, entry saved, events delivered after recovery |
| 5 | [05-sequence-core-down](05-sequence-core-down.png) | Sequence | Failure scenario F3: cached membership, then fail-closed `503` |
| 6 | [06-class-domain](06-class-domain.png) | Class | Main entities per service database; cross-service references are IDs only |
| 7 | [07-state-outbox-event](07-state-outbox-event.png) | State | Lifecycle of an event: pending, published, consumed, dead-lettered |

The diagrams were written from `docker-compose.yml`, the SQL migrations and `docs/architecture.md`. Note that Core contains
a best-effort AMQP publisher (`core-service/internal/api/events.go`) that is not called by any production code path
yet, so it is not drawn; only Time publishes events.

## Re-rendering after a change

```bash
npm install -g @mermaid-js/mermaid-cli
cd docs/uml
for f in 0*.mmd; do mmdc -i "$f" -o "${f%.mmd}.svg" -b white; mmdc -i "$f" -o "${f%.mmd}.png" -b white -s 2; done
```

GitHub also renders the Mermaid blocks in `docs/architecture.md` directly.
