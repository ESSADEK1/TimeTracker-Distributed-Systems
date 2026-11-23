import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronsUpDown,
  CreditCard,
  FolderKanban,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  Settings,
  ShieldCheck,
  Square,
  Sun,
  Timer,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'
import { useProjects, useTick, useTimer, useWorkspace } from '../lib/hooks'
import { ink, limitLabel } from '../lib/format'
import { PulseBar } from '../components/PulseBar'
import { CommandPalette } from '../components/CommandPalette'
import { UpgradeDialog } from '../components/UpgradeDialog'
import { ProjectModal } from '../components/ProjectModal'
import { TimerGuard } from '../components/TimerGuard'
import { Avatar, Drawer, IconButton, LogoMark, Menu, MenuDivider, MenuItem, PageLoader, PlanBadge, Progress, cx } from '../components/ui'

interface NavItem {
  to: string
  label: string
  icon: typeof Timer
  end?: boolean
  admin?: boolean
}

const SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Track',
    items: [
      { to: '/app', label: 'Today', icon: LayoutDashboard, end: true },
      { to: '/app/calendar', label: 'Calendar', icon: CalendarDays },
      { to: '/app/track', label: 'Timesheet', icon: Timer },
    ],
  },
  { title: 'Analyze', items: [{ to: '/app/reports', label: 'Reports', icon: BarChart3 }] },
  { title: 'Plan', items: [{ to: '/app/projects', label: 'Projects', icon: FolderKanban }] },
  {
    title: 'Manage',
    items: [
      { to: '/app/team', label: 'Team', icon: Users },
      { to: '/app/billing', label: 'Plans & billing', icon: CreditCard },
      { to: '/app/admin', label: 'Platform admin', icon: ShieldCheck, admin: true },
    ],
  },
]
const railNav: NavItem[] = SECTIONS.flatMap((s) => s.items).filter((i) => !i.admin && i.to !== '/app/billing')

function isActive(pathname: string, to: string, end?: boolean) {
  return end ? pathname === to : pathname === to || pathname.startsWith(to + '/') || (to === '/app/projects' && pathname.startsWith('/app/boards'))
}

const COLLAPSE_KEY = 'tt.sidebar.collapsed'

export function AppLayout() {
  const { user, loading } = useAuth()
  const [palette, setPalette] = useState(false)
  const [newProject, setNewProject] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [collapsed, setCollapsedState] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1'
    } catch {
      return false
    }
  })
  const setCollapsed = (v: boolean) => {
    setCollapsedState(v)
    try {
      localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0')
    } catch {
      /* ignore */
    }
  }
  const loc = useLocation()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => setDrawer(false), [loc.pathname])

  if (loading)
    return (
      <div className="p-8">
        <PageLoader />
      </div>
    )
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />

  return (
    <div className="relative flex min-h-screen">

      <Rail collapsed={collapsed} onExpand={() => setCollapsed(false)} />

      <aside className={cx('no-print sticky top-0 z-10 h-screen w-[264px] shrink-0 flex-col border-r border-line bg-surface/85 backdrop-blur-xl', collapsed ? 'hidden' : 'hidden lg:flex')}>
        <Sidebar onNewProject={() => setNewProject(true)} onCollapse={() => setCollapsed(true)} />
      </aside>

      <div className="relative z-10 flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
        <div className="no-print">
          <PulseBar onOpenPalette={() => setPalette(true)} onOpenNav={() => setDrawer(true)} />
        </div>
        <main className="print-full mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={loc.pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <MobileNav />

      <Drawer open={drawer} onClose={() => setDrawer(false)}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <Link to="/app" className="flex items-center gap-2 font-display font-bold">
            <LogoMark size={30} /> TimeTracker
          </Link>
          <IconButton label="Close menu" onClick={() => setDrawer(false)}>
            <X className="size-4" />
          </IconButton>
        </div>
        <Sidebar onNewProject={() => (setDrawer(false), setNewProject(true))} />
      </Drawer>

      <TimerGuard />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <UpgradeDialog />
      <ProjectModal open={newProject} onClose={() => setNewProject(false)} />
    </div>
  )
}

