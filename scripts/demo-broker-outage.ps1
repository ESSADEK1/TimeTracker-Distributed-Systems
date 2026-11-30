# Interactive demo: stop RabbitMQ, keep working, then show events being delivered after recovery.
$ErrorActionPreference = 'Stop'

Write-Host 'Stopping RabbitMQ. Keep the rest of the stack running.'
docker compose stop rabbitmq

Write-Host ''
Write-Host 'In the TimeTracker UI (http://localhost:5173), start and stop a timer now.'
Write-Host 'The entry is saved: its event waits in the time-service outbox.'
[void](Read-Host 'Press Enter after the timer has stopped')

Write-Host 'Restarting RabbitMQ; the outbox relay will publish the pending events...'
docker compose start rabbitmq
Start-Sleep -Seconds 20

Write-Host ''
Write-Host 'Recent time-service and reporting logs:'
docker compose logs --tail 40 time-service reporting
Write-Host ''
Write-Host 'Refresh Reports: the distributed projection should now include the timer.'
