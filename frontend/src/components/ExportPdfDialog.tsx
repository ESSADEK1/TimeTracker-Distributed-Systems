import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Download, FileText, LayoutTemplate, Loader2, Palette, RotateCcw, Rows3 } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useWorkspace } from '../lib/hooks'
import { ACCENTS } from '../lib/prefs'

const PDF_THEMES: { id: string; name: string; colors: [string, string, string] }[] = [{ id: 'black', name: 'Black', colors: ['#0A0A0A', '#262626', '#737373'] }, ...ACCENTS]
import { DEFAULT_PDF_OPTIONS, type PdfContext, type PdfOptions } from '../lib/pdfOptions'
import type { ReportSummary } from '../lib/types'
import { Button, Field, Input, Modal, Segmented, Textarea, Toggle, cx } from './ui'

const STORE = 'tt.pdfOptions'

function loadOptions(): PdfOptions {
  try {
    const raw = localStorage.getItem(STORE)
    if (raw) {
      const saved = JSON.parse(raw)
      return { ...DEFAULT_PDF_OPTIONS, ...saved, sections: { ...DEFAULT_PDF_OPTIONS.sections, ...saved.sections } }
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_PDF_OPTIONS
}

function Group({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="space-y-3 border-b border-line pb-5 last:border-0">
      <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted uppercase">
        {icon} {title}
      </p>
      {children}
    </div>
  )
}

/**
 * Customise and download the PDF report. The PDF is generated in the browser and
 * downloaded directly; the preview shows exactly the pages that will be saved.
 */
export function ExportPdfDialog({ open, onClose, qs, filters }: { open: boolean; onClose: () => void; qs: string; filters: string[] }) {
  const { w, wsId, ws, user } = useAuth()
  const { data: detail } = useWorkspace()
  const toast = useToast()
  const [o, setO] = useState<PdfOptions>(loadOptions)
  const [preview, setPreview] = useState<string | null>(null)
  const [building, setBuilding] = useState(false)
  const [pages, setPages] = useState(0)
  const lastUrl = useRef<string | null>(null)

  const fullQs = useMemo(() => {
    const p = new URLSearchParams(qs)
    p.set('detail', '5000')
    return p.toString()
  }, [qs])
  const q = useQuery({
    queryKey: ['ws', wsId, 'report-pdf', fullQs],
    queryFn: () => api<ReportSummary & { scope: 'team' | 'self' }>(w(`/reports/summary?${fullQs}`)),
    enabled: open && wsId > 0,
  })

  const ctx: PdfContext | null = useMemo(
    () =>
      q.data && user
        ? { workspace: ws?.name ?? '', plan: detail?.plan.name ?? '', preparedBy: user.name, filters, scope: q.data.scope ?? 'team' }
        : null,
    [q.data, user, ws?.name, detail?.plan.name, filters],
  )

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(o))
    } catch {
      /* ignore */
    }
  }, [o])

  // Rebuild the preview (debounced) whenever data or options change.
  useEffect(() => {
    if (!open || !q.data || !ctx) return
    setBuilding(true)
    const t = setTimeout(async () => {
      const { buildReportPdf } = await import('../lib/pdfReport')
      const doc = buildReportPdf(q.data!, ctx, o)
      const url = URL.createObjectURL(doc.output('blob'))
      if (lastUrl.current) URL.revokeObjectURL(lastUrl.current)
      lastUrl.current = url
      setPreview(url)
      setPages(doc.getNumberOfPages())
      setBuilding(false)
    }, 350)
    return () => clearTimeout(t)
  }, [open, q.data, ctx, o])

  useEffect(() => () => void (lastUrl.current && URL.revokeObjectURL(lastUrl.current)), [])

  const downloadPdf = async () => {
    if (!q.data || !ctx) return
    const { buildReportPdf } = await import('../lib/pdfReport')
    const doc = buildReportPdf(q.data, ctx, o)
    const d = (s: string) => s.slice(0, 10)
    doc.save(`timetracker-${q.data.scope === 'self' ? 'my-' : ''}report_${d(q.data.from)}_${d(new Date(new Date(q.data.to).getTime() - 1).toISOString())}.pdf`)
    toast('PDF downloaded')
  }

  const set = <K extends keyof PdfOptions>(k: K, v: PdfOptions[K]) => setO((x) => ({ ...x, [k]: v }))
  const setSection = (k: keyof PdfOptions['sections'], v: boolean) => setO((x) => ({ ...x, sections: { ...x.sections, [k]: v } }))
  const isTeam = q.data?.scope !== 'self'

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={
        <span className="flex items-center gap-2">
          <FileText className="size-5 text-brand" /> Export PDF report
        </span>
      }
      footer={
        <>
          <span className="mr-auto self-center text-xs text-muted">
            {building ? 'Updating preview…' : pages ? `${pages} page${pages > 1 ? 's' : ''} · ${o.pageSize.toUpperCase()} ${o.orientation}` : ''}
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="pulse" onClick={downloadPdf} disabled={!q.data}>
            <Download className="size-4" /> Download PDF
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-5">
          {!isTeam && <p className="rounded-xl bg-brand/10 px-3 py-2 text-xs text-brand">This report includes only your own time.</p>}
          <Group icon={<FileText className="size-3.5" />} title="Content">
            <Field label="Title">
              <Input value={o.title} onChange={(e) => set('title', e.target.value)} maxLength={60} />
            </Field>
            <Field label="Subtitle" hint='e.g. "Prepared for Acme Corp"'>
              <Input value={o.subtitle} onChange={(e) => set('subtitle', e.target.value)} maxLength={90} />
            </Field>
            <Field label="Notes (shown under the header)">
              <Textarea rows={2} value={o.notes} onChange={(e) => set('notes', e.target.value)} maxLength={600} />
            </Field>
          </Group>

          <Group icon={<Palette className="size-3.5" />} title="Style">
            <div className="grid grid-cols-3 gap-2">
              {PDF_THEMES.map((a) => {
                const active = a.colors.join() === o.colors.join()
                return (
                  <button key={a.id} type="button" onClick={() => set('colors', a.colors)} className={cx('overflow-hidden rounded-md border-2 text-left transition', active ? 'border-fg' : 'border-line hover:border-muted')}>
                    <div className="h-7" style={{ background: a.colors[0] }} />
                    <span className="flex items-center justify-between px-2 py-1 text-[11px] font-medium">
                      {a.name} {active && <Check className="size-3 text-brand" />}
                    </span>
                  </button>
                )
              })}
            </div>
            <Field label="Custom colors">
              <div className="flex items-center gap-2">
                {o.colors.map((c, i) => (
                  <input
                    key={i}
                    type="color"
                    value={c}
                    onChange={(e) => set('colors', o.colors.map((x, j) => (j === i ? e.target.value : x)) as PdfOptions['colors'])}
                    className="size-9 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
                    aria-label={`Color ${i + 1}`}
                  />
                ))}
              </div>
            </Field>
            <Field label="Header">
              <Segmented value={o.headerStyle} onChange={(v) => set('headerStyle', v)} options={[{ value: 'gradient', label: 'Gradient' }, { value: 'solid', label: 'Solid' }, { value: 'minimal', label: 'Minimal' }]} />
            </Field>
            <Field label="Font">
              <Segmented value={o.font} onChange={(v) => set('font', v)} options={[{ value: 'helvetica', label: 'Modern' }, { value: 'times', label: 'Classic' }]} />
            </Field>
          </Group>

          <Group icon={<LayoutTemplate className="size-3.5" />} title="Page">
            <div className="flex flex-wrap gap-3">
              <Segmented value={o.pageSize} onChange={(v) => set('pageSize', v)} options={[{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }]} />
              <Segmented value={o.orientation} onChange={(v) => set('orientation', v)} options={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} />
            </div>
          </Group>

          <Group icon={<Rows3 className="size-3.5" />} title="Sections">
            <Toggle checked={o.sections.summary} onChange={(v) => setSection('summary', v)} label="Summary totals" />
            <Toggle checked={o.sections.chart} onChange={(v) => setSection('chart', v)} label="Hours-per-day chart" />
            <Toggle checked={o.sections.projects} onChange={(v) => setSection('projects', v)} label="By project" />
            {isTeam && <Toggle checked={o.sections.members} onChange={(v) => setSection('members', v)} label="By member" />}
            <Toggle checked={o.sections.clients} onChange={(v) => setSection('clients', v)} label="By client" />
            <Toggle checked={o.sections.tags} onChange={(v) => setSection('tags', v)} label="By tag" />
            <Toggle checked={o.sections.entries} onChange={(v) => setSection('entries', v)} label="Detailed time entries" />
            {o.sections.entries && (
              <Field label="Group entries by">
                <Segmented
                  value={o.groupBy}
                  onChange={(v) => set('groupBy', v)}
                  options={[{ value: 'day', label: 'Day' }, { value: 'project', label: 'Project' }, ...(isTeam ? [{ value: 'member' as const, label: 'Member' }] : [])]}
                />
              </Field>
            )}
            <Toggle checked={o.showAmounts} onChange={(v) => set('showAmounts', v)} label="Show money amounts" />
            <Toggle checked={o.showTags} onChange={(v) => set('showTags', v)} label="Show tags" />
            <Toggle checked={o.zebra} onChange={(v) => set('zebra', v)} label="Striped rows" />
          </Group>
          <Button variant="ghost" size="sm" onClick={() => setO(DEFAULT_PDF_OPTIONS)}>
            <RotateCcw className="size-3.5" /> Reset to default style
          </Button>
        </div>

        <div className="relative hidden min-h-[70vh] overflow-hidden rounded-2xl border border-line bg-surface-2 lg:block">
          {preview ? (
            <iframe title="PDF preview" src={`${preview}#toolbar=0&navpanes=0&view=FitH`} className="absolute inset-0 size-full" />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted">
              <Loader2 className="mr-2 size-4 animate-spin" /> Preparing preview…
            </div>
          )}
          {building && preview && (
            <div className="absolute top-3 right-3 flex items-center gap-1.5 rounded-full bg-ink/80 px-3 py-1 text-xs text-white">
              <Loader2 className="size-3 animate-spin" /> Updating
            </div>
          )}
        </div>
        <p className="text-xs text-muted lg:hidden">Preview is available on larger screens. Your PDF will download with these settings.</p>
      </div>
    </Modal>
  )
}
