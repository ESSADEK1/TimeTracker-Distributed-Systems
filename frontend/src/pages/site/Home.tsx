import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, animate, motion, useInView, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion'
import { ArrowDown, ArrowRight, ChevronDown, Pause, Play } from 'lucide-react'
import { api } from '../../lib/api'
import type { Plan } from '../../lib/types'
import { PlanCards } from '../../components/PlanCards'
import { Eyebrow, Reveal, SectionTitle, SiteLayout } from '../../components/site/SiteLayout'
import { Button, cx } from '../../components/ui'

const ease = [0.22, 0.7, 0.2, 1] as const

// Three projects in the three colors of the brand: the accent, ink and a mid gray.
// `ink` is the text color that reads on top of each fill.
const PROJECTS = [
  { name: 'Website', color: 'var(--brand)', ink: '#ffffff' },
  { name: 'Mobile app', color: 'var(--text)', ink: 'var(--bg)' },
  { name: 'Admin', color: '#737373', ink: '#ffffff' },
]

const clock = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

/** A hand-drawn style underline that draws itself in. */
function Scribble({ delay = 0.6 }: { delay?: number }) {
  return (
    <svg viewBox="0 0 300 24" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-[0.32em] w-full text-brand" aria-hidden>
      <motion.path
        d="M3 15 C 60 6, 120 4, 170 9 S 260 18, 297 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ delay, duration: 0.9, ease: 'easeInOut' }}
      />
    </svg>
  )
}

