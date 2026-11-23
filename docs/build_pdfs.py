"""Build the report and defense presentation PDFs using the bundled reportlab runtime."""
from pathlib import Path
import re
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table, TableStyle,
    PageBreak, KeepTogether,
)
from reportlab.graphics.shapes import Drawing, Rect, Line, String, Polygon

ROOT = Path(__file__).resolve().parent
BRAND = colors.HexColor("#A51B9B")
INK = colors.HexColor("#202027")
MUTED = colors.HexColor("#686875")
PALE = colors.HexColor("#F6F2F7")


def inline(text: str) -> str:
    code_spans = []
    def stash_code(match):
        code_spans.append(match.group(1))
        return f"CODETOKEN{len(code_spans)-1}X"
    text = re.sub(r"`([^`]+)`", stash_code, text.strip())
    text = escape(text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<!\*)\*([^*]+)\*", r"<i>\1</i>", text)
    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<font color="#A51B9B">\1</font>', text)
    for i, code in enumerate(code_spans):
        text = text.replace(f"CODETOKEN{i}X", f"<font name='Courier'>{escape(code)}</font>")
    return text


def system_diagram(kind: str):
    d = Drawing(500, 100 if kind != "sequence" else 135)
    def node(x, y, label, width=70):
        d.add(Rect(x,y,width,23,rx=4,ry=4,fillColor=PALE,strokeColor=BRAND,strokeWidth=.8))
        d.add(String(x+width/2,y+8,label,fontName="Helvetica-Bold",fontSize=7.5,textAnchor="middle",fillColor=INK))
    def arrow(x1,y1,x2,y2,label=""):
        d.add(Line(x1,y1,x2,y2,strokeColor=BRAND,strokeWidth=1.2))
        d.add(Polygon([x2,y2,x2-5,y2+2.5,x2-5,y2-2.5],fillColor=BRAND,strokeColor=BRAND))
        if label: d.add(String((x1+x2)/2,(y1+y2)/2+4,label,fontSize=6,fillColor=MUTED,textAnchor="middle"))
    if kind == "sequence":
        xs=[35,125,215,305,395]
        names=["User / Web","API","MariaDB","RabbitMQ","Reporting"]
        for x,n in zip(xs,names):
            node(x,104,n,72); d.add(Line(x+36,104,x+36,4,strokeColor=colors.HexColor("#B9B4BF"),strokeDashArray=[3,2]))
        steps=[(0,1,88,"stop timer"),(1,2,69,"commit entry"),(1,3,50,"publish event"),(3,4,31,"deliver / store"),(4,3,12,"ack")]
        for a,b,y,label in steps:
            x1=xs[a]+36; x2=xs[b]+36
            if x2 < x1:
                d.add(Line(x1,y,x2,y,strokeColor=BRAND,strokeWidth=1)); d.add(Polygon([x2,y,x2+5,y+2.5,x2+5,y-2.5],fillColor=BRAND,strokeColor=BRAND))
            else: arrow(x1,y,x2,y)
            d.add(String((x1+x2)/2,y+3,label,fontSize=6,fillColor=INK,textAnchor="middle"))
    else:
        labels = (["Web","Gateway","API","RabbitMQ","Reporting","Notifications"] if kind == "component" else ["web :5173","gateway :9090","api :8080","MariaDB :3306","RabbitMQ :5672","reporting :9200","notify :9100"])
        xs = ([8,92,176,260,344,428] if kind == "component" else [4,76,148,220,292,364,436])
        width = 62 if kind == "component" else 56
        y = 54
        for x,label in zip(xs,labels): node(x,y,label,width)
        for x1,x2 in zip(xs,xs[1:]): arrow(x1+width,y+11,x2,y+11)
        d.add(String(10,31,"REST" if kind == "component" else "All processes run on one Docker Compose host",fontSize=7,fillColor=MUTED))
        if kind == "component":
            d.add(String(266,31,"topic event fan-out to both consumers",fontSize=7,fillColor=MUTED))
            d.add(String(8,13,"Primary database and separate reporting schema",fontSize=7,fillColor=MUTED))
    return d


