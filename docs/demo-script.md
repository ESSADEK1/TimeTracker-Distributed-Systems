# Defense demo script

Run the validated setup first, in this exact order from the project root:

```powershell
Copy-Item .env.example .env
notepad .env
$env:TEST_PASSWORD = 'Choose-A-Temporary-Run-Password'
.\scripts\run-all.ps1
npm --prefix docs install
python -m pip install -r docs/requirements.txt
python scripts/generate-results.py
```

The long run includes image builds, health waits, authenticated E2E, F1–F5, 12 k6 summaries, at least 50 event-latency samples, and the one-versus-two-replica comparison. Raw evidence and transcripts are timestamped under `artifacts/experiments/`. The report and slides will show NOT EXECUTED for any run that failed or produced no valid raw data. Do not quote the old `evidence/` metrics as results of this version; they were measured before the service split.

## Five-minute presentation

1. Show the service boundaries: Core owns membership; Time owns entries; Reporting and Notifications are event consumers.
2. Show that an entry and its outbox event are committed together, then explain publisher confirms and retry.
3. Show the membership TTL behavior and the JSON 503 after the cached membership expires while Core is unavailable.
4. Use the timestamped F1–F5 raw output and generated tables to discuss the observed recovery, delivered events, and duplicate handling. If the corresponding raw file is missing, state NOT EXECUTED.
5. Present only the generated k6, event-latency, and replica plots. Cite the raw JSON file behind each table row.

To start the application without running experiments, use `docker compose up -d --build`, wait for `docker compose ps` to report healthy services, then open `http://localhost:5173`. Create a fresh account through the UI. Stop the stack with `docker compose down`.

This demo has not been exercised against Docker in the preparation session. The student must run it and describe observed behavior from their own raw files.
