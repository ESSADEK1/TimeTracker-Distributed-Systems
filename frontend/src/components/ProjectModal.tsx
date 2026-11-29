import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useClients, useErrorToast } from '../lib/hooks'
import { PROJECT_COLORS } from '../lib/format'
import type { Client, Project } from '../lib/types'
import { Button, Field, Input, Modal, Select } from './ui'

export function ProjectModal({ open, project, onClose }: { open: boolean; project?: Project | null; onClose: () => void }) {
  const { w, wsId } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const nav = useNavigate()
  const { data: clients = [] } = useClients()
  const [f, setF] = useState({ name: '', color: PROJECT_COLORS[0], clientId: '', newClient: '', billable: false, rate: '', estimate: '' })

  useEffect(() => {
    if (!open) return
    setF(
      project
        ? {
            name: project.name,
            color: project.color,
            clientId: project.clientId ? String(project.clientId) : '',
            newClient: '',
            billable: project.billable,
            rate: project.hourlyRateCents != null ? String(project.hourlyRateCents / 100) : '',
            estimate: project.estimateMinutes != null ? String(project.estimateMinutes / 60) : '',
          }
        : { name: '', color: PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)], clientId: '', newClient: '', billable: false, rate: '', estimate: '' },
    )
  }, [open, project])

  const save = useMutation({
    mutationFn: async () => {
      let clientId = f.clientId ? Number(f.clientId) : null
      if (f.clientId === 'new' && f.newClient.trim()) {
        const c = await api<Client>(w('/clients'), { method: 'POST', body: { name: f.newClient.trim() } })
        clientId = c.id
      }
      const body: Record<string, unknown> = { name: f.name, color: f.color, billable: f.billable }
      if (clientId) body.clientId = clientId
      else if (project) body.clearClient = true
      if (f.rate !== '') body.hourlyRateCents = Math.round(Number(f.rate) * 100)
      if (f.estimate !== '') body.estimateMinutes = Math.round(Number(f.estimate) * 60)
      return project
        ? api<Project>(w(`/projects/${project.id}`), { method: 'PATCH', body })
        : api<Project>(w('/projects'), { method: 'POST', body })
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['ws', wsId] })
      toast(project ? 'Project updated' : `Project "${p.name}" created with a starter board`)
      onClose()
      if (!project && p.firstBoardId) nav(`/app/boards/${p.firstBoardId}`)
    },
    onError,
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={project ? 'Edit project' : 'New project'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!f.name.trim()}>
            {project ? 'Save' : 'Create project'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Website redesign" maxLength={120} />
        </Field>
        <Field label="Color">
          <div className="flex flex-wrap gap-2">
            {PROJECT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setF({ ...f, color: c })}
                className="flex size-8 items-center justify-center rounded-full transition hover:scale-110"
                style={{ background: c }}
                aria-label={`Color ${c}`}
              >
                {f.color === c && <Check className="size-4 text-white" />}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Client">
          <Select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}>
            <option value="">No client</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="new">+ New client…</option>
          </Select>
        </Field>
        {f.clientId === 'new' && (
          <Field label="New client name">
            <Input value={f.newClient} onChange={(e) => setF({ ...f, newClient: e.target.value })} placeholder="Acme Corp" />
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hourly rate (USD)">
            <Input type="number" min={0} step="0.01" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} placeholder="85" />
          </Field>
          <Field label="Estimate (hours)">
            <Input type="number" min={0} step="0.5" value={f.estimate} onChange={(e) => setF({ ...f, estimate: e.target.value })} placeholder="120" />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.billable} onChange={(e) => setF({ ...f, billable: e.target.checked })} className="size-4 accent-brand" />
          Time on this project is billable by default
        </label>
      </div>
    </Modal>
  )
}