/** Slim icon rail: shown on tablets, and on desktop when the sidebar is collapsed. */
function Rail({ collapsed, onExpand }: { collapsed: boolean; onExpand: () => void }) {
  const { user } = useAuth()
  const loc = useLocation()
  if (!user) return null
  const item = ({ to, label, icon: Icon, end }: NavItem, extra?: string) => {
    const active = isActive(loc.pathname, to, end)
    return (
      <NavLink key={to} to={to} end={end} className={cx('group relative flex size-11 items-center justify-center rounded-lg transition', active ? 'text-white' : 'text-white/50 hover:text-white')}>
        {active && <motion.span layoutId="rail-active" transition={{ type: 'spring', stiffness: 500, damping: 36 }} className="brand-fill absolute inset-0 rounded-lg" />}
        {!active && <span className="absolute inset-0 rounded-lg bg-white/0 transition group-hover:bg-white/8" />}
        <Icon className={cx('relative size-5', extra)} />
        <Tip>{label}</Tip>
      </NavLink>
    )
  }
  return (
    <aside className={cx('dark no-print sticky top-0 z-20 hidden h-screen w-[76px] shrink-0 flex-col items-center gap-1.5 bg-rail py-4 md:flex', !collapsed && 'lg:hidden')}>
      <Link to="/app" className="mb-2 transition hover:scale-105" aria-label="TimeTracker home">
        <LogoMark size={36} light />
      </Link>
      <button onClick={onExpand} className="group relative mb-3 hidden size-9 items-center justify-center rounded-xl text-white/50 hover:bg-white/10 hover:text-white lg:flex" aria-label="Expand sidebar">
        <PanelLeftOpen className="size-4" />
        <Tip>Expand sidebar</Tip>
      </button>
      {railNav.map((n) => item(n))}
      <div className="mt-auto flex flex-col items-center gap-1.5">
        {user.isPlatformAdmin && item({ to: '/app/admin', label: 'Platform admin', icon: ShieldCheck }, 'text-warning')}
        {item({ to: '/app/billing', label: 'Plans & billing', icon: CreditCard })}
        {item({ to: '/app/settings', label: 'Settings', icon: Settings })}
        <div className="mt-2">
          <ProfileMenu placement="right-up" />
        </div>
      </div>
    </aside>
  )
}

/** Account dropdown: profile, theme, shortcuts, admin, sign out. */
export function ProfileMenu({ placement = 'bottom-end', size = 40, trigger, full }: { placement?: 'right-up' | 'bottom-end'; size?: number; trigger?: ReactNode; full?: boolean }) {
  const { user, ws, logout, refreshMe } = useAuth()
  const navigate = useNavigate()
  const theme = useMutation({
    mutationFn: (t: string) => api('/me', { method: 'PATCH', body: { theme: t } }),
    onSuccess: () => refreshMe(),
  })
  if (!user) return null
  return (
    <Menu
      placement={placement}
      width={272}
      full={full}
      trigger={
        trigger ?? (
          <button aria-label="Account menu" className="relative rounded-full transition hover:scale-105">
            <Avatar name={user.name} color={user.avatarColor} src={user.avatarUrl} size={size} className="ring-rail" />
            <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-rail bg-success" />
          </button>
        )
      }
    >
      <div className="flex items-center gap-3 px-2.5 pt-2 pb-3">
        <Avatar name={user.name} color={user.avatarColor} src={user.avatarUrl} size={42} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{user.name}</p>
          <p className="truncate text-xs text-muted">{user.email}</p>
          {ws && <PlanBadge plan={ws.planId} className="mt-1" />}
        </div>
      </div>
      <MenuDivider />
      <MenuItem onClick={() => navigate('/app/settings?tab=profile')}>
        <UserRound className="size-4" /> My profile
      </MenuItem>
      <MenuItem onClick={() => navigate('/app/settings?tab=appearance')}>
        <Palette className="size-4" /> Appearance
      </MenuItem>
      <MenuItem onClick={() => navigate('/app/settings')}>
        <Settings className="size-4" /> Settings
      </MenuItem>
      <MenuItem onClick={() => navigate('/app/billing')}>
        <CreditCard className="size-4" /> Plans & billing
      </MenuItem>
      <MenuItem onClick={() => window.dispatchEvent(new Event('tt:shortcuts'))} hint="?">
        <Keyboard className="size-4" /> Keyboard shortcuts
      </MenuItem>
      {user.isPlatformAdmin && (
        <MenuItem onClick={() => navigate('/app/admin')}>
          <ShieldCheck className="size-4 text-warning" /> Platform admin
        </MenuItem>
      )}
      <MenuDivider />
      <div className="flex gap-1 px-1.5 py-1" onClick={(e) => e.stopPropagation()}>
        {(
          [
            ['light', Sun],
            ['dark', Moon],
            ['system', Monitor],
          ] as const
        ).map(([t, Icon]) => (
          <button
            key={t}
            onClick={() => theme.mutate(t)}
            className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs capitalize transition', user.theme === t ? 'bg-brand/12 font-semibold text-brand' : 'text-muted hover:bg-surface-2')}
          >
            <Icon className="size-3.5" /> {t}
          </button>
        ))}
      </div>
      <MenuDivider />
      <MenuItem danger onClick={logout}>
        <LogOut className="size-4" /> Sign out
      </MenuItem>
    </Menu>
  )
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <span className="pointer-events-none absolute left-full z-50 ml-3 -translate-x-1 rounded-lg bg-ink px-2.5 py-1 text-xs whitespace-nowrap text-white opacity-0 shadow-lg transition group-hover:translate-x-0 group-hover:opacity-100">
      {children}
    </span>
  )
}

