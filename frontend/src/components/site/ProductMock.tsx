import { useEffect, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion'
import { BarChart3, CalendarDays, CheckCircle2, CircleDollarSign, FolderKanban, LayoutDashboard, Play, Square, Timer } from 'lucide-react'

const TASKS = [
  { id: 1, title: 'Homepage hero', color: 'var(--brand)', est: 0.7 },
  { id: 2, title: 'Pricing table', color: '#d4d4d4', est: 0.45 },
  { id: 3, title: 'Onboarding flow', color: '#8a8a8a', est: 0.9 },
  { id: 4, title: 'API rate limits', color: '#d4d4d4', est: 0.3 },
  { id: 5, title: 'Dark mode', color: '#8a8a8a', est: 0.6 },
  { id: 6, title: 'Invoice export', color: 'var(--brand)', est: 0.8 },
]
const COLS = ['To do', 'Doing', 'Done'] as const
const DESCRIPTIONS = ['Designing the homepage hero', 'Client call with Acme', 'Reviewing pull requests', 'Writing the onboarding copy']

function clock(s: number) {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/**
 * A self-running miniature of the app for the homepage: the timer ticks, cards flow
 * across the board and the Day Ring fills. Pure decoration; no data or API calls.
 */
export function ProductMock() {
  const [secs, setSecs] = useState(1 * 3600 + 24 * 60 + 8)
  const [cols, setCols] = useState<Record<string, number[]>>({ 'To do': [4, 5, 6], Doing: [2, 3], Done: [1] })
  const [desc, setDesc] = useState(0)
  const [burst, setBurst] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [])

  // Every few seconds: move the first "Doing" card to Done and pull the next one in.
  useEffect(() => {
    const t = setInterval(() => {
      setCols((c) => {
        const todo = [...c['To do']]
        const doing = [...c.Doing]
        const done = [...c.Done]
        if (!doing.length) return { 'To do': [4, 5, 6], Doing: [2, 3], Done: [1] }
        done.unshift(doing.shift()!)
        if (todo.length) doing.push(todo.shift()!)
        if (done.length > 4) return { 'To do': [4, 5, 6], Doing: [2, 3], Done: [1] }
        return { 'To do': todo, Doing: doing, Done: done }
      })
      setDesc((d) => (d + 1) % DESCRIPTIONS.length)
      setBurst((b) => b + 1)
    }, 3200)
    return () => clearInterval(t)
  }, [])

  const ringPct = Math.min(0.92, 0.35 + ((secs % 600) / 600) * 0.5)
  const R = 34
  const C = 2 * Math.PI * R

  return (
    <div className="relative">
      <div className="relative overflow-hidden rounded-xl border border-white/15 bg-[#0a0a0a] shadow-[0_40px_100px_-40px_rgb(0_0_0/0.9)]">
        {/* Window chrome */}
        <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="mx-auto rounded-md bg-white/5 px-3 py-0.5 text-[10px] text-white/40">app.timetracker.app/today</span>
        </div>
        <div className="flex">
          {/* Rail */}
          <div className="hidden w-12 shrink-0 flex-col items-center gap-2 border-r border-white/10 py-3 sm:flex">
            {[LayoutDashboard, CalendarDays, Timer, BarChart3, FolderKanban].map((Icon, i) => (
              <span key={i} className={`flex size-8 items-center justify-center rounded-lg ${i === 0 ? 'brand-fill text-white' : 'text-white/35'}`}>
                <Icon className="size-4" />
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            {/* Pulse bar */}
            <div className="brand-fill flex items-center gap-2 px-3 py-2.5 text-white sm:px-4">
              <span className="live-dot size-2 shrink-0 rounded-full bg-white text-white" />
              <div className="min-w-0 flex-1">
                <AnimatePresence mode="wait">
                  <motion.p key={desc} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="truncate text-xs font-semibold sm:text-sm">
                    {DESCRIPTIONS[desc]}
                  </motion.p>
                </AnimatePresence>
                <p className="text-[10px] text-white/75">Website Redesign · Acme Corp</p>
              </div>
              <span className="font-mono text-sm font-semibold tabular sm:text-lg">{clock(secs)}</span>
              <span className="flex size-7 items-center justify-center rounded-full bg-white text-ink">
                <Square className="size-2.5 fill-current" />
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-[1fr_150px] sm:p-4">
              {/* Board */}
              <LayoutGroup>
                <div className="grid grid-cols-3 gap-2">
                  {COLS.map((c) => (
                    <div key={c} className="min-h-[188px] rounded-xl bg-white/[0.04] p-1.5">
                      <p className="mb-1.5 flex items-center justify-between px-1 text-[9px] font-semibold tracking-wider text-white/45 uppercase">
                        {c} <span className="rounded bg-white/10 px-1">{cols[c].length}</span>
                      </p>
                      <div className="space-y-1.5">
                        {cols[c].map((id) => {
                          const t = TASKS.find((x) => x.id === id)!
                          const done = c === 'Done'
                          return (
                            <motion.div
                              layout
                              layoutId={`card-${id}`}
                              key={id}
                              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                              className={`relative overflow-hidden rounded-lg border bg-white/[0.07] p-1.5 pl-2.5 ${c === 'Doing' && cols.Doing[0] === id ? 'border-white/40' : 'border-white/5'}`}
                            >
                              <span className="absolute inset-y-0 left-0 w-0.5" style={{ background: t.color }} />
                              <p className={`truncate text-[10px] font-medium ${done ? 'text-white/45 line-through' : 'text-white/90'}`}>{t.title}</p>
                              <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-white/10">
                                <motion.div className="h-full rounded-full" style={{ background: t.color }} initial={false} animate={{ width: `${done ? 100 : t.est * 100}%` }} transition={{ duration: 0.8 }} />
                              </div>
                              {c === 'Doing' && cols.Doing[0] === id && (
                                <span className="absolute top-1 right-1 flex size-3 items-center justify-center rounded-full bg-white text-ink">
                                  <Play className="ml-px size-1.5 fill-current" />
                                </span>
                              )}
                            </motion.div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </LayoutGroup>
              {/* Day ring + stats */}
              <div className="hidden flex-col gap-2 sm:flex">
                <div className="flex flex-col items-center rounded-xl bg-white/[0.04] p-2">
                  <svg viewBox="0 0 90 90" className="size-[92px] -rotate-90">
                    <circle cx="45" cy="45" r={R} fill="none" stroke="rgb(255 255 255 / 0.08)" strokeWidth="9" />
                    <circle cx="45" cy="45" r={R} fill="none" stroke="var(--brand)" strokeWidth="9" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - ringPct)} style={{ transition: 'stroke-dashoffset 1s linear' }} />
                  </svg>
                  <p className="-mt-[60px] mb-[34px] font-display text-sm font-bold text-white">{Math.round(ringPct * 8 * 10) / 10}h</p>
                  <p className="text-[9px] text-white/45">tracked today</p>
                </div>
                <div className="rounded-xl bg-white/[0.04] p-2">
                  <p className="text-[9px] text-white/45">Billable this week</p>
                  <p className="font-display text-base font-bold text-white">${(2480 + Math.floor(secs / 30)).toLocaleString()}</p>
                  <div className="mt-1 flex h-7 items-end gap-0.5">
                    {[0.5, 0.8, 0.65, 1, 0.4, 0.2, 0.1].map((h, i) => (
                      <span key={i} className={`flex-1 rounded-sm ${i === 3 ? 'brand-fill' : 'bg-white/15'}`} style={{ height: `${h * 100}%` }} />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Floating cards */}
      <motion.div
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.8 }}
        className="absolute -bottom-6 -left-4 hidden items-center gap-2.5 rounded-lg border border-white/15 bg-white p-3 pr-4 text-ink shadow-2xl sm:flex"
      >
        <span className="flex size-9 items-center justify-center rounded-lg bg-ink text-white">
          <CircleDollarSign className="size-5" />
        </span>
        <span>
          <span className="block text-[11px] text-[#666666]">Invoice ready</span>
          <span className="block font-display text-sm font-bold">Acme Corp · $2,480</span>
        </span>
      </motion.div>
      <motion.div
        initial={{ opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 1.1 }}
        className="absolute -top-5 -right-3 hidden items-center gap-2 rounded-lg border border-white/15 bg-white p-2.5 pr-3.5 text-ink shadow-2xl sm:flex"
      >
        <AnimatePresence mode="wait">
          <motion.span key={burst} initial={{ scale: 0.4, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} className="brand-fill flex size-8 items-center justify-center rounded-xl text-white">
            <CheckCircle2 className="size-4" />
          </motion.span>
        </AnimatePresence>
        <span className="text-xs font-semibold">Task moved to Done</span>
      </motion.div>
    </div>
  )
}