def throughput_chart():
    d = Drawing(500, 92)
    left, right, axis_y = 92, 470, 16
    d.add(String(4, 79, "Recorded stress throughput (requests/s)", fontName="Helvetica-Bold", fontSize=8.5, fillColor=INK))
    d.add(Line(left, axis_y, right, axis_y, strokeColor=MUTED, strokeWidth=.6))
    for value in range(0, 8001, 2000):
        x = left + (right-left)*value/8000
        d.add(Line(x, axis_y, x, 69, strokeColor=colors.HexColor("#E6E2E9"), strokeWidth=.4))
        d.add(String(x, 4, str(value), fontSize=6.5, fillColor=MUTED, textAnchor="middle"))
    for y,label,value,color in [(51,"Direct API",7710.3,BRAND),(29,"Gateway",2844.8,colors.HexColor("#BDAABB"))]:
        d.add(String(4,y+3,label,fontSize=7.5,fillColor=INK))
        width=(right-left)*value/8000
        d.add(Rect(left,y,width,12,rx=2,ry=2,fillColor=color,strokeColor=color))
        d.add(String(min(left+width+5,right-2),y+3,f"{value:,.1f}",fontName="Helvetica-Bold",fontSize=7,fillColor=INK))
    return d


def report_pdf():
    src = (ROOT / "report-final.md").read_text(encoding="utf-8")
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="TitleX", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=23, leading=27, textColor=INK, alignment=TA_LEFT, spaceAfter=4))
    styles.add(ParagraphStyle(name="SubtitleX", parent=styles["Normal"], fontSize=13, leading=17, textColor=BRAND, spaceAfter=12))
    styles.add(ParagraphStyle(name="H1X", parent=styles["Heading1"], fontSize=16, leading=20, textColor=BRAND, spaceBefore=13, spaceAfter=6, keepWithNext=True))
    styles.add(ParagraphStyle(name="H2X", parent=styles["Heading2"], fontSize=12, leading=15, textColor=INK, spaceBefore=8, spaceAfter=4, keepWithNext=True))
    styles.add(ParagraphStyle(name="BodyX", parent=styles["BodyText"], fontName="Helvetica", fontSize=9.3, leading=13, textColor=INK, spaceAfter=5))
    styles.add(ParagraphStyle(name="SmallX", parent=styles["BodyText"], fontSize=8, leading=10, textColor=MUTED, spaceAfter=4))
    styles.add(ParagraphStyle(name="BulletX", parent=styles["BodyText"], fontSize=9, leading=12, leftIndent=12, firstLineIndent=-8, spaceAfter=3))
    styles.add(ParagraphStyle(name="CodeX", parent=styles["BodyText"], fontName="Courier", fontSize=6.8, leading=9, textColor=INK, spaceAfter=0, wordWrap="CJK", splitLongWords=1))
    out = ROOT / "report-final.pdf"
    doc = BaseDocTemplate(str(out), pagesize=A4, leftMargin=20*mm, rightMargin=20*mm, topMargin=20*mm, bottomMargin=18*mm, title="TimeTracker Distributed Systems Report", author="TimeTracker project team")
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="body")
    def page(c, d):
        c.saveState(); w, h = A4
        c.setStrokeColor(BRAND); c.setLineWidth(1.2); c.line(20*mm, h-13*mm, w-20*mm, h-13*mm)
        c.setFont("Helvetica", 8); c.setFillColor(MUTED)
        c.drawString(20*mm, 9*mm, "TimeTracker | Distributed Systems Project")
        c.drawRightString(w-20*mm, 9*mm, f"{d.page}")
        c.restoreState()
    doc.addPageTemplates([PageTemplate(id="report", frames=[frame], onPage=page)])
    story, lines = [], src.splitlines()
    i, in_code, code = 0, False, []
    first_h1 = True
    while i < len(lines):
        line = lines[i].rstrip()
        if line.startswith("```"):
            if in_code:
                if code and any("flowchart" in x or "sequenceDiagram" in x for x in code):
                    kind = "sequence" if any("sequenceDiagram" in x for x in code) else ("deployment" if any("flowchart TB" in x for x in code) else "component")
                    story.append(KeepTogether([
                        Paragraph({"sequence":"Timer stop, event delivery, projection commit, and acknowledgement sequence.","deployment":"Docker Compose deployment on one host; ports shown for application services.","component":"Component communication: synchronous REST and asynchronous RabbitMQ event fan-out."}[kind], styles["SmallX"]),
                        system_diagram(kind),
                    ]))
                else:
                    code_lines = [escape(x) for x in code if x.strip()]
                    if code_lines:
                        cell = Paragraph("<br/>".join(code_lines), styles["CodeX"])
                        box = Table([[cell]], colWidths=[doc.width], hAlign="LEFT")
                        box.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE),("BOX",(0,0),(-1,-1),.35,colors.HexColor("#DAD7DE")),("LEFTPADDING",(0,0),(-1,-1),6),("RIGHTPADDING",(0,0),(-1,-1),6),("TOPPADDING",(0,0),(-1,-1),4),("BOTTOMPADDING",(0,0),(-1,-1),4)]))
                        story += [box, Spacer(1,5)]
                code, in_code = [], False
            else: in_code = True
            i += 1; continue
        if in_code:
            code.append(line); i += 1; continue
        if not line.strip() or line.strip() == "---":
            i += 1; continue
        if line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                cells = [x.strip() for x in lines[i].strip().strip("|").split("|")]
                if not all(re.fullmatch(r"[-: ]+", cell or " ") for cell in cells):
                    rows.append(cells)
                i += 1
            if rows:
                n = max(map(len, rows)); data = []
                for ri, row in enumerate(rows):
                    row += [""] * (n-len(row))
                    data.append([Paragraph(inline(cell), styles["SmallX"]) for cell in row])
                widths = [doc.width/n]*n
                t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
                t.setStyle(TableStyle([
                    ("BACKGROUND", (0,0),(-1,0), PALE), ("TEXTCOLOR",(0,0),(-1,0),INK),
                    ("LINEBELOW",(0,0),(-1,0),0.8,BRAND), ("GRID",(0,0),(-1,-1),0.25,colors.HexColor("#DAD7DE")),
                    ("VALIGN",(0,0),(-1,-1),"TOP"), ("LEFTPADDING",(0,0),(-1,-1),5),
                    ("RIGHTPADDING",(0,0),(-1,-1),5), ("TOPPADDING",(0,0),(-1,-1),4),
                    ("BOTTOMPADDING",(0,0),(-1,-1),4),
                ]))
                story += [Spacer(1,3), t, Spacer(1,6)]
            continue
        if line.startswith("# "):
            story.append(Paragraph(inline(line[2:]), styles["TitleX"])); i += 1; continue
        if line.startswith("## "):
            title = line[3:]
            if first_h1:
                story.append(Paragraph(inline(title), styles["SubtitleX"])); first_h1 = False
            else:
                story.append(Paragraph(inline(title), styles["H1X"]))
            i += 1; continue
        if line.startswith("### "):
            if line[4:] == "Deployment diagram": story.append(PageBreak())
            story.append(Paragraph(inline(line[4:]), styles["H2X"])); i += 1; continue
        if line.startswith("> "):
            story.append(Paragraph(inline(line[2:]), styles["SmallX"])); i += 1; continue
        if line.startswith("- ") or line.startswith("* "):
            story.append(Paragraph("• " + inline(line[2:]), styles["BulletX"])); i += 1; continue
        if re.match(r"^\d+\.\s", line):
            story.append(Paragraph(inline(line), styles["BulletX"])); i += 1; continue
        # Join wrapped Markdown source lines into one readable paragraph.
        para = [line.strip()]; i += 1
        while i < len(lines) and lines[i].strip() and not lines[i].startswith(("#", "|", "```", "> ", "- ", "* ")) and not re.match(r"^\d+\.\s", lines[i]):
            para.append(lines[i].strip()); i += 1
        joined = " ".join(para)
        story.append(Paragraph(inline(joined), styles["BodyX"]))
        if "gateway run achieved about 37%" in joined.lower():
            story.append(throughput_chart())
            story.append(Paragraph("Figure: The gateway recorded about 37% of direct API throughput in these runs. The extra proxy path is a plausible contributor, but this comparison does not isolate causality.", styles["SmallX"]))
    doc.build(story)
    return out


