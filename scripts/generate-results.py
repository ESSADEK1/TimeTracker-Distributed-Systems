#!/usr/bin/env python3
"""Build the report, presentation, tables, matrix and graphs only from experiment files.

Requirements: Python 3.10+, Pillow, ReportLab, Node.js/npm, and the PptxGenJS
dependency declared by docs/package.json. Install with:
  npm --prefix docs install
  python -m pip install -r docs/requirements.txt
Run from any directory: python scripts/generate-results.py

Only raw files under artifacts/experiments are treated as results. The archived
evidence/ folder is deliberately excluded because it predates the service split.
Missing experiments are rendered as NOT EXECUTED; no example values are inserted.
"""
from __future__ import annotations

import json
import math
import os
import re
import shutil
import statistics
import subprocess
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (Image as PdfImage, KeepTogether, PageBreak,
    Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle)

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "artifacts" / "experiments"
OUT = ROOT / "docs" / "results"
GRAPHS = OUT / "graphs"
STAMP_RE = re.compile(r"-v(\d+)-r(\d+)\.json$", re.I)
VUS_RE = re.compile(r"-v(\d+)-r(\d+)\.json$", re.I)
PURPLE = (99, 54, 166)
INK = (32, 39, 56)
MUTED = (95, 103, 119)
GRID = (225, 223, 231)


def read_json(path: Path) -> Any | None:
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError):
        return None


def number(value: Any) -> float | None:
    try:
        result = float(value)
        return result if math.isfinite(result) else None
    except (TypeError, ValueError):
        return None


def load_raw() -> dict[str, Any]:
    runs: list[dict[str, Any]] = []
    for path in sorted((RAW / "performance").rglob("*.json")) if (RAW / "performance").exists() else []:
        data = read_json(path)
        match = VUS_RE.search(path.name)
        if not isinstance(data, dict) or not match:
            continue
        metrics = data.get("metrics") or {}
        duration = metrics.get("http_req_duration") or metrics.get("http_req_duration{expected_response:true}") or {}
        requests = metrics.get("http_reqs") or {}
        failed_metric=metrics.get("http_req_failed") or {}
        failed = (metrics.get("http_req_failed") or {}).get("fails")
        duration_ms=number((data.get("state") or {}).get("testRunDurationMs"))
        vus = number((metrics.get("vus_max") or {}).get("max"))
        p95 = number(duration.get("p(95)"))
        rate = number(requests.get("rate"))
        runs.append({"file": path.relative_to(ROOT).as_posix(), "vus": int(match.group(1)),
            "repetition": int(match.group(2)), "p95Ms": p95, "requestsPerSecond": rate,
            "failedRequests": failed, "peakVus": vus, "durationMs": duration_ms,
            "thresholds": duration.get("thresholds", {}),
            "failureThresholds": failed_metric.get("thresholds", {})})

    latency: list[dict[str, Any]] = []
    for path in sorted(RAW.glob("event-latency-*.json")):
        data = read_json(path)
        if isinstance(data, dict):
            values = [number(x.get("delayMs")) for x in data.get("samples", []) if isinstance(x, dict)]
            values = [x for x in values if x is not None]
            latency.append({"file": path.relative_to(ROOT).as_posix(), "sampleCount": len(values),
                "delaysMs": values, "collectedAt": data.get("collectedAt"),
                "complete": len(values) >= 50 and not data.get("error")})

    failures: list[dict[str, Any]] = []
    for path in sorted((RAW / "failures").glob("*.json")) if (RAW / "failures").exists() else []:
        data = read_json(path)
        if isinstance(data, dict):
            failures.append({"file": path.relative_to(ROOT).as_posix(), "results": data.get("scenarios", data.get("results", [])), "data": data})

    replica_runs = []
    replica_re = re.compile(r"-r(\d+)-v(\d+)\.json$", re.I)
    for path in sorted((RAW / "replicas").glob("*.json")) if (RAW / "replicas").exists() else []:
        data = read_json(path)
        match = replica_re.search(path.name)
        if not isinstance(data, dict) or not match:
            continue
        metrics = data.get("metrics") or {}
        duration = metrics.get("http_req_duration") or metrics.get("http_req_duration{expected_response:true}") or {}
        reqs = metrics.get("http_reqs") or {}
        replica_runs.append({"file": path.relative_to(ROOT).as_posix(), "runGroup": path.name.rsplit("-r", 1)[0],
            "replicas": int(match.group(1)), "vus": int(match.group(2)), "p95Ms": number(duration.get("p(95)")),
            "requestsPerSecond": number(reqs.get("rate"))})

    host_files = [p.relative_to(ROOT).as_posix() for p in sorted(RAW.glob("*-host-info.*"))]
    e2e_runs=[]
    for path in sorted(RAW.glob("*-e2e.json")):
        data=read_json(path)
        if isinstance(data,dict): e2e_runs.append({"file":path.relative_to(ROOT).as_posix(),"passed":data.get("passed"),"data":data})
    return {"generatedAtUtc": datetime.now(timezone.utc).isoformat(), "loadRuns": runs,
        "eventLatency": latency, "failureRuns": failures, "replicaRuns": replica_runs,
        "hostInfoFiles": host_files, "e2eRuns":e2e_runs}


