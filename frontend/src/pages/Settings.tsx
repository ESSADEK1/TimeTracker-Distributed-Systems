import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Bell,
  Building2,
  Camera,
  Check,
  Clock,
  Database,
  Download,
  KeyRound,
  Laptop,
  LogOut,
  Monitor,
  Moon,
  Palette,
  ShieldCheck,
  Smartphone,
  Sun,
  Timer,
  Trash2,
  UserRound,
} from 'lucide-react'
import { api, download, uploadFile } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useErrorToast, useProjects } from '../lib/hooks'
import { ACCENTS, type Preferences } from '../lib/prefs'
import { PROJECT_COLORS, relTime, time } from '../lib/format'
import { Avatar, Button, Card, Field, Input, PageHeader, PlanBadge, Segmented, Select, Toggle, cx } from '../components/ui'

const TABS = [
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'tracking', label: 'Time tracking', icon: Timer },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'workspace', label: 'Workspaces', icon: Building2 },
  { id: 'data', label: 'Data & privacy', icon: Database },
] as const
type TabId = (typeof TABS)[number]['id']

export function SettingsPage() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'profile') as TabId
  return (
    <div>
      <PageHeader eyebrow="Settings" title="Make TimeTracker yours" subtitle="Profile, tracking behaviour, look & feel, security and data." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[230px_1fr]">
        <nav className="scroll-thin -mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setParams({ tab: id })}
              className={cx('relative flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition', tab === id ? 'text-bg' : 'text-muted hover:bg-surface-2 hover:text-fg')}
            >
              {tab === id && <motion.span layoutId="settings-tab" transition={{ type: 'spring', stiffness: 500, damping: 38 }} className="ink-fill absolute inset-0 rounded-md" />}
              <Icon className="relative size-4" />
              <span className="relative">{label}</span>
            </button>
          ))}
        </nav>
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }} className="min-w-0 space-y-6">
            {tab === 'profile' && <ProfileTab />}
            {tab === 'tracking' && <TrackingTab />}
            {tab === 'appearance' && <AppearanceTab />}
            {tab === 'notifications' && <NotificationsTab />}
            {tab === 'security' && <SecurityTab />}
            {tab === 'workspace' && <WorkspaceTab />}
            {tab === 'data' && <DataTab />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

function Section({ title, description, children, danger }: { title: string; description?: string; children: ReactNode; danger?: boolean }) {
  return (
    <Card className={cx('p-5 sm:p-6', danger && 'border-danger/40')}>
      <h3 className={cx('font-display text-lg font-semibold', danger && 'text-danger')}>{title}</h3>
      {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      <div className="mt-5 space-y-5">{children}</div>
    </Card>
  )
}

function usePrefSetter() {
  const { updatePrefs } = useAuth()
  const toast = useToast()
  return (p: Partial<Preferences>) => updatePrefs(p).catch((e) => toast((e as Error).message, 'error'))
}

// ------------------------------------------------------------------ Profile

function ProfileTab() {
  const { user, refreshMe, setSession } = useAuth()
  const toast = useToast()
  const onError = useErrorToast()
  const [name, setName] = useState(user?.name ?? '')
  const [color, setColor] = useState(user?.avatarColor ?? PROJECT_COLORS[0])
  const [goal, setGoal] = useState((user?.weeklyGoalMinutes ?? 2400) / 60)
  const [uploading, setUploading] = useState(0)
  const file = useRef<HTMLInputElement>(null)

  const save = useMutation({
    mutationFn: () => api('/me', { method: 'PATCH', body: { name, avatarColor: color, weeklyGoalMinutes: Math.round(goal * 60) } }),
    onSuccess: () => (refreshMe(), toast('Profile saved')),
    onError,
  })
  const removePhoto = useMutation({
    mutationFn: () => api<Parameters<typeof setSession>[0]>('/me/avatar', { method: 'DELETE' }),
    onSuccess: (me) => (setSession(me), toast('Photo removed')),
    onError,
  })
  const onFile = async (f?: File) => {
    if (!f) return
    if (f.size > 2 * 1024 * 1024) return toast('Photos can be up to 2 MB', 'error')
    try {
      setUploading(1)
      const me = await uploadFile<Parameters<typeof setSession>[0]>('/me/avatar', f, (p) => setUploading(Math.max(1, p)))
      setSession(me)
      toast('Looking good! Photo updated')
    } catch (e) {
      onError(e)
    } finally {
      setUploading(0)
    }
  }
  if (!user) return null

  return (
    <>
      <Card className="relative overflow-hidden">
        <div className="h-28 bg-rail" />
        <div className="relative -mt-12 flex flex-wrap items-end gap-5 px-6 pb-6">
          <div className="group relative">
            <Avatar name={name || user.name} color={color} src={user.avatarUrl} size={96} className="ring-4" />
            <button
              onClick={() => file.current?.click()}
              className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white opacity-0 transition group-hover:opacity-100"
              aria-label="Change photo"
            >
              <Camera className="size-6" />
            </button>
            {uploading > 0 && (
              <svg className="absolute inset-0 -rotate-90" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r="47" fill="none" stroke="white" strokeWidth="4" strokeDasharray={295} strokeDashoffset={295 * (1 - uploading / 100)} />
              </svg>
            )}
          </div>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
          <div className="min-w-0 flex-1 pb-1">
            <p className="font-display text-2xl font-bold">{user.name}</p>
            <p className="text-sm text-muted">
              {user.email} · member since {new Date(user.createdAt).toLocaleDateString([], { month: 'long', year: 'numeric' })}
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => file.current?.click()} loading={uploading > 0}>
              <Camera className="size-3.5" /> Upload photo
            </Button>
            {user.avatarUrl && (
              <Button size="sm" variant="ghost" onClick={() => removePhoto.mutate()}>
                Remove
              </Button>
            )}
          </div>
        </div>
      </Card>

      <Section title="Personal info" description="How you appear to teammates.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Email" hint="Contact support to change your sign-in email.">
            <Input value={user.email} disabled />
          </Field>
        </div>
        <Field label="Initials color (used when no photo is set)">
          <div className="flex flex-wrap gap-2">
            {PROJECT_COLORS.map((c) => (
              <motion.button whileHover={{ scale: 1.15 }} whileTap={{ scale: 0.9 }} key={c} onClick={() => setColor(c)} className="flex size-8 items-center justify-center rounded-full" style={{ background: c }} aria-label={`Color ${c}`}>
                {c === color && <Check className="size-4 text-white" />}
              </motion.button>
            ))}
          </div>
        </Field>
        <Field label={`Weekly goal: ${goal} hours`} hint="Shown as progress on your Today dashboard.">
          <input type="range" min={0} max={80} step={1} value={goal} onChange={(e) => setGoal(Number(e.target.value))} className="w-full accent-brand" />
        </Field>
        <Button variant="pulse" onClick={() => save.mutate()} loading={save.isPending}>
          Save profile
        </Button>
      </Section>
    </>
  )
}

// ------------------------------------------------------------- Time tracking

function TrackingTab() {
  const { prefs } = useAuth()
  const set = usePrefSetter()
  const { data: projects = [] } = useProjects()
  return (
    <>
      <Section title="Timer defaults" description="Applied when you start a timer without choosing details.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Default project">
            <Select value={prefs.defaultProjectId ?? ''} onChange={(e) => set({ defaultProjectId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">None</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Idle detection" hint="Ask what to do with time while you were away.">
            <Select value={prefs.idleMinutes} onChange={(e) => set({ idleMinutes: Number(e.target.value) })}>
              <option value={0}>Off</option>
              {[5, 10, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  After {m} minutes idle
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Toggle checked={prefs.defaultBillable} onChange={(v) => set({ defaultBillable: v })} label="New entries are billable by default" description="Projects with their own billable setting still win." />
        <Toggle checked={prefs.confirmDiscard} onChange={(v) => set({ confirmDiscard: v })} label="Confirm before discarding a running timer" />
        <Toggle checked={prefs.timerInTitle} onChange={(v) => set({ timerInTitle: v })} label="Show the running clock in the browser tab" />
        <Toggle checked={prefs.shortcuts} onChange={(v) => set({ shortcuts: v })} label="Keyboard shortcuts" description="S start/stop · N new entry · G then T/P/S/C/R to navigate · ? for help" />
      </Section>
      <Section title="Focus mode (Pomodoro)">
        <div className="grid grid-cols-2 gap-4">
          <Field label={`Focus block: ${prefs.pomodoroFocus} min`}>
            <input type="range" min={5} max={90} step={5} value={prefs.pomodoroFocus} onChange={(e) => set({ pomodoroFocus: Number(e.target.value) })} className="w-full accent-brand" />
          </Field>
          <Field label={`Break: ${prefs.pomodoroBreak} min`}>
            <input type="range" min={1} max={30} step={1} value={prefs.pomodoroBreak} onChange={(e) => set({ pomodoroBreak: Number(e.target.value) })} className="w-full accent-brand" />
          </Field>
        </div>
      </Section>
      <Section title="Date & time">
        <div className="flex flex-wrap gap-6">
          <Field label="Time format">
            <Segmented value={prefs.timeFormat} onChange={(v) => set({ timeFormat: v })} options={[{ value: '24h', label: '13:30' }, { value: '12h', label: '1:30 PM' }]} />
          </Field>
          <Field label="Week starts on">
            <Segmented value={prefs.weekStart} onChange={(v) => set({ weekStart: v })} options={[{ value: 'mon', label: 'Monday' }, { value: 'sun', label: 'Sunday' }]} />
          </Field>
          <Field label="Short dates">
            <Segmented value={prefs.dateFormat} onChange={(v) => set({ dateFormat: v })} options={[{ value: 'auto', label: 'Auto' }, { value: 'dmy', label: '31/12' }, { value: 'mdy', label: '12/31' }, { value: 'ymd', label: '2026-12-31' }]} />
          </Field>
        </div>
        <p className="text-xs text-muted">Right now it's {time(new Date())} on your clock.</p>
      </Section>
    </>
  )
}

// ---------------------------------------------------------------- Appearance

function AppearanceTab() {
  const { user, prefs, refreshMe } = useAuth()
  const set = usePrefSetter()
  const theme = useMutation({ mutationFn: (t: string) => api('/me', { method: 'PATCH', body: { theme: t } }), onSuccess: () => refreshMe() })
  return (
    <>
      <Section title="Theme">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(
            [
              ['light', 'Light', Sun, 'bg-[#F4F4F4]', 'bg-white'],
              ['dark', 'Dark', Moon, 'bg-[#0A0A0A]', 'bg-[#1C1C1C]'],
              ['system', 'System', Monitor, 'bg-gradient-to-r from-[#F4F4F4] to-[#0A0A0A]', 'bg-gradient-to-r from-white to-[#1C1C1C]'],
            ] as const
          ).map(([id, label, Icon, bg, card]) => (
            <button
              key={id}
              onClick={() => theme.mutate(id)}
              className={cx('overflow-hidden rounded-[var(--radius-card)] border-2 text-left transition', user?.theme === id ? 'border-fg' : 'border-line hover:border-muted')}
            >
              <div className={cx('flex h-24 gap-2 p-3', bg)}>
                <div className="w-5 rounded-md bg-[#0A0A0A] ring-1 ring-white/10" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <div className="brand-fill h-3 w-2/3 rounded" />
                  <div className={cx('flex-1 rounded-md', card)} />
                </div>
              </div>
              <div className="flex items-center justify-between px-3 py-2.5 text-sm font-medium">
                <span className="flex items-center gap-2">
                  <Icon className="size-4" /> {label}
                </span>
                {user?.theme === id && <Check className="size-4 text-brand" />}
              </div>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Brand color" description="The one color used for buttons, running timers and highlights. Everything else stays black and white.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => set({ accent: a.id })}
              className={cx('overflow-hidden rounded-[var(--radius-card)] border-2 text-left transition', prefs.accent === a.id ? 'border-fg' : 'border-line hover:border-muted')}
            >
              <div className="h-12" style={{ background: a.colors[0] }} />
              <div className="flex items-center justify-between px-3 py-2 text-sm font-medium">
                {a.name}
                {prefs.accent === a.id && <Check className="size-4" />}
              </div>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Layout & motion">
        <Field label="Density">
          <Segmented value={prefs.density} onChange={(v) => set({ density: v })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
        </Field>
        <Toggle checked={prefs.reduceMotion} onChange={(v) => set({ reduceMotion: v })} label="Reduce motion" description="Turns off animated backgrounds, transitions and confetti." />
        <Toggle checked={prefs.confetti} onChange={(v) => set({ confetti: v })} label="Celebrate finished tasks" description="A little confetti when a card lands in a done column." />
      </Section>
    </>
  )
}

// ------------------------------------------------------------- Notifications

function NotificationsTab() {
  const { prefs } = useAuth()
  const set = usePrefSetter()
  const toast = useToast()
  const supported = typeof Notification !== 'undefined'
  const [perm, setPerm] = useState(supported ? Notification.permission : 'denied')
  const enable = async (v: boolean) => {
    if (v && supported && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission()
      setPerm(p)
      if (p !== 'granted') return toast('Your browser blocked notifications for this site', 'error')
    }
    set({ notifications: v })
  }
  return (
    <Section title="Desktop notifications" description="Get a nudge when a focus block ends, a break is over or you've been idle.">
      <Toggle checked={prefs.notifications && perm === 'granted'} onChange={enable} disabled={!supported} label="Enable desktop notifications" description={!supported ? 'Not supported in this browser.' : perm === 'denied' ? 'Blocked in browser settings.' : undefined} />
      <Button
        size="sm"
        disabled={!(prefs.notifications && perm === 'granted')}
        onClick={() => new Notification('TimeTracker', { body: 'Notifications are working. Back to focus! ⏱️', icon: '/favicon.svg' })}
      >
        <Bell className="size-3.5" /> Send a test notification
      </Button>
    </Section>
  )
}

// ------------------------------------------------------------------ Security

function strength(pw: string) {
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++
  if (/\d/.test(pw)) s++
  if (/[^A-Za-z0-9]/.test(pw)) s++
  return Math.min(4, s)
}

interface Session {
  id: number
  userAgent: string
  ip: string
  startedAt: string
  lastActive: string
  current: boolean
}

function deviceName(ua: string) {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS'
  return { label: `${browser} on ${os}`, mobile: /Android|iPhone|iPad|Mobile/.test(ua) }
}

function SecurityTab() {
  const { logout } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const score = strength(pw.newPassword)
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<{ sessions: Session[] }>('/me/sessions').then((r) => r.sessions) })
  const change = useMutation({
    mutationFn: () => api('/me/password', { method: 'POST', body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } }),
    onSuccess: () => (setPw({ currentPassword: '', newPassword: '', confirm: '' }), qc.invalidateQueries({ queryKey: ['sessions'] }), toast('Password changed. Other devices were signed out.')),
    onError,
  })
  const revoke = useMutation({
    mutationFn: (id: number) => api(`/me/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['sessions'] }), toast('Device signed out')),
    onError,
  })
  const revokeOthers = useMutation({
    mutationFn: () => api('/me/sessions/revoke-others', { method: 'POST' }),
    onSuccess: () => (qc.invalidateQueries({ queryKey: ['sessions'] }), toast('Signed out of all other devices')),
    onError,
  })
  const colors = ['var(--danger)', 'var(--danger)', 'var(--warning)', 'var(--success)', 'var(--success)']
  const labels = ['Too weak', 'Weak', 'Okay', 'Strong', 'Very strong']

  return (
    <>
      <Section title="Change password" description="Use at least 8 characters. Changing it signs out your other devices.">
        <form onSubmit={(e) => (e.preventDefault(), change.mutate())} className="space-y-4">
          <Field label="Current password">
            <Input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="New password">
              <Input type="password" autoComplete="new-password" maxLength={72} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
            </Field>
            <Field label="Confirm new password">
              <Input type="password" autoComplete="new-password" maxLength={72} value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
            </Field>
          </div>
          {pw.newPassword && (
            <div>
              <div className="flex gap-1">
                {[0, 1, 2, 3].map((i) => (
                  <motion.div key={i} className="h-1.5 flex-1 rounded-full" animate={{ background: i < score ? colors[score] : 'var(--surface-2)' }} />
                ))}
              </div>
              <p className="mt-1 text-xs" style={{ color: colors[score] }}>
                {labels[score]}
              </p>
            </div>
          )}
          {pw.confirm && pw.confirm !== pw.newPassword && <p className="text-xs text-danger">Passwords don't match.</p>}
          <Button type="submit" variant="primary" loading={change.isPending} disabled={!pw.currentPassword || pw.newPassword.length < 8 || pw.newPassword !== pw.confirm}>
            <KeyRound className="size-4" /> Update password
          </Button>
        </form>
      </Section>

      <Section title="Where you're signed in" description="Sign out of devices you don't recognise.">
        <div className="space-y-2">
          {sessions.data?.map((s) => {
            const d = deviceName(s.userAgent)
            const Icon = d.mobile ? Smartphone : Laptop
            return (
              <div key={s.id} className={cx('flex flex-wrap items-center gap-3 rounded-2xl border p-3.5', s.current ? 'border-fg/30' : 'border-line')}>
                <span className={cx('flex size-10 items-center justify-center rounded-lg', s.current ? 'ink-fill' : 'bg-surface-2 text-muted')}>
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {d.label} {s.current && <span className="ml-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success">This device</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {s.ip || 'unknown IP'} · signed in {relTime(s.startedAt)} · active {relTime(s.lastActive)}
                  </p>
                </div>
                {!s.current && (
                  <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>
                    Sign out
                  </Button>
                )}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => revokeOthers.mutate()} loading={revokeOthers.isPending} disabled={(sessions.data?.length ?? 0) < 2}>
            Sign out all other devices
          </Button>
          <Button variant="danger" onClick={logout}>
            <LogOut className="size-4" /> Sign out here
          </Button>
        </div>
      </Section>
    </>
  )
}

// ---------------------------------------------------------------- Workspace

function WorkspaceTab() {
  const { ws, workspaces, w, wsId, can, refreshMe, setWsId, user } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const [wsName, setWsName] = useState(ws?.name ?? '')
  const [newWs, setNewWs] = useState('')
  useEffect(() => setWsName(ws?.name ?? ''), [ws?.name])
  const rename = useMutation({
    mutationFn: () => api(w('/'), { method: 'PATCH', body: { name: wsName } }),
    onSuccess: () => (refreshMe(), qc.invalidateQueries({ queryKey: ['ws', wsId] }), toast('Workspace renamed')),
    onError,
  })
  const create = useMutation({
    mutationFn: () => api<{ id: number }>('/workspaces', { method: 'POST', body: { name: newWs } }),
    onSuccess: async (r) => {
      await refreshMe()
      setWsId(r.id)
      setNewWs('')
      toast('Workspace created and opened')
    },
    onError,
  })
  const leave = useMutation({
    mutationFn: (id: number) => api(`/w/${id}/members/${user!.id}`, { method: 'DELETE' }),
    onSuccess: async () => (await refreshMe(), toast('You left the workspace')),
    onError,
  })
  return (
    <>
      {can('admin') && (
        <Section title="Current workspace">
          <form onSubmit={(e) => (e.preventDefault(), rename.mutate())} className="flex gap-2">
            <Input value={wsName} onChange={(e) => setWsName(e.target.value)} maxLength={120} />
            <Button type="submit" loading={rename.isPending}>
              Rename
            </Button>
          </form>
        </Section>
      )}
      <Section title="Your workspaces" description="Each workspace has its own projects, people and plan.">
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {workspaces.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className="ink-fill flex size-8 items-center justify-center rounded-md text-xs font-bold">{x.name[0]?.toUpperCase()}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{x.name}</span>
              <PlanBadge plan={x.planId} />
              <span className="w-16 text-xs text-muted capitalize">{x.role}</span>
              {x.id === wsId ? (
                <span className="text-xs font-semibold text-brand">Current</span>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setWsId(x.id)}>
                  Open
                </Button>
              )}
              {x.role !== 'owner' && (
                <Button size="sm" variant="ghost" onClick={() => window.confirm(`Leave ${x.name}?`) && leave.mutate(x.id)}>
                  Leave
                </Button>
              )}
            </div>
          ))}
        </div>
        <form onSubmit={(e) => (e.preventDefault(), newWs.trim() && create.mutate())} className="flex gap-2">
          <Input value={newWs} onChange={(e) => setNewWs(e.target.value)} placeholder="New workspace name, e.g. Client X" maxLength={120} />
          <Button type="submit" variant="pulse" loading={create.isPending}>
            Create
          </Button>
        </form>
      </Section>
    </>
  )
}

// ------------------------------------------------------------- Data & privacy

function DataTab() {
  const { setSession } = useAuth()
  const toast = useToast()
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')
  const ready = useMemo(() => confirm === 'DELETE' && pw.length > 0, [confirm, pw])
  const del = useMutation({
    mutationFn: () => api('/me/delete', { method: 'POST', body: { password: pw, confirm } }),
    onSuccess: () => {
      toast('Your account was deleted. Take care!')
      setSession(null as never)
    },
    onError: (e) => setErr((e as Error).message),
  })
  return (
    <>
      <Section title="Export your data" description="Download your profile, workspaces, tasks and every time entry as JSON.">
        <Button onClick={() => download('/me/export', 'timetracker-export.json').then(() => toast('Export downloaded'))}>
          <Download className="size-4" /> Download my data
        </Button>
        <p className="flex items-center gap-2 text-xs text-muted">
          <Clock className="size-3.5" /> Need reports instead? Use CSV or PDF export on the Reports page.
        </p>
      </Section>
      <Section title="Delete account" description="This permanently deletes your account, the workspaces you own (if nobody else is in them) and your time entries." danger>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Your password">
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          </Field>
          <Field label='Type "DELETE" to confirm'>
            <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" />
          </Field>
        </div>
        {err && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
        <Button variant="danger" disabled={!ready} loading={del.isPending} onClick={() => (setErr(''), del.mutate())}>
          <Trash2 className="size-4" /> Delete my account forever
        </Button>
      </Section>
    </>
  )
}