/** The real timer, kept in memory, so visitors can try it without signing up. */
function HeroTimer() {
  const [running, setRunning] = useState<number | null>(null)
  const [desc, setDesc] = useState('')
  const [project, setProject] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [entries, setEntries] = useState([
    { id: 2, desc: 'Pricing page, second pass', project: 0, secs: 52 * 60 },
    { id: 1, desc: 'Standup', project: 2, secs: 15 * 60 },
  ])
  useEffect(() => {
    if (running === null) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [running])
  const elapsed = running !== null ? Math.floor((now - running) / 1000) : 0
  const toggle = () => {
    if (running === null) {
      setRunning(Date.now())
      setNow(Date.now())
      return
    }
    setEntries((e) => [{ id: Date.now(), desc: desc.trim() || 'Untitled', project, secs: Math.max(1, elapsed) }, ...e].slice(0, 4))
    setRunning(null)
    setDesc('')
  }
  const total = entries.reduce((a, e) => a + e.secs, 0) + elapsed
  const on = running !== null

  return (
    <div id="try" className="relative">
      {/* the sheet of paper underneath */}
      <div className="absolute inset-0 translate-x-3 translate-y-3 rotate-[1.5deg] rounded-xl border border-line bg-surface-2" aria-hidden />
      <div className="relative rounded-xl border border-line bg-surface p-5 shadow-[0_20px_50px_-30px_rgb(0_0_0/0.45)]">
        <div className="flex items-center justify-between text-xs text-muted">
          <span className="font-semibold tracking-[0.14em] uppercase">Today</span>
          <span className="font-mono tabular">{clock(total)}</span>
        </div>

        <div className={cx('mt-3 flex items-center gap-2 rounded-lg border p-1.5 pl-3 transition-colors', on ? 'border-brand bg-brand/[0.06]' : 'border-line bg-bg')}>
          <input
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && toggle()}
            placeholder="What are you working on?"
            aria-label="What are you working on?"
            className="h-10 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted/80"
          />
          <span className={cx('font-mono text-lg font-semibold tabular', on ? 'text-brand' : 'text-muted')}>{clock(elapsed)}</span>
          <motion.button
            whileTap={{ scale: 0.92 }}
            onClick={toggle}
            className={cx('flex size-10 items-center justify-center rounded-md text-white transition-colors', on ? 'bg-ink dark:bg-white dark:text-ink' : 'bg-brand')}
            aria-label={on ? 'Stop the demo timer' : 'Start the demo timer'}
          >
            {on ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
          </motion.button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {PROJECTS.map((p, i) => (
            <button
              key={p.name}
              onClick={() => setProject(i)}
              className={cx('flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition', project === i ? 'border-fg/30 bg-surface-2 text-fg' : 'border-transparent text-muted hover:text-fg')}
            >
              <span className="size-2 rounded-full" style={{ background: p.color }} /> {p.name}
            </button>
          ))}
        </div>

        <ul className="mt-4 divide-y divide-line border-t border-line">
          <AnimatePresence initial={false}>
            {entries.map((e) => (
              <motion.li key={e.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.35, ease }} className="overflow-hidden">
                <div className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="h-5 w-[3px] rounded-full" style={{ background: PROJECTS[e.project].color }} />
                  <span className="min-w-0 flex-1 truncate">{e.desc}</span>
                  <span className="hidden text-xs text-muted sm:inline">{PROJECTS[e.project].name}</span>
                  <span className="font-mono text-xs tabular">{clock(e.secs)}</span>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        <p className="mt-3 text-xs text-muted">This one is a demo and forgets everything when you leave the page.</p>
      </div>
    </div>
  )
}

function Hero() {
  const nav = useNavigate()
  const reduce = useReducedMotion()
  const up = (d: number) => (reduce ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { delay: d, duration: 0.7, ease } })
  return (
    <section className="relative -mt-16 overflow-hidden pt-16">
      <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-14 pb-20 sm:pt-20 lg:grid-cols-[1.15fr_1fr] lg:pb-28">
        <div>
          <motion.p {...up(0)} className="flex items-center gap-2 text-sm text-muted">
            <span className="size-1.5 rounded-full bg-brand" /> Boards and time tracking, in one place
          </motion.p>
          <motion.h1 {...up(0.06)} className="mt-6 font-display text-[44px] leading-[1.02] font-semibold tracking-tight sm:text-6xl lg:text-[76px]">
            Know where your{' '}
            <span className="relative inline-block">
              <span className="display-italic text-brand">week</span>
              <Scribble />
            </span>{' '}
            went.
          </motion.h1>
          <motion.p {...up(0.14)} className="mt-7 max-w-xl text-lg leading-relaxed text-muted">
            Plan work on boards, press play on the card you're doing, and the hours land in the right place. At the end of the month the report is already written.
          </motion.p>
          <motion.div {...up(0.22)} className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button variant="primary" size="lg" onClick={() => nav('/register')}>
              Start for free <ArrowRight className="size-4" />
            </Button>
            <a href="#day" className="group inline-flex items-center gap-2 text-sm font-medium text-fg">
              See a day in it <ArrowDown className="size-4 transition group-hover:translate-y-0.5" />
            </a>
          </motion.div>
          <motion.p {...up(0.3)} className="mt-8 text-sm text-muted">
            Free for teams up to 5. No card, no trial clock.
          </motion.p>
        </div>
        <motion.div initial={reduce ? false : { opacity: 0, y: 30, rotate: -1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: 0.25, duration: 0.9, ease }}>
          <HeroTimer />
        </motion.div>
      </div>
    </section>
  )
}

/* ---------------------------------------------------------------------------
   "A day in it": a scroll-driven timeline. As the section scrolls past, a
   playhead walks from 8:00 to 18:00 and the day's blocks fill in behind it.
--------------------------------------------------------------------------- */
const DAY_START = 8
const DAY_END = 18
const BLOCKS = [
  { from: 8.75, to: 9, label: 'Standup', project: 2 },
  { from: 9, to: 11.25, label: 'Homepage hero', project: 0 },
  { from: 11.5, to: 12.25, label: 'Client call', project: 1 },
  { from: 13.25, to: 15.5, label: 'Offline sync', project: 1 },
  { from: 15.75, to: 16.5, label: 'Review', project: 0 },
  { from: 16.5, to: 17.25, label: 'Invoices', project: 2 },
]
const pct = (h: number) => ((h - DAY_START) / (DAY_END - DAY_START)) * 100
const hourLabel = (h: number) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`

function DayTimeline() {
  const ref = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  // Starts as the timeline comes up from the bottom, done once the section reaches the top.
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.65', 'start 0'] })
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30, mass: 0.4 })
  const hour = useTransform(progress, [0, 1], [DAY_START, DAY_END])
  const left = useTransform(hour, (v) => `${pct(reduce ? DAY_END : v)}%`)
  const [live, setLive] = useState(DAY_START)
  useMotionValueEvent(hour, 'change', (v) => setLive(v))
  const h = reduce ? DAY_END : live

  const tracked = BLOCKS.reduce((a, b) => a + Math.max(0, Math.min(h, b.to) - b.from), 0)
  const byProject = PROJECTS.map((p, i) => ({ ...p, hours: BLOCKS.filter((b) => b.project === i).reduce((a, b) => a + Math.max(0, Math.min(h, b.to) - b.from), 0) }))
  const current = BLOCKS.find((b) => h >= b.from && h < b.to)

  return (
    <section id="day" className="border-y border-line bg-surface">
      <div ref={ref} className="mx-auto max-w-6xl px-5 py-24">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:items-end">
          <div>
            <Eyebrow>A day in it</Eyebrow>
            <h2 className="mt-4 font-display text-4xl leading-[1.08] font-semibold sm:text-5xl">
              Tuesday, <span className="display-italic">as it happened.</span>
            </h2>
          </div>
          <p className="text-lg text-muted lg:pb-1.5">
            Scroll and watch it fill in. Every block is a timer someone started from a card. Nobody typed hours into anything.
          </p>
        </div>

        <div className="mt-14">
          <div className="flex justify-between font-mono text-[11px] text-muted">
            {Array.from({ length: DAY_END - DAY_START + 1 }, (_, i) => (
              <span key={i} className={cx(i % 2 === 1 && 'hidden sm:inline')}>{DAY_START + i}:00</span>
            ))}
          </div>
          <div className="relative mt-2 h-24 rounded-lg border border-line bg-bg sm:h-28">
            {Array.from({ length: DAY_END - DAY_START - 1 }, (_, i) => (
              <span key={i} className="absolute inset-y-0 border-l border-dashed border-line" style={{ left: `${pct(DAY_START + i + 1)}%` }} />
            ))}
            {BLOCKS.map((b) => {
              const fill = Math.max(0, Math.min(1, (h - b.from) / (b.to - b.from)))
              return (
                <div key={b.label} className="absolute top-3 bottom-3 overflow-hidden rounded-md" style={{ left: `${pct(b.from)}%`, width: `${pct(b.to) - pct(b.from)}%` }}>
                  <div className="absolute inset-0 rounded-md border border-dashed border-line" />
                  <div className="absolute inset-y-0 left-0 rounded-md" style={{ width: `${fill * 100}%`, background: PROJECTS[b.project].color }} />
                  {b.to - b.from >= 0.5 && <span className={cx('relative hidden truncate px-2 pt-1.5 text-xs font-medium transition-colors md:block', fill <= 0.5 && 'text-muted')} style={fill > 0.5 ? { color: PROJECTS[b.project].ink } : undefined}>{b.label}</span>}
                </div>
              )
            })}
            <motion.div className="absolute -top-2 -bottom-2 w-px bg-fg" style={{ left }}>
              <span className="absolute -top-1 -left-1 size-2 rounded-full bg-fg" />
            </motion.div>
          </div>

          <div className="mt-8 grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center">
            <div className="flex items-baseline gap-4">
              <p className="font-display text-6xl font-semibold tabular">{tracked.toFixed(1)}h</p>
              <p className="text-sm text-muted">
                tracked by {hourLabel(h)}
                <br />
                <span className="text-fg">{current ? `now: ${current.label}` : h >= DAY_END - 0.05 ? 'done for the day' : 'between things'}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-x-8 gap-y-3 sm:justify-end">
              {byProject.map((p) => (
                <div key={p.name} className="min-w-[110px]">
                  <p className="flex items-center gap-2 text-sm text-muted">
                    <span className="size-2 rounded-full" style={{ background: p.color }} /> {p.name}
                  </p>
                  <p className="mt-0.5 font-mono text-lg tabular">{p.hours.toFixed(2)}h</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------- Feature rows ------------------------------ */

function Row({ n, title, body, children, flip }: { n: string; title: ReactNode; body: string; children: ReactNode; flip?: boolean }) {
  return (
    <div className="grid items-center gap-10 border-t border-line py-16 first:border-t-0 lg:grid-cols-2 lg:gap-20">
      <Reveal className={cx(flip && 'lg:order-2')}>
        <p className="font-mono text-sm text-brand">{n}</p>
        <h3 className="mt-3 font-display text-3xl leading-tight font-semibold sm:text-4xl">{title}</h3>
        <p className="mt-4 max-w-md text-lg leading-relaxed text-muted">{body}</p>
      </Reveal>
      <Reveal delay={0.1} className={cx(flip && 'lg:order-1')}>
        {children}
      </Reveal>
    </div>
  )
}

function BoardSketch() {
  const cols = [
    { name: 'To do', cards: [['Pricing page layout', 0, 0], ['Responsive nav', 0, 0]] },
    { name: 'In progress', cards: [['Design tokens', 0.62, 1], ['Onboarding flow', 0.35, 0]] },
    { name: 'Done', cards: [['Site audit', 1, 0]] },
  ] as const
  return (
    <div className="grid grid-cols-3 gap-3 rounded-xl border border-line bg-surface-2 p-3">
      {cols.map((c, ci) => (
        <div key={c.name}>
          <p className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{c.name}</p>
          <div className="space-y-2">
            {c.cards.map(([t, done, live], i) => (
              <motion.div key={t} initial={{ opacity: 0, y: 8 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: 0.15 + (ci * 2 + i) * 0.08, ease }} className="rounded-lg border border-line bg-surface p-2.5 shadow-sm">
                <p className="text-xs leading-snug font-medium">{t}</p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <motion.div className="h-full rounded-full bg-brand" initial={{ width: 0 }} whileInView={{ width: `${done * 100}%` }} viewport={{ once: true }} transition={{ delay: 0.5 + i * 0.1, duration: 1.1, ease }} />
                  </div>
                  {live ? <span className="live-dot size-1.5 rounded-full bg-brand text-brand" /> : null}
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function CalendarSketch() {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  const blocks = [
    [0, 10, 30, 0], [0, 50, 25, 1], [1, 15, 45, 0], [2, 5, 20, 2], [2, 40, 35, 1], [3, 20, 40, 0], [4, 10, 25, 2],
  ]
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <div className="grid grid-cols-5 gap-2">
        {days.map((d, di) => (
          <div key={d}>
            <p className="mb-2 text-center text-[11px] font-semibold text-muted">{d}</p>
            <div className="ruled relative h-52 rounded-md bg-bg">
              {blocks.filter((b) => b[0] === di).map(([, top, height, p], i) => (
                <motion.div
                  key={i}
                  className="absolute inset-x-1 rounded border-l-[3px] px-1 py-0.5"
                  style={{ top: `${top}%`, borderColor: PROJECTS[p].color, background: `color-mix(in oklab, ${PROJECTS[p].color} 14%, transparent)` }}
                  initial={{ height: 0, opacity: 0 }}
                  whileInView={{ height: `${height}%`, opacity: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.2 + (di + i) * 0.09, duration: 0.6, ease }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function CountUp({ to, prefix = '', decimals = 0 }: { to: number; prefix?: string; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: '-80px' })
  const [v, setV] = useState(0)
  useEffect(() => {
    if (!inView) return
    const c = animate(0, to, { duration: 1.4, ease: 'easeOut', onUpdate: setV })
    return () => c.stop()
  }, [inView, to])
  return (
    <span ref={ref} className="tabular">
      {prefix}
      {v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
    </span>
  )
}

function InvoiceSketch() {
  const lines = [
    ['Website Redesign', 31.5, 85],
    ['Brand Refresh', 12.25, 70],
    ['Mobile App v2', 18, 95],
  ] as const
  const total = lines.reduce((a, [, h, r]) => a + h * r, 0)
  return (
    <div className="rounded-xl border border-line bg-surface p-6 shadow-[0_20px_50px_-35px_rgb(0_0_0/0.5)]">
      <div className="flex items-start justify-between">
        <div>
          <p className="font-display text-xl font-semibold">Acme Corp</p>
          <p className="text-xs text-muted">October, billable time</p>
        </div>
        <span className="rounded border border-success/40 px-2 py-0.5 text-[11px] font-semibold text-success">Ready to send</span>
      </div>
      <table className="mt-5 w-full text-sm">
        <tbody>
          {lines.map(([name, h, r], i) => (
            <motion.tr key={name} initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ delay: 0.15 * i }} className="border-t border-line">
              <td className="py-2.5">{name}</td>
              <td className="py-2.5 text-right font-mono text-muted tabular">{h.toFixed(2)}h × ${r}</td>
              <td className="py-2.5 text-right font-mono tabular">${(h * r).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
            </motion.tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-baseline justify-between border-t-2 border-fg pt-3">
        <span className="text-sm font-semibold">Total</span>
        <span className="font-display text-3xl font-semibold">
          <CountUp to={total} prefix="$" decimals={2} />
        </span>
      </div>
    </div>
  )
}

function Features() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-16">
      <Row n="01 — Plan" title="Boards that know how long things took." body="Cards carry an estimate and a running total. When a task blows past its estimate you see it on the card, not at the end of the month.">
        <BoardSketch />
      </Row>
      <Row flip n="02 — Track" title={<>One timer. <span className="display-italic">Never two.</span></>} body="Start it from a card, the top bar or Ctrl K. Forget to stop it and idle detection asks what to do with the gap. Drag blocks around the calendar to fix your week.">
        <CalendarSketch />
      </Row>
      <Row n="03 — Bill" title="The report writes itself." body="Rates per project turn hours into money. Group by client, export a PDF or CSV, and send it. Members only ever see their own time.">
        <InvoiceSketch />
      </Row>
    </section>
  )
}

function Note() {
  return (
    <section className="dark bg-rail text-white">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 py-24 lg:grid-cols-[1fr_1.4fr]">
        <Reveal>
          <Eyebrow light>Why we made it</Eyebrow>
          <p className="mt-6 font-display text-3xl leading-snug font-medium sm:text-4xl">
            We kept a task app open in one tab and a timer in another, and spent Fridays <span className="display-italic text-brand">gluing them together</span> in a spreadsheet.
          </p>
        </Reveal>
        <Reveal delay={0.1} className="grid content-end gap-8 sm:grid-cols-2">
          {[
            ['Small on purpose', 'No streaks, badges or chatbots. A board, a timer and the reports you need to get paid.'],
            ['Your data stays yours', 'Export everything as JSON or CSV at any time. Delete your account and it is gone.'],
            ['Permissions on the server', 'What a member can see is checked by the API, not hidden by the interface.'],
            ['Free means free', 'Up to 5 people and 10 projects, forever. Paid plans add seats and admin tools.'],
          ].map(([t, b]) => (
            <div key={t} className="border-t border-white/15 pt-4">
              <p className="font-semibold">{t}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-white/60">{b}</p>
            </div>
          ))}
        </Reveal>
      </div>
    </section>
  )
}

const FAQ = [
  ['Is the Free plan really free forever?', 'Yes. Up to 5 members and 10 projects, unlimited boards, tasks and timers, 90 days of reports and CSV/PDF export. No card needed.'],
  ['Can I track time without a task?', 'Yes. Start a timer from the top bar with just a description, and attach a project or task later, or never.'],
  ['What happens if I forget to stop a timer?', 'Idle detection notices when you step away and asks whether to keep, discard or split the idle time when you come back.'],
  ['Can team members see each other’s time?', 'Admins and owners see team reports. Members only see and export their own time, and that is enforced on the server.'],
  ['Do you support invoices?', 'Pro plans include invoice summaries grouped by client and project, and every plan can export PDF reports.'],
]

export function FaqList({ items = FAQ }: { items?: string[][] }) {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="divide-y divide-line border-y border-line">
      {items.map(([q, a], i) => (
        <div key={q}>
          <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between gap-4 py-5 text-left text-[17px] font-medium" aria-expanded={open === i}>
            {q}
            <ChevronDown className={cx('size-5 shrink-0 text-muted transition', open === i && 'rotate-180 text-fg')} />
          </button>
          <AnimatePresence initial={false}>
            {open === i && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }}>
                <p className="max-w-2xl pb-5 leading-relaxed text-muted">{a}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  )
}

export function FinalCta() {
  const nav = useNavigate()
  return (
    <section className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-10 px-5 py-24 lg:flex-row lg:items-end">
        <Reveal>
          <h2 className="font-display text-5xl leading-[1.04] font-semibold sm:text-6xl">
            Start the clock
            <br />
            <span className="display-italic text-brand">on Monday.</span>
          </h2>
          <p className="mt-5 max-w-md text-lg text-muted">Setting up a workspace takes about a minute. Invite the team when you're ready.</p>
        </Reveal>
        <Reveal delay={0.1} className="flex flex-wrap gap-3">
          <Button variant="primary" size="lg" onClick={() => nav('/register')}>
            Create a workspace <ArrowRight className="size-4" />
          </Button>
          <Button size="lg" onClick={() => nav('/contact')}>
            Talk to us
          </Button>
        </Reveal>
      </div>
    </section>
  )
}

export function Home() {
  const nav = useNavigate()
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<{ plans: Plan[] }>('/plans').then((r) => r.plans) })
  return (
    <SiteLayout darkHero={false}>
      <Hero />
      <DayTimeline />
      <Features />
      <Note />
      <section className="mx-auto max-w-6xl px-5 py-24">
        <SectionTitle eyebrow="Pricing" title="Free until you need more." body="Pay per member when the team grows. Every plan has the full board and timer." />
        {plans.data && <PlanCards plans={plans.data} cta={(p) => ({ label: p.id === 'enterprise' ? 'Contact sales' : p.id === 'free' ? 'Start free' : `Try ${p.name}`, onClick: () => nav(p.id === 'enterprise' ? '/contact?topic=sales' : '/register') })} />}
        <p className="mt-8 text-center text-sm">
          <Link to="/pricing" className="font-medium text-fg underline decoration-line underline-offset-4 hover:decoration-fg">
            Compare every feature
          </Link>
        </p>
      </section>
      <section className="mx-auto max-w-3xl px-5 pb-24">
        <h2 className="mb-8 font-display text-3xl font-semibold">Questions people ask</h2>
        <FaqList />
      </section>
      <FinalCta />
    </SiteLayout>
  )
}

export { Eyebrow }
