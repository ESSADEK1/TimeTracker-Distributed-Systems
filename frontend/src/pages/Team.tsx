import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Link2, Lock as LockIcon, LogOut, Trash2, UserPlus, X } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useErrorToast, useMembers, useWorkspace } from '../lib/hooks'
import { dur, limitLabel, shortDate } from '../lib/format'
import type { Role } from '../lib/types'
import { Avatar, Badge, Button, Card, CardHeader, Input, Lock, PageHeader, PageLoader, Segmented, Select } from '../components/ui'

interface Invite {
  id: number
  email: string
  role: Role
  expiresAt: string
}
interface Approval {
  id: number
  userId: number
  userName: string
  avatarColor: string
  weekStart: string
  status: 'submitted' | 'approved' | 'rejected'
  note: string
  seconds: number
}
interface AuditLog {
  id: number
  action: string
  target: string
  actor: string | null
  createdAt: string
  ip: string
}

export function Team() {
  const { ws, can } = useAuth()
  const [tab, setTab] = useState<'members' | 'approvals' | 'audit'>('members')
  return (
    <div>
      <PageHeader title="Team" subtitle={`People in ${ws?.name}`} actions={<Segmented value={tab} onChange={setTab} options={[{ value: 'members', label: 'Members' }, { value: 'approvals', label: 'Timesheets' }, ...(can('admin') ? [{ value: 'audit' as const, label: 'Audit log' }] : [])]} />} />
      {tab === 'members' && <Members />}
      {tab === 'approvals' && <Approvals />}
      {tab === 'audit' && <Audit />}
    </div>
  )
}

