import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { BarChart3, CalendarDays, CreditCard, FolderKanban, LayoutDashboard, Play, Settings, ShieldCheck, Square, SquareCheck, Timer, Users } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useTimer } from '../lib/hooks'
import { cx } from './ui'
import { ink } from '../lib/format'

interface Hit {
  type: 'project' | 'task'
  id: number
  title: string
  subtitle: string
  color: string
  boardId?: number
}

interface Action {
  id: string
  label: string
  hint?: string
  icon: React.ReactNode
  color?: string
  run: () => void
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const { w, wsId, user, workspaces, setWsId } = useAuth()
  const { running, start, stop } = useTimer()
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [idx, setIdx] = useState(0)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 150)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => {
    if (open) {
      setQ('')
      setIdx(0)
    }
  }, [open])

  const search = useQuery({
    queryKey: ['ws', wsId, 'search', debounced],
    queryFn: () => api<{ results: Hit[] }>(w(`/search?q=${encodeURIComponent(debounced)}`)).then((r) => r.results),
    enabled: open && debounced.trim().length > 0,
  })

  const actions = useMemo<Action[]>(() => {
    const go = (path: string) => () => nav(path)
    const base: Action[] = [
      running
        ? { id: 'stop', label: 'Stop the running timer', icon: <Square className="size-4" />, run: () => stop.mutate() }
        : { id: 'start', label: q ? `Start timer: "${q}"` : 'Start a timer', icon: <Play className="size-4" />, run: () => start.mutate({ description: q }) },
      { id: 'today', label: 'Go to Today', icon: <LayoutDashboard className="size-4" />, run: go('/app') },
      { id: 'projects', label: 'Go to Projects', icon: <FolderKanban className="size-4" />, run: go('/app/projects') },
      { id: 'track', label: 'Go to Timesheet', icon: <Timer className="size-4" />, run: go('/app/track') },
      { id: 'cal', label: 'Go to Calendar', icon: <CalendarDays className="size-4" />, run: go('/app/calendar') },
      { id: 'reports', label: 'Go to Reports', icon: <BarChart3 className="size-4" />, run: go('/app/reports') },
      { id: 'team', label: 'Go to Team', icon: <Users className="size-4" />, run: go('/app/team') },
      { id: 'billing', label: 'Plans & billing', icon: <CreditCard className="size-4" />, run: go('/app/billing') },
      { id: 'settings', label: 'Settings', icon: <Settings className="size-4" />, run: go('/app/settings') },
    ]
    if (user?.isPlatformAdmin) base.push({ id: 'admin', label: 'Platform admin', icon: <ShieldCheck className="size-4" />, run: go('/app/admin') })
    for (const ws of workspaces) {
      if (ws.id !== wsId) base.push({ id: `ws${ws.id}`, label: `Switch to workspace: ${ws.name}`, icon: <span className="size-4 rounded bg-surface-2" />, run: () => setWsId(ws.id) })
    }
    const hits: Action[] = (search.data ?? []).flatMap((h) => {
      const openIt: Action = {
        id: `${h.type}${h.id}`,
        label: h.title,
        hint: h.subtitle,
        color: ink(h.color),
        icon: h.type === 'task' ? <SquareCheck className="size-4" /> : <FolderKanban className="size-4" />,
        run: () => h.boardId && nav(`/app/boards/${h.boardId}${h.type === 'task' ? `?task=${h.id}` : ''}`),
      }
      return h.type === 'task'
        ? [openIt, { id: `start${h.id}`, label: `Track time on "${h.title}"`, hint: h.subtitle, color: ink(h.color), icon: <Play className="size-4" />, run: () => start.mutate({ taskId: h.id }) }]
        : [openIt]
    })
    const needle = q.toLowerCase()
    const filtered = needle ? base.filter((a) => a.id === 'start' || a.label.toLowerCase().includes(needle)) : base
    return [...hits, ...filtered]
  }, [q, search.data, running, workspaces, wsId, user, nav, start, stop, setWsId])

  useEffect(() => setIdx(0), [actions.length])

  const run = (a: Action) => {
    a.run()
    onClose()
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            initial={{ y: -12, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
          >
            <div className="brand-fill h-0.5" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') (e.preventDefault(), setIdx((i) => Math.min(actions.length - 1, i + 1)))
                if (e.key === 'ArrowUp') (e.preventDefault(), setIdx((i) => Math.max(0, i - 1)))
                if (e.key === 'Enter' && actions[idx]) run(actions[idx])
                if (e.key === 'Escape') onClose()
              }}
              placeholder="Search tasks & projects, start a timer, jump anywhere…"
              className="h-14 w-full border-b border-line bg-transparent px-5 text-[15px] outline-none placeholder:text-muted"
            />
            <div className="scroll-thin max-h-[52vh] overflow-y-auto p-1.5">
              {actions.map((a, i) => (
                <button
                  key={a.id}
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => run(a)}
                  className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm', i === idx && 'bg-surface-2')}
                >
                  <span className="flex size-7 items-center justify-center rounded-lg bg-surface-2 text-muted" style={a.color ? { color: a.color } : undefined}>
                    {a.icon}
                  </span>
                  <span className="flex-1 truncate">{a.label}</span>
                  {a.hint && <span className="truncate text-xs text-muted">{a.hint}</span>}
                </button>
              ))}
              {actions.length === 0 && <p className="p-6 text-center text-sm text-muted">Nothing matches "{q}"</p>}
            </div>
            <div className="flex gap-4 border-t border-line px-4 py-2 text-[11px] text-muted">
              <span>↑↓ navigate</span>
              <span>↵ run</span>
              <span>esc close</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