def fmt(value: Any, suffix: str = "") -> str:
    return "NOT EXECUTED" if value is None else f"{value:.2f}{suffix}"


def k6_threshold_status(row: dict[str, Any]) -> str:
    values=list((row.get("thresholds") or {}).values())+list((row.get("failureThresholds") or {}).values())
    if any(value is False for value in values): return "FAIL"
    if values and all(value is True for value in values): return "PASS"
    return "NOT EXECUTED"


def all_failure_rows(raw: dict[str, Any]) -> list[dict[str, Any]]:
    rows = []
    for experiment in raw["failureRuns"]:
        for item in experiment["results"]:
            if not isinstance(item, dict):
                continue
            rows.append({"scenario": item.get("scenario", "unknown"),
                "recoveryMs": number(item.get("recoveryMs")), "entriesWritten": item.get("entriesWritten"),
                "eventsDelivered": item.get("eventsDelivered"), "zeroEventLoss": item.get("zeroEventLoss"),
                "passed": item.get("passed"), "file": experiment["file"]})
    return rows


def chart_font(size: int) -> ImageFont.ImageFont:
    candidates = [r"C:\Windows\Fonts\arial.ttf", "DejaVuSans.ttf"]
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size=size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def chart(path: Path, title: str, series: list[tuple[str, list[tuple[float, float]]]],
          x_label: str, y_label: str, empty: str, categorical: bool = False) -> None:
    w, h = 1200, 650
    im = Image.new("RGB", (w, h), "white")
    d = ImageDraw.Draw(im)
    body_font, title_font = chart_font(19), chart_font(27)
    d.text((65, 28), title, fill=INK, font=title_font)
    left, right, top, bottom = 105, 1150, 100, 545
    points = [p for _, vals in series for p in vals]
    if not points:
        d.rounded_rectangle((left, top + 120, right, bottom - 100), radius=18, fill=(246, 244, 249), outline=GRID, width=2)
        d.text((left + 28, top + 190), empty, fill=MUTED, font=body_font)
        d.text((left, 585), x_label, fill=MUTED, font=body_font)
        d.text((24, 80), y_label, fill=MUTED, font=body_font)
        im.save(path)
        return
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    xmin, xmax = min(xs), max(xs)
    ymin, ymax = min(0.0, min(ys)), max(ys)
    if xmax == xmin: xmax = xmin + 1
    if ymax == ymin: ymax = ymin + 1
    ymax *= 1.12
    for i in range(6):
        y = bottom - i * (bottom-top) / 5
        d.line((left, y, right, y), fill=GRID, width=1)
        val = ymin + i * (ymax-ymin) / 5
        d.text((40, y-5), f"{val:.1f}", fill=MUTED, font=body_font)
    d.line((left, top, left, bottom), fill=INK, width=2)
    d.line((left, bottom, right, bottom), fill=INK, width=2)
    palette = [(99,54,166),(229,139,56),(35,135,130),(194,71,91),(64,112,190)]
    for idx, (label, vals) in enumerate(series):
        color = palette[idx % len(palette)]
        coords=[]
        for x,y in vals:
            px = left + (x-xmin)/(xmax-xmin)*(right-left)
            py = bottom - (y-ymin)/(ymax-ymin)*(bottom-top)
            coords.append((int(px),int(py)))
        if len(coords)>1: d.line(coords, fill=color, width=4)
        for px,py in coords: d.ellipse((px-7,py-7,px+7,py+7), fill=color)
        lx = left + idx*210
        d.line((lx, 70, lx+28, 70), fill=color, width=4)
        d.text((lx+35,64),label,fill=INK,font=body_font)
    for value in sorted(set(xs)):
        px=left+(value-xmin)/(xmax-xmin)*(right-left)
        d.text((px-15,bottom+12),str(int(value) if value.is_integer() else value),fill=MUTED,font=body_font)
    d.text((left, 600), x_label, fill=MUTED, font=body_font)
    d.text((18, 80), y_label, fill=MUTED, font=body_font)
    im.save(path)


