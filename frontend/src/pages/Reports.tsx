import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Bookmark, Download, FileText, Lock as LockIcon, Printer, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api, ApiError, download, tz } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useClients, useErrorToast, useMembers, useProjects, useWorkspace } from '../lib/hooks'
import { addDays, dur, hours, ink, money, parseLocalDate, shortDate, startOfDay, startOfWeek, time } from '../lib/format'
import type { Bucket, ReportSummary } from '../lib/types'
import { Button, Card, CardHeader, Lock, PageHeader, PageLoader, Segmented, Select, cx } from '../components/ui'
import { ExportPdfDialog } from '../components/ExportPdfDialog'

type Preset = 'week' | 'lastweek' | 'month' | '30' | '90' | 'year'
const presets: { value: Preset; label: string }[] = [
  { value: 'week', label: 'This week' },
  { value: 'lastweek', label: 'Last week' },
  { value: 'month', label: 'This month' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'year', label: 'This year' },
]

function range(p: Preset): [Date, Date] {
  const now = new Date()
  const tomorrow = addDays(startOfDay(now), 1)
  switch (p) {
    case 'week':
      return [startOfWeek(now), addDays(startOfWeek(now), 7)]
    case 'lastweek':
      return [addDays(startOfWeek(now), -7), startOfWeek(now)]
    case 'month':
      return [new Date(now.getFullYear(), now.getMonth(), 1), tomorrow]
    case '30':
      return [addDays(startOfDay(now), -29), tomorrow]
    case '90':
      return [addDays(startOfDay(now), -89), tomorrow]
    case 'year':
      return [new Date(now.getFullYear(), 0, 1), tomorrow]
  }
}

interface Invoice {
  clients: { client: string; seconds: number; amountCents: number; lines: { project: string; color: string; seconds: number; hourlyRateCents: number; amountCents: number }[] }[]
  totalCents: number
}

interface DistributedReport {
  totalMinutes: number
  entryCount: number
  byProject: { projectId: number; minutes: number; entries: number }[]
}

