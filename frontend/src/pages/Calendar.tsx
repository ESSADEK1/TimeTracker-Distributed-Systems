import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock3, DollarSign, Flag, LayoutGrid, List, Minus, Plus, Timer } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useErrorToast, useTick, useTimer } from '../lib/hooks'
import { addDays, dayLabel, dur, hourLabel, ink, isoWeek, shortDate, startOfDay, startOfWeek, time, weekStartsSunday, ymd } from '../lib/format'
import type { Entry, Task } from '../lib/types'
import { EntryModal, type EntryDraft } from '../components/EntryModal'
import { Card, Empty, IconButton, Menu, MenuItem, cx } from '../components/ui'
import { EntryRow } from './Timesheet'

type View = 'calendar' | 'list' | 'grid'
type DaysMode = 1 | 5 | 7
const ZOOMS = [36, 48, 64, 88, 120]
const DAY_MS = 86_400_000

function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as T) : initial
    } catch {
      return initial
    }
  })
  return [
    v,
    (x: T) => {
      setV(x)
      try {
        localStorage.setItem(key, JSON.stringify(x))
      } catch {
        /* ignore */
      }
    },
  ]
}

export function CalendarPage() {
  const { w, wsId, can, user } = useAuth()
  const qc = useQueryClient()
  const onError = useErrorToast()
  const { start } = useTimer()
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()))
  const [daysMode, setDaysMode] = useStored<DaysMode>('tt.cal.days', typeof window !== 'undefined' && window.innerWidth < 640 ? 1 : 7)
  const [view, setView] = useStored<View>('tt.cal.view', 'calendar')
  const [zoom, setZoom] = useStored<number>('tt.cal.zoom', 2)
  const [editing, setEditing] = useState<Entry | null>(null)
  const [draft, setDraft] = useState<EntryDraft | null>(null)

  const days = useMemo(() => {
    if (daysMode === 1) return [anchor]
    const ws = startOfWeek(anchor)
    const first = daysMode === 5 && weekStartsSunday() ? addDays(ws, 1) : ws
    return Array.from({ length: daysMode }, (_, i) => addDays(first, i))
  }, [anchor, daysMode])
  const rangeStart = days[0]
  const rangeEnd = addDays(days[days.length - 1], 1)

  const entriesQ = useQuery({
    queryKey: ['ws', wsId, 'entries', rangeStart.toISOString(), rangeEnd.toISOString()],
    queryFn: () => api<{ entries: Entry[] }>(w(`/time-entries?from=${encodeURIComponent(rangeStart.toISOString())}&to=${encodeURIComponent(rangeEnd.toISOString())}`)).then((r) => r.entries),
    enabled: wsId > 0,
  })
  const tasks = useQuery({
    queryKey: ['ws', wsId, 'tasks', 'mine-open'],
    queryFn: () => api<{ tasks: Task[] }>(w('/tasks?assignee=me&open=1')).then((r) => r.tasks),
    enabled: wsId > 0,
  })
  const entries = entriesQ.data ?? []
  const now = useTick(entries.some((e) => !e.endAt), 15_000)

  const invalidate = () => qc.invalidateQueries({ queryKey: ['ws', wsId] })
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api(w(`/time-entries/${id}`), { method: 'PATCH', body }),
    onMutate: ({ id, body }) => {
      // Optimistic move/resize so the block doesn't jump back while saving.
      const key = ['ws', wsId, 'entries', rangeStart.toISOString(), rangeEnd.toISOString()]
      const prev = qc.getQueryData<Entry[]>(key)
      qc.setQueryData<Entry[]>(key, (list) =>
        list?.map((e) =>
          e.id === id
            ? {
                ...e,
                startAt: (body.startAt as string) ?? e.startAt,
                endAt: (body.endAt as string) ?? e.endAt,
                durationSeconds: body.endAt || body.startAt ? (new Date((body.endAt as string) ?? e.endAt ?? Date.now()).getTime() - new Date((body.startAt as string) ?? e.startAt).getTime()) / 1000 : e.durationSeconds,
              }
            : e,
        ),
      )
      return { prev, key }
    },
    onError: (e, _v, ctx) => {
      if (ctx) qc.setQueryData(ctx.key, ctx.prev)
      onError(e)
    },
    onSettled: () => {
      invalidate()
      qc.invalidateQueries({ queryKey: ['timer'] })
    },
  })
  const del = useMutation({ mutationFn: (id: number) => api(w(`/time-entries/${id}`), { method: 'DELETE' }), onSuccess: invalidate, onError })
  const toggleBillable = useMutation({ mutationFn: (e: Entry) => api(w(`/time-entries/${e.id}`), { method: 'PATCH', body: { billable: !e.billable } }), onSuccess: invalidate, onError })

  const step = daysMode === 1 ? 1 : 7
  const today = startOfDay(new Date())
  const thisWeek = startOfWeek(today).getTime()
  const label =
    daysMode === 1
      ? dayLabel(anchor)
      : startOfWeek(anchor).getTime() === thisWeek
        ? 'This week'
        : startOfWeek(anchor).getTime() === addDays(new Date(thisWeek), -7).getTime()
          ? 'Last week'
          : `${shortDate(ymd(days[0]))} – ${shortDate(ymd(days[days.length - 1]))}`

  const total = entries.reduce((a, e) => {
    const s = Math.max(new Date(e.startAt).getTime(), rangeStart.getTime())
    const en = Math.min(e.endAt ? new Date(e.endAt).getTime() : now, rangeEnd.getTime())
    return a + Math.max(0, en - s) / 1000
  }, 0)
  const goal = ((user?.weeklyGoalMinutes ?? 2400) * 60 * (daysMode === 1 ? 1 / 5 : 1)) || 1

  return (
    <div>
      {/* Toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-xl border border-line bg-surface shadow-sm">
          <IconButton label="Previous" onClick={() => setAnchor((d) => addDays(d, -step))} className="size-10 rounded-l-xl rounded-r-none">
            <ChevronLeft className="size-4" />
          </IconButton>
          <button onClick={() => setAnchor(startOfDay(new Date()))} className="flex h-10 items-center gap-2 border-x border-line px-3 text-sm font-semibold hover:bg-surface-2" title="Jump to today">
            <CalendarDays className="size-4 text-brand" />
            {label}
            {daysMode !== 1 && <span className="font-normal text-muted">· W{isoWeek(days[0])}</span>}
          </button>
          <IconButton label="Next" onClick={() => setAnchor((d) => addDays(d, step))} className="size-10 rounded-r-xl rounded-l-none">
            <ChevronRight className="size-4" />
          </IconButton>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {view !== 'list' && (
            <Menu
              align="right"
              width={160}
              trigger={
                <button className="flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold shadow-sm hover:bg-surface-2">
                  {daysMode} {daysMode === 1 ? 'Day' : 'Days'} <ChevronDown className="size-3.5 text-muted" />
                </button>
              }
            >
              {([1, 5, 7] as DaysMode[]).map((d) => (
                <MenuItem key={d} onClick={() => setDaysMode(d)} hint={d === daysMode ? '✓' : undefined}>
                  {d} {d === 1 ? 'Day' : d === 5 ? 'Days (work week)' : 'Days'}
                </MenuItem>
              ))}
            </Menu>
          )}
          <div className="flex rounded-xl border border-line bg-surface p-0.5 shadow-sm">
            {(
              [
                ['calendar', 'Calendar', CalendarDays],
                ['list', 'List', List],
                ['grid', 'Timesheet', LayoutGrid],
              ] as const
            ).map(([id, name, Icon]) => (
              <button
                key={id}
                onClick={() => setView(id)}
                title={name}
                className={cx('flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition', view === id ? 'ink-fill' : 'text-muted hover:text-fg')}
              >
                <Icon className="size-4" />
                <span className="hidden sm:inline">{name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Logged bar */}
      <div className="mb-4 flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5 shadow-sm">
        <span className="text-xs font-medium text-muted">Logged</span>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
          <div className="brand-fill h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, (total / goal) * 100)}%` }} />
        </div>
        <span className="font-mono text-sm font-semibold">{dur(total)}</span>
        <Link to="/app/reports" className="hidden text-xs font-medium text-brand hover:underline sm:inline">
          View reports ›
        </Link>
      </div>

      {view === 'calendar' && (
        <CalendarGrid
          days={days}
          entries={entries}
          tasks={tasks.data ?? []}
          hourPx={ZOOMS[zoom] ?? 64}
          zoom={zoom}
          setZoom={setZoom}
          now={now}
          editable={can('member')}
          onCreate={(d) => setDraft(d)}
          onEdit={setEditing}
          onPatch={(id, body) => patch.mutate({ id, body })}
        />
      )}

      {view === 'list' && (
        <div className="space-y-4">
          {days
            .slice()
            .reverse()
            .map((d) => {
              const list = entries.filter((e) => startOfDay(new Date(e.startAt)).getTime() === d.getTime())
              if (!list.length) return null
              return (
                <Card key={d.toISOString()}>
                  <div className="flex items-center justify-between border-b border-line px-5 py-3">
                    <h3 className="font-display text-sm font-semibold">{dayLabel(d)}</h3>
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
              )
            })}
          {entries.length === 0 && (
            <Card>
              <Empty icon={<Timer className="size-5" />} title="Nothing tracked in this range" body="Switch to Calendar view and drag on the grid to add time." />
            </Card>
          )}
        </div>
      )}

      {view === 'grid' && <TimesheetGrid days={days} entries={entries} now={now} onAdd={(d) => setDraft(d)} />}

      <EntryModal entry={editing} draft={draft} onClose={() => (setEditing(null), setDraft(null))} />
    </div>
  )
}

