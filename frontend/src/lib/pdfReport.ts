import { jsPDF } from 'jspdf'
import autoTable, { type CellHookData, type RowInput } from 'jspdf-autotable'
import { dur, hours, money, parseLocalDate, time } from './format'
import type { Bucket, Entry, ReportSummary } from './types'

import type { PdfContext, PdfOptions } from './pdfOptions'
export type { PdfContext, PdfOptions } from './pdfOptions'

type RGB = [number, number, number]
const INK: RGB = [21, 19, 43]
const MUTED: RGB = [108, 104, 137]
const LINE: RGB = [229, 224, 245]

function rgb(hex: string): RGB {
  const h = hex.replace('#', '').trim()
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB
const tint = (c: RGB, t: number): RGB => mix(c, [255, 255, 255], t)

/** Colour along a 3-stop gradient, t in [0,1]. */
function gradientAt(stops: RGB[], t: number): RGB {
  if (t <= 0.58) return mix(stops[0], stops[1], t / 0.58)
  return mix(stops[1], stops[2], (t - 0.58) / 0.42)
}

/** Strip-rendered linear gradient (jsPDF has no portable gradient fill). */
function gradientRect(doc: jsPDF, x: number, y: number, w: number, h: number, stops: RGB[], vertical = false) {
  // A solid base under the strips hides hairline seams between them.
  doc.setFillColor(...gradientAt(stops, 0.5))
  doc.rect(x, y, w, h, "F")
  const steps = Math.max(2, Math.min(90, Math.ceil((vertical ? h : w) / 1.2)))
  for (let i = 0; i < steps; i++) {
    doc.setFillColor(...gradientAt(stops, i / (steps - 1)))
    if (vertical) doc.rect(x, y + (h * i) / steps, w, h / steps + 0.3, 'F')
    else doc.rect(x + (w * i) / steps, y, w / steps + 0.3, h, 'F')
  }
}

/** Keep only characters the built-in PDF fonts can render. */
function safe(s: string) {
  return s.replace(/[→←]/g, '-').replace(/[^\u0009\u000A\u000D -~ -ÿ–—‘’“”•…€]/g, '?')
}

export function buildReportPdf(data: ReportSummary, ctx: PdfContext, o: PdfOptions): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: o.pageSize, orientation: o.orientation, compress: true })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 14
  const CW = W - M * 2
  const BOTTOM = H - 16
  const stops = o.colors.map(rgb)
  const accent = stops[0]
  const font = o.font
  let y = 0

  const text = (s: string, x: number, yy: number, opts: { size?: number; bold?: boolean; color?: RGB; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {}) => {
    doc.setFont(font, opts.bold ? 'bold' : 'normal')
    doc.setFontSize(opts.size ?? 10)
    doc.setTextColor(...(opts.color ?? INK))
    doc.text(safe(s), x, yy, { align: opts.align, maxWidth: opts.maxWidth, baseline: 'alphabetic' })
  }
  const ensure = (needed: number) => {
    if (y + needed > BOTTOM) {
      doc.addPage()
      y = M + 8
    }
  }
  const heading = (label: string, minBody = 32) => {
    ensure(10 + minBody) // never leave a heading alone at the bottom of a page
    doc.setFillColor(...accent)
    doc.roundedRect(M, y - 3.6, 1.4, 4.6, 0.6, 0.6, 'F')
    text(label, M + 3.5, y, { size: 11.5, bold: true })
    y += 5
  }

  const from = new Date(data.from)
  const to = new Date(new Date(data.to).getTime() - 1)
  const fmtDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

  // ---------------------------------------------------------------- Header
  const headerH = o.headerStyle === 'minimal' ? 30 : 46
  if (o.headerStyle === 'gradient') gradientRect(doc, 0, 0, W, headerH, stops)
  else if (o.headerStyle === 'solid') {
    doc.setFillColor(...accent)
    doc.rect(0, 0, W, headerH, 'F')
  }
  const onColor = o.headerStyle === 'minimal' ? INK : ([255, 255, 255] as RGB)
  const subColor = o.headerStyle === 'minimal' ? MUTED : ([255, 255, 255] as RGB)
  // Logo mark
  doc.setFillColor(15, 13, 36)
  doc.roundedRect(M, 9, 7, 7, 1.6, 1.6, 'F')
  doc.setDrawColor(...stops[1])
  doc.setLineWidth(0.8)
  doc.circle(M + 3.5, 12.5, 2, 'S')
  doc.setFillColor(255, 255, 255)
  doc.circle(M + 3.5, 12.5, 0.6, 'F')
  text('TimeTracker', M + 9, 14, { size: 9, bold: true, color: onColor })

  if (o.headerStyle === 'minimal') {
    text(o.title || 'Time Report', M, 26, { size: 18, bold: true, color: INK })
    text(`${fmtDate(from)} - ${fmtDate(to)}`, W - M, 14, { size: 9, color: MUTED, align: 'right' })
    text(`${ctx.workspace} · ${ctx.preparedBy}`, W - M, 19, { size: 8, color: MUTED, align: 'right' })
    doc.setDrawColor(...accent)
    doc.setLineWidth(0.8)
    doc.line(M, headerH, W - M, headerH)
  } else {
    text(o.title || 'Time Report', M, 29, { size: 22, bold: true, color: onColor })
    text(`${fmtDate(from)} - ${fmtDate(to)}`, M, 36, { size: 10, color: subColor })
    if (o.subtitle) text(o.subtitle, M, 41.5, { size: 9, color: subColor, maxWidth: CW * 0.6 })
    text(ctx.workspace, W - M, 15, { size: 11, bold: true, color: onColor, align: 'right' })
    text(`${ctx.plan} plan`, W - M, 20, { size: 8.5, color: subColor, align: 'right' })
    text(`Prepared by ${ctx.preparedBy}`, W - M, 29, { size: 8.5, color: subColor, align: 'right' })
    text(new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }), W - M, 33.5, { size: 8.5, color: subColor, align: 'right' })
    text(ctx.scope === 'self' ? 'Personal report' : 'Team report', W - M, 38, { size: 8.5, color: subColor, align: 'right' })
  }
  y = headerH + 9

  if (o.headerStyle === 'minimal' && o.subtitle) {
    text(o.subtitle, M, y - 2, { size: 9.5, color: MUTED, maxWidth: CW })
    y += 4
  }
  if (ctx.filters.length) {
    let x = M
    doc.setFontSize(7.5)
    for (const f of ctx.filters) {
      const w = doc.getTextWidth(safe(f)) + 5
      if (x + w > W - M) {
        x = M
        y += 6
      }
      doc.setFillColor(...tint(accent, 0.88))
      doc.roundedRect(x, y - 3.6, w, 5, 2.4, 2.4, 'F')
      text(f, x + 2.5, y, { size: 7.5, color: accent })
      x += w + 2
    }
    y += 6
  }
  if (data.historyLimited) {
    text(`Limited to the last ${data.historyDays} days by the ${ctx.plan} plan.`, M, y, { size: 8, color: [154, 98, 0] })
    y += 6
  }
  if (o.notes) {
    const lines = doc.setFontSize(9).splitTextToSize(safe(o.notes), CW - 8) as string[]
    const h = lines.length * 4.2 + 6
    ensure(h + 4)
    doc.setFillColor(...tint(accent, 0.94))
    doc.roundedRect(M, y - 4, CW, h, 2, 2, 'F')
    doc.setFont(font, 'normal')
    doc.setTextColor(...INK)
    doc.text(lines, M + 4, y + 1)
    y += h + 3
  }

  // ---------------------------------------------------------------- KPIs
  if (o.sections.summary) {
    const active = data.byDay.filter((d) => d.seconds > 0).length
    const kpis: [string, string, string][] = [
      ['TOTAL TIME', dur(data.totalSeconds), `${hours(data.totalSeconds, 2)} hours`],
      ['BILLABLE', dur(data.billableSeconds), data.totalSeconds ? `${Math.round((data.billableSeconds / data.totalSeconds) * 100)}% of total` : '-'],
      ...(o.showAmounts ? ([['AMOUNT', money(data.amountCents), 'at project rates']] as [string, string, string][]) : []),
      ['DAILY AVERAGE', dur(active ? data.totalSeconds / active : 0), `${active} active days · ${data.entryCount} entries`],
    ]
    const gap = 4
    const kw = (CW - gap * (kpis.length - 1)) / kpis.length
    const kh = 22
    ensure(kh + 6)
    kpis.forEach(([label, value, sub], i) => {
      const x = M + i * (kw + gap)
      if (i === 0) {
        // Clip the gradient to a rounded card.
        doc.saveGraphicsState()
        doc.roundedRect(x, y, kw, kh, 2.5, 2.5, null)
        doc.clip()
        doc.discardPath()
        gradientRect(doc, x, y, kw, kh, stops)
        doc.restoreGraphicsState()
      } else {
        doc.setFillColor(250, 249, 255)
        doc.setDrawColor(...LINE)
        doc.setLineWidth(0.3)
        doc.roundedRect(x, y, kw, kh, 2.5, 2.5, 'FD')
      }
      const c: RGB = i === 0 ? [255, 255, 255] : INK
      const m: RGB = i === 0 ? [255, 255, 255] : MUTED
      text(label, x + 4, y + 6, { size: 6.8, bold: true, color: m })
      text(value, x + 4, y + 14, { size: kw < 40 ? 12 : 15, bold: true, color: c })
      text(sub, x + 4, y + 19, { size: 6.8, color: m, maxWidth: kw - 6 })
    })
    y += kh + 10
  }

  // ---------------------------------------------------------------- Chart
  if (o.sections.chart && data.byDay.length) {
    const ch = o.orientation === 'landscape' ? 48 : 52
    heading('Hours per day', ch)
    const days = data.byDay
    const max = Math.max(...days.map((d) => d.seconds), 3600)
    const left = M + 9
    const plotW = CW - 9
    const top = y + 2
    const plotH = ch - 12
    doc.setLineDashPattern([0.8, 0.8], 0)
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.2)
    ;[0, 0.5, 1].forEach((f) => {
      const yy = top + plotH * (1 - f)
      doc.line(left, yy, M + CW, yy)
      text(`${((max * f) / 3600).toFixed(f ? 1 : 0)}h`, left - 1.5, yy + 1, { size: 6.5, color: MUTED, align: 'right' })
    })
    doc.setLineDashPattern([], 0)
    const bw = plotW / days.length
    const every = Math.ceil(days.length / (o.orientation === 'landscape' ? 24 : 16))
    days.forEach((d, i) => {
      const bh = (d.seconds / max) * plotH
      const x = left + i * bw + bw * 0.18
      if (bh > 0.3) gradientRect(doc, x, top + plotH - bh, bw * 0.64, bh, [stops[0], stops[1], stops[1]], true)
      if (i % every === 0) {
        const dt = parseLocalDate(d.date)
        const lab = days.length > 10 ? dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })
        text(lab, x + bw * 0.32, top + plotH + 5, { size: 6.5, color: MUTED, align: 'center' })
      }
    })
    y = top + plotH + 12
  }

  // ---------------------------------------------------------------- Breakdowns
  const tableBase = {
    theme: 'plain' as const,
    styles: { font, fontSize: 8, cellPadding: { top: 1.6, bottom: 1.6, left: 1.5, right: 1.5 }, textColor: INK, lineColor: LINE, overflow: 'linebreak' as const },
    headStyles: { textColor: MUTED, fontStyle: 'bold' as const, fontSize: 7.2, lineWidth: { bottom: 0.3 }, lineColor: LINE },
    bodyStyles: { lineWidth: { bottom: 0.15 }, lineColor: [241, 238, 251] as RGB },
  }

  const breakdown = (title: string, rows: Bucket[], withMoney: boolean, x: number, width: number, startY: number) => {
    const max = Math.max(...rows.map((r) => r.seconds), 1)
    const showMoney = withMoney && o.showAmounts
    const head = [['Name', '', 'Hours', 'Share', ...(showMoney ? ['Amount'] : [])]]
    const body = rows.map((r) => [safe(r.label), '', hours(r.seconds, 2), `${data.totalSeconds ? Math.round((r.seconds / data.totalSeconds) * 100) : 0}%`, ...(showMoney ? [r.amountCents ? money(r.amountCents) : '-'] : [])])
    text(title, x, startY, { size: 9.5, bold: true })
    autoTable(doc, {
      ...tableBase,
      startY: startY + 2,
      margin: { left: x, right: W - x - width, top: M + 8, bottom: H - BOTTOM },
      tableWidth: width,
      head,
      body,
      columnStyles: {
        0: { cellWidth: 'auto', cellPadding: { left: 4.5, top: 1.6, bottom: 1.6, right: 1.5 } },
        1: { cellWidth: width * 0.24 },
        2: { halign: 'right', cellWidth: 13 },
        3: { halign: 'right', cellWidth: 11 },
        ...(showMoney ? { 4: { halign: 'right' as const, cellWidth: 19 } } : {}),
      },
      didDrawCell: (h: CellHookData) => {
        if (h.section !== 'body') return
        const r = rows[h.row.index]
        const color = rgb(r.color || o.colors[0])
        if (h.column.index === 0) {
          doc.setFillColor(...color)
          doc.circle(h.cell.x + 2, h.cell.y + h.cell.height / 2, 0.9, 'F')
        }
        if (h.column.index === 1) {
          const bx = h.cell.x + 1
          const by = h.cell.y + h.cell.height / 2 - 0.8
          const bwid = h.cell.width - 2
          doc.setFillColor(241, 238, 251)
          doc.roundedRect(bx, by, bwid, 1.6, 0.8, 0.8, 'F')
          doc.setFillColor(...color)
          doc.roundedRect(bx, by, Math.max(1.6, (r.seconds / max) * bwid), 1.6, 0.8, 0.8, 'F')
        }
      },
    })
    return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY
  }

  const blocks: { title: string; rows: Bucket[]; money: boolean }[] = []
  if (o.sections.projects && data.byProject.length) blocks.push({ title: 'By project', rows: data.byProject, money: true })
  if (o.sections.members && ctx.scope === 'team' && data.byUser.length) blocks.push({ title: 'By member', rows: data.byUser, money: true })
  if (o.sections.clients && data.byClient.length) blocks.push({ title: 'By client', rows: data.byClient, money: true })
  if (o.sections.tags && data.byTag.length) blocks.push({ title: 'By tag', rows: data.byTag, money: false })

  if (blocks.length) {
    heading('Breakdown', 30)
    const rowH = 6.2
    const est = (b: (typeof blocks)[number]) => 10 + (b.rows.length + 1) * rowH
    const gap = 8
    const half = (CW - gap) / 2
    for (let i = 0; i < blocks.length; i += 2) {
      const a = blocks[i]
      const b = blocks[i + 1]
      // Side by side when both are short enough to fit on this page; otherwise full width.
      const pairH = Math.max(est(a), b ? est(b) : 0)
      if (b && pairH < BOTTOM - (M + 8) - 10) {
        ensure(pairH)
        const startY = y + 2
        const ya = breakdown(a.title, a.rows, a.money, M, half, startY)
        const yb = breakdown(b.title, b.rows, b.money, M + half + gap, half, startY)
        y = Math.max(ya, yb) + 9
      } else {
        for (const blk of [a, b].filter(Boolean) as typeof blocks) {
          ensure(Math.min(est(blk), 40))
          y = breakdown(blk.title, blk.rows, blk.money, M, CW, y + 2) + 9
        }
      }
    }
  }

  // ---------------------------------------------------------------- Entries
  if (o.sections.entries && data.entries.length) {
    heading('Time entries', 40)
    if (data.entries.length < data.entryCount) {
      text(`Showing ${data.entries.length} of ${data.entryCount} entries.`, M, y, { size: 7.5, color: MUTED })
      y += 4
    }
    const sorted = [...data.entries].sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt))
    const keyOf = (e: Entry) =>
      o.groupBy === 'project' ? e.projectName ?? 'No project' : o.groupBy === 'member' ? e.userName : new Date(e.startAt).toDateString()
    const labelOf = (k: string) => (o.groupBy === 'day' ? new Date(k).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : k)
    const groups = new Map<string, Entry[]>()
    for (const e of sorted) groups.set(keyOf(e), [...(groups.get(keyOf(e)) ?? []), e])

    const showMember = ctx.scope === 'team' && o.groupBy !== 'member'
    const showProject = o.groupBy !== 'project'
    const cols = ['Time', 'Description', ...(showProject ? ['Project'] : []), ...(showMember ? ['Member'] : []), 'Duration', ...(o.showAmounts ? ['Amount'] : [])]
    const colCount = cols.length
    const body: RowInput[] = []
    const rowMeta: (Entry | null)[] = []
    const groupFill = tint(accent, 0.9)
    for (const [k, list] of groups) {
      const total = list.reduce((a, e) => a + e.durationSeconds, 0)
      const amount = list.reduce((a, e) => a + (e.billable && e.hourlyRateCents ? (e.durationSeconds * e.hourlyRateCents) / 3600 : 0), 0)
      body.push([
        { content: safe(labelOf(k)), colSpan: colCount - (o.showAmounts ? 2 : 1), styles: { font, fontSize: 8, fontStyle: "bold", fillColor: groupFill, textColor: INK } },
        { content: dur(total), styles: { fontStyle: 'bold', fillColor: groupFill, halign: 'right' } },
        ...(o.showAmounts ? [{ content: amount ? money(Math.round(amount)) : '', styles: { fontStyle: 'bold' as const, fillColor: groupFill, halign: 'right' as const } }] : []),
      ])
      rowMeta.push(null)
      list.forEach((e) => {
        const when = `${o.groupBy === 'day' ? '' : new Date(e.startAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' '}${time(e.startAt)}-${e.endAt ? time(e.endAt) : 'now'}`
        const desc = (e.description || e.taskTitle || '-') + (o.showTags && e.tags.length ? `  ${e.tags.map((t) => '#' + t).join(' ')}` : '')
        body.push([
          when,
          safe(desc),
          ...(showProject ? [safe(e.projectName ?? '-')] : []),
          ...(showMember ? [safe(e.userName)] : []),
          dur(e.durationSeconds),
          ...(o.showAmounts ? [e.billable && e.hourlyRateCents ? money(Math.round((e.durationSeconds * e.hourlyRateCents) / 3600)) : ''] : []),
        ])
        rowMeta.push(e)
      })
    }
    const projIdx = showProject ? 2 : -1
    autoTable(doc, {
      ...tableBase,
      startY: y + 1,
      margin: { left: M, right: M, top: M + 8, bottom: H - BOTTOM },
      head: [cols],
      body,
      foot: [[{ content: 'Total', colSpan: colCount - (o.showAmounts ? 2 : 1) }, { content: dur(data.totalSeconds), styles: { halign: 'right' } }, ...(o.showAmounts ? [{ content: money(data.amountCents), styles: { halign: 'right' as const } }] : [])]],
      showHead: 'everyPage',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
      headStyles: { ...tableBase.headStyles, textColor: INK, lineWidth: { bottom: 0.6 }, lineColor: INK },
      footStyles: { fontStyle: 'bold', textColor: INK, lineWidth: { top: 0.6 }, lineColor: INK, fontSize: 8.5 },
      alternateRowStyles: o.zebra ? { fillColor: [250, 249, 255] } : undefined,
      columnStyles: {
        0: { cellWidth: o.groupBy === 'day' ? 22 : 30, textColor: MUTED, font: 'courier', fontSize: 7.5 },
        [colCount - (o.showAmounts ? 2 : 1)]: { halign: 'right', cellWidth: 17 },
        ...(o.showAmounts ? { [colCount - 1]: { halign: 'right' as const, cellWidth: 19, textColor: MUTED } } : {}),
        ...(projIdx > 0 ? { [projIdx]: { cellPadding: { left: 4.5, top: 1.6, bottom: 1.6, right: 1.5 } } } : {}),
      },
      didDrawCell: (h: CellHookData) => {
        if (h.section !== 'body' || h.column.index !== projIdx) return
        const e = rowMeta[h.row.index]
        if (!e) return
        doc.setFillColor(...rgb(e.projectColor ?? '#bbbbbb'))
        doc.circle(h.cell.x + 2, h.cell.y + h.cell.height / 2, 0.8, 'F')
      },
    })
  }

  // ---------------------------------------------------------------- Page chrome
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    if (p > 1) {
      gradientRect(doc, 0, 0, W, 2.2, stops)
      text(o.title || 'Time Report', M, M + 1, { size: 8, bold: true, color: MUTED })
      text(`${ctx.workspace} · ${fmtDate(from)} - ${fmtDate(to)}`, W - M, M + 1, { size: 8, color: MUTED, align: 'right' })
    }
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.2)
    doc.line(M, H - 11, W - M, H - 11)
    text('Generated with TimeTracker', M, H - 6.5, { size: 7.5, color: MUTED })
    text(`Page ${p} of ${pages}`, W - M, H - 6.5, { size: 7.5, color: MUTED, align: 'right' })
  }
  doc.setProperties({ title: `${o.title} - ${ctx.workspace}`, creator: 'TimeTracker', author: ctx.preparedBy })
  return doc
}
