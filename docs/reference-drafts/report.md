\# TimeTracker



\## Design and Implementation of a Distributed Time-Tracking System



\*\*Module:\*\* Systèmes Répartis et Distribués

\*\*Program:\*\* Master d'Excellence — Ingénierie Informatique et Systèmes Embarqués (IISE)

\*\*Academic year:\*\* 2026–2027

\*\*Institution:\*\* Université Ibn Zohr — Centre d'Excellence

\*\*Professor:\*\* Youssef EL HABOUZ\\





\*\*Project members:\*\*



\- Oussama Essadek

\- Mohamed Aderak



\---



\## Abstract



TimeTracker is a web application that combines project management, Kanban boards and time tracking. This project extends the application into a distributed architecture composed of independent services.



The system uses Go-based backend services, a React frontend, MariaDB for persistent data, an API Gateway for request routing and RabbitMQ for asynchronous event communication. A separate notification service consumes events and stores notification records.



Docker Compose provides a reproducible deployment environment. Integration tests and failure experiments are used to evaluate communication, service recovery and message delivery.



\*\*Keywords:\*\* Distributed systems, Go, REST, API Gateway, RabbitMQ, AMQP, Docker Compose, MariaDB.



\## 1. Introduction



\### 1.1 Context



Modern web applications often require multiple components to work together. Separating application responsibilities into independent services can improve modularity and allow components to be deployed and maintained independently.



Distributed systems also introduce challenges, including network failures, communication delays, message delivery and service availability.



\### 1.2 Problem Statement



The project addresses the following problem:



How can a time-tracking application be organized into independent services that communicate reliably, support asynchronous processing and remain manageable during service failures?



\### 1.3 Objectives



The main objectives are:



\- Design a distributed application architecture.

\- Separate the frontend, Gateway, backend and notification service.

\- Implement synchronous HTTP communication.

\- Implement asynchronous messaging using RabbitMQ.

\- Deploy the application using Docker Compose.

\- Test service integration and failure recovery.

\- Measure application performance under different workloads.



\## 2. Technologies and Justification



| Technology           | Role               | Reason for selection                                  |

| -------------------- | ------------------ | ----------------------------------------------------- |

| Go                   | Backend services   | Lightweight compiled language and concurrency support |

| React and TypeScript | Frontend           | Component-based user interface                        |

| MariaDB              | Database           | Relational persistent storage                         |

| RabbitMQ             | Message broker     | Asynchronous message delivery                         |

| AMQP                 | Messaging protocol | Communication between independent services            |

| HTTP/REST            | API communication  | Standard synchronous service interface                |

| Docker Compose       | Deployment         | Reproducible multi-container environment              |

| k6                   | Load testing       | HTTP performance measurement                          |



These technologies provide a combination of synchronous communication, asynchronous messaging and independent deployment.



\## 3. System Architecture



\### 3.1 Architectural Overview



TimeTracker consists of six Docker Compose services:



1\. Web frontend.

2\. API Gateway.

3\. Backend API.

4\. MariaDB database.

5\. RabbitMQ message broker.

6\. Notification service.



Each service has a distinct responsibility.



\### 3.2 Component Responsibilities



\*\*Frontend:\*\* Provides the user interface and communicates with the Gateway through HTTP.



\*\*API Gateway:\*\* Receives HTTP requests, forwards them to the backend API, generates request IDs and checks upstream availability.



\*\*Backend API:\*\* Implements application business logic, authentication and time-tracking operations. It communicates with MariaDB and publishes events.



\*\*MariaDB:\*\* Stores persistent application information.



\*\*RabbitMQ:\*\* Receives application events through the `timetracker.events` topic exchange and routes them to the durable `notifications` queue.



\*\*Notification Service:\*\* Consumes messages and stores received events in a JSON Lines file.



\### 3.3 Communication Mechanisms



The architecture uses two communication models:



\- \*\*Synchronous communication:\*\* HTTP requests between the frontend, Gateway and backend API.

\- \*\*Asynchronous communication:\*\* AMQP messages between the backend API, RabbitMQ and notification service.



This separation allows notification processing to take place independently of the main HTTP request flow.



The detailed logical architecture is available in `architecture.md`.



\### 3.4 Important Scenario: Stopping a Timer



1\. The frontend sends a request to the Gateway.

2\. The Gateway forwards it to the backend API.

3\. The backend processes the time-tracking operation and interacts with MariaDB.

4\. The backend publisher sends a `timer.stopped` event through RabbitMQ.

5\. RabbitMQ routes the event to the notification queue.

6\. The notification service consumes the event.

7\. The service writes the event to its JSONL storage and acknowledges the message.



Event publication runs through a background publisher, making the messaging path asynchronous.



\## 4. Implementation



\### 4.1 Backend API



The backend is implemented in Go and uses the Chi HTTP router. It manages application operations and database communication.



\### 4.2 API Gateway



The Gateway is a separate Go service using an HTTP reverse proxy. It forwards incoming requests to the backend API and provides an upstream health check.



\### 4.3 Asynchronous Messaging



