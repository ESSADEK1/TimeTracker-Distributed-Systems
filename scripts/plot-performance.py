#!/usr/bin/env python3
"""Plot measured results with Pillow. Missing data is skipped; nothing is ever filled with example values.

Reads (written by scripts/run-all.ps1 or the individual scripts):
  artifacts/experiments/performance/*-v<VUS>-r<REP>.json   k6 summaries   -> latency-vs-load.png, throughput-vs-load.png
  artifacts/experiments/event-latency-*.json               latency samples -> event-latency-distribution.png
  artifacts/experiments/replicas/*-r<N>-v<VUS>.json        k6 summaries   -> replicas-comparison.png

Charts go to artifacts/experiments/graphs/ (use --out to change, e.g. docs/results/graphs).
Usage: python scripts/plot-performance.py [--out DIR]
"""
import argparse
import json
import re
import statistics
from collections import defaultdict
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "artifacts" / "experiments"
INK, MUTED, LINE, ACCENT, ACCENT2 = "#202738", "#596273", "#e3e1e9", "#6336a6", "#e58b38"


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def metric(data, name, key):
    m = data.get("metrics", {}).get(name, {})
    return m.get("values", m).get(key)  # k6 versions differ: flat or under "values"


def k6_points(files, pattern):
    groups = defaultdict(list)
    for f in files:
        m = re.search(pattern, f.name)
        if not m:
            continue
        d = load(f)
        p95, rate = metric(d, "http_req_duration", "p(95)"), metric(d, "http_reqs", "rate")
        if p95 is not None and rate is not None:
            groups[tuple(int(g) for g in m.groups())].append((float(p95), float(rate)))
    return groups


def line_chart(path, title, xlabel, ylabel, series):
    """series: list of (label, [(x_label, y), ...], colour)."""
    w, h = 1100, 620
    im = Image.new("RGB", (w, h), "white")
    dr = ImageDraw.Draw(im)
    dr.text((55, 30), title, fill=INK)
    left, top, right, bottom = 100, 95, 1030, 525
    ymax = max((y for _, pts, _ in series for _, y in pts), default=0) or 1
    for j in range(5):
        y = bottom - (bottom - top) * j / 4
        dr.line((left, y, right, y), fill=LINE, width=1)
        dr.text((25, y - 7), f"{ymax * j / 4:.1f}", fill=MUTED)
    labels = sorted({xl for _, pts, _ in series for xl, _ in pts}, key=lambda s: float(s))
    pos = {xl: left + (right - left) * i / max(1, len(labels) - 1) for i, xl in enumerate(labels)}
    for xl in labels:
        dr.text((pos[xl] - 14, bottom + 18), xl, fill=INK)
    for k, (label, pts, colour) in enumerate(series):
        xy = [(pos[xl], bottom - (bottom - top) * y / ymax) for xl, y in sorted(pts, key=lambda p: float(p[0]))]
        if len(xy) > 1:
            dr.line(xy, fill=colour, width=4)
        for (x, y), (_, val) in zip(xy, sorted(pts, key=lambda p: float(p[0]))):
            dr.ellipse((x - 6, y - 6, x + 6, y + 6), fill=ACCENT2)
            dr.text((x - 30, y - 25), f"{val:.1f}", fill=colour)
        if len(series) > 1:
            dr.text((left + 10 + k * 160, top - 30), f"- {label}", fill=colour)
    dr.text((left, 570), f"{xlabel} (x) · {ylabel} (y) · median across repetitions", fill=MUTED)
    im.save(path)


def bar_chart(path, title, ylabel, items):
    """items: list of (label, value). Used where only one load level exists (replica comparison)."""
    w, h = 1100, 620
    im = Image.new("RGB", (w, h), "white")
    dr = ImageDraw.Draw(im)
    dr.text((55, 30), title, fill=INK)
    left, top, right, bottom = 100, 95, 1030, 525
    ymax = max(v for _, v in items) or 1
    for j in range(5):
        y = bottom - (bottom - top) * j / 4
        dr.line((left, y, right, y), fill=LINE, width=1)
        dr.text((25, y - 7), f"{ymax * j / 4:.1f}", fill=MUTED)
    slot = (right - left) / len(items)
    for i, (label, v) in enumerate(items):
        x0 = left + i * slot + slot * 0.25
        x1 = left + (i + 1) * slot - slot * 0.25
        y0 = bottom - (bottom - top) * v / ymax
        dr.rectangle((x0, y0, x1, bottom), fill=ACCENT if i % 2 == 0 else ACCENT2)
        dr.text((x0, y0 - 20), f"{v:.1f}", fill=INK)
        dr.text((x0, bottom + 18), label, fill=INK)
    dr.text((left, 570), f"{ylabel} (y) - median across repetitions", fill=MUTED)
    im.save(path)