export function Reports() {
  const { w, wsId, can } = useAuth()
  const isTeam = can("admin")
  const [pdfOpen, setPdfOpen] = useState(false)
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const nav = useNavigate()
  const { data: ws } = useWorkspace()
  const { data: projects = [] } = useProjects(true)
  const { data: members = [] } = useMembers()
  const { data: clients = [] } = useClients()
  const [preset, setPreset] = useState<Preset>('week')
  const [filters, setFilters] = useState({ projectId: '', userId: '', clientId: '', billable: '' })
  const [tab, setTab] = useState<'summary' | 'invoice'>('summary')

  const qs = useMemo(() => {
    const [from, to] = range(preset)
    const p = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), tz })
    Object.entries(filters).forEach(([k, v]) => v && p.set(k, v))
    return p.toString()
  }, [preset, filters])

  const q = useQuery({ queryKey: ['ws', wsId, 'report', qs], queryFn: () => api<ReportSummary>(w(`/reports/summary?${qs}`)), enabled: wsId > 0 })
  const distributed = useQuery({
    queryKey: ['ws', wsId, 'distributed-report', qs],
    queryFn: () => api<DistributedReport>(w(`/distributed-report?${qs}`)),
    enabled: wsId > 0 && tab === 'summary',
    refetchInterval: 5000,
    retry: false,
  })
  const invoice = useQuery({
    queryKey: ['ws', wsId, 'invoice', qs],
    queryFn: () => api<Invoice>(w(`/reports/invoice?${qs}`)),
    enabled: tab === 'invoice' && !!ws?.plan.features?.includes('invoices'),
    retry: false,
  })
  const saved = useQuery({
    queryKey: ['ws', wsId, 'saved-reports'],
    queryFn: () => api<{ reports: { id: number; name: string; filters: string }[]; allowed: boolean }>(w('/saved-reports')),
    enabled: wsId > 0,
  })
  const save = useMutation({
    mutationFn: (name: string) => api(w('/saved-reports'), { method: 'POST', body: { name, filters: JSON.stringify({ preset, ...filters }) } }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['ws', wsId, 'saved-reports'] }), toast('Report saved')),
    onError,
  })
  const unsave = useMutation({
    mutationFn: (id: number) => api(w(`/saved-reports/${id}`), { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ws', wsId, 'saved-reports'] }),
  })

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const d = q.data
  const hasInvoices = !!ws?.plan.features?.includes('invoices')

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle={isTeam ? "Where the team's time went, and what it's worth." : "Your personal report: only your own time is included."}
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <Button
              onClick={() =>
                download(w(`/reports/export.csv?${qs}`), 'timetracker-report.csv').catch((e) => toast(e instanceof ApiError ? e.message : 'Export failed', 'error'))
              }
            >
              <Download className="size-4" /> CSV
            </Button>
            <Button variant="pulse" onClick={() => setPdfOpen(true)}>
              <Printer className="size-4" /> Export PDF
            </Button>
            <Button
              onClick={() => {
                if (!saved.data?.allowed) return window.dispatchEvent(new CustomEvent('tt:upgrade', { detail: { message: 'Saved reports are included in Pro and above.' } }))
                const n = window.prompt('Name this report')
                if (n?.trim()) save.mutate(n.trim())
              }}
            >
              <Bookmark className="size-4" /> Save
              {!saved.data?.allowed && <LockIcon className="size-3 text-muted" />}
            </Button>
          </div>
        }
      />

      {/* Filters: one row above the charts */}
      <div className="no-print mb-5 flex flex-wrap items-center gap-2">
        <Segmented value={preset} onChange={setPreset} options={presets} />
        <Select value={filters.projectId} onChange={set('projectId')} className="h-9 w-auto">
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        {isTeam && (
          <Select value={filters.userId} onChange={set("userId")} className="h-9 w-auto">
            <option value="">All members</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        )}
        <Select value={filters.clientId} onChange={set('clientId')} className="h-9 w-auto">
          <option value="">All clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select value={filters.billable} onChange={set('billable')} className="h-9 w-auto">
          <option value="">Billable & not</option>
          <option value="1">Billable only</option>
          <option value="0">Non-billable only</option>
        </Select>
        {saved.data?.reports.map((r) => (
          <span key={r.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-1 pr-1 pl-3 text-xs">
            <button
              onClick={() => {
                const f = JSON.parse(r.filters)
                setPreset(f.preset ?? 'week')
                setFilters({ projectId: f.projectId ?? '', userId: f.userId ?? '', clientId: f.clientId ?? '', billable: f.billable ?? '' })
              }}
            >
              {r.name}
            </button>
            <button onClick={() => unsave.mutate(r.id)} className="rounded-full p-0.5 text-muted hover:text-danger" aria-label={`Delete ${r.name}`}>
              <Trash2 className="size-3" />
            </button>
          </span>
        ))}
      </div>

      {d?.historyLimited && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
          <span>
            Your {ws?.plan.name} plan includes {d.historyDays} days of report history, so older entries are hidden here (they're still saved).
          </span>
          <Button size="sm" variant="primary" onClick={() => nav('/app/billing')}>
            Unlock history
          </Button>
        </div>
      )}

      <div className="no-print mb-5">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'summary', label: 'Summary' },
            {
              value: 'invoice',
              label: (
                <span className="flex items-center gap-1">
                  Invoice summary {!hasInvoices && <LockIcon className="size-3" />}
                </span>
              ),
            },
          ]}
        />
      </div>

      {q.isLoading || !d ? (
        <PageLoader />
      ) : tab === 'invoice' ? (
        !hasInvoices ? (
          <Lock
            title="Invoice summaries are a Pro feature"
            body="Group billable hours by client and project with your rates applied, ready to paste into an invoice."
            cta={
              <Button variant="pulse" onClick={() => nav('/app/billing')}>
                Upgrade to Pro
              </Button>
            }
          />
        ) : (
          <InvoiceView data={invoice.data} from={d.from} to={d.to} />
        )
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Tile label="Total time" value={dur(d.totalSeconds)} />
            <Tile label="Billable time" value={dur(d.billableSeconds)} sub={d.totalSeconds ? `${Math.round((d.billableSeconds / d.totalSeconds) * 100)}% of total` : undefined} />
            <Tile label="Billable amount" value={money(d.amountCents)} />
            <Tile label="Entries" value={String(d.entryCount)} />
          </div>

          <Card className="mb-5 p-4">
            <CardHeader title="Distributed report projection" subtitle="Built asynchronously by the Reporting Service from RabbitMQ events." />
            {distributed.isError ? (
              <p className="px-4 pb-2 text-sm text-warning">Reporting service is unavailable. The main time report is still available above.</p>
            ) : !distributed.data ? (
              <p className="px-4 pb-2 text-sm text-muted">Waiting for the reporting service…</p>
            ) : (
              <div className="px-4 pb-2">
                <p className="text-sm"><strong>{dur(distributed.data.totalMinutes * 60)}</strong> across {distributed.data.entryCount} processed entries</p>
                <p className="mt-1 text-xs text-muted">Events may take a few seconds to appear. Project IDs are shown because this service owns a separate reporting table.</p>
                {distributed.data.byProject.length > 0 && <ul className="mt-2 flex flex-wrap gap-2 text-xs">{distributed.data.byProject.map((item) => <li key={item.projectId} className="rounded-full border border-line px-2 py-1">{item.projectId ? `Project ${item.projectId}` : 'No project'}: {dur(item.minutes * 60)}</li>)}</ul>}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Hours per day" subtitle={`${shortDate(d.from)} – ${shortDate(new Date(new Date(d.to).getTime() - 1).toISOString())}`} />
              <div className="h-64 p-3 pr-5">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.byDay.map((x) => ({ ...x, h: +(x.seconds / 3600).toFixed(2) }))} margin={{ top: 8, left: -12 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(v: string) => parseLocalDate(v).toLocaleDateString([], d.byDay.length > 14 ? { month: 'short', day: 'numeric' } : { weekday: 'short' })}
                      tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={12}
                    />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} unit="h" />
                    <Tooltip
                      cursor={{ fill: 'var(--surface-2)' }}
                      contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, fontSize: 12, color: 'var(--text)' }}
                      labelFormatter={(v) => parseLocalDate(String(v)).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}
                      formatter={(v) => [dur(Number(v) * 3600), 'Tracked']}
                    />
                    <Bar dataKey="h" fill="var(--text)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Breakdown title="By project" buckets={d.byProject} total={d.totalSeconds} money />
            {isTeam && <Breakdown title="By member" buckets={d.byUser} total={d.totalSeconds} />}
            <Breakdown title="By client" buckets={d.byClient} total={d.totalSeconds} money />
            <Breakdown title="By tag" buckets={d.byTag} total={d.totalSeconds} empty="No tags in this range" />
          </div>

          <Card className="mt-4">
            <CardHeader title="Detailed entries" subtitle={d.entries.length < d.entryCount ? `Showing the latest ${d.entries.length} of ${d.entryCount}. Export CSV for everything.` : undefined} />
            <div className="overflow-x-auto p-2">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="p-3 font-medium">Date</th>
                    <th className="p-3 font-medium">Description</th>
                    <th className="p-3 font-medium">Project</th>
                    <th className="p-3 font-medium">Member</th>
                    <th className="p-3 text-right font-medium">Duration</th>
                    <th className="p-3 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {d.entries.map((e) => (
                    <tr key={e.id} className="border-t border-line">
                      <td className="p-3 whitespace-nowrap text-muted">
                        {shortDate(e.startAt)} {time(e.startAt)}
                      </td>
                      <td className="max-w-64 truncate p-3">{e.description || e.taskTitle || '—'}</td>
                      <td className="p-3">
                        <span className="flex items-center gap-2">
                          <span className="size-2 rounded-full" style={{ background: ink(e.projectColor) ?? 'var(--border)' }} />
                          {e.projectName ?? 'No project'}
                        </span>
                      </td>
                      <td className="p-3">{e.userName}</td>
                      <td className="p-3 text-right font-mono">{dur(e.durationSeconds)}</td>
                      <td className="p-3 text-right font-mono text-muted">{e.billable && e.hourlyRateCents ? money((e.durationSeconds * e.hourlyRateCents) / 3600) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      <ExportPdfDialog
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        qs={qs}
        filters={[
          presets.find((p) => p.value === preset)?.label ?? "",
          filters.projectId && `Project: ${projects.find((p) => String(p.id) === filters.projectId)?.name ?? ""}`,
          filters.userId && `Member: ${members.find((m) => String(m.userId) === filters.userId)?.name ?? ""}`,
          filters.clientId && `Client: ${clients.find((c) => String(c.id) === filters.clientId)?.name ?? ""}`,
          filters.billable === "1" && "Billable only",
          filters.billable === "0" && "Non-billable only",
        ].filter(Boolean) as string[]}
      />
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </Card>
  )
}