RabbitMQ is configured with:



\- Topic exchange: `timetracker.events`

\- Durable queue: `notifications`

\- Binding key: `#`

\- Persistent messages.

\- Publisher confirmations.



The API publisher attempts to reconnect when the broker becomes unavailable.



\### 4.4 Notification Processing



The notification service consumes messages from RabbitMQ and records them in a JSONL file.



A named Docker volume preserves notification data across container recreation.



\## 5. Deployment



The application is deployed with Docker Compose.



The six services run in containers connected through the Compose network.



Three named volumes provide persistent storage:



\- `mariadb-data`

\- `rabbitmq-data`

\- `timetracker\_notifications-data`



The deployment can be started from the project root using:



```bash

docker compose up -d --build

```



Detailed deployment instructions are available in `deployment.md`.



\## 6. Testing and Evaluation



\### 6.1 Service Integration



On 23 November 2026, the following checks returned HTTP 200:



\- Backend API health.

\- Gateway health and backend availability.

\- Notification service health.

\- Notification records endpoint.

\- Frontend HTTP response.



All six Docker Compose services were running during verification.



\### 6.2 RabbitMQ Integration Test



The backend publisher integration test successfully connected to RabbitMQ, published an integration event and received a broker confirmation.



\*\*Result: Passed.\*\*



\### 6.3 Failure Simulation



The notification service was stopped while RabbitMQ remained operational.



A persistent message was published and retained in the durable queue. After restarting the notification service, the message was consumed and appeared in the notification records.



This demonstrates recovery from notification consumer downtime.



\### 6.4 Broker Recovery



RabbitMQ was stopped and restarted while the API remained running.



The API detected the connection failure, retried and reconnected after RabbitMQ became available.



\### 6.5 Performance Evaluation



Existing k6 result files were analyzed.



| Scenario         | Requests/sec | Average latency | P95 latency | HTTP failures |

| ---------------- | -----------: | --------------: | ----------: | ------------: |

| Baseline API     |       156.02 |        1.323 ms |    2.209 ms |             0 |

| Baseline Gateway |       151.62 |        2.832 ms |    5.478 ms |             0 |

| Stress API       |     7,710.30 |        4.804 ms |   15.083 ms |             0 |

| Stress Gateway   |     2,844.76 |       13.777 ms |   30.891 ms |             0 |



The recorded results show higher latency through the Gateway than through direct API access.



These measurements are observations from existing runs, not controlled production capacity benchmarks. Threshold metadata in the result files is inconsistent with the recorded metrics and requires further verification.



Detailed results and limitations are documented in `testing.md`.



\## 7. Limitations and Future Improvements



The current system has several limitations:



\- The publisher uses an in-memory buffer, which can lose pending events if the API process crashes.

\- Duplicate event delivery is possible.

\- Exactly-once processing is not guaranteed.

\- Notification file writes do not currently guarantee physical disk synchronization.

\- Performance measurements need controlled, repeatable benchmark conditions.



Future improvements could include:



\- A transactional outbox pattern.

\- Idempotent event processing.

\- Stronger notification persistence.

\- More comprehensive automated integration tests.

\- Centralized logging and monitoring.

\- Controlled performance experiments.



\## 8. Conclusion



TimeTracker demonstrates how a web application can be organized into a distributed system with independent services and defined communication mechanisms.



The implementation combines HTTP/REST for synchronous communication and RabbitMQ/AMQP for asynchronous event delivery. Docker Compose provides a reproducible deployment environment.



The integration and failure experiments demonstrate service communication, broker reconnection and notification consumer recovery.



The project also highlights important distributed-systems challenges, particularly message delivery guarantees, failure handling and performance evaluation.



\## 9. References



1\. Go documentation: \[https://go.dev/doc/](https://go.dev/doc/)

2\. RabbitMQ documentation: \[https://www.rabbitmq.com/docs](https://www.rabbitmq.com/docs)

3\. Docker Compose documentation: \[https://docs.docker.com/compose/](https://docs.docker.com/compose/)

4\. MariaDB documentation: \[https://mariadb.com/docs/](https://mariadb.com/docs/)

5\. k6 documentation: \[https://grafana.com/docs/k6/latest/](https://grafana.com/docs/k6/latest/)

6\. React documentation: \[https://react.dev/](https://react.dev/)



\## 10. Team Members and Individual Contributions



The project was developed collaboratively by two members, with responsibilities divided according to the application's full-stack development and distributed-system architecture.



| Team member         | Responsibilities and contributions                                                                                                                                                                                                                                                       |

| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

| \*\*Mohamed Aderak\*\*  | Full-stack application development: frontend implementation, backend application features, user interface, API functionality and integration of the core application.                                                                                                                    |

| \*\*Oussama Essadek\*\* | Distributed-system architecture and implementation: API Gateway, RabbitMQ integration, asynchronous event communication, notification service, Docker Compose deployment, service integration, failure simulation, recovery testing, performance evaluation and technical documentation. |



Both members are expected to understand the overall architecture and collaborate during final integration, testing and demonstration.