SLIDES = [
    ("Problem and objective", ["Timer writes should remain quick and available.", "Report processing is secondary work that can happen asynchronously.", "Goal: isolate downstream processing in independently deployed consumers."], "TimeTracker's API remains the source of truth; this project adds distributed consumers around it."),
    ("Architecture: seven Compose services", ["Web → Gateway → API → MariaDB", "API → RabbitMQ → Reporting Service → reporting schema", "RabbitMQ → Notifications Service → JSONL volume", "All seven processes run in containers on one host."], "Reporting has a separate schema, while sharing the MariaDB server."),
    ("REST and AMQP", ["REST: browser to gateway, gateway to API, API to reporting summary.", "REST provides an immediate request and response.", "RabbitMQ topic events fan out to Reporting and Notifications.", "Consumers process and reconnect independently."], "Timer events include entry, workspace, user, project, minutes, and timestamps."),
    ("Timer stop and projection", ["1. API commits the stopped entry to primary MariaDB.", "2. Publisher sends timer.stopped asynchronously.", "3. Reporting inserts, then acknowledges after commit.", "4. Unique (event_type, entry_id) makes delivery idempotent.", "5. UI reads via the authenticated workspace proxy."], "The projection is eventually consistent; the report may lag behind the write."),
    ("Failure behavior and limits", ["Broker outage: primary timer write continues; publisher retries in memory.", "Reporting outage: distributed card is unavailable; main report is separate.", "API outage: gateway returns 502.", "API restart or buffer overflow can lose pending events.", "One host; shared DB server; update/delete projection events are missing."], "This is a teaching prototype, not a high-availability multi-host cluster."),
    ("Archived HTTP stress results", ["Direct API: 7,710.3 req/s | median 2.92 ms | p95 15.08 ms", "Gateway: 2,844.8 req/s | median 12.15 ms | p95 30.89 ms", "50 VUs; zero failed requests in both archived files.", "Endpoints: health and plans only; not report or event latency."], "Gateway achieved ~37% of direct throughput. The extra proxy hop plausibly adds cost; the test does not isolate causality."),
    ("Integration and latency evidence", ["All four go test ./... package runs passed; Gateway and Notifications tests were added.", "Integration and latency scripts were attempted, but localhost:9090 refused connections.", "The latency run collected zero samples; there is no median or p95 yet.", "Repeat both experiments after Docker Engine starts."], "Compose up and broker-stop were blocked by the unavailable Docker Engine; no successful end-to-end outcome is claimed."),
    ("Conclusion and contribution areas", ["REST supports immediate calls; RabbitMQ decouples consumers.", "Independent reporting isolates projection processing from primary writes.", "Mohamed Aderak: full-stack frontend and backend application.", "Oussama Essadek: distributed services, deployment, tests and evaluation."], "Assignment asks for 3–4 students; the reported team has two. Confirm any approved exception."),
    ("Five-minute broker outage demo", ["1. Show the distributed report.", "2. Stop RabbitMQ with the outage script.", "3. Stop a timer while the broker is down.", "4. Restart broker; show reconnect logs.", "5. Refresh report and capture real recovery evidence."], "Keep the API running while unconfirmed events remain in its in-memory buffer."),
]


