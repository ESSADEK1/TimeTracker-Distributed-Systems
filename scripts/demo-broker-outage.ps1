$ErrorActionPreference = 'Stop'

Write-Host 'Stopping RabbitMQ. Keep the application running.'
docker compose stop rabbitmq

Write-Host ''
Write-Host 'In the TimeTracker UI, create and stop a timer now.'
[void](Read-Host 'Press Enter after the timer has stopped')

Write-Host 'Restarting RabbitMQ and waiting for consumers to reconnect...'
docker compose start rabbitmq
Start-Sleep -Seconds 10

Write-Host ''
Write-Host 'Recent API publisher and Reporting Service logs:'
docker compose logs --tail 40 api reporting
Write-Host ''
Write-Host 'Refresh Reports and record whether the distributed projection includes the timer.'