def histogram(path: Path, samples: list[float]) -> None:
    w,h=1200,650; im=Image.new("RGB",(w,h),"white"); d=ImageDraw.Draw(im); body_font=chart_font(19); title_font=chart_font(27)
    d.text((65,28),"Stop to reporting projection latency (ms)",fill=INK,font=title_font)
    if not samples:
        d.rounded_rectangle((105,220,1150,445),radius=18,fill=(246,244,249),outline=GRID,width=2)
        d.text((135,315),"NOT EXECUTED - no current-architecture raw samples (minimum: 50)",fill=MUTED,font=body_font)
        im.save(path); return
    bins=min(12,max(5,math.ceil(math.sqrt(len(samples))))); lo=min(samples); hi=max(samples)
    if hi==lo: hi=lo+1
    counts=[0]*bins
    for x in samples: counts[min(bins-1,int((x-lo)/(hi-lo)*bins))]+=1
    top,bottom=100,545; left,right=105,1150; maxc=max(counts) or 1; bw=(right-left)/bins
    for i,c in enumerate(counts):
        x=left+i*bw; bh=c/maxc*(bottom-top)
        d.rectangle((x+4,bottom-bh,x+bw-4,bottom),fill=PURPLE)
        d.text((x+bw/2-8,bottom+10),str(c),fill=MUTED,font=body_font)
    d.line((left,bottom,right,bottom),fill=INK,width=2)
    d.text((left,600),f"Delay range: {lo:.2f} to {hi:.2f} ms; n={len(samples)}",fill=MUTED,font=body_font)
    im.save(path)


def tables(raw: dict[str, Any]) -> tuple[str, str]:
    load = ["| VUs | Rep | p95 latency (ms) | Throughput (req/s) | Thresholds | Source |", "|---:|---:|---:|---:|---|---|"]
    for row in raw["loadRuns"]:
        load.append(f"| {row['vus']} | {row['repetition']} | {fmt(row['p95Ms'])} | {fmt(row['requestsPerSecond'])} | {k6_threshold_status(row)} | `{row['file']}` |")
    if not raw["loadRuns"]: load.append("| NOT EXECUTED | — | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No current raw k6 summaries |")
    failures = ["| Scenario | Recovery (ms) | Entries | Events | Zero loss | Source |", "|---|---:|---:|---:|---|---|"]
    frows=all_failure_rows(raw)
    for row in frows:
        failures.append(f"| {row['scenario']} | {fmt(row['recoveryMs'])} | {row['entriesWritten'] if row['entriesWritten'] is not None else 'NOT EXECUTED'} | {row['eventsDelivered'] if row['eventsDelivered'] is not None else 'NOT EXECUTED'} | {row['zeroEventLoss'] if row['zeroEventLoss'] is not None else 'NOT EXECUTED'} | `{row['file']}` |")
    if not frows:
        for scenario in ["F1 RabbitMQ stopped","F2 Reporting stopped","F3 Core stopped across cache TTL","F4 Time Service restart","F5 duplicate delivery"]:
            failures.append(f"| {scenario} | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No raw run |")
    events=["| Raw file | Samples | Median (ms) | p95 (ms) | Status |", "|---|---:|---:|---:|---|"]
    for item in raw["eventLatency"]:
        vals=item["delaysMs"]
        med=statistics.median(vals) if vals else None
        p95=sorted(vals)[max(0,math.ceil(.95*len(vals))-1)] if vals else None
        events.append(f"| `{item['file']}` | {len(vals)} | {fmt(med)} | {fmt(p95)} | {'PASS' if item['complete'] else 'NOT EXECUTED (need >=50 samples)'} |")
    if not raw["eventLatency"]: events.append("| No current raw event-latency file | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED |")
    rep=["| Replicas | VUs | p95 (ms) | Throughput (req/s) | Source |", "|---:|---:|---:|---:|---|"]
    for row in raw["replicaRuns"]:
        rep.append(f"| {row['replicas']} | {row['vus']} | {fmt(row['p95Ms'])} | {fmt(row['requestsPerSecond'])} | `{row['file']}` |")
    if not raw["replicaRuns"]: rep.append("| NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | NOT EXECUTED | No replica comparison files |")
    md="\n".join(["# Raw experiment tables", "", "Generated from `artifacts/experiments/` only. `evidence/` is excluded because those measurements predate the service split.", "", "## Authenticated k6", *load, "", "## Failure recovery", *failures, "", "## Event latency", *events, "", "## Replica comparison", *rep, ""])
    tex=[]
    for title, rows in [("Authenticated k6",load),("Failure recovery",failures),("Event latency",events),("Replica comparison",rep)]:
        tex += [f"\\subsection*{{{title}}}"]
        header=[c.strip() for c in rows[0].strip("|").split("|")]
        spec="|"+"|".join("l" if i==0 or i==len(header)-1 else "r" for i in range(len(header)))+"|"
        tex.append(f"\\begin{{tabular}}{{{spec}}}\\hline")
        for line in [rows[0],*rows[2:]]:
            cells=[c.strip().strip("`") for c in line.strip("|").split("|")]
            esc=[x.replace("\\",r"\textbackslash{}").replace("_",r"\_").replace("%",r"\%") for x in cells]
            tex.append(" & ".join(esc)+r" \\ \hline")
        tex += ["\\end{tabular}",""]
    return md,"\n".join(tex)


