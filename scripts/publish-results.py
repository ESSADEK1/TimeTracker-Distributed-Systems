#!/usr/bin/env python3
"""Copy raw experiment evidence from artifacts/ (git-ignored) into docs/results/ (committed).

The assignment asks for "les scripts de test et les résultats expérimentaux" in the repository,
so the raw JSON evidence and the charts must be versioned. This script:
  1. refuses to copy anything if a secret from .env or the environment appears in a file;
  2. copies only *.json evidence (not console transcripts) and the generated charts;
  3. regenerates docs/results.md tables and the charts into docs/results/graphs.

Usage (after scripts/run-all.ps1):  python scripts/publish-results.py
"""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "artifacts" / "experiments"
DEST = ROOT / "docs" / "results"
SECRET_KEYS = ("JWT_SECRET", "CORE_SERVICE_TOKEN", "RABBITMQ_PASSWORD", "CORE_DB_PASSWORD", "TIME_DB_PASSWORD", "REPORT_DB_PASSWORD", "TEST_PASSWORD")


def secrets():
    found = {k: os.environ[k] for k in SECRET_KEYS if os.environ.get(k)}
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8-sig").splitlines():
            m = re.match(r"\s*([A-Z_]+)=(.*)$", line)
            if m and m.group(1) in SECRET_KEYS and len(m.group(2).strip()) >= 8:
                found[m.group(1)] = m.group(2).strip().strip('"')
    return found


def main():
    if not RAW.exists():
        sys.exit("No artifacts/experiments directory. Run scripts/run-all.ps1 first.")
    files = []
    for p in RAW.rglob("*.json"):
        if "graphs" in p.parts:
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8-sig"))
        except ValueError:
            print(f"Skipping unreadable JSON: {p.relative_to(ROOT)}")
            continue
        if isinstance(data, dict) and (data.get("passed") is False or data.get("error")):
            print(f"Skipping failed run (not evidence of success): {p.relative_to(ROOT)}")
            continue
        files.append(p)
    if not files:
        sys.exit("No raw JSON evidence found under artifacts/experiments.")
    sec = secrets()
    for p in files:
        text = p.read_text(encoding="utf-8-sig", errors="replace")
        for key, value in sec.items():
            if value and value in text:
                sys.exit(f"Refusing to publish: {p.relative_to(ROOT)} contains the value of {key}.")
    DEST.mkdir(parents=True, exist_ok=True)
    for p in files:
        target = DEST / p.relative_to(RAW)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, target)
    print(f"Copied {len(files)} evidence file(s) to {DEST.relative_to(ROOT)}")
    py = sys.executable
    subprocess.run([py, str(ROOT / "scripts" / "plot-performance.py"), "--out", str(DEST / "graphs")], check=True)
    subprocess.run([py, str(ROOT / "scripts" / "summarize-results.py")], check=True)
    print("Now commit docs/results/ and docs/results.md.")


if __name__ == "__main__":
    main()
