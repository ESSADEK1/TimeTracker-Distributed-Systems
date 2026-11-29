import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Building2, FolderKanban, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useClients, useErrorToast, useProjects, useWorkspace } from '../lib/hooks'
import { hours, ink, limitLabel, money } from '../lib/format'
import type { Project } from '../lib/types'
import { ProjectModal } from '../components/ProjectModal'
import { Badge, Button, Card, Empty, IconButton, Input, Menu, MenuItem, PageHeader, PageLoader, Progress, Segmented } from '../components/ui'

export function Projects() {
  const { w, wsId, can } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const [show, setShow] = useState<'active' | 'all'>('active')
  const projects = useProjects(show === 'all')
  const clients = useClients()
  const { data: ws } = useWorkspace()
  const [editing, setEditing] = useState<Project | null>(null)
  const [creating, setCreating] = useState(false)
  const [clientName, setClientName] = useState('')

  const invalidate = () => qc.invalidateQueries({ queryKey: ['ws', wsId] })
  const archive = useMutation({
    mutationFn: (p: Project) => api(w(`/projects/${p.id}`), { method: 'PATCH', body: { archived: !p.archived } }),
    onSuccess: invalidate,
    onError,
  })
  const remove = useMutation({
    mutationFn: (p: Project) => api(w(`/projects/${p.id}`), { method: 'DELETE' }),
    onSuccess: () => (invalidate(), toast('Project deleted')),
    onError,
  })
  const addClient = useMutation({
    mutationFn: () => api(w('/clients'), { method: 'POST', body: { name: clientName } }),
    onSuccess: () => (invalidate(), setClientName(''), toast('Client added')),
    onError,
  })
  const removeClient = useMutation({
    mutationFn: (id: number) => api(w(`/clients/${id}`), { method: 'DELETE' }),
    onSuccess: invalidate,
    onError,
  })

  return (
    <div>
      <PageHeader
        title="Projects"
        subtitle={ws && `${ws.usage.projects} of ${limitLabel(ws.plan.maxProjects)} active projects on ${ws.plan.name}`}
        actions={
          <>
            <Segmented value={show} onChange={setShow} options={[{ value: 'active', label: 'Active' }, { value: 'all', label: 'Include archived' }]} />
            {can('member') && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus className="size-4" /> New project
              </Button>
            )}
          </>
        }
      />

      {projects.isLoading ? (
        <PageLoader />
      ) : projects.data?.length === 0 ? (
        <Card>
          <Empty
            icon={<FolderKanban className="size-5" />}
            title="No projects yet"
            body="Projects hold your boards and give your time entries a home. Create one to get a starter Kanban board."
            action={
              can('member') && (
                <Button variant="pulse" onClick={() => setCreating(true)}>
                  Create first project
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.data?.map((p) => {
            const est = (p.estimateMinutes ?? 0) * 60
            const total = p.openTasks + p.doneTasks
            return (
              <Card key={p.id} className={`relative overflow-hidden ${p.archived ? 'opacity-60' : ''}`}>
                <div className="absolute inset-y-0 left-0 w-1.5" style={{ background: ink(p.color) }} />
                <div className="p-5 pl-6">
                  <div className="flex items-start justify-between gap-2">
                    <Link to={p.firstBoardId ? `/app/boards/${p.firstBoardId}` : '#'} className="min-w-0">
                      <h3 className="truncate font-display text-lg font-semibold hover:underline">{p.name}</h3>
                      <p className="flex items-center gap-1.5 text-xs text-muted">
                        <Building2 className="size-3" /> {p.clientName ?? 'No client'}
                      </p>
                    </Link>
                    {can('member') && (
                      <Menu
                        trigger={
                          <IconButton label="Project options">
                            <MoreHorizontal className="size-4" />
                          </IconButton>
                        }
                      >
                        <MenuItem onClick={() => setEditing(p)}>
                          <Pencil className="size-4" /> Edit
                        </MenuItem>
                        <MenuItem onClick={() => archive.mutate(p)}>
                          {p.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} {p.archived ? 'Restore' : 'Archive'}
                        </MenuItem>
                        {can('admin') && (
                          <MenuItem danger onClick={() => window.confirm(`Delete "${p.name}" and all its boards and tasks?`) && remove.mutate(p)}>
                            <Trash2 className="size-4" /> Delete
                          </MenuItem>
                        )}
                      </Menu>
                    )}
                  </div>
                  <div className="mt-5 flex items-end justify-between">
                    <div>
                      <p className="font-display text-2xl font-bold">{hours(p.trackedSeconds)}h</p>
                      <p className="text-xs text-muted">{est > 0 ? `of ${hours(est, 0)}h estimate` : 'tracked'}</p>
                    </div>
                    <div className="flex gap-1.5">
                      {p.billable && <Badge>billable</Badge>}
                      {p.hourlyRateCents != null && <Badge>{money(p.hourlyRateCents)}/h</Badge>}
                    </div>
                  </div>
                  <Progress className="mt-3" value={est > 0 ? p.trackedSeconds / est : total ? p.doneTasks / total : 0} color={est > 0 && p.trackedSeconds > est ? 'var(--danger)' : ink(p.color)} />
                  <p className="mt-2 text-xs text-muted">
                    {p.openTasks} open · {p.doneTasks} done
                  </p>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <div className="mt-10">
        <h2 className="mb-3 font-display text-lg font-semibold">Clients</h2>
        <Card className="p-4">
          <div className="flex flex-wrap gap-2">
            {clients.data?.map((c) => (
              <span key={c.id} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2 py-1 pr-1.5 pl-3 text-sm">
                {c.name} <span className="text-xs text-muted">{c.projects}</span>
                {can('admin') && (
                  <button onClick={() => removeClient.mutate(c.id)} className="rounded-full p-0.5 text-muted hover:text-danger" aria-label={`Delete ${c.name}`}>
                    <Trash2 className="size-3" />
                  </button>
                )}
              </span>
            ))}
            {clients.data?.length === 0 && <span className="text-sm text-muted">No clients yet.</span>}
          </div>
          {can('member') && (
            <form onSubmit={(e) => (e.preventDefault(), clientName.trim() && addClient.mutate())} className="mt-4 flex max-w-md gap-2">
              <Input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="New client name" maxLength={120} />
              <Button type="submit" loading={addClient.isPending}>
                Add
              </Button>
            </form>
          )}
          {ws && <p className="mt-2 text-xs text-muted">{ws.usage.clients} of {limitLabel(ws.plan.maxClients)} clients used</p>}
        </Card>
      </div>

      <ProjectModal open={creating || !!editing} project={editing} onClose={() => (setCreating(false), setEditing(null))} />
    </div>
  )
}
