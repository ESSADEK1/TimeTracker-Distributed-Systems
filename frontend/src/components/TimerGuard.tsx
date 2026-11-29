import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Coffee, Keyboard } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useTick, useTimer } from '../lib/hooks'
import { clock, dur, time } from '../lib/format'
import { Button, Kbd, Modal } from './ui'

const SHORTCUTS: [string, string][] = [
  ['S', 'Start or stop the timer'],
  ['N', 'Focus "What are you working on?"'],
  ['Ctrl K', 'Command palette'],
  ['G then T', 'Go to Today'],
  ['G then P', 'Go to Projects'],
  ['G then S', 'Go to Timesheet'],
  ['G then C', 'Go to Calendar'],
  ['G then R', 'Go to Reports'],
  ['?', 'Show this help'],
]

function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  return !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
}

/**
 * Background timer behaviour: idle detection, live clock in the tab title,
 * keyboard shortcuts, and desktop notifications.
 */
export function TimerGuard() {
  const { prefs } = useAuth()
  const { running, start, stop } = useTimer()
  const nav = useNavigate()
  const [help, setHelp] = useState(false)
  const [idleSince, setIdleSince] = useState<Date | null>(null)
  const lastActive = useRef(Date.now())
  const now = useTick(!!running && prefs.timerInTitle)

  // Live clock in the browser tab.
  useEffect(() => {
    if (running && prefs.timerInTitle) {
      const s = (now - new Date(running.startAt).getTime()) / 1000
      document.title = `▶ ${clock(s)} · ${running.description || running.taskTitle || running.projectName || 'Tracking'}`
    } else document.title = 'TimeTracker'
  }, [now, running, prefs.timerInTitle])

  // Idle detection: if no activity for N minutes while a timer runs, ask on return.
  useEffect(() => {
    if (!running || !prefs.idleMinutes) return
    const limit = prefs.idleMinutes * 60_000
    const onActivity = () => {
      const t = Date.now()
      if (t - lastActive.current > limit && !idleSince) setIdleSince(new Date(lastActive.current))
      lastActive.current = t
    }
    const onVisible = () => document.visibilityState === 'visible' && onActivity()
    lastActive.current = Date.now()
    const evs = ['mousemove', 'keydown', 'pointerdown', 'wheel', 'touchstart'] as const
    evs.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      evs.forEach((e) => window.removeEventListener(e, onActivity))
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [running, prefs.idleMinutes, idleSince])

  useEffect(() => {
    if (!running) setIdleSince(null)
  }, [running])

  // Keyboard shortcuts.
  useEffect(() => {
    if (!prefs.shortcuts) return
    let g = 0
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e)) return
      const k = e.key.toLowerCase()
      if (Date.now() - g < 900) {
        g = 0
        const to = { t: '/app', p: '/app/projects', s: '/app/track', c: '/app/calendar', r: '/app/reports' }[k]
        if (to) (e.preventDefault(), nav(to))
        return
      }
      if (k === 'g') g = Date.now()
      else if (k === 's') {
        e.preventDefault()
        if (running) stop.mutate(undefined)
        else start.mutate({ description: '' })
      } else if (k === 'n') {
        e.preventDefault()
        window.dispatchEvent(new Event('tt:focus-timer'))
      } else if (e.key === '?') setHelp(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prefs.shortcuts, running, start, stop, nav])

  useEffect(() => {
    const open = () => setHelp(true)
    window.addEventListener('tt:shortcuts', open)
    return () => window.removeEventListener('tt:shortcuts', open)
  }, [])

  const idleFor = idleSince ? (Date.now() - idleSince.getTime()) / 1000 : 0

  return (
    <>
      <Modal
        open={!!idleSince && !!running}
        onClose={() => setIdleSince(null)}
        title={
          <span className="flex items-center gap-2">
            <Coffee className="size-5 text-warning" /> Welcome back!
          </span>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setIdleSince(null)}>
              Keep all time
            </Button>
            <Button
              onClick={() => {
                stop.mutate(idleSince!)
                setIdleSince(null)
              }}
            >
              Discard idle & stop
            </Button>
            <Button
              variant="pulse"
              onClick={() => {
                const r = running!
                stop.mutate(idleSince!, { onSuccess: () => start.mutate({ description: r.description, projectId: r.projectId, taskId: r.taskId, billable: r.billable, tags: r.tags }) })
                setIdleSince(null)
              }}
            >
              Discard idle & continue
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          You've been away since <b className="text-fg">{idleSince && time(idleSince)}</b> ({dur(idleFor)}) while the timer for{' '}
          <b className="text-fg">{running?.description || running?.taskTitle || 'your work'}</b> kept running. What should happen to that time?
        </p>
      </Modal>
      <Modal
        open={help}
        onClose={() => setHelp(false)}
        title={
          <span className="flex items-center gap-2">
            <Keyboard className="size-5 text-brand" /> Keyboard shortcuts
          </span>
        }
      >
        <div className="divide-y divide-line">
          {SHORTCUTS.map(([k, label]) => (
            <div key={k} className="flex items-center justify-between py-2.5 text-sm">
              <span>{label}</span>
              <span className="flex gap-1">
                {k.split(' then ').map((p, i) => (
                  <span key={i} className="flex items-center gap-1">
                    {i > 0 && <span className="text-xs text-muted">then</span>}
                    <Kbd>{p}</Kbd>
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
        {!prefs.shortcuts && <p className="mt-3 text-xs text-warning">Shortcuts are turned off. Enable them in Settings → Preferences.</p>}
      </Modal>
    </>
  )
}
