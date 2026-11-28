# Failure experiment output

No F1-F5 run has been executed in this archive preparation session. The student runner `scripts/run-failure-experiments.ps1` writes timestamped JSON and transcript files here after the student starts the stack with Docker.

Each run records scenario timestamps, recovery time where applicable, HTTP statuses and request timings, entry counts, delivered event counts, zero-loss checks, and pass/fail status. Missing scenario results remain NOT EXECUTED in the generated report.
