import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Gift, Mail, Search, ShieldAlert, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { relTime, shortDate } from '../lib/format'
import type { PlanId, WorkspaceSummary } from '../lib/types'
import { AuditTable } from './Team'
import { Badge, Button, Card, Field, Input, Modal, PageHeader, PageLoader, PlanBadge, Segmented, Select, Textarea } from '../components/ui'

interface Stats {
  users: number
  workspaces: number
  activeGrants: number
  paidWorkspaces: number
  trackedHours: number
  runningTimers: number
}
interface AdminWorkspace {
  id: number
  name: string
  ownerEmail: string
  ownerName: string
  createdAt: string
  members: number
  planId: PlanId
  planSource: string
}
interface AdminUser {
  id: number
  email: string
  name: string
  isPlatformAdmin: boolean
  createdAt: string
  workspaces: WorkspaceSummary[]
}
interface Grant {
  id: number
  workspaceId: number
  workspaceName: string
  ownerEmail: string
  plan: PlanId
  reason: string
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
  grantedBy: string
  active: boolean
}

function useDebounced(v: string, ms = 250) {
  const [d, setD] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return d
}

/**
 * Platform administration. The route is only linked for platform admins, and every
 * API call behind it is enforced server-side (non-admins get 404).
 */
export function Admin() {
  const { user } = useAuth()
  const [tab, setTab] = useState<'workspaces' | 'users' | 'grants' | 'messages' | 'audit'>('workspaces')
  const [grantFor, setGrantFor] = useState<{ id: number; name: string } | null>(null)
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api<Stats>('/admin/stats'), enabled: !!user?.isPlatformAdmin })

  if (!user?.isPlatformAdmin) return <Navigate to="/app" replace />
  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-6 text-warning" /> Platform admin
          </span>
        }
        subtitle="Grant complimentary plans, review workspaces and audit sensitive actions. Every change is logged."
      />
      {stats.data && (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {[
            ['Users', stats.data.users],
            ['Workspaces', stats.data.workspaces],
            ['Paid workspaces', stats.data.paidWorkspaces],
            ['Active grants', stats.data.activeGrants],
            ['Hours tracked', Math.round(stats.data.trackedHours).toLocaleString()],
            ['Running timers', stats.data.runningTimers],
          ].map(([l, v]) => (
            <Card key={l as string} className="p-4">
              <p className="text-xs text-muted">{l}</p>
              <p className="font-display text-2xl font-bold">{v}</p>
            </Card>
          ))}
        </div>
      )}
      <div className="mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'workspaces', label: 'Workspaces' },
            { value: 'users', label: 'Users' },
            { value: 'grants', label: 'Plan grants' },
            { value: 'messages', label: 'Messages' },
            { value: 'audit', label: 'Audit log' },
          ]}
        />
      </div>
      {tab === 'workspaces' && <Workspaces onGrant={setGrantFor} />}
      {tab === 'users' && <Users onGrant={setGrantFor} />}
      {tab === 'grants' && <Grants />}
      {tab === 'messages' && <Messages />}
      {tab === 'audit' && <AdminAudit />}
      <GrantModal target={grantFor} onClose={() => setGrantFor(null)} />
    </div>
  )
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative mb-4 max-w-md">
      <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" />
    </div>
  )
}

function Workspaces({ onGrant }: { onGrant: (t: { id: number; name: string }) => void }) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const list = useQuery({ queryKey: ['admin', 'workspaces', dq], queryFn: () => api<{ workspaces: AdminWorkspace[] }>(`/admin/workspaces?q=${encodeURIComponent(dq)}`).then((r) => r.workspaces) })
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Search by workspace name or owner email" />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="p-4 font-medium">Workspace</th>
              <th className="p-4 font-medium">Owner</th>
              <th className="p-4 font-medium">Members</th>
              <th className="p-4 font-medium">Plan</th>
              <th className="p-4 font-medium">Created</th>
              <th className="p-4" />
            </tr>
          </thead>
          <tbody>
            {list.data?.map((x) => (
              <tr key={x.id} className="border-t border-line">
                <td className="p-4 font-medium">{x.name}</td>
                <td className="p-4">
                  <p>{x.ownerName}</p>
                  <p className="text-xs text-muted">{x.ownerEmail}</p>
                </td>
                <td className="p-4">{x.members}</td>
                <td className="p-4">
                  <span className="flex items-center gap-2">
                    <PlanBadge plan={x.planId} />
                    {x.planSource === 'admin_grant' && <Badge tone="brand">granted</Badge>}
                    {x.planSource === 'subscription' && <Badge tone="success">paid</Badge>}
                  </span>
                </td>
                <td className="p-4 text-muted">{shortDate(x.createdAt)}</td>
                <td className="p-4 text-right">
                  <Button size="sm" onClick={() => onGrant({ id: x.id, name: x.name })}>
                    <Gift className="size-3.5" /> Grant plan
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.isLoading && <PageLoader />}
      </Card>
    </>
  )
}