def wrap(c, text, x, y, width, font="Helvetica", size=19, leading=27, color=INK):
    words = text.split(); lines=[]; line=""
    for word in words:
        candidate = (line+" "+word).strip()
        if stringWidth(candidate,font,size) > width and line:
            lines.append(line); line=word
        else: line=candidate
    if line: lines.append(line)
    c.setFillColor(color); c.setFont(font,size)
    for ln in lines:
        c.drawString(x,y,ln); y -= leading
    return y


def presentation_pdf():
    out = ROOT / "presentation.pdf"
    w,h=landscape(A4)
    c=canvas.Canvas(str(out),pagesize=(w,h),pageCompression=1)
    c.setTitle("TimeTracker Distributed Systems Presentation")
    c.setAuthor("TimeTracker project team")
    total=len(SLIDES)+1
    # Cover
    c.setFillColor(INK); c.rect(0,0,w,h,fill=1,stroke=0)
    c.setFillColor(BRAND); c.rect(0,0,12*mm,h,fill=1,stroke=0)
    c.setFillColor(colors.white); c.setFont("Helvetica-Bold",32); c.drawString(30*mm,h-58*mm,"TimeTracker")
    c.setFillColor(colors.HexColor("#E8D8E8")); c.setFont("Helvetica",21); c.drawString(30*mm,h-74*mm,"Distributed Systems Project")
    c.setFont("Helvetica",13); c.drawString(30*mm,h-92*mm,"Asynchronous reporting for a time-tracking application")
    c.setFillColor(colors.HexColor("#D4D0D8")); c.setFont("Helvetica",10); c.drawString(30*mm,26*mm,"Module: Systèmes Répartis et Distribués  |  23 November 2026")
    c.drawString(30*mm,18*mm,"Team: Mohamed Aderak  |  Oussama Essadek")
    c.showPage()
    for num,(title,bullets,caption) in enumerate(SLIDES,1):
        c.setFillColor(colors.white); c.rect(0,0,w,h,fill=1,stroke=0)
        c.setFillColor(BRAND); c.rect(0,h-5*mm,w,5*mm,fill=1,stroke=0)
        c.setFillColor(INK); c.setFont("Helvetica-Bold",25); c.drawString(19*mm,h-24*mm,title)
        c.setStrokeColor(colors.HexColor("#E3DFE7")); c.line(19*mm,h-30*mm,w-19*mm,h-30*mm)
        y=h-47*mm; avail=w-44*mm
        # A horizontal architecture motif on slide 2.
        if num==2:
            boxes=[("WEB",19), ("GATEWAY",65), ("API",121), ("RABBITMQ",177), ("REPORTING",242)]
            bx=19*mm; by=h-68*mm; bw=38*mm; bh=13*mm
            for label,offset in boxes:
                x=offset*mm
                c.setFillColor(PALE if label!="RABBITMQ" else colors.HexColor("#F0D8EE")); c.roundRect(x,by,bw,bh,3*mm,fill=1,stroke=0)
                c.setFillColor(INK); c.setFont("Helvetica-Bold",9); c.drawCentredString(x+bw/2,by+4.5*mm,label)
            c.setStrokeColor(BRAND); c.setLineWidth(1.5)
            for a,b in [(57,65),(103,121),(159,177),(215,242)]:
                c.line(a*mm,by+bh/2,b*mm,by+bh/2)
                c.line((b-2)*mm,by+bh/2+1.5*mm,b*mm,by+bh/2)
                c.line((b-2)*mm,by+bh/2-1.5*mm,b*mm,by+bh/2)
            c.setFont("Helvetica",8); c.setFillColor(MUTED)
            c.drawString(177*mm,by-7*mm,"RabbitMQ → Notifications → JSONL")
            c.drawString(121*mm,by-13*mm,"API → MariaDB timetracker")
            y=by-26*mm
        for b in bullets:
            c.setFillColor(BRAND); c.circle(22*mm,y+2*mm,1.4*mm,fill=1,stroke=0)
            y=wrap(c,b,29*mm,y,avail-12*mm,size=17,leading=23)
            y-=7*mm
        if num==6:
            # throughput comparison chart
            chart_x=33*mm; chart_y=25*mm; maxw=135*mm
            c.setFillColor(MUTED); c.setFont("Helvetica",9); c.drawString(chart_x,chart_y+20*mm,"API")
            c.drawString(chart_x,chart_y+10*mm,"Gateway")
            c.setFillColor(BRAND); c.roundRect(chart_x+22*mm,chart_y+17*mm,maxw,5*mm,2*mm,fill=1,stroke=0)
            c.setFillColor(colors.HexColor("#BDAABB")); c.roundRect(chart_x+22*mm,chart_y+7*mm,maxw*2844.8/7710.3,5*mm,2*mm,fill=1,stroke=0)
            c.setFillColor(INK); c.setFont("Helvetica-Bold",9); c.drawString(chart_x+24*mm+maxw,chart_y+18*mm,"7,710 req/s")
            c.drawString(chart_x+24*mm+maxw*2844.8/7710.3,chart_y+8*mm,"2,845 req/s")
        c.setFillColor(PALE); c.roundRect(19*mm,10*mm,w-38*mm,12*mm,3*mm,fill=1,stroke=0)
        wrap(c,caption,23*mm,17*mm,w-46*mm,size=8.5,leading=10,color=MUTED)
        c.setFillColor(MUTED); c.setFont("Helvetica",8); c.drawRightString(w-14*mm,7*mm,f"{num+1} / {total}")
        c.showPage()
    c.save()
    return out


if __name__ == "__main__":
    print(report_pdf())
    print(presentation_pdf())
