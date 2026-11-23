\# TimeTracker — Deployment Architecture



\## 1. Overview



TimeTracker is deployed using Docker Compose. Each major application component runs in its own container, allowing services to be built, started, stopped and managed independently.



The deployment contains six services:



\- Web frontend

\- API Gateway

\- Backend API

\- MariaDB database

\- RabbitMQ message broker

\- Notification service



\## 2. Deployment Diagram



```mermaid

flowchart TB

&#x20;   B\[User Browser]



&#x20;   subgraph DOCKER\["Docker Compose Environment"]

&#x20;       subgraph APP\["Application Services"]

&#x20;           WEB\["Web Frontend<br/>React + Nginx<br/>Port 80"]

&#x20;           GW\["API Gateway<br/>Go<br/>Port 9090"]

&#x20;           API\["Backend API<br/>Go<br/>Port 8080"]

&#x20;           NS\["Notification Service<br/>Go<br/>Port 9100"]

&#x20;       end



&#x20;       subgraph INFRA\["Infrastructure Services"]

&#x20;           DB\[("MariaDB 11.4<br/>Port 3306")]

&#x20;           MQ\["RabbitMQ 3.13<br/>AMQP 5672<br/>Management 15672"]

&#x20;       end



&#x20;       V1\[("mariadb-data")]

&#x20;       V2\[("rabbitmq-data")]

&#x20;       V3\[("notifications-data")]



&#x20;       WEB --> GW

&#x20;       GW --> API

&#x20;       API --> DB

&#x20;       API -->|AMQP publish| MQ

&#x20;       MQ -->|AMQP consume| NS

&#x20;       DB --- V1

&#x20;      