function Users({ onGrant }: { onGrant: (t: { id: number; name: string }) => void }) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const list = useQuery({ queryKey: ['admin', 'users', dq], queryFn: () => api<{ users: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(dq)}`).then((r) => r.users) })
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Search by name or email" />
      <div className="space-y-3">
        {list.isLoading && <PageLoader />}
        {list.data?.map((u) => (
          <Card key={u.id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{u.name}</p>
              <span className="text-sm text-muted">{u.email}</span>
              {u.isPlatformAdmin && <Badge tone="warning">platform admin</Badge>}
              <span className="ml-auto text-xs text-muted">joined {shortDate(u.createdAt)}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {u.workspaces.map((w) => (
                <span key={w.id} className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface-2 py-1 pr-1 pl-3 text-sm">
                  {w.name} <span className="text-xs capitalize text-muted">{w.role}</span>
                  <PlanBadge plan={w.planId} />
                  {w.ownerId === u.id && (
                    <Button size="sm" className="h-7" onClick={() => onGrant({ id: w.id, name: w.name })}>
                      <Gift className="size-3" /> Grant
                    </Button>
                  )}
                </span>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </>
  )
}

function Grants() {
  const [revoking, setRevoking] = useState<Grant | null>(null)
  const list = useQuery({ queryKey: ['admin', 'grants'], queryFn: () => api<{ grants: Grant[] }>('/admin/grants').then((r) => r.grants) })
  return (
    <>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="p-4 font-medium">Workspace</th>
              <th className="p-4 font-medium">Plan</th>
              <th className="p-4 font-medium">Reason</th>
              <th className="p-4 font-medium">Granted</th>
              <th className="p-4 font-medium">Expires</th>
              <th className="p-4 font-medium">Status</th>
              <th className="p-4" />
            </tr>
          </thead>
          <tbody>
            {list.data?.map((g) => (
              <tr key={g.id} className="border-t border-line">
                <td className="p-4">
                  <p className="font-medium">{g.workspaceName}</p>
                  <p className="text-xs text-muted">{g.ownerEmail}</p>
                </td>
                <td className="p-4">
                  <PlanBadge plan={g.plan} />
                </td>
                <td className="max-w-56 p-4 text-muted">{g.reason}</td>
                <td className="p-4 text-xs text-muted">
                  {shortDate(g.createdAt)}
                  <br />
                  by {g.grantedBy}
                </td>
                <td className="p-4 text-muted">{g.expiresAt ? shortDate(g.expiresAt) : 'Never'}</td>
                <td className="p-4">
                  {g.revokedAt ? <Badge tone="danger">revoked</Badge> : g.active ? <Badge tone="success">active</Badge> : <Badge>expired</Badge>}
                </td>
                <td className="p-4 text-right">
                  {g.active && (
                    <Button size="sm" variant="danger" onClick={() => setRevoking(g)}>
                      Revoke
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {list.data?.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-muted">
                  No grants yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      <RevokeModal grant={revoking} onClose={() => setRevoking(null)} />
    </>
  )
}

function AdminAudit() {
  const [filter, setFilter] = useState('admin.')
  const q = useQuery({ queryKey: ['admin', 'audit', filter], queryFn: () => api<{ logs: Parameters<typeof AuditTable>[0]['logs'] }>(`/admin/audit?action=${encodeURIComponent(filter)}`).then((r) => r.logs) })
  return (
    <>
      <div className="mb-4">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'admin.', label: 'Admin actions' },
            { value: 'billing.', label: 'Billing & sales' },
            { value: 'user.', label: 'Sign-ins & accounts' },
            { value: '', label: 'Everything' },
          ]}
        />
      </div>
      {q.isLoading ? <PageLoader /> : <AuditTable logs={q.data ?? []} />}
    </>
  )
}

function GrantModal({ target, onClose }: { target: { id: number; name: string } | null; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { refreshMe } = useAuth()
  const [f, setF] = useState({ plan: 'pro' as PlanId, duration: '90', date: '', reason: '', password: '' })
  const [err, setErr] = useState('')
  useEffect(() => {
    if (target) {
      setF({ plan: 'pro', duration: '90', date: '', reason: '', password: '' })
      setErr('')
    }
  }, [target])
  const expiresAt = () => {
    if (f.duration === 'never') return null
    if (f.duration === 'custom') return f.date || null
    const d = new Date()
    d.setDate(d.getDate() + Number(f.duration))
    return d.toISOString()
  }
  const grant = useMutation({
    mutationFn: () => api('/admin/grants', { method: 'POST', body: { workspaceId: target!.id, plan: f.plan, expiresAt: expiresAt(), reason: f.reason, password: f.password } }),
    onSuccess: () => {
      toast(`${f.plan[0].toUpperCase() + f.plan.slice(1)} granted to ${target!.name}`)
      qc.invalidateQueries({ queryKey: ['admin'] })
      refreshMe()
      onClose()
    },
    onError: (e) => setErr((e as Error).message),
  })
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      title={`Grant a plan to ${target?.name ?? ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="pulse" onClick={() => (setErr(''), grant.mutate())} loading={grant.isPending} disabled={f.reason.trim().length < 3 || !f.password || (f.duration === 'custom' && !f.date)}>
            <Gift className="size-4" /> Grant without payment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Plan">
            <Select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value as PlanId })}>
              <option value="pro">Pro</option>
              <option value="business">Business</option>
              <option value="enterprise">Enterprise</option>
            </Select>
          </Field>
          <Field label="Duration">
            <Select value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })}>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="365">1 year</option>
              <option value="never">No expiry</option>
              <option value="custom">Until a date…</option>
            </Select>
          </Field>
        </div>
        {f.duration === 'custom' && (
          <Field label="Expires on">
            <Input type="date" value={f.date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
        )}
        <Field label="Reason (stored in the audit log)">
          <Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Startup program, partner, support compensation…" maxLength={500} />
        </Field>
        <Field label="Confirm with your password" hint="Required for every grant, so a stolen session alone can't hand out plans.">
          <Input type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        {err && (
          <p className="flex items-center gap-2 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
            <ShieldAlert className="size-4" /> {err}
          </p>
        )}
      </div>
    </Modal>
  )
}

