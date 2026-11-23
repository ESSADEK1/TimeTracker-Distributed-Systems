# Presentation and Demonstration Outline

The teacher allows 10 minutes for presentation and 5 minutes for demonstration. Adapt speaker assignments to the actual team.

## 10-minute presentation

1. **Problem and goal — 1 min:** why time entries should remain usable while report processing is separate.
2. **Architecture — 2 min:** show the component and deployment diagrams; identify the API, RabbitMQ, Reporting Service, and each data store.
3. **Communication — 1 min:** explain REST for immediate requests and RabbitMQ events for asynchronous processing.
4. **Implementation — 2 min:** show the timer event payload, idempotent projection insert, and authenticated report proxy.
5. **Failure handling — 1 min:** explain broker retry, consumer recovery, and the in-memory publisher limitation.
6. **Experiments — 2 min:** present actual test results, outage observations, k6 measurements, and event-to-report latency.
7. **Conclusion and contributions — 1 min:** state the result, limitations, and each member's contribution.

## 5-minute live demonstration

1. Show the application and the distributed report projection in **Reports**.
2. Stop RabbitMQ with the supplied PowerShell walkthrough.
3. Create and stop a timer while RabbitMQ is down; show that the main time entry saves.
4. Restart RabbitMQ; show API and Reporting Service reconnect logs.
5. Refresh the report and show the projection update. Explain that the API must remain running because its pending event queue is in memory.

Use measured results and screenshots from the actual run. If the live environment is unavailable, show a recording and clearly label it as a recording.