def histogram(path, title, values):
    im = Image.new("RGB", (1100, 620), "white")
    dr = ImageDraw.Draw(im)
    dr.text((55, 30), title, fill=INK)
    values = sorted(values)
    n = len(values)
    bins = min(20, max(5, int(n ** 0.5)))
    top_v = max(values) or 1e-9
    counts = [0] * bins
    for v in values:
        counts[min(bins - 1, int(v / top_v * bins))] += 1
    high = max(counts) or 1
    for i, c in enumerate(counts):
        x0 = 100 + i * 900 / bins
        x1 = 100 + (i + 1) * 900 / bins - 3
        dr.rectangle((x0, 525 - 400 * c / high, x1, 525), fill=ACCENT)
    p95 = values[min(n - 1, int(0.95 * n))]
    dr.text((100, 560), f"n={n}; median={statistics.median(values):.1f} ms; p95={p95:.1f} ms; max={top_v:.1f} ms", fill=MUTED)
    dr.text((100, 580), "x: delay from timer stop to visible projection (ms), bins span 0..max", fill=MUTED)
    im.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(RAW / "graphs"))
    out = Path(ap.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)
    made = []

    groups = k6_points(sorted((RAW / "performance").glob("*.json")), r"-v(\d+)-r(\d+)\.json$")
    if groups:
        by_vus = defaultdict(list)
        for (vus, _), rows in groups.items():
            by_vus[vus].extend(rows)
        lat = [(str(v), statistics.median(r[0] for r in rows)) for v, rows in by_vus.items()]
        thr = [(str(v), statistics.median(r[1] for r in rows)) for v, rows in by_vus.items()]
        line_chart(out / "latency-vs-load.png", "TimeTracker - p95 HTTP latency by load", "Virtual users", "ms", [("p95", lat, ACCENT)])
        line_chart(out / "throughput-vs-load.png", "TimeTracker - throughput by load", "Virtual users", "requests/second", [("req/s", thr, ACCENT)])
        made += ["latency-vs-load.png", "throughput-vs-load.png"]
    else:
        print("HTTP charts skipped: no k6 summaries in artifacts/experiments/performance.")

    delays = []
    for f in sorted(RAW.glob("event-latency-*.json")):
        d = load(f)
        if d.get("samples"):
            delays = [float(s["delayMs"]) for s in d["samples"] if "delayMs" in s]
    if delays:
        histogram(out / "event-latency-distribution.png", "TimeTracker - event projection latency distribution", delays)
        made.append("event-latency-distribution.png")
    else:
        print("Event latency chart skipped: no event-latency-*.json with samples.")

    rep = k6_points(sorted((RAW / "replicas").glob("*.json")), r"-r(\d+)-v(\d+)\.json$")
    if rep:
        vus_levels = sorted({v for _, v in rep})
        for metric_name, idx, unit in (("p95 latency", 0, "ms"), ("throughput", 1, "requests/second")):
            for v in vus_levels:
                items = [(f"{r} replica(s)", statistics.median(x[idx] for x in rows)) for (r, vv), rows in sorted(rep.items()) if vv == v]
                name = f"replicas-{metric_name.split()[0]}-{v}vu.png"
                bar_chart(out / name, f"TimeTracker - {metric_name} at {v} virtual users", unit, items)
                made.append(name)
    else:
        print("Replica chart skipped: no k6 summaries in artifacts/experiments/replicas.")

    print(f"Wrote {len(made)} chart(s) to {out}: {', '.join(made) or 'none'}")


if __name__ == "__main__":
    main()
