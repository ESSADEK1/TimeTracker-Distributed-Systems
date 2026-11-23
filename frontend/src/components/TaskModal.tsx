import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity as ActivityIcon,
  CalendarRange,
  CheckSquare,
  Copy,
  Flag,
  ImageIcon,
  Link2,
  MessageSquare,
  Palette,
  Play,
  Plus,
  Radio,
  Square,
  Tag,
  Timer,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useErrorToast, useMembers, useTimer, useWorkspace } from '../lib/hooks'
import { confetti } from '../lib/confetti'
import { dur, ink, PROJECT_COLORS, relTime, shortDate, time } from '../lib/format'
import type { Activity, Attachment, ChecklistItem, Column, Comment, Entry, Priority, Task } from '../lib/types'
import { Attachments } from './Attachments'
import { Avatar, Button, Field, Input, Menu, Modal, PageLoader, Progress, Segmented, Select, Textarea, cx } from './ui'

interface Detail {
  task: Task
  comments: Comment[]
  checklist: ChecklistItem[]
  entries: Entry[]
  attachments: Attachment[]
  activity: Activity[]
}

const PRIORITIES: { id: Priority; label: string; color: string }[] = [
  { id: 'low', label: 'Low', color: '#D4D4D4' },
  { id: 'medium', label: 'Medium', color: '#A3A3A3' },
  { id: 'high', label: 'High', color: 'var(--text)' },
  { id: 'urgent', label: 'Urgent', color: 'var(--danger)' },
]

const activityText: Record<string, (d: string) => string> = {
  created: () => 'created this task',
  moved: (d) => `moved it to ${d}`,
  renamed: (d) => `renamed it to "${d}"`,
  assigned: (d) => `assigned it to ${d}`,
  due: (d) => (d === 'none' ? 'removed the due date' : `set the due date to ${shortDate(d)}`),
  priority: (d) => `changed priority to ${d}`,
  described: () => 'updated the description',
  commented: (d) => `commented: "${d}"`,
  attached: (d) => `attached ${d}`,
  detached: (d) => `removed ${d}`,
  duplicated: (d) => `duplicated it from "${d}"`,
  timer: () => 'started a timer on it',
}