/** Labeled horizontal bars: name and value are always visible text, never color alone. */
function Breakdown({ title, buckets, total, money: showMoney, empty }: { title: string; buckets: Bucket[]; total: number; money?: boolean; empty?: string }) {
  const max = Math.max(...buckets.map((b) => b.seconds), 1)
  return (
    <Card>
      <CardHeader title={title} />
      <div className="space-y-3 p-5">
        {buckets.length === 0 && <p className="text-sm text-muted">{empty ?? 'No data in this range'}</p>}
        {buckets.slice(0, 8).map((b) => (
          <div key={b.key} title={`${b.label}: ${dur(b.seconds)}`}>
            <div className="mb-1 flex items-center justify-between gap-2 text-sm">
              <span className="truncate">{b.label}</span>
              <span className="shrink-0 font-mono text-xs text-muted">
                {hours(b.seconds)}h · {total ? Math.round((b.seconds / total) * 100) : 0}%{showMoney && b.amountCents > 0 && ` · ${money(b.amountCents)}`}
              </span>
            </div>
            <div className="h-2 rounded-full bg-surface-2">
              <div className={cx('h-full rounded-full', !b.color && 'bg-fg')} style={{ width: `${(b.seconds / max) * 100}%`, background: ink(b.color) }} />
            </div>
          </div>
        ))}
        {buckets.length > 8 && <p className="text-xs text-muted">+ {buckets.length - 8} more (see CSV export)</p>}
      </div>
    </Card>
  )
}

