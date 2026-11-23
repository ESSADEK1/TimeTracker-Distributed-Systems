# Delivery Verification Record

**Execution date:** 2026-11-23  
**Go:** 1.27.4 windows/amd64  
**Module downloads:** disabled during verification (`GOPROXY=off`)

## Results

| Scope | Command | Result |
|---|---|---|
| Backend | `go test ./...` in `backend/` | PASS — API, auth and plans packages passed; remaining packages contain no tests. |
| Reporting | `go test ./...` in `reporting/` | PASS — package tests passed. |
| Gateway | `go test ./...` in `gateway/` | PASS — package compiled; no test files. |
| Notifications | `go test ./...` in `notifications/` | PASS — package compiled; no test files. |
| Compose configuration | `docker compose config --quiet` with a temporary copy of `.env.example` as `backend/.env` | PASS — configuration parsed. Temporary `.env` was removed after validation. |
| Docker runtime | `docker info --format '{{.ServerVersion}}'` | NOT RUN — Docker Desktop engine named pipe was unavailable. A hidden Desktop launch did not make the engine available. No containers were started. |
| RabbitMQ integration/failure flow | Broker-dependent integration test and outage walkthrough | NOT RUN — no broker/runtime available. |
| Technical report PDF | pypdf parse and PDF.js render | PASS — 4 pages, unencrypted, text extracted and every page rendered for visual review. |
| Presentation PDF | pypdf parse and PDF.js render | PASS — 11 pages, unencrypted, text extracted and every page rendered for visual review. |
| Presentation source | PPTX ZIP structure | PASS — ZIP integrity passed; 11 slides and embedded media found. |
| Final archive | ZIP CRC and extraction comparison | PASS — 180 entries; all extracted files matched the staged tree by path, size and SHA-256. |

Historical runtime and k6 evidence is preserved in this directory and under `../../loadtest/`. Historical test artifacts are not substituted for the current verification above.