export function TaskModal({ taskId, columns, onClose, onOpen }: { taskId: number | null; columns: Column[]; onClose: () => void; onOpen?: (id: number) => void }) {
  const { w, wsId, can, prefs } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const { data: members = [] } = useMembers()
  const { data: ws } = useWorkspace()
  const { running, start, stop } = useTimer()
  const editable = can('member')
  const key = ['ws', wsId, 'task', taskId]
  const q = useQuery({ queryKey: key, queryFn: () => api<Detail>(w(`/tasks/${taskId}`)), enabled: !!taskId })
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [label, setLabel] = useState('')
  const [comment, setComment] = useState('')
  const [item, setItem] = useState('')
  const [feed, setFeed] = useState<'comments' | 'activity'>('comments')

  useEffect(() => {
    if (q.data) {
      setTitle(q.data.task.title)
      setDesc(q.data.task.description)
    }
  }, [q.data])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['ws', wsId, 'board'] })
  }
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(w(`/tasks/${taskId}`), { method: 'PATCH', body }),
    onSuccess: refresh,
    onError,
  })
  const move = useMutation({
    mutationFn: (columnId: number) => api(w(`/tasks/${taskId}/move`), { method: 'POST', body: { columnId, position: Date.now() / 1000 } }),
    onSuccess: (_, columnId) => {
      if (prefs.confetti && columns.find((c) => c.id === columnId)?.isDone) confetti()
      refresh()
    },
    onError,
  })
  const addComment = useMutation({
    mutationFn: () => api(w(`/tasks/${taskId}/comments`), { method: 'POST', body: { body: comment } }),
    onSuccess: () => (setComment(''), refresh()),
    onError,
  })
  const addItem = useMutation({
    mutationFn: () => api(w(`/tasks/${taskId}/checklist`), { method: 'POST', body: { text: item } }),
    onSuccess: () => (setItem(''), refresh()),
    onError,
  })
  const toggleItem = useMutation({
    mutationFn: (i: ChecklistItem) => api(w(`/checklist/${i.id}`), { method: 'PATCH', body: { done: !i.done } }),
    onMutate: (i) => {
      qc.setQueryData<Detail>(key, (d) => d && { ...d, checklist: d.checklist.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)) })
    },
    onSettled: refresh,
    onError,
  })
  const delItem = useMutation({ mutationFn: (id: number) => api(w(`/checklist/${id}`), { method: 'DELETE' }), onSuccess: refresh, onError })
  const delFile = useMutation({ mutationFn: (id: number) => api(w(`/attachments/${id}`), { method: 'DELETE' }), onSuccess: refresh, onError })
  const duplicate = useMutation({
    mutationFn: () => api<Task>(w(`/tasks/${taskId}/duplicate`), { method: 'POST' }),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ['ws', wsId] })
      toast('Task duplicated')
      onOpen?.(t.id)
    },
    onError,
  })
  const del = useMutation({
    mutationFn: () => api(w(`/tasks/${taskId}`), { method: 'DELETE' }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['ws', wsId] }), toast('Task deleted'), onClose()),
    onError,
  })

  const d = q.data
  const t = d?.task
  const live = running?.taskId === taskId
  const est = (t?.estimateMinutes ?? 0) * 60
  const doneCount = d?.checklist.filter((i) => i.done).length ?? 0

  const cover = t?.coverUrl ? (
    <div className="relative h-40 shrink-0 overflow-hidden sm:h-48">
      <motion.img initial={{ scale: 1.1 }} animate={{ scale: 1 }} transition={{ duration: 0.8 }} src={t.coverUrl} alt="" className="size-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
    </div>
  ) : t?.coverColor ? (
    <div className="h-24 shrink-0" style={{ background: `linear-gradient(120deg, ${t.coverColor}, ${t.coverColor}aa)` }} />
  ) : null

  return (
    <Modal
      open={!!taskId}
      onClose={onClose}
      wide
      header={cover}
      title={
        t ? (
          <span className="flex items-center gap-2 text-sm">
            <span className="size-3 rounded-full" style={{ background: ink(t.projectColor) }} />
            <span className="truncate">{t.projectName}</span>
            <span className="text-muted">/</span>
            <span className="text-muted">{columns.find((c) => c.id === t.columnId)?.name}</span>
          </span>
        ) : (
          'Task'
        )
      }
    >
      {!t || !d ? (
        <PageLoader rows={2} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_300px]">
          <div className="min-w-0 space-y-7">
            <div>
              <textarea
                value={title}
                disabled={!editable}
                rows={1}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => title.trim() && title !== t.title && patch.mutate({ title })}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
                className="w-full resize-none bg-transparent font-display text-2xl font-bold outline-none sm:text-3xl"
                maxLength={255}
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {t.labels.map((l) => (
                  <span key={l} className="group inline-flex items-center gap-1 rounded-md bg-surface-2 px-2.5 py-1 text-xs font-medium text-fg">
                    {l}
                    {editable && (
                      <button onClick={() => patch.mutate({ labels: t.labels.filter((x) => x !== l) })} className="opacity-60 hover:opacity-100" aria-label={`Remove ${l}`}>
                        <X className="size-3" />
                      </button>
                    )}
                  </span>
                ))}
                {editable && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      const l = label.trim()
                      if (l && !t.labels.includes(l)) patch.mutate({ labels: [...t.labels, l] })
                      setLabel('')
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2 py-0.5"
                  >
                    <Tag className="size-3 text-muted" />
                    <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Add label" maxLength={30} className="w-20 bg-transparent text-xs outline-none" />
                  </form>
                )}
              </div>
            </div>

            <Field label="Description">
              <Textarea
                rows={5}
                value={desc}
                disabled={!editable}
                onChange={(e) => setDesc(e.target.value)}
                onBlur={() => desc !== t.description && patch.mutate({ description: desc })}
                placeholder="Add details, links, acceptance criteria…"
              />
            </Field>

            <Attachments
              uploadPath={w(`/tasks/${t.id}/attachments`)}
              items={d.attachments}
              coverId={t.coverAttachmentId}
              canEdit={editable}
              maxMb={ws?.plan.maxUploadMb ?? 10}
              onChanged={refresh}
              onSetCover={(id) => patch.mutate(id ? { coverAttachmentId: id } : { clearCover: true })}
              onDelete={(id) => delFile.mutate(id)}
            />

            <section>
              <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <CheckSquare className="size-4 text-muted" /> Checklist
                <span className="text-xs font-normal text-muted">
                  {doneCount}/{d.checklist.length}
                </span>
              </h4>
              {d.checklist.length > 0 && <Progress className="mb-3 h-2" value={doneCount / d.checklist.length} />}
              <div className="space-y-1">
                <AnimatePresence initial={false}>
                  {d.checklist.map((i) => (
                    <motion.div key={i.id} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }} className="group flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-surface-2">
                      <input type="checkbox" checked={i.done} disabled={!editable} onChange={() => toggleItem.mutate(i)} className="size-4 accent-brand" />
                      <span className={cx('flex-1 text-sm transition', i.done && 'text-muted line-through')}>{i.text}</span>
                      {editable && (
                        <button onClick={() => delItem.mutate(i.id)} className="text-muted opacity-0 group-hover:opacity-100 hover:text-danger" aria-label="Remove item">
                          <X className="size-3.5" />
                        </button>
                      )}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
              {editable && (
                <form onSubmit={(e) => (e.preventDefault(), item.trim() && addItem.mutate())} className="mt-2 flex gap-2">
                  <Input value={item} onChange={(e) => setItem(e.target.value)} placeholder="Add an item and press Enter" className="h-9" />
                  <Button size="sm" type="submit" className="h-9">
                    <Plus className="size-3.5" />
                  </Button>
                </form>
              )}
            </section>

            <section>
              <div className="mb-3">
                <Segmented
                  value={feed}
                  onChange={setFeed}
                  options={[
                    { value: 'comments', label: <><MessageSquare className="size-3.5" /> Comments {d.comments.length > 0 && `(${d.comments.length})`}</> },
                    { value: 'activity', label: <><ActivityIcon className="size-3.5" /> Activity</> },
                  ]}
                />
              </div>
              {feed === 'comments' ? (
                <>
                  {editable && (
                    <form onSubmit={(e) => (e.preventDefault(), comment.trim() && addComment.mutate())} className="mb-4 flex gap-2">
                      <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment…" />
                      <Button type="submit" variant="primary" loading={addComment.isPending}>
                        Send
                      </Button>
                    </form>
                  )}
                  <div className="space-y-3">
                    {[...d.comments].reverse().map((c) => (
                      <div key={c.id} className="flex gap-3">
                        <Avatar name={c.userName} color={c.avatarColor} src={c.avatarUrl} size={30} />
                        <div className="flex-1 rounded-2xl rounded-tl-sm bg-surface-2 px-3.5 py-2.5">
                          <p className="text-xs">
                            <b>{c.userName}</b> <span className="text-muted">· {relTime(c.createdAt)}</span>
                          </p>
                          <p className="mt-0.5 text-sm whitespace-pre-wrap">{c.body}</p>
                        </div>
                      </div>
                    ))}
                    {d.comments.length === 0 && <p className="text-sm text-muted">No comments yet.</p>}
                  </div>
                </>
              ) : (
                <ol className="relative space-y-3 border-l-2 border-line pl-4">
                  {d.activity.map((a) => (
                    <li key={a.id} className="relative text-sm">
                      <span className="brand-fill absolute top-1.5 -left-[21px] size-2.5 rounded-full ring-4 ring-surface" />
                      <b>{a.userName ?? 'Someone'}</b> <span className="text-muted">{(activityText[a.kind] ?? ((x: string) => `${a.kind} ${x}`))(a.detail)}</span>
                      <span className="block text-[11px] text-muted">{relTime(a.createdAt)}</span>
                    </li>
                  ))}
                  {d.activity.length === 0 && <li className="text-sm text-muted">No activity recorded yet.</li>}
                </ol>
              )}
            </section>
          </div>

          <aside className="space-y-4">
            <div className={cx('relative overflow-hidden rounded-2xl p-4', live ? 'brand-fill text-white' : 'brand-outline bg-surface')}>
              <p className={cx('flex items-center gap-1.5 text-xs', live ? 'text-white/85' : 'text-muted')}>
                <Timer className="size-3.5" /> Tracked
              </p>
              <p className="font-display text-3xl font-bold">{dur(t.trackedSeconds)}</p>
              {est > 0 && <p className={cx('text-xs', live ? 'text-white/85' : 'text-muted')}>of {dur(est)} estimate · {Math.round((t.trackedSeconds / est) * 100)}%</p>}
              {est > 0 && !live && <Progress className="mt-2" value={t.trackedSeconds / est} />}
              {editable &&
                (live ? (
                  <Button className="mt-3 w-full border-0 bg-white text-danger hover:bg-white/90" onClick={() => stop.mutate(undefined)}>
                    <Square className="size-3.5 fill-current" /> Stop timer
                  </Button>
                ) : (
                  <Button variant="pulse" className="mt-3 w-full" onClick={() => start.mutate({ taskId: t.id, description: t.title })}>
                    <Play className="size-3.5 fill-current" /> Start timer
                  </Button>
                ))}
            </div>

            <fieldset disabled={!editable} className="space-y-3">
              <Field label="Status">
                <Select value={t.columnId} onChange={(e) => move.mutate(Number(e.target.value))}>
                  {columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Priority">
                <div className="grid grid-cols-4 gap-1">
                  {PRIORITIES.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => patch.mutate({ priority: p.id })}
                      className={cx('flex flex-col items-center gap-1 rounded-xl border py-1.5 text-[11px] font-medium transition', t.priority === p.id ? 'border-transparent text-white shadow-md' : 'border-line text-muted hover:border-brand/40')}
                      style={t.priority === p.id ? { background: p.color } : undefined}
                    >
                      <Flag className="size-3.5" style={t.priority === p.id ? undefined : { color: p.color }} />
                      {p.label}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Assignee">
                <Select value={t.assigneeId ?? ''} onChange={(e) => patch.mutate(e.target.value ? { assigneeId: Number(e.target.value) } : { clearAssignee: true })}>
                  <option value="">Unassigned</option>
                  {members
                    .filter((m) => m.role !== 'viewer')
                    .map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label={<span className="flex items-center gap-1"><CalendarRange className="size-3" /> Start</span>}>
                  <Input type="date" value={t.startDate ?? ''} onChange={(e) => patch.mutate(e.target.value ? { startDate: e.target.value } : { clearStartDate: true })} className="px-2 text-xs" />
                </Field>
                <Field label="Due">
                  <Input type="date" value={t.dueDate ?? ''} onChange={(e) => patch.mutate(e.target.value ? { dueDate: e.target.value } : { clearDueDate: true })} className="px-2 text-xs" />
                </Field>
              </div>
              <Field label="Estimate (hours)">
                <Input
                  key={t.estimateMinutes ?? 'none'}
                  type="number"
                  min={0}
                  step="0.25"
                  defaultValue={t.estimateMinutes != null ? t.estimateMinutes / 60 : ''}
                  onBlur={(e) => e.target.value !== '' && patch.mutate({ estimateMinutes: Math.round(Number(e.target.value) * 60) })}
                />
              </Field>
              <Field label={<span className="flex items-center gap-1"><Palette className="size-3" /> Cover</span>}>
                <div className="flex flex-wrap items-center gap-1.5">
                  {PROJECT_COLORS.slice(0, 7).map((c) => (
                    <button key={c} type="button" onClick={() => patch.mutate({ coverColor: c })} className={cx('size-7 rounded-lg transition hover:scale-110', t.coverColor === c && 'ring-2 ring-fg ring-offset-2 ring-offset-surface')} style={{ background: c }} aria-label={`Cover ${c}`} />
                  ))}
                  {(t.coverColor || t.coverUrl) && (
                    <button type="button" onClick={() => patch.mutate({ clearCover: true })} className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface-2">
                      None
                    </button>
                  )}
                </div>
                {!t.coverUrl && d.attachments.some((a) => a.isImage) && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
                    <ImageIcon className="size-3" /> Tip: star an image above to use it as the cover.
                  </p>
                )}
              </Field>
            </fieldset>

            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted">
                <Timer className="size-3.5" /> Time entries
              </p>
              <div className="space-y-1.5">
                {d.entries.length === 0 && <p className="text-xs text-muted">No time tracked yet.</p>}
                {d.entries.slice(0, 8).map((e) => (
                  <div key={e.id} className="flex items-center gap-2 text-xs">
                    <Avatar name={e.userName} color={e.userColor} src={e.userAvatar} size={20} />
                    <span className="flex-1 text-muted">
                      {shortDate(e.startAt)} {time(e.startAt)}
                    </span>
                    <span className="font-mono">{e.endAt ? dur(e.durationSeconds) : <Radio className="size-3 text-danger" />}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                size="sm"
                onClick={() => {
                  const url = `${location.origin}/app/boards/${t.boardId}?task=${t.id}`
                  navigator.clipboard.writeText(url).then(() => toast('Link copied'))
                }}
              >
                <Link2 className="size-3.5" /> Copy link
              </Button>
              {editable && (
                <Button size="sm" onClick={() => duplicate.mutate()} loading={duplicate.isPending}>
                  <Copy className="size-3.5" /> Duplicate
                </Button>
              )}
            </div>
            {editable && (
              <Menu
                align="right"
                width={240}
                trigger={
                  <Button variant="danger" size="sm" className="w-full">
                    <Trash2 className="size-3.5" /> Delete task
                  </Button>
                }
              >
                <p className="px-2.5 py-2 text-xs text-muted">This deletes the task, its checklist, comments and files. Time entries are kept.</p>
                <button onClick={() => del.mutate()} className="w-full rounded-xl bg-danger px-3 py-2 text-sm font-semibold text-white hover:bg-danger/90">
                  Yes, delete it
                </button>
              </Menu>
            )}
          </aside>
        </div>
      )}
    </Modal>
  )
}
