#!/usr/bin/env python3
"""Fill the measured-results section of docs/results.md from raw run output.

Reads artifacts/experiments/ (written by scripts/run-all.ps1) and rewrites the
block between the MEASURED markers in docs/results.md. Nothing is invented:
a measurement with no raw file stays listed as "not measured".

Usage: python scripts/summarize-results.py
"""
import json
import re
import statistics
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "artifacts" / "experiments"
DOC = ROOT / "docs" / "results.md"
START, END = "<!-- MEASURED:START -->", "<!-- MEASURED:END -->"


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def metric(data, name, key):
    m = data.get("metrics", {}).get(name, {})
    return m.get("values", m).get(key)  # k6 versions differ: flat or under "values"


def k6_rows(files, pattern):
    groups = defaultdict(list)
    for f in files:
        m = re.search(pattern, f.name)
        if not m:
            continue
        d = load(f)
        p95, rate = metric(d, "http_req_duration", "p(95)"), metric(d, "http_reqs", "rate")
        failed = metric(d, "http_req_failed", "rate")
        if failed is None:
            failed = metric(d, "http_req_failed", "value")
        if p95 is not None and rate is not None:
            groups[tuple(int(g) for g in m.groups())].append((p95, rate, failed or 0.0))
    return groups


def med(values):
    return statistics.median(values)


def section_load():
    groups = k6_rows(sorted((RAW / "performance").glob("*.json")), r"-v(\d+)-r(\d+)\.json$")
    if not groups:
        return ["### Authenticated load test (k6)", "", "Not measured yet.", ""]
    by_vus = defaultdict(list)
    for (vus, _rep), rows in groups.items():
        by_vus[vus].extend(rows)
    out = ["### Authenticated load test (k6)", "",
           "| Virtual users | Runs | Median p95 latency (ms) | Median throughput (req/s) | Max HTTP failure rate |",
           "|---:|---:|---:|---:|---:|"]
    for vus in sorted(by_vus):
        r = by_vus[vus]
        out.append(f"| {vus} | {len(r)} | {med([x[0] for x in r]):.1f} | {med([x[1] for x in r]):.1f} | {max(x[2] for x in r) * 100:.2f}% |")
    return out + [""]


def section_latency():
    files = sorted(RAW.glob("event-latency-*.json"))
    best = None
    for f in files:
        d = load(f)
        if d.get("medianMs") is not None:
            best = (f, d)
    if not best:
        return ["### Event latency (timer stop to reporting projection)", "", "Not measured yet.", ""]
    f, d = best
    n = len(d.get("samples", []))
    return ["### Event latency (timer stop to reporting projection)", "",
            "| Samples | Median (ms) | p95 (ms) | Zero event loss | Source |", "|---:|---:|---:|---|---|",
            f"| {n} | {d['medianMs']} | {d['p95Ms']} | {'yes' if d.get('zeroEventLoss') else 'no'} | `{f.name}` |", ""]


def section_replicas():
    groups = k6_rows(sorted((RAW / "replicas").glob("*.json")), r"-r(\d+)-v(\d+)\.json$")
    if not groups:
        return ["### One vs two Time Service replicas", "", "Not measured yet.", ""]
    out = ["### One vs two Time Service replicas", "",
           "| Replicas | Virtual users | p95 latency (ms) | Throughput (req/s) |", "|---:|---:|---:|---:|"]
    for (replicas, vus) in sorted(groups):
        r = groups[(replicas, vus)]
        out.append(f"| {replicas} | {vus} | {med([x[0] for x in r]):.1f} | {med([x[1] for x in r]):.1f} |")
    return out + [""]


def main():
    block = "\n".join([START, *section_load(), *section_latency(), *section_replicas(), END])
    text = DOC.read_text(encoding="utf-8")
    if START not in text or END not in text:
        raise SystemExit("MEASURED markers not found in docs/results.md")
    new = re.sub(re.escape(START) + r".*?" + re.escape(END), lambda _: block, text, flags=re.S)
    DOC.write_text(new, encoding="utf-8")
    print("Updated", DOC.relative_to(ROOT))


if __name__ == "__main__":
    main()