// ----------------------------------------------------------------------------
// Calendar grid with drag to create, move and resize
// ----------------------------------------------------------------------------

type DragState =
  | { kind: 'create'; day: number; a: number; b: number }
  | { kind: 'move' | 'start' | 'end'; id: number; startMs: number; endMs: number; moved: boolean }
  | null

interface Placed {
  e: Entry
  s: number
  en: number
  lane: number
  lanes: number
}

function layoutDay(list: { e: Entry; s: number; en: number }[]): Placed[] {
  const sorted = [...list].sort((a, b) => a.s - b.s || b.en - a.en)
  const out: Placed[] = []
  let cluster: Placed[] = []
  let clusterEnd = -Infinity
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1))
    cluster.forEach((p) => (p.lanes = lanes))
    out.push(...cluster)
    cluster = []
  }
  for (const it of sorted) {
    if (it.s >= clusterEnd) {
      flush()
      clusterEnd = -Infinity
    }
    const used = new Set(cluster.filter((p) => p.en > it.s).map((p) => p.lane))
    let lane = 0
    while (used.has(lane)) lane++
    cluster.push({ ...it, lane, lanes: 1 })
    clusterEnd = Math.max(clusterEnd, it.en)
  }
  flush()
  return out
}

function CalendarGrid({
  days,
  entries,
  tasks,
  hourPx,
  zoom,
  setZoom,
  now,
  editable,
  onCreate,
  onEdit,
  onPatch,
}: {
  days: Date[]
  entries: Entry[]
  tasks: Task[]
  hourPx: number
  zoom: number
  setZoom: (z: number) => void
  now: number
  editable: boolean
  onCreate: (d: EntryDraft) => void
  onEdit: (e: Entry) => void
  onPatch: (id: number, body: Record<string, unknown>) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const cols = useRef<(HTMLDivElement | null)[]>([])
  const [drag, setDrag] = useState<DragState>(null)
  const snapMin = hourPx >= 88 ? 5 : 15
  const minPx = hourPx / 60
  const colMin = days.length === 1 ? 260 : 128

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const n = new Date()
    const target = days.some((d) => d.toDateString() === n.toDateString()) ? Math.max(0, n.getHours() - 3) : 7
    el.scrollTop = target * hourPx
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hourPx, days.length])

  const snap = (min: number) => Math.round(min / snapMin) * snapMin
  const minuteAt = (clientY: number, day: number) => {
    const r = cols.current[day]!.getBoundingClientRect()
    return Math.max(0, Math.min(24 * 60, (clientY - r.top) / minPx))
  }
  const dayAt = (clientX: number) => {
    let best = 0
    cols.current.forEach((c, i) => {
      const r = c?.getBoundingClientRect()
      if (r && clientX >= r.left) best = i
    })
    return best
  }

  // Drag on empty space → create.
  const onColumnDown = (ev: RPointerEvent<HTMLDivElement>, day: number) => {
    if (!editable || ev.button !== 0 || ev.target !== ev.currentTarget) return
    ev.preventDefault()
    const a = snap(minuteAt(ev.clientY, day))
    let state = { kind: 'create' as const, day, a, b: a }
    setDrag(state)
    const move = (e: PointerEvent) => {
      state = { ...state, b: snap(minuteAt(e.clientY, day)) }
      setDrag(state)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      let s = Math.min(state.a, state.b)
      let en = Math.max(state.a, state.b)
      if (en - s < snapMin) en = Math.min(24 * 60, s + 60)
      if (en === s) s = en - 60
      const base = days[day].getTime()
      onCreate({ startAt: new Date(base + s * 60000).toISOString(), endAt: new Date(base + en * 60000).toISOString() })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // Drag an entry → move / resize; a click without movement opens it.
  const onEntryDown = (ev: RPointerEvent, e: Entry, kind: 'move' | 'start' | 'end') => {
    ev.stopPropagation()
    if (ev.button !== 0) return
    const running = !e.endAt
    if (!editable || (running && kind !== 'start')) {
      if (kind === 'move') {
        const up = () => (window.removeEventListener('pointerup', up), onEdit(e))
        window.addEventListener('pointerup', up)
      }
      return
    }
    ev.preventDefault()
    const s0 = new Date(e.startAt).getTime()
    const e0 = e.endAt ? new Date(e.endAt).getTime() : Date.now()
    const y0 = ev.clientY
    const d0 = dayAt(ev.clientX)
    let state = { kind, id: e.id, startMs: s0, endMs: e0, moved: false }
    setDrag(state)
    const move = (pe: PointerEvent) => {
      const dMin = snap((pe.clientY - y0) / minPx)
      const dDay = kind === 'move' ? dayAt(pe.clientX) - d0 : 0
      const moved = Math.abs(pe.clientY - y0) > 3 || dDay !== 0
      const off = dMin * 60000 + dDay * DAY_MS
      if (kind === 'move') state = { ...state, startMs: s0 + off, endMs: e0 + off, moved }
      else if (kind === 'start') state = { ...state, startMs: Math.min(e0 - snapMin * 60000, s0 + dMin * 60000), moved }
      else state = { ...state, endMs: Math.max(s0 + snapMin * 60000, e0 + dMin * 60000), moved }
      setDrag(state)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      if (!state.moved) {
        if (kind === 'move') onEdit(e)
        return
      }
      const body: Record<string, unknown> = { startAt: new Date(state.startMs).toISOString() }
      if (!running) body.endAt = new Date(state.endMs).toISOString()
      onPatch(e.id, body)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const gridCols = `56px repeat(${days.length}, minmax(${colMin}px, 1fr))`
  const minWidth = 56 + days.length * colMin

  return (
    <Card className="overflow-hidden">
      <div className="scroll-thin overflow-x-auto">
        <div style={{ minWidth }}>
          {/* Header */}
          <div className="grid border-b border-line" style={{ gridTemplateColumns: gridCols }}>
            <div className="flex items-center justify-center gap-0.5 border-r border-line">
              <button onClick={() => setZoom(Math.max(0, zoom - 1))} disabled={zoom === 0} className="rounded p-1 text-muted hover:text-fg disabled:opacity-30" aria-label="Zoom out">
                <Minus className="size-3.5" />
              </button>
              <button onClick={() => setZoom(Math.min(ZOOMS.length - 1, zoom + 1))} disabled={zoom === ZOOMS.length - 1} className="rounded p-1 text-muted hover:text-fg disabled:opacity-30" aria-label="Zoom in">
                <Plus className="size-3.5" />
              </button>
            </div>
            {days.map((d) => {
              const isToday = d.toDateString() === new Date().toDateString()
              const dayStart = d.getTime()
              const dayTotal = entries.reduce((a, e) => {
                const s = Math.max(new Date(e.startAt).getTime(), dayStart)
                const en = Math.min(e.endAt ? new Date(e.endAt).getTime() : now, dayStart + DAY_MS)
                return a + Math.max(0, en - s) / 1000
              }, 0)
              const due = tasks.filter((t) => t.dueDate === ymd(d))
              return (
                <div key={d.toISOString()} className="border-r border-line px-3 py-2.5 last:border-r-0">
                  <div className="flex items-center gap-2.5">
                    <span className={cx('flex size-9 items-center justify-center rounded-full font-display text-xl font-semibold', isToday && 'brand-fill text-white')}>{d.getDate()}</span>
                    <div className="leading-tight">
                      <p className={cx('text-sm font-semibold', isToday && 'text-brand')}>{d.toLocaleDateString([], { weekday: 'short' })}</p>
                      <p className={cx('font-mono text-[11px]', dayTotal ? 'font-semibold text-fg' : 'text-muted')}>{dayTotal ? dur(dayTotal) : '–'}</p>
                    </div>
                  </div>
                  {due.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      {due.slice(0, 2).map((t) => (
                        <Link key={t.id} to={`/app/boards/${t.boardId}?task=${t.id}`} className="flex items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium" style={{ background: `color-mix(in oklab, ${ink(t.projectColor) ?? '#737373'} 14%, transparent)`, color: ink(t.projectColor) }}>
                          <Flag className="size-2.5 shrink-0" /> <span className="truncate">{t.title}</span>
                        </Link>
                      ))}
                      {due.length > 2 && <p className="text-[10px] text-muted">+{due.length - 2} more due</p>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Body */}
          <div ref={scroller} className={cx('scroll-thin relative max-h-[calc(100dvh-290px)] min-h-[420px] overflow-y-auto', drag && 'select-none')}>
            <div className="grid" style={{ gridTemplateColumns: gridCols, height: hourPx * 24 }}>
              <div className="relative border-r border-line">
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} className="absolute right-2 -translate-y-1/2 text-[10px] whitespace-nowrap text-muted" style={{ top: h * hourPx }}>
                    {h > 0 && hourLabel(h)}
                  </span>
                ))}
              </div>
              {days.map((d, di) => {
                const dayStart = d.getTime()
                const isToday = d.toDateString() === new Date().toDateString()
                const items = entries
                  .map((e) => {
                    let s = new Date(e.startAt).getTime()
                    let en = e.endAt ? new Date(e.endAt).getTime() : now
                    if (drag && drag.kind !== 'create' && drag.id === e.id) {
                      s = drag.startMs
                      en = e.endAt ? drag.endMs : now
                    }
                    return { e, s: Math.max(s, dayStart), en: Math.min(en, dayStart + DAY_MS) }
                  })
                  .filter((x) => x.en > x.s)
                const placed = layoutDay(items)
                return (
                  <div
                    key={d.toISOString()}
                    ref={(el) => {
                      cols.current[di] = el
                    }}
                    onPointerDown={(ev) => onColumnDown(ev, di)}
                    className={cx('relative border-r border-line last:border-r-0', editable && 'cursor-crosshair', isToday && 'bg-brand/[0.03]')}
                    style={{
                      backgroundImage: `linear-gradient(to bottom, var(--border) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--border) 45%, transparent) 1px, transparent 1px)`,
                      backgroundSize: `100% ${hourPx}px, 100% ${hourPx / 2}px`,
                    }}
                  >
                    {drag?.kind === 'create' && drag.day === di && (
                      <div
                        className="pointer-events-none absolute inset-x-1 z-10 rounded-lg border-2 border-dashed border-brand bg-brand/15 px-2 py-1 text-[11px] font-semibold text-brand"
                        style={{ top: Math.min(drag.a, drag.b) * minPx, height: Math.max(snapMin, Math.abs(drag.b - drag.a)) * minPx }}
                      >
                        {time(new Date(dayStart + Math.min(drag.a, drag.b) * 60000))} – {time(new Date(dayStart + Math.max(drag.a, drag.b, Math.min(drag.a, drag.b) + snapMin) * 60000))}
                      </div>
                    )}
                    {placed.map(({ e, s, en, lane, lanes }) => {
                      const top = ((s - dayStart) / 60000) * minPx
                      const height = Math.max(16, ((en - s) / 60000) * minPx - 2)
                      const color = ink(e.projectColor) ?? '#737373'
                      const running = !e.endAt
                      const active = drag && drag.kind !== 'create' && drag.id === e.id
                      const width = 100 / lanes
                      return (
                        <div
                          key={e.id}
                          onPointerDown={(ev) => onEntryDown(ev, e, 'move')}
                          title={`${e.description || e.taskTitle || 'No description'} · ${e.projectName ?? 'No project'}`}
                          className={cx(
                            'group absolute z-[5] overflow-hidden rounded-lg px-2 py-1 text-left text-[11px] leading-tight transition-shadow',
                            editable && !running ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                            running ? 'border-2 border-dashed' : 'border-l-[3px] shadow-sm hover:shadow-card',
                            active && 'z-20 shadow-2xl ring-2 ring-brand',
                          )}
                          style={{
                            top,
                            height,
                            left: `calc(${lane * width}% + 3px)`,
                            width: `calc(${width}% - 6px)`,
                            borderColor: color,
                            background: running ? `color-mix(in oklab, ${color} 10%, var(--surface))` : `color-mix(in oklab, ${color} 20%, var(--surface))`,
                          }}
                        >
                          {editable && (
                            <span onPointerDown={(ev) => onEntryDown(ev, e, 'start')} className="absolute inset-x-0 top-0 h-1.5 cursor-ns-resize" aria-label="Resize start" />
                          )}
                          <p className="truncate font-semibold">{e.description || e.taskTitle || <span className="text-muted">(No description)</span>}</p>
                          {height > 28 && (
                            <p className="truncate font-medium" style={{ color }}>
                              {e.projectName ?? 'No project'}
                            </p>
                          )}
                          {height > 48 && (
                            <div className="absolute inset-x-2 bottom-1 flex items-center justify-between text-[10px] text-muted">
                              <span className="flex items-center gap-1">
                                <Clock3 className="size-3" />
                                {active ? `${time(new Date(drag!.startMs))}–${time(new Date(running ? now : drag!.endMs))}` : dur((en - s) / 1000)}
                              </span>
                              {e.billable && <DollarSign className="size-3 opacity-60" />}
                            </div>
                          )}
                          {editable && !running && (
                            <span onPointerDown={(ev) => onEntryDown(ev, e, 'end')} className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize bg-transparent group-hover:bg-black/10" aria-label="Resize end" />
                          )}
                        </div>
                      )
                    })}
                    {isToday && (
                      <div className="pointer-events-none absolute inset-x-0 z-30" style={{ top: ((now - dayStart) / 60000) * minPx }}>
                        <div className="h-0.5 bg-brand" />
                        <span className="absolute -top-[5px] -left-[5px] size-3 rounded-full bg-brand ring-2 ring-surface" />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      {editable && <p className="border-t border-line px-4 py-2 text-[11px] text-muted">Drag on empty space to add time · drag a block to move it (even to another day) · drag its top or bottom edge to resize · click to edit</p>}
    </Card>
  )
}

// ----------------------------------------------------------------------------
// Timesheet grid: projects × days
// ----------------------------------------------------------------------------

function TimesheetGrid({ days, entries, now, onAdd }: { days: Date[]; entries: Entry[]; now: number; onAdd: (d: EntryDraft) => void }) {
  const rows = useMemo(() => {
    const m = new Map<string, { id: number | null; name: string; color: string; perDay: number[] }>()
    for (const e of entries) {
      const key = String(e.projectId ?? 'none')
      if (!m.has(key)) m.set(key, { id: e.projectId, name: e.projectName ?? 'No project', color: ink(e.projectColor) ?? '#737373', perDay: days.map(() => 0) })
      const row = m.get(key)!
      days.forEach((d, i) => {
        const ds = d.getTime()
        const s = Math.max(new Date(e.startAt).getTime(), ds)
        const en = Math.min(e.endAt ? new Date(e.endAt).getTime() : now, ds + DAY_MS)
        if (en > s) row.perDay[i] += (en - s) / 1000
      })
    }
    return [...m.values()].sort((a, b) => b.perDay.reduce((x, y) => x + y, 0) - a.perDay.reduce((x, y) => x + y, 0))
  }, [entries, days, now])
  const colTotals = days.map((_, i) => rows.reduce((a, r) => a + r.perDay[i], 0))
  const grand = colTotals.reduce((a, b) => a + b, 0)
  const add = (d: Date, projectId: number | null) => {
    const s = new Date(d)
    s.setHours(9, 0, 0, 0)
    onAdd({ startAt: s.toISOString(), endAt: new Date(s.getTime() + 3600000).toISOString(), projectId })
  }
  return (
    <Card className="overflow-hidden">
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="p-3 font-medium">Project</th>
              {days.map((d) => (
                <th key={d.toISOString()} className={cx('p-3 text-center font-medium', d.toDateString() === new Date().toDateString() && 'text-brand')}>
                  {d.toLocaleDateString([], { weekday: 'short' })} {d.getDate()}
                </th>
              ))}
              <th className="p-3 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-line">
                <td className="p-3">
                  <span className="flex items-center gap-2 font-medium">
                    <span className="h-5 w-1.5 rounded-full" style={{ background: r.color }} /> {r.name}
                  </span>
                </td>
                {r.perDay.map((s, i) => (
                  <td key={i} className="p-1.5 text-center">
                    <button onClick={() => add(days[i], r.id)} title="Add time" className={cx('w-full rounded-lg py-1.5 font-mono text-xs transition hover:bg-brand/10 hover:text-brand', s ? 'font-semibold' : 'text-muted/50')}>
                      {s ? dur(s) : '+'}
                    </button>
                  </td>
                ))}
                <td className="p-3 text-right font-mono font-semibold">{dur(r.perDay.reduce((a, b) => a + b, 0))}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={days.length + 2} className="p-10 text-center text-muted">
                  No time in this range yet. Click a day below to add some.
                </td>
              </tr>
            )}
            <tr className="border-b border-line">
              <td className="p-3 text-xs text-muted">Add time</td>
              {days.map((d) => (
                <td key={d.toISOString()} className="p-1.5 text-center">
                  <button onClick={() => add(d, null)} className="w-full rounded-lg py-1.5 text-xs text-muted transition hover:bg-brand/10 hover:text-brand" aria-label={`Add time on ${dayLabel(d)}`}>
                    +
                  </button>
                </td>
              ))}
              <td />
            </tr>
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="p-3">Total</td>
              {colTotals.map((t, i) => (
                <td key={i} className="p-3 text-center font-mono text-xs">
                  {t ? dur(t) : '–'}
                </td>
              ))}
              <td className="p-3 text-right font-mono">{dur(grand)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  )
}
