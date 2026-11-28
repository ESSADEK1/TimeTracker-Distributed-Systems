# Handover

The implementation updates are complete in this archive. The five Go module suites pass; see `artifacts/test-results/20261128-session-go-tests.json`. Docker, Compose runtime, RabbitMQ, MariaDB, authenticated E2E, F1-F5, k6, event latency, and replica comparison were not run here.

On Windows, follow `README.md` and `docs/testing.md`: copy `.env.example` to `.env`, replace the development secrets, run each module's `go test ./...`, set `TEST_PASSWORD`, then run `scripts/run-all.ps1`. Install the document dependencies with `npm --prefix docs install` and `python -m pip install -r docs/requirements.txt`, then run `python scripts/generate-results.py` to refresh the report, presentation, graphs, tables, and matrix from raw files.

The old `evidence/` performance figures were measured before the service split; they are labeled and excluded from current results. Team size, TD/TP group, group leader, and member contribution details still require confirmation by the students and instructor. The supplied archive had no `.git` history.
