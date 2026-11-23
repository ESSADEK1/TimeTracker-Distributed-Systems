import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Coffee, DollarSign, Pencil, Play, Plus, Send, Target, Timer, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useErrorToast, useTick, useTimer } from '../lib/hooks'
import { addDays, clock, dayLabel, dur, ink, money, startOfWeek, time, ymd } from '../lib/format'
import type { Entry } from '../lib/types'
import { EntryModal, type EntryDraft } from '../components/EntryModal'
import { ProjectPicker } from '../components/ProjectPicker'
import { Badge, Button, Card, Empty, IconButton, Input, PageHeader, PageLoader, cx } from '../components/ui'

export function Timesheet() {
  const { w, wsId, can } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const { start } = useTimer()
  const [week, setWeek] = useState(() => startOfWeek(new Date()))
  const [editing, setEditing] = useState<Entry | null>(null)
  const [draft, setDraft] = useState<EntryDraft | null>(null)
  const from = week.toISOString()
  const to = addDays(week, 7).toISOString()

  const q = useQuery({
    queryKey: ['ws', wsId, 'entries', from],
    queryFn: () => api<{ entries: Entry[] }>(w(`/time-entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)).then((r) => r.entries),
    enabled: wsId > 0,
  })
  const del = useMutation({
    mutationFn: (id: number) => api(w(`/time-entries/${id}`), { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ws', wsId] }),
    onError,
  })
  const toggleBillable = useMutation({
    mutationFn: (e: Entry) => api(w(`/time-entries/${e.id}`), { method: 'PATCH', body: { billable: !e.billable } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ws', wsId] }),
    onError,
  })
  const submit = useMutation({
    mutationFn: () => api(w('/approvals/submit'), { method: 'POST', body: { weekStart: ymd(week) } }),
    onSuccess: () => toast('Timesheet submitted for approval'),
    onError,
  })

  const days = useMemo(() => {
    const groups = new Map<string, Entry[]>()
    for (const e of q.data ?? []) {
      const k = new Date(e.startAt).toDateString()
      groups.set(k, [...(groups.get(k) ?? []), e])
    }
    return [...groups.entries()]
  }, [q.data])
  const total = (q.data ?? []).reduce((a, e) => a + e.durationSeconds, 0)
  const billable = (q.data ?? []).filter((e) => e.billable).reduce((a, e) => a + e.durationSeconds, 0)
  const isThisWeek = week.getTime() === startOfWeek(new Date()).getTime()

  return (
    <div>
      <PageHeader
        title="Timesheet"
        subtitle="Every entry, grouped by day. Continue, edit or add time you forgot."
        actions={
          <>
            <Button onClick={() => submit.mutate()} loading={submit.isPending}>
              <Send className="size-4" /> Submit week
            </Button>
            {can('member') && (
              <Button
                variant="primary"
                onClick={() => {
                  const end = new Date()
                  setDraft({ startAt: new Date(end.getTime() - 3600_000).toISOString(), endAt: end.toISOString() })
                }}
              >
                <Plus className="size-4" /> Add time
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_340px]">
        <div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-xl border border-line bg-surface">
              <IconButton label="Previous week" onClick={() => setWeek((d) => addDays(d, -7))}>
                <ChevronLeft className="size-4" />
              </IconButton>
              <span className="px-2 text-sm font-medium">
                {week.toLocaleDateString([], { month: 'short', day: 'numeric' })} – {addDays(week, 6).toLocaleDateString([], { month: 'short', day: 'numeric' })}
              </span>
              <IconButton label="Next week" onClick={() => setWeek((d) => addDays(d, 7))}>
                <ChevronRight className="size-4" />
              </IconButton>
            </div>
            {!isThisWeek && (
              <Button size="sm" variant="ghost" onClick={() => setWeek(startOfWeek(new Date()))}>
                This week
              </Button>
            )}
            <div className="ml-auto flex gap-4 text-sm">
              <span>
                Total <b className="font-mono">{dur(total)}</b>
              </span>
              <span className="text-muted">
                Billable <b className="font-mono text-fg">{dur(billable)}</b>
              </span>
            </div>
          </div>

          {q.isLoading ? (
            <PageLoader />
          ) : days.length === 0 ? (
            <Card>
              <Empty icon={<Timer className="size-5" />} title="No time tracked this week" body="Start a timer from the bar above, a board card, or add time manually." />
            </Card>
          ) : (
            <div className="space-y-5">
              {days.map(([key, list]) => (
                <Card key={key}>
                  <div className="flex items-center justify-between border-b border-line px-5 py-3">
                    <h3 className="font-display text-sm font-semibold">{dayLabel(new Date(key))}</h3>
                    <span className="font-mono text-sm text-muted">{dur(list.reduce((a, e) => a + e.durationSeconds, 0))}</span>
                  </div>
                  <div className="divide-y divide-line">
                    {list.map((e) => (
                      <EntryRow
                        key={e.id}
                        e={e}
                        onEdit={() => setEditing(e)}
                        onDelete={() => del.mutate(e.id)}
                        onBillable={() => toggleBillable.mutate(e)}
                        onContinue={() => start.mutate({ description: e.description, projectId: e.projectId, taskId: e.taskId, billable: e.billable, tags: e.tags })}
                      />
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        <Pomodoro />
      </div>

      <EntryModal entry={editing} draft={draft} onClose={() => (setEditing(null), setDraft(null))} />
    </div>
  )
}

export function EntryRow({ e, onEdit, onDelete, onBillable, onContinue }: { e: Entry; onEdit: () => void; onDelete: () => void; onBillable: () => void; onContinue: () => void }) {
  const live = !e.endAt
  const now = useTick(live)
  const secs = live ? (now - new Date(e.startAt).getTime()) / 1000 : e.durationSeconds
  return (
    <div className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-surface-2/50">
      <span className="h-8 w-1 rounded-full" style={{ background: ink(e.projectColor) ?? 'var(--border)' }} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{e.description || e.taskTitle || <span className="text-muted">No description</span>}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
          <span style={{ color: ink(e.projectColor) }}>{e.projectName ?? 'No project'}</span>
          {e.taskTitle && e.description && <span>· {e.taskTitle}</span>}
          {e.tags.map((t) => (
            <Badge key={t}>#{t}</Badge>
          ))}
        </p>
      </div>
      <button onClick={onBillable} title={e.billable ? 'Billable' : 'Not billable'} className={cx('rounded-lg p-1.5', e.billable ? 'text-success' : 'text-muted/40 hover:text-muted')}>
        <DollarSign className="size-4" />
      </button>
      <span className="text-right font-mono text-xs whitespace-nowrap text-muted">
        {time(e.startAt)} – {e.endAt ? time(e.endAt) : 'now'}
      </span>
      <span className={cx('w-20 text-right font-mono text-sm font-semibold tabular', live && 'text-brand')}>{live ? clock(secs) : dur(secs)}</span>
      <div className="flex opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
        {!live && (
          <IconButton label="Continue" onClick={onContinue}>
            <Play className="size-3.5" />
          </IconButton>
        )}
        <IconButton label="Edit" onClick={onEdit}>
          <Pencil className="size-3.5" />
        </IconButton>
        <IconButton label="Delete" onClick={onDelete}>
          <Trash2 className="size-3.5" />
        </IconButton>
      </div>
      {e.hourlyRateCents != null && e.billable && !live && <span className="w-full pl-5 text-[11px] text-muted sm:hidden">{money((e.durationSeconds * e.hourlyRateCents) / 3600)}</span>}
    </div>
  )
}

/** Pomodoro focus mode: focus blocks are logged as real time entries automatically. */
function Pomodoro() {
  const { running, start, stop } = useTimer()
  const { prefs } = useAuth()
  const toast = useToast()
  const [focusMin, setFocusMin] = useState(prefs.pomodoroFocus)
  const [breakMin, setBreakMin] = useState(prefs.pomodoroBreak)
  const notify = (body: string) => {
    if (prefs.notifications && typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("TimeTracker focus mode", { body, icon: "/favicon.svg" })
  }
  const [label, setLabel] = useState('Focus session')
  const [projectId, setProjectId] = useState<number | null>(null)
  const [phase, setPhase] = useState<{ kind: 'idle' | 'focus' | 'break'; endsAt: number }>({ kind: 'idle', endsAt: 0 })
  const [cycles, setCycles] = useState(0)
  const now = useTick(phase.kind !== 'idle', 500)
  const remaining = Math.max(0, (phase.endsAt - now) / 1000)
  const total = (phase.kind === 'focus' ? focusMin : breakMin) * 60
  const handled = useRef(0)

  useEffect(() => {
    if (phase.kind === 'idle' || remaining > 0 || handled.current === phase.endsAt) return
    handled.current = phase.endsAt
    chime()
    if (phase.kind === 'focus') {
      if (running) stop.mutate()
      const n = cycles + 1
      setCycles(n)
      const longBreak = n % 4 === 0
      setPhase({ kind: 'break', endsAt: Date.now() + (longBreak ? breakMin * 3 : breakMin) * 60_000 })
      const msg = longBreak ? "Great work! Take a longer break." : "Focus block logged. Take a short break."
      toast(msg)
      notify(msg)
    } else {
      setPhase({ kind: 'idle', endsAt: 0 })
      toast("Break over. Ready for another round?")
      notify("Break over. Ready for another round?")
    }
  }, [remaining, phase, running, stop, cycles, breakMin, toast])

  const begin = () => {
    start.mutate({ description: label, projectId })
    setPhase({ kind: 'focus', endsAt: Date.now() + focusMin * 60_000 })
  }
  const cancel = () => {
    if (phase.kind === 'focus' && running) stop.mutate()
    setPhase({ kind: 'idle', endsAt: 0 })
  }

  const r = 70
  const circ = 2 * Math.PI * r
  const progress = phase.kind === 'idle' ? 0 : 1 - remaining / total

  return (
    <Card className={cx('h-fit overflow-hidden xl:sticky xl:top-24', phase.kind === 'focus' && 'border-brand/40')}>
      <div className={cx('p-5', phase.kind === 'focus' ? 'dark bg-rail text-white' : '')}>
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-display font-semibold">
            {phase.kind === 'break' ? <Coffee className="size-4 text-success" /> : <Target className="size-4 text-danger" />}
            Focus mode
          </h3>
          <span className={cx('text-xs', phase.kind === 'focus' ? 'text-white/60' : 'text-muted')}>
            {cycles} {cycles === 1 ? 'cycle' : 'cycles'} today
          </span>
        </div>
        <div className="relative mx-auto my-4 size-44">
          <svg viewBox="0 0 160 160" className="size-full -rotate-90">
            <defs>
              <linearGradient id="pomo" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="var(--brand)" />
                <stop offset="1" stopColor="var(--brand)" />
              </linearGradient>
            </defs>
            <circle cx="80" cy="80" r={r} fill="none" stroke={phase.kind === 'focus' ? 'rgb(255 255 255 / 0.1)' : 'var(--ring-track)'} strokeWidth="10" />
            <circle
              cx="80"
              cy="80"
              r={r}
              fill="none"
              stroke={phase.kind === 'break' ? 'var(--text-muted)' : 'url(#pomo)'}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={circ * (1 - progress)}
              style={{ transition: 'stroke-dashoffset 0.5s linear' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-3xl font-semibold tabular">{phase.kind === 'idle' ? `${focusMin}:00` : clock(remaining).replace(/^0:/, '')}</span>
            <span className={cx('text-xs capitalize', phase.kind === 'focus' ? 'text-white/60' : 'text-muted')}>{phase.kind === 'idle' ? 'ready' : phase.kind}</span>
          </div>
        </div>
        {phase.kind === 'idle' ? (
          <div className="space-y-3">
            <div className="flex gap-2">
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What will you focus on?" />
              <ProjectPicker value={projectId} onChange={setProjectId} compact />
            </div>
            <div className="flex items-center gap-2 text-xs text-muted">
              Focus
              <Input type="number" min={5} max={90} value={focusMin} onChange={(e) => setFocusMin(Math.max(1, Number(e.target.value)))} className="h-8 w-16" />
              min · Break
              <Input type="number" min={1} max={30} value={breakMin} onChange={(e) => setBreakMin(Math.max(1, Number(e.target.value)))} className="h-8 w-16" />
              min
            </div>
            <Button variant="pulse" className="w-full" onClick={begin}>
              <Play className="size-4 fill-current" /> Start focus block
            </Button>
          </div>
        ) : (
          <Button className={cx('w-full', phase.kind === 'focus' && 'border-white/20 bg-white/10 text-white hover:bg-white/20')} onClick={cancel}>
            {phase.kind === 'focus' ? 'End focus early' : 'Skip break'}
          </Button>
        )}
      </div>
    </Card>
  )
}

function chime() {
  try {
    const ctx = new AudioContext()
    ;[0, 0.18, 0.36].forEach((t, i) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = [660, 880, 990][i]
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.4)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + t)
      o.stop(ctx.currentTime + t + 0.45)
    })
  } catch {
    /* audio not available */
  }
}