function RevokeModal({ grant, onClose }: { grant: Grant | null; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    setPassword('')
    setReason('')
    setErr('')
  }, [grant])
  const revoke = useMutation({
    mutationFn: () => api(`/admin/grants/${grant!.id}/revoke`, { method: 'POST', body: { password, reason } }),
    onSuccess: () => (toast('Grant revoked'), qc.invalidateQueries({ queryKey: ['admin'] }), onClose()),
    onError: (e) => setErr((e as Error).message),
  })
  return (
    <Modal
      open={!!grant}
      onClose={onClose}
      title="Revoke plan grant"
      footer={
        <Button variant="danger" onClick={() => revoke.mutate()} loading={revoke.isPending} disabled={!password}>
          Revoke now
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">
          <b className="text-fg">{grant?.workspaceName}</b> will immediately fall back to its paid subscription or to Free.
        </p>
        <Field label="Reason">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="Confirm with your password">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {err && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
      </div>
    </Modal>
  )
}

interface ContactMessage {
  id: number
  name: string
  email: string
  company: string
  topic: string
  teamSize: string
  message: string
  handled: boolean
  createdAt: string
}

/** Messages sent through the public contact form. */
function Messages() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['admin', 'messages'], queryFn: () => api<{ messages: ContactMessage[] }>('/admin/messages').then((r) => r.messages) })
  const mark = useMutation({
    mutationFn: (m: ContactMessage) => api(`/admin/messages/${m.id}`, { method: 'PATCH', body: { handled: !m.handled } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'messages'] }),
  })
  if (q.isLoading) return <PageLoader />
  if (!q.data?.length)
    return (
      <Card className="p-10 text-center text-sm text-muted">
        <Mail className="mx-auto mb-3 size-6" /> No messages yet. Submissions from the public Contact page appear here.
      </Card>
    )
  return (
    <div className="space-y-3">
      {q.data.map((m) => (
        <Card key={m.id} className={m.handled ? 'p-5 opacity-60' : 'p-5'}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{m.name}</p>
            <span className="text-sm text-muted">{m.email}</span>
            {m.company && <Badge>{m.company}</Badge>}
            <Badge tone={m.topic === 'sales' ? 'brand' : m.topic === 'support' ? 'warning' : 'neutral'}>{m.topic}</Badge>
            {m.teamSize && <Badge tone="info">{m.teamSize}</Badge>}
            <span className="ml-auto text-xs text-muted">{relTime(m.createdAt)}</span>
          </div>
          <p className="mt-3 text-sm whitespace-pre-wrap">{m.message}</p>
          <div className="mt-3 flex gap-2">
            <a href={`mailto:${m.email}`} className="text-xs font-medium text-brand hover:underline">
              Reply by email
            </a>
            <button onClick={() => mark.mutate(m)} className="ml-auto flex items-center gap-1 text-xs text-muted hover:text-fg">
              <Check className="size-3.5" /> {m.handled ? 'Mark as new' : 'Mark handled'}
            </button>
          </div>
        </Card>
      ))}
    </div>
  )
}
