\# TimeTracker — Testing and Performance Evaluation



\## 1. Introduction



This document describes the tests performed on the TimeTracker distributed application, including service health checks, integration testing, failure recovery and load testing.



\## 2. Deployment Verification



The application was deployed using Docker Compose with six services:



\- Web frontend

\- API Gateway

\- Backend API

\- MariaDB

\- RabbitMQ

\- Notification service



During verification on 23 November 2026, all six containers were running.



The following HTTP endpoints returned status 200:



| Test | Result |

|---|---|

| Backend API health | Passed |

| API Gateway health and upstream check | Passed |

| Notification service health | Passed |

| Notification records endpoint | Passed |

| Frontend HTTP response | Passed |



\## 3. RabbitMQ Integration Test



The backend includes an integration test that publishes an event to a real RabbitMQ broker.



Command:



```cmd

set "TEST\_AMQP\_URL=amqp://guest:guest@127.0.0.1:5672/"

go test -run "^TestPublisherPublishesEventToRabbitMQ$" -v ./internal/api

```



Result:



```text

=== RUN TestPublisherPublishesEventToRabbitMQ

events: connected to broker with publisher confirms

events: broker acknowledged integration.test

\--- PASS: TestPublisherPublishesEventToRabbitMQ

PASS

```



This verifies that the publisher can connect to RabbitMQ and receive a publisher confirmation.



\## 4. Consumer Failure and Recovery Test



The notification service was stopped while RabbitMQ remained available.



A persistent message was published to the `timetracker.events` exchange with the routing key `offline.test`.



During the test:

1\. The notification consumer was stopped.

2\. RabbitMQ retained the message in its durable queue.

3\. The queue showed one ready persistent message and zero consumers.

4\. The notification service was restarted.

5\. The consumer received and acknowledged the pending message.

6\. The event appeared in the notification records endpoint.



This demonstrates message retention during consumer downtime and recovery after service restart.



\## 5. Broker Connection Recovery



RabbitMQ was stopped and started while the backend API remained running.



The API detected the closed broker connection and retried the connection periodically.



After RabbitMQ became available, the API successfully reconnected without requiring an API restart.



\## 6. Performance Evaluation



Existing k6 result files were analyzed.



The tests exercised the API health and plans endpoints, using baseline and higher-load scenarios.



\### 6.1 Results



| Test | Requests | Requests/sec | Average latency (ms) | P95 latency (ms) | HTTP failures |

|---|---:|---:|---:|---:|---:|

| Baseline API | 7,804 | 156.02 | 1.323 | 2.209 | 0 |

| Baseline Gateway | 7,588 | 151.62 | 2.832 | 5.478 | 0 |

| Stress API | 385,522 | 7,710.30 | 4.804 | 15.083 | 0 |

| Stress Gateway | 142,240 | 2,844.76 | 13.777 | 30.891 | 0 |

| Stress API v2 | 339,214 | 6,784.04 | 5.478 | 17.643 | 0 |

| Stress Gateway v2 | 134,316 | 2,686.26 | 14.583 | 33.068 | 0 |

| Stress Gateway without access logging | 153,720 | 3,074.20 | 12.751 | 29.110 | 0 |



\### 6.2 Interpretation



The recorded results show zero HTTP request failures and zero failed checks in the reported metrics.



The baseline Gateway results show higher latency than direct API access, which is expected to include an additional proxy hop.



In the recorded stress runs, direct API throughput was higher than Gateway throughput. This illustrates the processing overhead introduced by the additional Gateway layer.



The runs were not conducted as a controlled benchmark with identical conditions, so these values should be treated as observations rather than definitive capacity limits.



\*\*Note:\*\* The threshold metadata in the existing JSON result files reports failures despite the recorded latency and HTTP failure metrics meeting the configured numerical limits. These threshold flags require verification before being presented as passed.



\## 7. Limitations



The current implementation has several limitations:



\- The API publisher uses an in-memory buffer, so events not yet delivered to RabbitMQ may be lost if the API process crashes.

\- Duplicate event delivery is possible when a broker confirmation is lost.

\- Exactly-once processing is not guaranteed.

\- Notification file writes do not currently establish physical disk synchronization.

\- The performance results do not represent a controlled production benchmark.



\## 8. Conclusion



The tests demonstrate that the main services can run together, communicate through HTTP and RabbitMQ, and recover from selected service failures.



The integration test verifies publishing to a real RabbitMQ broker. The consumer recovery experiment demonstrates that pending persistent messages can be processed after the notification service restarts.



The performance results provide an initial comparison of direct API access and Gateway access under different recorded workloads.