function Members() {
  const { w, wsId, user, can, refreshMe } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const { data: members, isLoading } = useMembers()
  const { data: detail } = useWorkspace()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('member')
  const [link, setLink] = useState('')
  const features = detail?.plan.features ?? []

  const invites = useQuery({ queryKey: ['ws', wsId, 'invites'], queryFn: () => api<{ invites: Invite[] }>(w('/invites')).then((r) => r.invites), enabled: can('admin') })
  const invalidate = () => qc.invalidateQueries({ queryKey: ['ws', wsId] })
  const invite = useMutation({
    mutationFn: () => api<{ link: string }>(w('/invites'), { method: 'POST', body: { email, role } }),
    onSuccess: (r) => (setLink(r.link), setEmail(''), invalidate()),
    onError,
  })
  const revoke = useMutation({ mutationFn: (id: number) => api(w(`/invites/${id}`), { method: 'DELETE' }), onSuccess: invalidate, onError })
  const changeRole = useMutation({
    mutationFn: (v: { userId: number; role: Role }) => api(w(`/members/${v.userId}`), { method: 'PATCH', body: { role: v.role } }),
    onSuccess: () => (invalidate(), toast('Role updated')),
    onError,
  })
  const remove = useMutation({
    mutationFn: (userId: number) => api(w(`/members/${userId}`), { method: 'DELETE' }),
    onSuccess: async (_, userId) => {
      if (userId === user?.id) {
        await refreshMe()
        toast('You left the workspace')
      } else invalidate()
    },
    onError,
  })

  if (isLoading) return <PageLoader />
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
      <Card>
        <CardHeader title="Members" subtitle={detail && `${detail.usage.members} of ${limitLabel(detail.plan.maxMembers)} seats used (includes pending invites)`} />
        <div className="divide-y divide-line p-2">
          {members?.map((m) => (
            <div key={m.userId} className="flex flex-wrap items-center gap-3 px-3 py-3">
              <Avatar name={m.name} color={m.avatarColor} src={m.avatarUrl} size={38} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {m.name} {m.userId === user?.id && <span className="text-muted">(you)</span>}
                </p>
                <p className="truncate text-xs text-muted">{m.email}</p>
              </div>
              <span className="w-20 text-right font-mono text-xs text-muted" title="Tracked this week">
                {dur(m.weekSeconds)}
              </span>
              {can('admin') && m.role !== 'owner' ? (
                <Select value={m.role} onChange={(e) => changeRole.mutate({ userId: m.userId, role: e.target.value as Role })} className="h-8 w-32 text-xs">
                  <option value="member">Member</option>
                  <option value="admin">Admin{!features.includes('custom_roles') ? ' 🔒' : ''}</option>
                  <option value="viewer">Guest{!features.includes('guest_access') ? ' 🔒' : ''}</option>
                </Select>
              ) : (
                <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'} className="w-32 justify-center capitalize">
                  {m.role === 'viewer' ? 'guest' : m.role}
                </Badge>
              )}
              {m.role !== 'owner' && (can('admin') || m.userId === user?.id) && (
                <button
                  onClick={() => window.confirm(m.userId === user?.id ? 'Leave this workspace?' : `Remove ${m.name}?`) && remove.mutate(m.userId)}
                  className="rounded-lg p-1.5 text-muted hover:text-danger"
                  aria-label={m.userId === user?.id ? 'Leave workspace' : `Remove ${m.name}`}
                >
                  {m.userId === user?.id ? <LogOut className="size-4" /> : <Trash2 className="size-4" />}
                </button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {can('admin') && (
        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="flex items-center gap-2 font-display font-semibold">
              <UserPlus className="size-4" /> Invite someone
            </h3>
            <form onSubmit={(e) => (e.preventDefault(), email && invite.mutate())} className="mt-4 space-y-3">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" />
              <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="member">Member: can track time & edit tasks</option>
                <option value="admin">Admin: manages people & projects {!features.includes('custom_roles') ? '(Business)' : ''}</option>
                <option value="viewer">Guest: read-only {!features.includes('guest_access') ? '(Business)' : ''}</option>
              </Select>
              <Button type="submit" variant="primary" className="w-full" loading={invite.isPending}>
                Create invite link
              </Button>
            </form>
            {link && (
              <div className="mt-4 rounded-xl bg-surface-2 p-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs text-muted">
                  <Link2 className="size-3.5" /> Share this link (valid 7 days, only for that email):
                </p>
                <div className="flex gap-2">
                  <Input readOnly value={link} className="h-9 font-mono text-xs" onFocus={(e) => e.target.select()} />
                  <Button size="sm" className="h-9" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link copied'))}>
                    <Copy className="size-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
          {!!invites.data?.length && (
            <Card>
              <CardHeader title="Pending invites" />
              <div className="p-2">
                {invites.data.map((i) => (
                  <div key={i.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="flex-1 truncate">{i.email}</span>
                    <Badge className="capitalize">{i.role === 'viewer' ? 'guest' : i.role}</Badge>
                    <button onClick={() => revoke.mutate(i.id)} className="p-1 text-muted hover:text-danger" aria-label="Revoke invite">
                      <X className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}

function Approvals() {
  const { w, wsId, can } = useAuth()
  const qc = useQueryClient()
  const onError = useErrorToast()
  const nav = useNavigate()
  const q = useQuery({ queryKey: ['ws', wsId, 'approvals'], queryFn: () => api<{ approvals: Approval[]; allowed: boolean }>(w('/approvals')) })
  const review = useMutation({
    mutationFn: (v: { id: number; status: 'approved' | 'rejected' }) => api(w(`/approvals/${v.id}/review`), { method: 'POST', body: { status: v.status, note: '' } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ws', wsId, 'approvals'] }),
    onError,
  })
  if (q.isLoading) return <PageLoader />
  if (!q.data?.allowed)
    return (
      <Lock
        title="Timesheet approvals are a Business feature"
        body="Members submit their week from the Timesheet page and admins approve or reject it, so payroll and invoices only use signed-off hours."
        cta={
          <Button variant="pulse" onClick={() => nav('/app/billing')}>
            See Business plan
          </Button>
        }
      />
    )
  return (
    <Card>
      <CardHeader title="Submitted timesheets" subtitle="Members submit a week from the Timesheet page." />
      <div className="divide-y divide-line p-2">
        {q.data.approvals.length === 0 && <p className="p-6 text-center text-sm text-muted">No timesheets submitted yet.</p>}
        {q.data.approvals.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
            <Avatar name={a.userName} color={a.avatarColor} size={34} />
            <div className="flex-1">
              <p className="text-sm font-medium">{a.userName}</p>
              <p className="text-xs text-muted">Week of {shortDate(a.weekStart)}</p>
            </div>
            <span className="font-mono text-sm">{dur(a.seconds)}</span>
            <Badge tone={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'danger' : 'warning'}>{a.status}</Badge>
            {can('admin') && a.status === 'submitted' && (
              <div className="flex gap-1">
                <Button size="sm" onClick={() => review.mutate({ id: a.id, status: 'approved' })}>
                  <Check className="size-3.5" /> Approve
                </Button>
                <Button size="sm" variant="danger" onClick={() => review.mutate({ id: a.id, status: 'rejected' })}>
                  Reject
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

function Audit() {
  const { w, wsId } = useAuth()
  const nav = useNavigate()
  const { data: detail } = useWorkspace()
  const allowed = !!detail?.plan.features?.includes('audit_log')
  const q = useQuery({ queryKey: ['ws', wsId, 'audit'], queryFn: () => api<{ logs: AuditLog[] }>(w('/audit')).then((r) => r.logs), enabled: allowed, retry: false })
  if (!allowed)
    return (
      <Lock
        title="The workspace audit log is a Business feature"
        body="See who invited, removed or re-roled members, changed billing or deleted projects, with timestamps and IP addresses."
        cta={
          <Button variant="pulse" onClick={() => nav('/app/billing')}>
            <LockIcon className="size-4" /> Upgrade
          </Button>
        }
      />
    )
  if (q.isLoading) return <PageLoader />
  return <AuditTable logs={q.data ?? []} />
}

export function AuditTable({ logs }: { logs: AuditLog[] }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="p-4 font-medium">When</th>
            <th className="p-4 font-medium">Actor</th>
            <th className="p-4 font-medium">Action</th>
            <th className="p-4 font-medium">Target</th>
            <th className="p-4 font-medium">IP</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id} className="border-t border-line">
              <td className="p-4 whitespace-nowrap text-muted">{new Date(l.createdAt).toLocaleString()}</td>
              <td className="p-4">{l.actor ?? 'system'}</td>
              <td className="p-4">
                <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{l.action}</code>
              </td>
              <td className="max-w-56 truncate p-4">{l.target}</td>
              <td className="p-4 font-mono text-xs text-muted">{l.ip}</td>
            </tr>
          ))}
          {logs.length === 0 && (
            <tr>
              <td colSpan={5} className="p-8 text-center text-muted">
                No events yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  )
}