function InvoiceView({ data, from, to }: { data?: Invoice; from: string; to: string }) {
  if (!data) return <PageLoader />
  return (
    <Card className="p-6 sm:p-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs tracking-wider text-muted uppercase">
            <FileText className="size-3.5" /> Invoice summary
          </p>
          <p className="mt-1 text-sm text-muted">
            {shortDate(from)} – {shortDate(new Date(new Date(to).getTime() - 1).toISOString())}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted">Total due</p>
          <p className="text-brand font-display text-3xl font-bold">{money(data.totalCents)}</p>
        </div>
      </div>
      {data.clients.length === 0 && <p className="text-sm text-muted">No billable time with rates in this range.</p>}
      <div className="space-y-6">
        {data.clients.map((c) => (
          <div key={c.client}>
            <div className="mb-2 flex justify-between border-b border-line pb-2">
              <h3 className="font-display font-semibold">{c.client}</h3>
              <span className="font-mono font-semibold">{money(c.amountCents)}</span>
            </div>
            <table className="w-full text-sm">
              <tbody>
                {c.lines.map((l) => (
                  <tr key={l.project}>
                    <td className="py-1.5">
                      <span className="flex items-center gap-2">
                        <span className="size-2 rounded-full" style={{ background: ink(l.color) }} />
                        {l.project}
                      </span>
                    </td>
                    <td className="py-1.5 text-right font-mono text-muted">{hours(l.seconds, 2)}h</td>
                    <td className="py-1.5 text-right font-mono text-muted">× {money(l.hourlyRateCents)}</td>
                    <td className="w-28 py-1.5 text-right font-mono">{money(l.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </Card>
  )
}