function MobileNav() {
  const loc = useLocation()
  const items: NavItem[] = [
    { to: '/app', label: 'Today', icon: LayoutDashboard, end: true },
    { to: '/app/calendar', label: 'Calendar', icon: CalendarDays },
    { to: '/app/projects', label: 'Projects', icon: FolderKanban },
    { to: '/app/reports', label: 'Reports', icon: BarChart3 },
  ]
  return (
    <nav className="dark no-print fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-white/10 bg-rail/95 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
      {items.map(({ to, label, icon: Icon, end }) => {
        const active = isActive(loc.pathname, to, end)
        return (
          <NavLink key={to} to={to} end={end} className={cx('relative flex flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] transition', active ? 'text-white' : 'text-white/50')}>
            {active && <motion.span layoutId="mobile-active" className="brand-fill absolute inset-x-2 -top-1.5 h-0.5 rounded-full" />}
            <Icon className="size-5" />
            {label}
          </NavLink>
        )
      })}
      <div className="flex flex-1 justify-center">
        <ProfileMenu size={30} placement="bottom-end" />
      </div>
    </nav>
  )
}

/** Running-timer chip (like Toggl's sidebar clock): live elapsed time, click to stop or start. */
function TimerChip() {
  const { running, start, stop } = useTimer()
  const { can } = useAuth()
  const now = useTick(!!running)
  if (!running)
    return (
      <button
        onClick={() => (can('member') ? start.mutate({ description: '' }) : undefined)}
        className="group flex w-full items-center gap-2.5 rounded-xl border border-dashed border-line px-3 py-2 text-sm text-muted transition hover:border-brand/50 hover:text-fg"
      >
        <span className="flex size-6 items-center justify-center rounded-full bg-surface-2 transition group-hover:bg-brand group-hover:text-white">
          <Play className="ml-0.5 size-3 fill-current" />
        </span>
        Start tracking
      </button>
    )
  const s = Math.max(0, Math.floor((now - new Date(running.startAt).getTime()) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return (
    <div className="brand-fill flex items-center gap-2.5 rounded-xl px-3 py-2 text-white">
      <span className="live-dot size-2 rounded-full bg-white text-white" />
      <span className="flex-1 truncate font-mono text-sm font-semibold tabular">
        {h}h {m}m {s % 60}s
      </span>
      <button onClick={() => stop.mutate(undefined)} className="flex size-6 items-center justify-center rounded-full bg-white text-ink" aria-label="Stop timer">
        <Square className="size-2.5 fill-current" />
      </button>
    </div>
  )
}

/** Toggl-inspired sidebar: workspace, live timer, sectioned navigation, projects, plan, profile. */
function Sidebar({ onNewProject, onCollapse }: { onNewProject: () => void; onCollapse?: () => void }) {
  const { ws, workspaces, setWsId, can, user } = useAuth()
  const { data: projects = [] } = useProjects()
  const { data: detail } = useWorkspace()
  const loc = useLocation()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 p-3 pb-2">
        <Menu
          align="left"
          placement="bottom-start"
          width={260}
          full
          trigger={
            <button className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1.5 text-left transition hover:bg-surface-2">
              <span className="ink-fill flex size-9 shrink-0 items-center justify-center rounded-md font-display text-sm font-bold">{ws?.name[0]?.toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{ws?.name}</span>
                <span className="flex items-center gap-1.5 text-[11px] text-muted capitalize">
                  {ws && <PlanBadge plan={ws.planId} />} {ws?.role}
                </span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-muted" />
            </button>
          }
        >
          <p className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-wider text-muted uppercase">Workspaces</p>
          {workspaces.map((x) => (
            <MenuItem key={x.id} onClick={() => setWsId(x.id)}>
              <span className="flex-1 truncate">{x.name}</span>
              <PlanBadge plan={x.planId} />
              {x.id === ws?.id && <Check className="size-3.5 text-brand" />}
            </MenuItem>
          ))}
          <MenuDivider />
          <Link to="/app/settings?tab=workspace" className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg">
            <Plus className="size-4" /> New workspace
          </Link>
        </Menu>
        {onCollapse && (
          <IconButton label="Collapse sidebar" onClick={onCollapse}>
            <PanelLeftClose className="size-4" />
          </IconButton>
        )}
      </div>

      <div className="px-3 pb-2">
        <TimerChip />
      </div>

      <nav className="scroll-thin flex-1 overflow-y-auto px-3 pb-3">
        {SECTIONS.map((section) => {
          const items = section.items.filter((i) => !i.admin || user?.isPlatformAdmin)
          return (
            <div key={section.title} className="mt-3">
              <p className="px-2.5 pb-1 text-[10px] font-bold tracking-[0.14em] text-muted uppercase">{section.title}</p>
              {items.map(({ to, label, icon: Icon, end, admin }) => {
                const active = isActive(loc.pathname, to, end)
                return (
                  <NavLink key={to} to={to} end={end} className={cx('relative flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm font-medium transition', active ? 'text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
                    {active && <motion.span layoutId="side-active" transition={{ type: 'spring', stiffness: 500, damping: 38 }} className="absolute inset-0 rounded-md bg-surface-2" />}
                    {active && <motion.span layoutId="side-bar" className="brand-fill absolute top-1.5 bottom-1.5 left-0 w-1 rounded-full" />}
                    <Icon className={cx('relative size-[18px]', admin && 'text-warning')} />
                    <span className="relative">{label}</span>
                  </NavLink>
                )
              })}
              {section.title === 'Plan' && (
                <div className="mt-1 ml-3 border-l border-line pl-2">
                  {projects.map((p) => {
                    const href = p.firstBoardId ? `/app/boards/${p.firstBoardId}` : '/app/projects'
                    const active = loc.pathname === href
                    return (
                      <Link key={p.id} to={href} className={cx('group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] transition hover:bg-surface-2', active ? 'font-semibold text-fg' : 'text-muted hover:text-fg')}>
                        <span className="size-2 shrink-0 rounded-full transition group-hover:scale-125" style={{ background: ink(p.color) }} />
                        <span className="flex-1 truncate">{p.name}</span>
                        {p.openTasks > 0 && <span className="text-[10px] text-muted">{p.openTasks}</span>}
                      </Link>
                    )
                  })}
                  {can('member') && (
                    <button onClick={onNewProject} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] text-muted transition hover:bg-surface-2 hover:text-brand">
                      <Plus className="size-3.5" /> New project
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {detail && detail.plan.id === 'free' && (
        <Link to="/app/billing" className="group relative mx-3 mb-2 overflow-hidden rounded-[var(--radius-card)] border border-brand/25 bg-brand/[0.04] p-3.5 transition hover:border-brand/50">
          <div className="relative space-y-2 text-[11px] text-muted">
            <UsageRow label="Projects" used={detail.usage.projects} max={detail.plan.maxProjects} />
            <UsageRow label="Members" used={detail.usage.members} max={detail.plan.maxMembers} />
          </div>
          <p className="relative mt-2.5 text-xs font-semibold text-brand underline decoration-brand/40 underline-offset-4 group-hover:decoration-brand">Upgrade for unlimited</p>
        </Link>
      )}

      {user && (
        <div className="border-t border-line p-2">
          <ProfileMenu
            full
            placement="right-up"
            trigger={
              <button aria-label="Account menu" className="flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition hover:bg-surface-2">
                <span className="relative">
                  <Avatar name={user.name} color={user.avatarColor} src={user.avatarUrl} size={34} />
                  <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface bg-success" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{user.name}</span>
                  <span className="block truncate text-[11px] text-muted">{user.email}</span>
                </span>
                <Settings className="size-4 text-muted" />
              </button>
            }
          />
        </div>
      )}
    </div>
  )
}

function UsageRow({ label, used, max }: { label: string; used: number; max: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between">
        <span>{label}</span>
        <span className="font-mono">
          {used}/{limitLabel(max)}
        </span>
      </div>
      {/* Brand color normally; amber once the plan limit is close. */}
      <Progress value={max < 0 ? 0.08 : used / max} color={max > 0 && used / max >= 0.8 ? 'var(--warning)' : undefined} />
    </div>
  )
}
