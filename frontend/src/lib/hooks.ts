import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from './api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import type { Client, Entry, Member, Project, Task, WorkspaceDetail } from './types'

/** Re-render every `ms` while `active`. */
export function useTick(active: boolean, ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [active, ms])
  return now
}

export function useWorkspace() {
  const { wsId, w } = useAuth()
  return useQuery({
    queryKey: ['ws', wsId, 'detail'],
    queryFn: () => api<WorkspaceDetail>(w('/')),
    enabled: wsId > 0,
  })
}

export function useProjects(includeArchived = false) {
  const { wsId, w } = useAuth()
  return useQuery({
    queryKey: ['ws', wsId, 'projects', includeArchived],
    queryFn: () => api<{ projects: Project[] }>(w('/projects' + (includeArchived ? '?archived=1' : ''))).then((r) => r.projects),
    enabled: wsId > 0,
  })
}

export function useClients() {
  const { wsId, w } = useAuth()
  return useQuery({
    queryKey: ['ws', wsId, 'clients'],
    queryFn: () => api<{ clients: Client[] }>(w('/clients')).then((r) => r.clients),
    enabled: wsId > 0,
  })
}

export function useMembers() {
  const { wsId, w } = useAuth()
  return useQuery({
    queryKey: ['ws', wsId, 'members'],
    queryFn: () => api<{ members: Member[] }>(w('/members')).then((r) => r.members),
    enabled: wsId > 0,
  })
}

export function useTags() {
  const { wsId, w } = useAuth()
  return useQuery({
    queryKey: ['ws', wsId, 'tags'],
    queryFn: () => api<{ tags: string[] }>(w('/tags')).then((r) => r.tags),
    enabled: wsId > 0,
  })
}

/** Error toast for mutations, except plan-limit errors (handled by the upgrade dialog). */
export function useErrorToast() {
  const toast = useToast()
  return (e: unknown) => {
    if (e instanceof ApiError && e.status === 402) return
    toast(e instanceof Error ? e.message : 'Something went wrong', 'error')
  }
}

export interface StartInput {
  description?: string
  projectId?: number | null
  taskId?: number | null
  billable?: boolean
  tags?: string[]
}

const timerChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tt-timer') : null

export function useOpenTasks() {
  const { wsId, w } = useAuth()
  return useQuery({
    queryKey: ['ws', wsId, 'tasks', 'open'],
    queryFn: () => api<{ tasks: Task[] }>(w('/tasks?open=1')).then((r) => r.tasks),
    enabled: wsId > 0,
    staleTime: 30_000,
  })
}

/** The latest distinct entries, for one-click "resume". */
export function useRecentEntries() {
  const { wsId, w } = useAuth()
  return useQuery({
    queryKey: ['ws', wsId, 'entries', 'recent'],
    queryFn: async () => {
      const from = new Date(Date.now() - 14 * 86400000).toISOString()
      const r = await api<{ entries: Entry[] }>(w(`/time-entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`))
      const seen = new Set<string>()
      return r.entries.filter((e) => {
        const k = `${e.description}|${e.projectId}|${e.taskId}`
        if (!e.endAt || seen.has(k)) return false
        seen.add(k)
        return true
      }).slice(0, 8)
    },
    enabled: wsId > 0,
  })
}

/** The user's single running timer, shared by the Pulse bar, cards and pages, synced across tabs. */
export function useTimer() {
  const { w, wsId, user, prefs } = useAuth()
  const qc = useQueryClient()
  const onError = useErrorToast()
  const current = useQuery({
    queryKey: ['timer'],
    queryFn: () => api<{ entry: Entry | null }>('/timer').then((r) => r.entry),
    enabled: !!user,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })

  useEffect(() => {
    const onMsg = () => {
      qc.invalidateQueries({ queryKey: ['timer'] })
      qc.invalidateQueries({ queryKey: ['ws'] })
    }
    timerChannel?.addEventListener('message', onMsg)
    return () => timerChannel?.removeEventListener('message', onMsg)
  }, [qc])

  const changed = () => {
    qc.invalidateQueries({ queryKey: ['timer'] })
    qc.invalidateQueries({ queryKey: ['ws', wsId] })
    timerChannel?.postMessage('changed')
  }
  const start = useMutation({
    mutationFn: (input: StartInput) => {
      const body: Record<string, unknown> = { description: input.description ?? '' }
      // The default project only applies if it belongs to the current workspace.
      const wsProjects = qc.getQueryData<Project[]>(["ws", wsId, "projects", false]) ?? []
      const fallback = wsProjects.some((p) => p.id === prefs.defaultProjectId) ? prefs.defaultProjectId : null
      const projectId = input.projectId === undefined && !input.taskId ? fallback : input.projectId
      if (projectId) body.projectId = projectId
      if (input.taskId) body.taskId = input.taskId
      body.billable = input.billable ?? (projectId || input.taskId ? undefined : prefs.defaultBillable)
      if (body.billable === undefined) delete body.billable
      if (input.tags) body.tags = input.tags
      return api<Entry>(w('/timer/start'), { method: 'POST', body })
    },
    onSuccess: (entry) => {
      qc.setQueryData(['timer'], entry)
      changed()
    },
    onError,
  })
  const stop = useMutation({
    mutationFn: (at?: Date) => api<{ entry: Entry | null }>(w('/timer/stop'), { method: 'POST', body: at ? { at: at.toISOString() } : undefined }),
    onSuccess: () => {
      qc.setQueryData(['timer'], null)
      changed()
    },
    onError,
  })
  /** Edit the running entry in place (description, project, task, start time, billable). */
  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => {
      const e = qc.getQueryData<Entry | null>(['timer'])
      if (!e) throw new Error('No timer is running')
      return api<Entry>(`/w/${e.workspaceId}/time-entries/${e.id}`, { method: 'PATCH', body })
    },
    onMutate: (body) => {
      const prev = qc.getQueryData<Entry | null>(['timer'])
      if (prev) qc.setQueryData(['timer'], { ...prev, ...('description' in body ? { description: body.description as string } : {}), ...('startAt' in body ? { startAt: body.startAt as string } : {}), ...('billable' in body ? { billable: body.billable as boolean } : {}) })
      return { prev }
    },
    onSuccess: (entry) => {
      qc.setQueryData(['timer'], entry)
      changed()
    },
    onError: (e, _b, ctx) => {
      if (ctx?.prev) qc.setQueryData(['timer'], ctx.prev)
      onError(e)
    },
  })
  const discard = useMutation({
    mutationFn: () => {
      const e = qc.getQueryData<Entry | null>(['timer'])
      if (!e) throw new Error('No timer is running')
      return api(`/w/${e.workspaceId}/time-entries/${e.id}`, { method: 'DELETE' })
    },
    onSuccess: () => {
      qc.setQueryData(['timer'], null)
      changed()
    },
    onError,
  })
  return { running: current.data ?? null, start, stop, update, discard }
}
