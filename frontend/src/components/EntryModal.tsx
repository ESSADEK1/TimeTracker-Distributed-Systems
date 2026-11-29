import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useErrorToast, useProjects } from '../lib/hooks'
import { toLocalInput } from '../lib/format'
import type { Entry, Task } from '../lib/types'
import { Button, Field, Input, Modal, Select } from './ui'

export interface EntryDraft {
  startAt: string
  endAt: string
  projectId?: number | null
  taskId?: number | null
  description?: string
}

/** Create a manual entry (draft) or edit an existing one (entry). */
export function EntryModal({ entry, draft, onClose }: { entry?: Entry | null; draft?: EntryDraft | null; onClose: () => void }) {
  const open = !!entry || !!draft
  const { w, wsId, user } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const { data: projects = [] } = useProjects()
  const [form, setForm] = useState({ description: '', projectId: '', taskId: '', start: '', end: '', billable: false, tags: '' })

  useEffect(() => {
    const src = entry ?? draft
    if (!src) return
    const pid = src.projectId ?? null
    setForm({
      description: src.description ?? '',
      projectId: pid ? String(pid) : '',
      taskId: src.taskId ? String(src.taskId) : '',
      start: toLocalInput(src.startAt),
      end: src.endAt ? toLocalInput(src.endAt) : '',
      billable: entry ? entry.billable : !!projects.find((p) => p.id === pid)?.billable,
      tags: entry ? entry.tags.join(', ') : '',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry, draft])

  const tasks = useQuery({
    queryKey: ['ws', wsId, 'tasks', 'open'],
    queryFn: () => api<{ tasks: Task[] }>(w('/tasks?open=1')).then((r) => r.tasks),
    enabled: open,
  })
  const projectTasks = (tasks.data ?? []).filter((t) => String(t.projectId) === form.projectId)

  const readOnly = !!entry && entry.userId !== user?.id
  const running = !!entry && !entry.endAt

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        description: form.description,
        startAt: new Date(form.start).toISOString(),
        billable: form.billable,
        tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      }
      if (form.taskId) body.taskId = Number(form.taskId)
      else if (entry) body.clearTask = true
      if (form.projectId) body.projectId = Number(form.projectId)
      else if (entry) body.clearProject = true
      if (!running) body.endAt = new Date(form.end).toISOString()
      return entry
        ? api(w(`/time-entries/${entry.id}`), { method: 'PATCH', body })
        : api(w('/time-entries'), { method: 'POST', body })
    },
    onSuccess: () => {
      toast(entry ? 'Entry updated' : 'Time added')
      qc.invalidateQueries({ queryKey: ['ws', wsId] })
      qc.invalidateQueries({ queryKey: ['timer'] })
      onClose()
    },
    onError,
  })

  const del = useMutation({
    mutationFn: () => api(w(`/time-entries/${entry!.id}`), { method: 'DELETE' }),
    onSuccess: () => {
      toast('Entry deleted')
      qc.invalidateQueries({ queryKey: ['ws', wsId] })
      qc.invalidateQueries({ queryKey: ['timer'] })
      onClose()
    },
    onError,
  })

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }))

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={entry ? (readOnly ? `${entry.userName}'s entry` : 'Edit time entry') : 'Add time manually'}
      footer={
        !readOnly && (
          <>
            {entry && (
              <Button variant="danger" className="mr-auto" onClick={() => del.mutate()} loading={del.isPending}>
                <Trash2 className="size-4" /> Delete
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!form.start || (!running && !form.end)}>
              Save
            </Button>
          </>
        )
      }
    >
      <fieldset disabled={readOnly} className="space-y-4">
        <Field label="What did you work on?">
          <Input value={form.description} onChange={set('description')} placeholder="e.g. Homepage hero design" maxLength={255} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project">
            <Select value={form.projectId} onChange={(e) => setForm((f) => ({ ...f, projectId: e.target.value, taskId: '', billable: !!projects.find((p) => String(p.id) === e.target.value)?.billable }))}>
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Task">
            <Select value={form.taskId} onChange={set('taskId')} disabled={!form.projectId}>
              <option value="">No task</option>
              {projectTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
              {entry?.taskId && !projectTasks.some((t) => t.id === entry.taskId) && <option value={entry.taskId}>{entry.taskTitle}</option>}
            </Select>
          </Field>
          <Field label="Start">
            <Input type="datetime-local" value={form.start} onChange={set('start')} />
          </Field>
          <Field label="End" hint={running ? 'Still running. Stop the timer to end it.' : undefined}>
            <Input type="datetime-local" value={form.end} onChange={set('end')} disabled={running} />
          </Field>
        </div>
        <Field label="Tags" hint="Comma separated">
          <Input value={form.tags} onChange={set('tags')} placeholder="deep-work, client" />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.billable} onChange={set('billable')} className="size-4 accent-brand" /> Billable
        </label>
      </fieldset>
    </Modal>
  )
}
