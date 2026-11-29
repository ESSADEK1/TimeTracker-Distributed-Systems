import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  type CollisionDetection,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CalendarClock, CheckCircle2, CheckSquare, MessageSquare, Paperclip, MoreHorizontal, Pencil, Play, Plus, Radio, Search, Settings2, Trash2, UserRound } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useErrorToast, useTimer } from '../lib/hooks'
import { dayLabel, dur, hours, ink, isOverdue, parseLocalDate } from "../lib/format"
import { confetti } from "../lib/confetti"
import type { Board, Column, Project, Task } from '../lib/types'
import { TaskModal } from '../components/TaskModal'
import { ProjectModal } from '../components/ProjectModal'
import { Avatar, Button, IconButton, Input, Menu, MenuItem, PageLoader, cx } from '../components/ui'

interface BoardData {
  board: Board
  project: Project
  columns: Column[]
  tasks: Task[]
}

// Follow the pointer first, so a drop lands in the column under the cursor even when
// the dragged card overlaps a neighbouring column; fall back to corners between columns.
const pointerFirst: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  return hits.length ? hits : closestCorners(args)
}

const prioColor = { urgent: 'var(--danger)', high: 'var(--text)', medium: '#A3A3A3', low: '#D4D4D4' }

export function BoardPage() {
  const boardId = Number(useParams().boardId)
  const [params, setParams] = useSearchParams()
  const { w, wsId, user, can, prefs } = useAuth()
  const qc = useQueryClient()
  const onError = useErrorToast()
  const editable = can("member")
  const key = ['ws', wsId, 'board', boardId]
  const q = useQuery({ queryKey: key, queryFn: () => api<BoardData>(w(`/boards/${boardId}`)), enabled: wsId > 0 })
  const boards = useQuery({
    queryKey: ['ws', wsId, 'boards', q.data?.project.id],
    queryFn: () => api<{ boards: Board[] }>(w(`/projects/${q.data!.project.id}/boards`)).then((r) => r.boards),
    enabled: !!q.data,
  })

  const [cols, setCols] = useState<Record<number, Task[]>>({})
  const [activeId, setActiveId] = useState<number | null>(null)
  const [mine, setMine] = useState(false)
  const [search, setSearch] = useState('')
  const [editProject, setEditProject] = useState(false)
  const openTask = Number(params.get('task')) || null

  useEffect(() => {
    if (!q.data || activeId) return
    const map: Record<number, Task[]> = {}
    for (const c of q.data.columns) map[c.id] = []
    for (const t of q.data.tasks) (map[t.columnId] ??= []).push(t)
    setCols(map)
  }, [q.data, activeId])

  const allTasks = useMemo(() => Object.values(cols).flat(), [cols])
  const findCol = (taskId: number) => Number(Object.keys(cols).find((c) => cols[Number(c)].some((t) => t.id === taskId)))

  const invalidate = () => qc.invalidateQueries({ queryKey: ['ws', wsId] })
  const moveTask = useMutation({
    mutationFn: (v: { id: number; columnId: number; position: number }) => api(w(`/tasks/${v.id}/move`), { method: 'POST', body: { columnId: v.columnId, position: v.position } }),
    onSettled: invalidate,
    onError,
  })
  const addColumn = useMutation({
    mutationFn: (name: string) => api(w(`/boards/${boardId}/columns`), { method: 'POST', body: { name } }),
    onSuccess: invalidate,
    onError,
  })
  const addBoard = useMutation({
    mutationFn: (name: string) => api<Board>(w(`/projects/${q.data!.project.id}/boards`), { method: 'POST', body: { name } }),
    onSuccess: invalidate,
    onError,
  })

  const noSensors = useSensors()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

  const overColumn = (overId: string | number | undefined) => {
    if (overId == null) return null
    const s = String(overId)
    if (s.startsWith('col-')) return Number(s.slice(4))
    return findCol(Number(s))
  }

  const onDragStart = (e: DragStartEvent) => setActiveId(Number(e.active.id))
  const onDragOver = (e: DragOverEvent) => {
    const id = Number(e.active.id)
    const from = findCol(id)
    const to = overColumn(e.over?.id)
    if (to == null || Number.isNaN(to) || from === to) return
    setCols((prev) => {
      const task = prev[from].find((t) => t.id === id)!
      const target = [...prev[to]]
      const overIdx = target.findIndex((t) => t.id === Number(e.over!.id))
      target.splice(overIdx >= 0 ? overIdx : target.length, 0, { ...task, columnId: to })
      return { ...prev, [from]: prev[from].filter((t) => t.id !== id), [to]: target }
    })
  }
  const onDragEnd = (e: DragEndEvent) => {
    const id = Number(e.active.id)
    const col = findCol(id)
    let list = [...(cols[col] ?? [])]
    const oldIdx = list.findIndex((t) => t.id === id)
    const overIdx = e.over && !String(e.over.id).startsWith('col-') ? list.findIndex((t) => t.id === Number(e.over!.id)) : list.length - 1
    if (oldIdx !== overIdx && overIdx >= 0) {
      const [moved] = list.splice(oldIdx, 1)
      list.splice(overIdx, 0, moved)
    }
    const idx = list.findIndex((t) => t.id === id)
    const prev = list[idx - 1]?.position
    const next = list[idx + 1]?.position
    const position = prev != null && next != null ? (prev + next) / 2 : prev != null ? prev + 1000 : next != null ? next / 2 : 1000
    list = list.map((t) => (t.id === id ? { ...t, position, columnId: col } : t))
    setCols((c) => ({ ...c, [col]: list }))
    setActiveId(null)
    const orig = q.data?.tasks.find((t) => t.id === id)
    if (!orig || orig.columnId !== col || orig.position !== position) moveTask.mutate({ id, columnId: col, position })
    if (orig && orig.columnId !== col && prefs.confetti && q.data?.columns.find((c) => c.id === col)?.isDone) {
      const r = (e.activatorEvent as PointerEvent | undefined)
      confetti(r?.clientX ? r.clientX + (e.delta?.x ?? 0) : undefined, r?.clientY ? r.clientY + (e.delta?.y ?? 0) : undefined)
    }
  }

  if (q.isLoading) return <PageLoader />
  if (!q.data) return <p className="text-muted">Board not found.</p>
  const { project, columns } = q.data
  const visible = (t: Task) => (!mine || t.assigneeId === user?.id) && (!search || t.title.toLowerCase().includes(search.toLowerCase()))
  const active = activeId ? allTasks.find((t) => t.id === activeId) : null
  const est = (project.estimateMinutes ?? 0) * 60

  return (
    <div className="-mx-4 sm:-mx-6 lg:-mx-8">
      <div className="px-4 sm:px-6 lg:px-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="h-10 w-1.5 rounded-full" style={{ background: ink(project.color) }} />
            <div className="min-w-0">
              <p className="text-xs text-muted">
                <Link to="/app/projects" className="hover:underline">
                  Projects
                </Link>{' '}
                / {project.clientName ?? 'No client'}
              </p>
              <h1 className="truncate font-display text-2xl font-bold">{project.name}</h1>
            </div>
            {editable && (
              <IconButton label="Project settings" onClick={() => setEditProject(true)}>
                <Settings2 className="size-4" />
              </IconButton>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm">
            <div className="text-right">
              <p className="font-display text-xl font-bold">{hours(project.trackedSeconds)}h</p>
              <p className="text-xs text-muted">{est > 0 ? `of ${hours(est, 0)}h estimate` : 'tracked'}</p>
            </div>
            <div className="text-right">
              <p className="font-display text-xl font-bold">
                {project.doneTasks}/{project.openTasks + project.doneTasks}
              </p>
              <p className="text-xs text-muted">tasks done</p>
            </div>
          </div>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-0.5">
            {boards.data?.map((b) => (
              <Link key={b.id} to={`/app/boards/${b.id}`} className={cx('rounded-[10px] px-3 py-1.5 text-xs font-medium whitespace-nowrap', b.id === boardId ? 'bg-ink text-white dark:bg-white dark:text-ink' : 'text-muted hover:text-fg')}>
                {b.name}
              </Link>
            ))}
            {editable && (
              <button
                onClick={() => {
                  const n = window.prompt('Board name')
                  if (n?.trim()) addBoard.mutate(n.trim())
                }}
                className="rounded-[10px] px-2 py-1.5 text-muted hover:text-fg"
                aria-label="New board"
              >
                <Plus className="size-3.5" />
              </button>
            )}
          </div>
          <div className="relative ml-auto">
            <Search className="absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter cards" className="h-9 w-44 pl-8" />
          </div>
          <Button size="sm" className="h-9" variant={mine ? 'primary' : 'secondary'} onClick={() => setMine((m) => !m)}>
            <UserRound className="size-3.5" /> My cards
          </Button>
        </div>
      </div>

      <DndContext sensors={editable ? sensors : noSensors} collisionDetection={pointerFirst} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
        <div className="scroll-thin flex gap-4 overflow-x-auto px-4 pb-6 sm:px-6 lg:px-8">
          {columns.map((c) => (
            <ColumnView key={c.id} column={c} tasks={(cols[c.id] ?? []).filter(visible)} editable={editable} onOpen={(id) => setParams({ task: String(id) })} />
          ))}
          {editable && (
            <button
              onClick={() => {
                const n = window.prompt('Column name')
                if (n?.trim()) addColumn.mutate(n.trim())
              }}
              className="flex h-12 w-72 shrink-0 items-center justify-center gap-2 rounded-2xl border border-dashed border-line text-sm text-muted hover:border-brand/50 hover:text-fg"
            >
              <Plus className="size-4" /> Add column
            </button>
          )}
        </div>
        <DragOverlay>{active ? <CardView task={active} dragging /> : null}</DragOverlay>
      </DndContext>

      <TaskModal taskId={openTask} columns={columns} onClose={() => setParams({})} onOpen={(id) => setParams({ task: String(id) })} />
      <ProjectModal open={editProject} project={project} onClose={() => setEditProject(false)} />
    </div>
  )
}

function ColumnView({ column, tasks, editable, onOpen }: { column: Column; tasks: Task[]; editable: boolean; onOpen: (id: number) => void }) {
  const { w, wsId } = useAuth()
  const qc = useQueryClient()
  const onError = useErrorToast()
  const { setNodeRef, isOver } = useDroppable({ id: `col-${column.id}` })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const invalidate = () => qc.invalidateQueries({ queryKey: ['ws', wsId] })
  const create = useMutation({
    mutationFn: () => api(w('/tasks'), { method: 'POST', body: { columnId: column.id, title } }),
    onSuccess: () => (setTitle(''), invalidate()),
    onError,
  })
  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(w(`/columns/${column.id}`), { method: 'PATCH', body }),
    onSuccess: invalidate,
    onError,
  })
  const remove = useMutation({
    mutationFn: () => api(w(`/columns/${column.id}`), { method: 'DELETE' }),
    onSuccess: invalidate,
    onError,
  })
  const tracked = tasks.reduce((a, t) => a + t.trackedSeconds, 0)

  return (
    <div className="flex w-72 shrink-0 flex-col">
      <div className="mb-2 flex items-center gap-2 px-1">
        {column.isDone ? <CheckCircle2 className="size-4 text-success" /> : <span className="size-2 rounded-full bg-muted/40" />}
        <h3 className="font-display text-sm font-semibold">{column.name}</h3>
        <span className="rounded-full bg-surface-2 px-1.5 text-[11px] text-muted">{tasks.length}</span>
        {tracked > 0 && <span className="font-mono text-[10px] text-muted">{dur(tracked)}</span>}
        {editable && (
          <div className="ml-auto">
            <Menu
              trigger={
                <IconButton label="Column options" className="size-7">
                  <MoreHorizontal className="size-4" />
                </IconButton>
              }
            >
              <MenuItem
                onClick={() => {
                  const n = window.prompt('Rename column', column.name)
                  if (n?.trim()) update.mutate({ name: n.trim() })
                }}
              >
                <Pencil className="size-4" /> Rename
              </MenuItem>
              <MenuItem onClick={() => update.mutate({ isDone: !column.isDone })}>
                <CheckCircle2 className="size-4" /> {column.isDone ? 'Unmark as "done" column' : 'Mark as "done" column'}
              </MenuItem>
              <MenuItem danger onClick={() => remove.mutate()}>
                <Trash2 className="size-4" /> Delete column
              </MenuItem>
            </Menu>
          </div>
        )}
      </div>
      <div ref={setNodeRef} className={cx('flex min-h-24 flex-1 flex-col gap-2 rounded-2xl p-2 transition', isOver ? 'bg-brand/8 ring-2 ring-brand/30' : 'bg-surface-2/70')}>
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((t) => (
            <SortableCard key={t.id} task={t} onOpen={() => onOpen(t.id)} />
          ))}
        </SortableContext>
        {editable &&
          (adding ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (title.trim()) create.mutate()
              }}
              className="rounded-xl border border-line bg-surface p-2"
            >
              <textarea
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), title.trim() && create.mutate())
                  if (e.key === 'Escape') setAdding(false)
                }}
                placeholder="Card title…"
                rows={2}
                className="w-full resize-none bg-transparent text-sm outline-none"
              />
              <div className="flex gap-2">
                <Button size="sm" variant="primary" type="submit" loading={create.isPending}>
                  Add card
                </Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 rounded-xl px-2 py-2 text-left text-xs text-muted hover:bg-surface hover:text-fg">
              <Plus className="size-3.5" /> Add a card
            </button>
          ))}
      </div>
    </div>
  )
}

function SortableCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }} {...attributes} {...listeners}>
      <CardView task={task} onOpen={onOpen} />
    </div>
  )
}

function CardView({ task: t, onOpen, dragging }: { task: Task; onOpen?: () => void; dragging?: boolean }) {
  const { running, start } = useTimer()
  const { can } = useAuth()
  const live = running?.taskId === t.id
  const est = (t.estimateMinutes ?? 0) * 60
  const done = !!t.completedAt
  const overdue = isOverdue(t.dueDate, done)
  return (
    <div
      onClick={onOpen}
      className={cx(
        "group relative cursor-pointer overflow-hidden rounded-[var(--radius-card)] border bg-surface transition duration-200 hover:-translate-y-0.5 hover:shadow-card",
        live ? "border-transparent ring-2 ring-brand" : "border-line hover:border-brand/30",
        dragging && "rotate-3 scale-105 shadow-2xl",
      )}
    >
      {t.coverUrl ? (
        <div className="h-28 overflow-hidden bg-surface-2">
          <img src={t.coverUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover transition duration-500 group-hover:scale-105" />
        </div>
      ) : t.coverColor ? (
        <div className="h-8" style={{ background: `linear-gradient(120deg, ${t.coverColor}, ${t.coverColor}99)` }} />
      ) : null}
      <div className="relative p-3">
      {t.labels.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {t.labels.map((l) => (
            <span key={l} className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
              {l}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-start gap-2">
        <span className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: prioColor[t.priority] }} title={`${t.priority} priority`} />
        <p className={cx('flex-1 text-sm leading-snug font-medium', done && 'text-muted line-through')}>{t.title}</p>
      </div>
      {est > 0 && (
        <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-surface-2">
          <div className={cx('h-full rounded-full', t.trackedSeconds > est ? 'bg-danger' : 'brand-fill')} style={{ width: `${Math.min(100, (t.trackedSeconds / est) * 100)}%` }} />
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-2.5 text-[11px] text-muted">
        {t.dueDate && (
          <span className={cx('flex items-center gap-1', overdue && 'font-medium text-danger')}>
            <CalendarClock className="size-3" />
            {dayLabel(parseLocalDate(t.dueDate))}
          </span>
        )}
        {t.checklistTotal > 0 && (
          <span className={cx('flex items-center gap-1', t.checklistDone === t.checklistTotal && 'text-success')}>
            <CheckSquare className="size-3" />
            {t.checklistDone}/{t.checklistTotal}
          </span>
        )}
        {t.commentCount > 0 && (
          <span className="flex items-center gap-1">
            <MessageSquare className="size-3" />
            {t.commentCount}
          </span>
        )}
        {t.attachmentCount > 0 && (
          <span className="flex items-center gap-1">
            <Paperclip className="size-3" />
            {t.attachmentCount}
          </span>
        )}
        {t.trackedSeconds > 0 && <span className="font-mono">{dur(t.trackedSeconds)}</span>}
        <span className="ml-auto flex items-center gap-1.5">
          {can('member') && !done && (
            <button
              onClick={(e) => {
                e.stopPropagation()
                if (!live) start.mutate({ taskId: t.id, description: t.title })
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className={cx(
                'flex size-6 items-center justify-center rounded-full transition',
                live ? 'brand-fill text-white' : 'bg-surface-2 text-muted opacity-0 group-hover:opacity-100 hover:text-brand',
              )}
              aria-label={live ? 'Tracking' : 'Start timer'}
            >
              {live ? <Radio className="size-3" /> : <Play className="ml-0.5 size-3 fill-current" />}
            </button>
          )}
          {t.assigneeName && <Avatar name={t.assigneeName} color={t.assigneeColor} src={t.assigneeAvatar} size={22} />}
        </span>
      </div>
      </div>
    </div>
  )
}
