import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, CalendarClock, CheckCircle2, CircleDollarSign, FolderKanban, Play, Plus, Radio } from 'lucide-react'
import { api, tz } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useTick, useTimer } from '../lib/hooks'
import { clock, dayLabel, dur, greeting, hours, ink, isOverdue, money, parseLocalDate } from '../lib/format'
import type { Dashboard, Entry } from '../lib/types'
import { DayRing } from '../components/DayRing'
import { TimeRiver } from '../components/TimeRiver'
import { EntryModal, type EntryDraft } from '../components/EntryModal'
import { Avatar, Badge, Button, Card, CardHeader, CountUp, Empty, PageLoader, Progress, cx } from "../components/ui"

const prioTone = { urgent: 'danger', high: 'warning', medium: 'neutral', low: 'neutral' } as const

export function Today() {
  const { user, w, wsId, prefs } = useAuth()
  const { start, running } = useTimer()
  const [editing, setEditing] = useState<Entry | null>(null)
  const [draft, setDraft] = useState<EntryDraft | null>(null)
  const q = useQuery({
    queryKey: ["ws", wsId, "dashboard", prefs.weekStart],
    queryFn: () => api<Dashboard>(w(`/dashboard?tz=${encodeURIComponent(tz)}&weekStart=${prefs.weekStart}`)),
    enabled: wsId > 0,
    refetchInterval: 60_000,
  })
  const anyLive = !!q.data?.tracking.length
  const now = useTick(anyLive)

  if (q.isLoading || !q.data) return <PageLoader />
  const d = q.data
  const goal = d.weeklyGoalMinutes * 60
  const maxDay = Math.max(...d.week.map((x) => x.seconds), goal / 5, 1)

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className="font-display text-2xl font-bold sm:text-[28px]">
            {greeting()}, <span className="display-italic text-brand">{user?.name.split(" ")[0]}</span>
          </h1>
        </div>
        <Button
          onClick={() => {
            const end = new Date()
            setDraft({ startAt: new Date(end.getTime() - 3600_000).toISOString(), endAt: end.toISOString() })
          }}
        >
          <Plus className="size-4" /> Add time
        </Button>
      </div>

      <div className="stagger grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Day ring */}
        <Card className="flex flex-col items-center p-5 lg:col-span-4">
          <div className="flex w-full items-center justify-between">
            <h3 className="font-display text-[15px] font-semibold">Day Ring</h3>
            <span className="text-xs text-muted">{d.todayEntries.length} entries</span>
          </div>
          <div className="my-2">
            <DayRing entries={d.todayEntries} size={250} />
          </div>
          <div className="flex w-full flex-wrap justify-center gap-x-4 gap-y-1">
            {Object.values(
              d.todayEntries.reduce<Record<string, { name: string; color: string; s: number }>>((acc, e) => {
                const k = e.projectName ?? 'No project'
                acc[k] ??= { name: k, color: ink(e.projectColor) ?? '#737373', s: 0 }
                acc[k].s += e.durationSeconds
                return acc
              }, {}),
            ).map((p) => (
              <span key={p.name} className="flex items-center gap-1.5 text-xs text-muted">
                <span className="size-2 rounded-full" style={{ background: p.color }} /> {p.name} · {dur(p.s)}
              </span>
            ))}
          </div>
        </Card>

        {/* Week */}
        <Card className="p-5 lg:col-span-5">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="font-display text-[15px] font-semibold">This week</h3>
              <p className="mt-1 font-display text-3xl font-bold">
                {hours(d.weekSeconds)}
                <span className="text-base font-medium text-muted"> / {d.weeklyGoalMinutes / 60}h goal</span>
              </p>
            </div>
            <Badge tone={d.weekSeconds >= goal ? 'success' : 'brand'}>{Math.round((d.weekSeconds / Math.max(goal, 1)) * 100)}%</Badge>
          </div>
          <Progress value={d.weekSeconds / Math.max(goal, 1)} className="mt-3" />
          <div className="mt-6 flex h-36 items-end gap-2">
            {d.week.map((day) => {
              const date = parseLocalDate(day.date)
              const today = date.toDateString() === new Date().toDateString()
              const future = date > new Date()
              return (
                <div key={day.date} className="flex flex-1 flex-col items-center gap-2">
                  <div className="relative flex h-28 w-full items-end justify-center">
                    <div
                      title={dur(day.seconds)}
                      className={cx(
                        'w-full max-w-10 rounded-md transition-all',
                        today ? 'brand-fill' : day.seconds > 0 ? 'bg-fg/15 hover:bg-fg/25' : '',
                        future && 'border border-dashed border-line',
                      )}
                      style={{ height: `${Math.max(future ? 100 : 6, (day.seconds / maxDay) * 100)}%`, opacity: future ? 0.5 : 1 }}
                    />
                  </div>
                  <span className={cx('text-[11px]', today ? 'font-semibold text-brand' : 'text-muted')}>{date.toLocaleDateString([], { weekday: 'narrow' })}</span>
                </div>
              )
            })}
          </div>
        </Card>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-4 lg:col-span-3 lg:grid-cols-1">
          <Stat icon={<CheckCircle2 className="size-4" />} label="My open tasks" value={<CountUp value={d.stats.myOpenTasks} />} />
          <Stat icon={<AlertCircle className="size-4" />} label="Overdue" value={<CountUp value={d.stats.overdue} />} alert={d.stats.overdue > 0} />
          <Stat icon={<CircleDollarSign className="size-4" />} label="Billable this week" value={<CountUp value={d.weekAmountCents} format={(n) => money(Math.round(n))} />} />
          <Stat icon={<FolderKanban className="size-4" />} label="Done this week (team)" value={<CountUp value={d.stats.completedThisWeek} />} />
        </div>

        {/* Time river */}
        <Card className="lg:col-span-12">
          <CardHeader title="Time River" subtitle="Your week at a glance. Click an entry to edit it, or drag its right edge to resize." />
          <div className="p-5">
            <TimeRiver entries={d.weekEntries} onSelect={setEditing} />
          </div>
        </Card>

        {/* Focus list */}
        <Card className="lg:col-span-5">
          <CardHeader title="Focus list" subtitle="Your open tasks, sorted by due date and priority" action={<Link to="/app/projects" className="text-xs text-brand hover:underline">All projects</Link>} />
          <div className="p-2">
            {d.focus.length === 0 && <Empty icon={<CheckCircle2 className="size-5" />} title="Inbox zero" body="No open tasks are assigned to you." />}
            {d.focus.map((t) => {
              const live = running?.taskId === t.id
              return (
                <div key={t.id} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-2">
                  <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: ink(t.projectColor) }} />
                  <Link to={`/app/boards/${t.boardId}?task=${t.id}`} className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t.title}</p>
                    <p className="flex items-center gap-2 text-xs text-muted">
                      <span className="truncate">{t.projectName}</span>
                      {t.dueDate && (
                        <span className={cx('flex items-center gap-1', isOverdue(t.dueDate, false) && 'text-danger')}>
                          <CalendarClock className="size-3" /> {dayLabel(parseLocalDate(t.dueDate))}
                        </span>
                      )}
                    </p>
                  </Link>
                  <Badge tone={prioTone[t.priority]}>{t.priority}</Badge>
                  <button
                    onClick={() => start.mutate({ taskId: t.id, description: t.title })}
                    disabled={live}
                    className={cx('flex size-8 shrink-0 items-center justify-center rounded-full transition', live ? 'brand-fill text-white' : 'bg-surface-2 text-muted hover:text-brand')}
                    aria-label={`Start timer for ${t.title}`}
                  >
                    {live ? <Radio className="size-3.5" /> : <Play className="ml-0.5 size-3.5 fill-current" />}
                  </button>
                </div>
              )
            })}
          </div>
        </Card>

        {/* Project health */}
        <Card className="lg:col-span-4">
          <CardHeader title="Project health" subtitle="Tracked time vs. estimate" />
          <div className="space-y-4 p-5">
            {d.projects.length === 0 && <p className="text-sm text-muted">Create a project to see its health here.</p>}
            {d.projects.map((p) => {
              const est = (p.estimateMinutes ?? 0) * 60
              const total = p.openTasks + p.doneTasks
              return (
                <Link key={p.id} to={p.firstBoardId ? `/app/boards/${p.firstBoardId}` : '/app/projects'} className="block">
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      <span className="size-2.5 rounded-full" style={{ background: ink(p.color) }} />
                      {p.name}
                    </span>
                    <span className="font-mono text-xs text-muted">
                      {hours(p.trackedSeconds, 0)}h{est > 0 && ` / ${hours(est, 0)}h`}
                    </span>
                  </div>
                  <Progress value={est > 0 ? p.trackedSeconds / est : total ? p.doneTasks / total : 0} color={est > 0 && p.trackedSeconds > est ? 'var(--danger)' : ink(p.color)} />
                  <p className="mt-1 text-[11px] text-muted">
                    {p.doneTasks}/{total} tasks done{est > 0 && p.trackedSeconds > est && ' · over estimate'}
                  </p>
                </Link>
              )
            })}
          </div>
        </Card>

        {/* Presence */}
        <Card className="lg:col-span-3">
          <CardHeader title="Tracking now" subtitle={`${hours(d.stats.teamSecondsWeek, 0)}h logged by the team this week`} />
          <div className="space-y-1 p-3">
            {d.tracking.length === 0 && <p className="px-2 py-4 text-sm text-muted">Nobody is tracking right now.</p>}
            {d.tracking.map((e) => (
              <div key={e.id} className="flex items-center gap-3 rounded-xl px-2 py-2">
                <div className="relative">
                  <Avatar name={e.userName} color={e.userColor} src={e.userAvatar} size={34} />
                  <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-surface bg-brand" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{e.userName.split(' ')[0]}</p>
                  <p className="truncate text-xs text-muted">{e.taskTitle ?? e.description ?? e.projectName}</p>
                </div>
                <span className="font-mono text-xs text-muted tabular">{clock((now - new Date(e.startAt).getTime()) / 1000)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <EntryModal entry={editing} draft={draft} onClose={() => (setEditing(null), setDraft(null))} />
    </div>
  )
}

function Stat({ icon, label, value, alert }: { icon: React.ReactNode; label: string; value: React.ReactNode; alert?: boolean }) {
  return (
    <Card className="flex flex-col justify-between p-4">
      <div className="flex items-center justify-between text-xs text-muted">
        {label}
        <span className={cx(alert && 'text-danger')}>{icon}</span>
      </div>
      <p className={cx('mt-3 font-display text-3xl font-semibold tabular', alert && 'text-danger')}>{value}</p>
    </Card>
  )
}
