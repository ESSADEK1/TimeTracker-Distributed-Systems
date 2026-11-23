\# TimeTracker — Distributed System Architecture



\## 1. Introduction



TimeTracker is a time-tracking application designed using a distributed system architecture. It separates the user interface, API Gateway, backend API, database, message broker and notification service into independent components.



The services communicate using HTTP for synchronous requests and AMQP through RabbitMQ for asynchronous event communication.



\## 2. Architecture Components



| Component | Technology | Responsibility |

|---|---|---|

| Web Frontend | React, TypeScript, Nginx | Provides the user interface |

| API Gateway | Go, HTTP reverse proxy | Routes requests to the backend API |

| Backend API | Go, Chi | Handles authentication, business logic and time tracking |

| Database | MariaDB 11.4 | Stores application data |

| Message Broker | RabbitMQ 3.13 | Handles asynchronous event delivery |

| Notification Service | Go | Consumes events and stores notification records |



\### 2.1 Web Frontend



The frontend provides the application's interface. Users can manage projects, record working time, view reports and interact with other application features.



It communicates with the API through the Gateway using HTTP.



\### 2.2 API Gateway



The API Gateway is an independent Go service that acts as the entry point for backend HTTP requests.



Its responsibilities include:

\- Forwarding requests to the backend API.

\- Generating request IDs.

\- Recording access logs.

\- Checking backend availability through its health endpoint.

\- Returning an upstream-unavailable error when the backend cannot be reached.



\### 2.3 Backend API



The backend API implements the main application logic, including authentication, project management and time tracking.



It communicates synchronously with MariaDB and publishes application events to RabbitMQ.



\### 2.4 MariaDB



MariaDB stores persistent application information, including users, projects and time entries.



The database is deployed as an independent Docker service with persistent storage.



\### 2.5 RabbitMQ



RabbitMQ provides asynchronous communication between the backend API and the notification service.



The application uses:

\- Topic exchange: `timetracker.events`

\- Durable queue: `notifications`

\- Routing keys such as `timer.stopped` and `time\_entry.created`.

\- Persistent message delivery.



\### 2.6 Notification Service



The notification service is an independent Go application.



It consumes messages from RabbitMQ and stores received events in a JSON Lines file. The file is stored in a named Docker volume to preserve data across container recreation.



\## 3. Logical Architecture Diagram



```mermaid

flowchart TB

&#x20;   USER\[User / Browser]

&#x20;   WEB\[React Frontend]

&#x20;   GW\[Go API Gateway]

&#x20;   API\[Go Backend API]

&#x20;   DB\[(MariaDB)]

&#x20;   MQ\[RabbitMQ]

&#x20;   NS\[Go Notification Service]

&#x20;   FILE\[(JSONL Event Storage)]



&#x20;   USER --> WEB

&#x20;   WEB -->|HTTP| GW

&#x20;   GW -->|HTTP Reverse Proxy| API

&#x20;   API -->|SQL| DB

&#x20;   API -->|AMQP Publish| MQ

&#x20;   MQ -->|AMQP Consume| NS

&#x20;   NS -->|Write Events| FILE

```



\## 4. Communication Mechanisms



The system uses two principal communication mechanisms.



\*\*Synchronous communication — HTTP\*\*



The frontend sends HTTP requests to the Gateway. The Gateway forwards them to the backend API, which processes the request and communicates with MariaDB when necessary.



\*\*Asynchronous communication — AMQP\*\*



The backend API publishes events to RabbitMQ. The notification service consumes these events independently.



This allows the notification service to process events without blocking the main HTTP request flow.



\## 5. Important Event Sequence: Stopping a Timer



```mermaid

sequenceDiagram

&#x20;   actor User

&#x20;   participant Web as React Frontend

&#x20;   participant GW as API Gateway

&#x20;   participant API as Backend API

&#x20;   participant DB as MariaDB

&#x20;   participant MQ as RabbitMQ

&#x20;   participant NS as Notification Service

&#x20;   participant File as JSONL Storage



&#x20;   User->>Web: Stop timer

&#x20;   Web->>GW: POST /api/timer/stop

&#x20;   GW->>API: Forward request

&#x20;   API->>DB: Update time entry

&#x20;   DB-->>API: Database response

&#x20;   API-->>Web: HTTP response

&#x20;   API->>MQ: Publish timer.stopped

&#x20;   MQ-->>API: Publisher confirmation

&#x20;   MQ->>NS: Deliver event

&#x20;   NS->>File: Store event

&#x20;   NS-->>MQ: Acknowledge message

```



\## 6. Deployment Architecture



The application is deployed using Docker Compose.



It contains six independent services:



1\. `web` — frontend.

2\. `gateway` — API Gateway.

3\. `api` — backend API.

4\. `mariadb` — relational database.

5\. `rabbitmq` — message broker.

6\. `notifications` — notification consumer.



All services communicate through the Docker Compose network.



Persistent named volumes are configured for:

\- MariaDB database files.

\- RabbitMQ broker data.

\- Notification event records.



\## 7. Failure Handling



| Failure scenario | System behavior |

|---|---|

| Backend API unavailable | Gateway reports upstream unavailability |

| RabbitMQ unavailable | API publisher retries broker connections |

| Notification service unavailable | Durable RabbitMQ queue retains pending messages |

| Notification service restarts | Consumer reconnects and processes pending messages |

| Broker connection lost | Publisher attempts reconnection |

| API process crashes | Events remaining only in its in-memory publisher buffer may be lost |



Publisher confirmations and persistent RabbitMQ messages improve delivery reliability.



However, the current implementation does not guarantee exactly-once event processing. Duplicate events may occur if a broker confirmation is lost, and physical disk durability of notification records requires further verification.



\## 8. Health Monitoring



The services expose the following health endpoints:



| Component | Endpoint |

|---|---|

| Backend API | `/api/health` |

| API Gateway | `/gateway/health` |

| Notification Service | `/api/notifications/health` |

| Notification Records | `/api/notifications` |



These endpoints help verify service availability and integration.



\## 9. Verification Results



On 23 November 2026, the following integration checks returned HTTP 200:



\- Backend API health.

\- API Gateway health, including upstream availability.

\- Notification service health, including RabbitMQ connectivity.

\- Notification records endpoint.

\- Frontend HTTP response.



The notification endpoint returned 16 stored events during the verification session.



The RabbitMQ publisher integration test passed. A consumer recovery test also demonstrated that an event published while the notification service was stopped was processed after the consumer restarted.



All six Docker Compose services were running during the verification.



\## 10. Conclusion



TimeTracker demonstrates a distributed application architecture using independent services, synchronous HTTP communication, asynchronous messaging and containerized deployment.



The separation of responsibilities improves modularity and allows individual services to operate and recover independently. Docker Compose provides a reproducible deployment environment, while automated tests and failure experiments provide evidence of system integration and reliability.