def make_pdfs_and_pptx(raw: dict[str, Any], md_tables: str) -> None:
    GRAPHS.mkdir(parents=True,exist_ok=True); OUT.mkdir(parents=True,exist_ok=True)
    by_load=defaultdict(list)
    for row in raw["loadRuns"]:
        if row["p95Ms"] is not None: by_load[row["repetition"]].append((row["vus"],row["p95Ms"]))
    # Match series by repetition so the three repeated runs remain visible.
    latency_series=[]; throughput_series=[]
    for rep in sorted({r["repetition"] for r in raw["loadRuns"]}):
        latency_series.append((f"rep {rep}",[(r["vus"],r["p95Ms"]) for r in raw["loadRuns"] if r["repetition"]==rep and r["p95Ms"] is not None]))
        throughput_series.append((f"rep {rep}",[(r["vus"],r["requestsPerSecond"]) for r in raw["loadRuns"] if r["repetition"]==rep and r["requestsPerSecond"] is not None]))
    chart(GRAPHS/"latency-vs-load.png","Authenticated API p95 latency by load",latency_series,"Virtual users","p95 latency (ms)","NOT EXECUTED - no current k6 JSON summaries")
    chart(GRAPHS/"throughput-vs-load.png","Authenticated API throughput by load",throughput_series,"Virtual users","requests per second","NOT EXECUTED - no current k6 JSON summaries")
    delays=[x for run in raw["eventLatency"] if run["complete"] for x in run["delaysMs"]]
    histogram(GRAPHS/"event-latency-distribution.png",delays)
    frows=all_failure_rows(raw)
    scenarios=[("F1",[r["recoveryMs"] for r in frows if r["scenario"].startswith("F1") and r["recoveryMs"] is not None]),
        ("F2",[r["recoveryMs"] for r in frows if r["scenario"].startswith("F2") and r["recoveryMs"] is not None]),
        ("F3",[r["recoveryMs"] for r in frows if r["scenario"].startswith("F3") and r["recoveryMs"] is not None]),
        ("F4",[r["recoveryMs"] for r in frows if r["scenario"].startswith("F4") and r["recoveryMs"] is not None]),
        ("F5",[r["recoveryMs"] for r in frows if r["scenario"].startswith("F5") and r["recoveryMs"] is not None])]
    recovery_series=[("recovery",[(i+1,statistics.mean(v)) for i,(_,v) in enumerate(scenarios) if v])]
    chart(GRAPHS/"failure-recovery-times.png","Failure recovery times",recovery_series,"Scenario index: F1-F5","recovery (ms)","NOT EXECUTED - no current F1-F5 JSON results")

    fr=all_failure_rows(raw)
    event_complete=[x for x in raw["eventLatency"] if x["complete"]]
    p95s=[r["p95Ms"] for r in raw["loadRuns"] if r["p95Ms"] is not None]
    test_files=sorted((ROOT/"artifacts"/"test-results").glob("*-session-go-tests.json"))
    test_results=read_json(test_files[-1]) if test_files else None
    test_rows=[(x.get("module","unknown"),x.get("status","NOT EXECUTED")) for x in test_results] if isinstance(test_results,list) else []
    test_md="\n".join(["| Module | go test ./... |","|---|---|",*[f"| {module} | {status} |" for module,status in test_rows]]) if test_rows else "| Module | go test ./... |\n|---|---|\n| All modules | NOT EXECUTED |"
    report_md=f"""# TimeTracker Distributed Final - rapport de résultats

**État calculé à partir des fichiers bruts présents dans `artifacts/experiments/`.** Les données de `evidence/` proviennent d'avant la séparation des services et ne sont pas utilisées comme résultats de cette architecture.

## Résumé

Les tests unitaires Go et les expériences exécutées sont présentés selon leurs fichiers de preuve. Les expériences absentes restent marquées NOT EXECUTED. Aucun résultat n'est extrapolé.

## Architecture et changements livrés

Core gère les comptes, espaces et adhésions. Time Service possède les entrées de temps. Les événements sont inscrits dans l'outbox au cours de la transaction d'écriture, puis relayés avec publisher confirms. Reporting et Notifications dédupliquent les identifiants d'événement et acquittent après persistance. Le cache d'adhésion expire selon la configuration; une adhésion non vérifiable après expiration produit une réponse JSON 503.

Les lectures Core utilisées par les vues et rapports récupèrent désormais les données du Time Service. Le Gateway conserve le routage des chemins temporels.

## Tests unitaires

Les sorties de `go test ./...` par module sont conservées dans `artifacts/test-results/`.

{test_md}

## Expériences et mesures

Les tableaux ci-dessous sont produits depuis les JSON présents dans `artifacts/experiments/`.

{md_tables.split('## Failure recovery')[0].replace('# Raw experiment tables','')}

## Limites d'exécution

Le ZIP ne contient pas de résultat simulé. Les exécutions E2E, Docker, RabbitMQ, F1-F5, k6, mesure d'au moins 50 échantillons et comparaison de réplicas restent NOT EXECUTED tant que leurs fichiers bruts ne sont pas produits sur la machine étudiante.

## Reproduction

Depuis la racine du dépôt, suivre `README.md` puis `docs/testing.md`. Les scripts y enregistrent les sorties brutes horodatées.
"""
    (ROOT/"docs"/"rapport-final.md").write_text(report_md,encoding="utf-8")

    styles=getSampleStyleSheet()
    styles.add(ParagraphStyle(name="ReportTitle",parent=styles["Title"],fontSize=21,leading=25,textColor=colors.HexColor("#202738"),alignment=TA_CENTER,spaceAfter=14))
    styles.add(ParagraphStyle(name="ReportH1",parent=styles["Heading1"],fontSize=14,leading=17,textColor=colors.HexColor("#6336A6"),spaceBefore=9,spaceAfter=5))
    styles.add(ParagraphStyle(name="ReportBody",parent=styles["BodyText"],fontSize=9,leading=12,spaceAfter=5))
    story=[Paragraph("TimeTracker Distributed Final",styles["ReportTitle"]),Paragraph("Rapport technique et résultats mesurés",styles["Heading2"]),Spacer(1,8),Paragraph("Les mesures présentes proviennent uniquement des fichiers bruts de artifacts/experiments. Les preuves historiques du dossier evidence/ sont exclues des résultats de cette version.",styles["ReportBody"])]
    sections=[("Architecture livrée",["Core conserve l'identité, les workspaces et les adhésions.","Time Service possède les entrées et écrit l'événement dans la même transaction.","Le relay attend les publisher confirms et réessaie en cas d'indisponibilité.","Reporting et Notifications appliquent l'idempotence event_id avant ACK.","Core lit les données temporelles par l'API interne de Time Service."]),
        ("Tests et périmètre",["Les sorties Go sont conservées dans artifacts/test-results.","Les tests conteneurisés et expériences réelles exigent l'environnement de l'étudiant.","Aucun résultat d'expérience manquant n'est remplacé par une valeur illustrative."]),
        ("Résultats bruts",[(f"Résumés k6 présents: {len(raw['loadRuns'])}." if raw["loadRuns"] else "Mesures k6: NOT EXECUTED."),(f"Séries event-latency complètes: {len(event_complete)}." if event_complete else "Latence événementielle: NOT EXECUTED."),(f"Scénarios de panne enregistrés: {len(fr)}." if fr else "F1-F5: NOT EXECUTED."),(f"Comparaison de réplicas enregistrée: {len(raw['replicaRuns'])} fichier(s)." if raw["replicaRuns"] else "Comparaison de réplicas: NOT EXECUTED.")])]
    for title,bullets in sections:
        story.append(Paragraph(title,styles["ReportH1"]))
        for b in bullets: story.append(Paragraph("• "+b,styles["ReportBody"]))
    story.append(Paragraph("Résultats des tests Go",styles["ReportH1"]))
    unit_data=[[Paragraph("Module",styles["ReportBody"]),Paragraph("go test ./...",styles["ReportBody"])]]
    unit_data += [[Paragraph(module,styles["ReportBody"]),Paragraph(status,styles["ReportBody"])] for module,status in test_rows]
    if not test_rows: unit_data.append([Paragraph("All modules",styles["ReportBody"]),Paragraph("NOT EXECUTED",styles["ReportBody"])])
    unit_table=Table(unit_data,colWidths=[70*mm,45*mm],repeatRows=1)
    unit_table.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#F1EFF7")),("GRID",(0,0),(-1,-1),.3,colors.HexColor("#DAD7DE")),("VALIGN",(0,0),(-1,-1),"TOP"),("LEFTPADDING",(0,0),(-1,-1),4),("RIGHTPADDING",(0,0),(-1,-1),4)]))
    story.append(unit_table)
    graph_sections=[("Latence p95 selon la charge","latency-vs-load.png",bool(raw["loadRuns"]),"No current k6 summaries are present under artifacts/experiments/performance."),
        ("Débit selon la charge","throughput-vs-load.png",bool(raw["loadRuns"]),"No current k6 summaries are present under artifacts/experiments/performance."),
        ("Distribution de latence événementielle","event-latency-distribution.png",bool(event_complete),"No current event-latency run has at least 50 valid raw samples."),
        ("Temps de reprise F1-F5","failure-recovery-times.png",bool(fr),"No current F1-F5 recovery measurements are present under artifacts/experiments/failures.")]
    for title,filename,has_data,missing_reason in graph_sections:
        status="Raw experiment data plotted from artifacts/experiments/." if has_data else "NOT EXECUTED. "+missing_reason
        story += [PageBreak(),Paragraph(title,styles["ReportH1"]),PdfImage(str(GRAPHS/filename),width=175*mm,height=95*mm),Spacer(1,8),Paragraph(status,styles["ReportBody"])]
    story += [PageBreak(),Paragraph("Tables dérivées",styles["ReportH1"])]
    for line in md_tables.splitlines():
        if line.startswith("|"):
            rows=[]
            # Consume each contiguous Markdown table below in a simple pass.
            # The table itself is emitted by the parser below after this marker.
            break
    mdlines=md_tables.splitlines(); idx=0
    while idx<len(mdlines):
        line=mdlines[idx]
        if line.startswith("## "):
            story.append(Paragraph(line[3:],styles["ReportH1"])); idx+=1; continue
        if line.startswith("|"):
            tab=[]
            while idx<len(mdlines) and mdlines[idx].startswith("|"):
                cells=[c.strip().replace("`","") for c in mdlines[idx].strip("|").split("|")]
                if not all(set(c)<=set("-: ") for c in cells): tab.append([Paragraph(c.replace("&","&amp;"),styles["ReportBody"]) for c in cells])
                idx+=1
            if tab:
                n=max(map(len,tab)); widths=[175*mm/n]*n
                t=Table(tab,colWidths=widths,repeatRows=1)
                t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#F1EFF7")),("GRID",(0,0),(-1,-1),.3,colors.HexColor("#DAD7DE")),("VALIGN",(0,0),(-1,-1),"TOP"),("FONTSIZE",(0,0),(-1,-1),7),("LEFTPADDING",(0,0),(-1,-1),3),("RIGHTPADDING",(0,0),(-1,-1),3)]))
                story.append(t); story.append(Spacer(1,8))
            continue
        idx+=1
    pdf=ROOT/"docs"/"rapport-final.pdf"
    doc=SimpleDocTemplate(str(pdf),pagesize=A4,leftMargin=17*mm,rightMargin=17*mm,topMargin=16*mm,bottomMargin=17*mm,title="TimeTracker Distributed Final")
    doc.build(story)

    # Build a compact defense deck from the same raw summary.
    load_status=f"Current k6 summaries: {len(raw['loadRuns'])}; p95 values: {len(p95s)}" if raw["loadRuns"] else "NOT EXECUTED - current k6 raw files absent"
    event_status=f"Complete raw series (n >= 50): {len(event_complete)}" if event_complete else "NOT EXECUTED - no current series with at least 50 raw samples"
    failure_status=f"Raw F1-F5 results recorded: {len(fr)}" if fr else "NOT EXECUTED - F1-F5 raw results absent"
    replica_status=f"Raw replica summaries: {len(raw['replicaRuns'])}" if raw["replicaRuns"] else "NOT EXECUTED - replica comparison files absent"
    slides=[("Architecture","Core: identity and membership","Time: time entries and transactional outbox","RabbitMQ: confirmed asynchronous delivery","Reporting and Notifications: idempotent consumers"),
        ("Authorization and reads","Membership cache uses a configurable TTL","Expired cache plus Core outage returns JSON 503","Core views and reports read through Time Service","Gateway routes time requests to the owning service"),
        ("Reliability","Time entry and outbox row share one transaction","Relay retries and marks sent only after publisher confirm","Consumers commit before ACK","Poison messages are rejected to the configured DLQ"),
        ("Unit tests","Per-module Go test results are in artifacts/test-results","Time Service covers cache, outbox relay and idempotency","Tests use local fakes; no service containers are required"),
        ("Load results",load_status,"Latency by load and throughput charts are regenerated from k6 JSON","Missing levels are shown as NOT EXECUTED"),
        ("Event latency",event_status,"Measured from timer stop to visible Reporting projection","Only current raw event-latency files are included"),
        ("Failure experiments",failure_status,"F1 RabbitMQ; F2 Reporting; F3 Core and cache TTL","F4 Time restart; F5 duplicate delivery","Recovery and event-loss fields come from raw JSON"),
        ("Replica comparison",replica_status,"One versus two Time Service replicas","Same configured VUs and duration are recorded by the runner"),
        ("Historical evidence","Archived evidence was measured before the service split","Historical values are not current-architecture results","See evidence/README.md for provenance")]
    slide_data=[{"title": title, "bullets": list(bullets)} for title,*bullets in slides]
    deck_json=OUT/"presentation-content.json"
    deck_json.write_text(json.dumps(slide_data,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    node=os.environ.get("NODE") or shutil.which("node")
    if not node:
        raise RuntimeError("Node.js is required to generate the PPTX. Install Node.js and run npm --prefix docs install.")
    subprocess.run([node,"docs/generate_presentation.cjs"],cwd=ROOT,check=True)

    # Matching PDF slides, created from the same list.
    from reportlab.pdfgen import canvas
    w,h=landscape(A4); c=canvas.Canvas(str(ROOT/"docs"/"presentation.pdf"),pagesize=(w,h)); c.setTitle("TimeTracker - Defense presentation")
    for title,*bullets in slides:
        c.setFillColor(colors.HexColor("#202738")); c.rect(0,0,w,h,fill=1,stroke=0)
        c.setFillColor(colors.HexColor("#6336A6")); c.rect(0,h-5*mm,w,5*mm,fill=1,stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold",24); c.drawString(20*mm,h-25*mm,title)
        y=h-48*mm; c.setFont("Helvetica",15)
        for bullet in bullets:
            words=bullet.split(); line="• "; lines=[]
            for word in words:
                if len(line)+len(word)>82: lines.append(line); line="  "+word
                else: line+=word+" "
            if line.strip(): lines.append(line)
            c.setFillColor(colors.HexColor("#E8E6ED"))
            for ln in lines: c.drawString(25*mm,y,ln); y-=8*mm
            y-=7*mm
        c.setFillColor(colors.HexColor("#C9C5D2")); c.setFont("Helvetica",8); c.drawString(20*mm,8*mm,"TimeTracker | raw files only | missing values = NOT EXECUTED")
        c.showPage()
    c.save()


def update_matrix(raw: dict[str, Any]) -> None:
    test_files=sorted((ROOT/"artifacts"/"test-results").glob("*-session-go-tests.json"))
    tests=read_json(test_files[-1]) if test_files else None
    test_status={x.get("module"):x.get("status","NOT EXECUTED") for x in tests} if isinstance(tests,list) else {}
    failure_rows=all_failure_rows(raw)
    def scenario_status(prefix: str) -> str:
        found=[x for x in failure_rows if x["scenario"].startswith(prefix)]
        if not found: return "NOT EXECUTED"
        return "PASS" if all(x["passed"] is True and x["zeroEventLoss"] is True for x in found) else "FAIL"
    e2e=raw["e2eRuns"][-1]["passed"] if raw["e2eRuns"] else None
    expected={(v,r) for v in (10,50,100,200) for r in (1,2,3)}
    present={(x["vus"],x["repetition"]) for x in raw["loadRuns"]}
    threshold_states=[k6_threshold_status(x) for x in raw["loadRuns"]]
    if not raw["loadRuns"]: load_status="NOT EXECUTED"
    elif not expected.issubset(present): load_status="NOT EXECUTED (raw coverage incomplete)"
    elif "FAIL" in threshold_states: load_status="FAIL (k6 threshold failed)"
    elif all(x=="PASS" for x in threshold_states): load_status="PASS"
    else: load_status="NOT EXECUTED (k6 thresholds absent from raw summaries)"
    complete_events=[x for x in raw["eventLatency"] if x["complete"]]
    event_status="PASS" if complete_events else ("NOT EXECUTED" if not raw["eventLatency"] else "NOT EXECUTED (fewer than 50 valid samples)")
    replica_groups=defaultdict(set)
    for x in raw["replicaRuns"]: replica_groups[(x["runGroup"],x["vus"])].add(x["replicas"])
    replicas_complete=any({1,2}.issubset(v) for v in replica_groups.values())
    replica_status="PASS" if replicas_complete else ("NOT EXECUTED" if not raw["replicaRuns"] else "NOT EXECUTED (need matched one- and two-replica runs)")
    e2e_status="NOT EXECUTED" if e2e is None else ("PASS" if e2e else "FAIL")
    lines=["# Requirements matrix", "", "Implementation state and experiment status for this archive. Measured values are generated only from `artifacts/experiments/`; the archived `evidence/` folder is explicitly pre-split.", "", "| Requirement | Implementation / evidence | Status |", "|---|---|---|"]
    items=[
        ("Time Service owns time entries", "`time-service/`; entry writes and event outbox share a transaction", "IMPLEMENTED"),
        ("Membership cache with TTL and 503 fallback", "`time-service/cmd/server/membership.go`; unit tests", "IMPLEMENTED"),
        ("Outbox relay with publisher confirms and retry", "`time-service/cmd/server/outbox.go`; unit tests", "IMPLEMENTED"),
        ("Consumer event_id idempotency and commit-before-ACK", "`reporting/`, `notifications/`; unit tests", "IMPLEMENTED"),
        ("Core time views read Time Service", "dashboard, reports, project/task/member summaries", "IMPLEMENTED"),
        ("Docker runtime and authenticated E2E", "Timestamped `*-e2e.json`", e2e_status),
        ("F1 RabbitMQ stopped", "`artifacts/experiments/failures/`", scenario_status("F1")),
        ("F2 Reporting stopped", "`artifacts/experiments/failures/`", scenario_status("F2")),
        ("F3 Core stopped across membership TTL", "`artifacts/experiments/failures/`", scenario_status("F3")),
        ("F4 Time Service restart", "`artifacts/experiments/failures/`", scenario_status("F4")),
        ("F5 duplicate delivery", "`artifacts/experiments/failures/`", scenario_status("F5")),
        ("Authenticated k6 at 10/50/100/200 VUs, 3 repetitions", "`artifacts/experiments/performance/` JSON", load_status),
        ("Event latency, minimum 50 samples", "`artifacts/experiments/event-latency-*.json`", event_status),
        ("One versus two Time Service replicas", "`artifacts/experiments/replicas/` JSON", replica_status),
        ("Compose configuration review", "Read-only review; Docker commands not run here", "REVIEWED, NOT EXECUTED"),
        ("Technical report and presentation", "`docs/rapport-final.pdf`, `docs/presentation.pdf`, `.pptx`", "GENERATED FROM AVAILABLE RAW FILES"),
    ]
    for module in ["core-service","time-service","gateway","reporting","notifications"]:
        items.append((f"Go unit suite: {module}",f"`{module}/`: `go test ./...`",test_status.get(module,"NOT EXECUTED")))
    for title,src,status in items: lines.append(f"| {title} | {src} | {status} |")
    lines += ["", "## Raw measurements", "", "See [results-tables.md](results-tables.md). If a raw experiment is absent or incomplete, its table and graphs display NOT EXECUTED.", ""]
    (ROOT/"docs"/"requirements-matrix.md").write_text("\n".join(lines),encoding="utf-8")


def main() -> None:
    if not RAW.exists(): RAW.mkdir(parents=True)
    raw=load_raw()
    md,tex=tables(raw)
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/"results-tables.md").write_text(md,encoding="utf-8")
    (OUT/"results-tables.tex").write_text(tex,encoding="utf-8")
    (OUT/"results-summary.json").write_text(json.dumps(raw,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    make_pdfs_and_pptx(raw,md)
    update_matrix(raw)
    print(f"Generated report, deck, matrix, tables and graphs under {ROOT / 'docs'}")
    print(f"k6: {len(raw['loadRuns'])} raw summaries" if raw["loadRuns"] else "k6: NOT EXECUTED")
    print(f"Event latency: {sum(x['complete'] for x in raw['eventLatency'])} complete raw sets" if any(x["complete"] for x in raw["eventLatency"]) else "Event latency: NOT EXECUTED")
    print(f"Failure runs: {len(raw['failureRuns'])}" if raw["failureRuns"] else "Failure runs: NOT EXECUTED")
    print(f"Replica summaries: {len(raw['replicaRuns'])}" if raw["replicaRuns"] else "Replica comparison: NOT EXECUTED")


if __name__ == "__main__":
    main()
