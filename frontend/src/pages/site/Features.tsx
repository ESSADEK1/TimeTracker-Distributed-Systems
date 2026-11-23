import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  Coffee,
  Copy,
  DollarSign,
  FileText,
  FolderKanban,
  History,
  Image,
  Keyboard,
  ListChecks,
  Lock,
  MessageSquare,
  Paperclip,
  Play,
  ShieldCheck,
  Tag,
  Target,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { FinalCta } from './Home'
import { PageHero, Reveal, SiteLayout } from '../../components/site/SiteLayout'
import { Button, Kbd, cx } from '../../components/ui'

interface Block {
  id: string
  eyebrow: string
  title: string
  body: string
  items: [LucideIcon, string, string][]
  art: React.ReactNode
}

function TrackingArt() {
  return (
    <div className="space-y-3">
      <div className="brand-fill flex items-center gap-3 rounded-2xl p-3 text-white">
        <span className="live-dot size-2 rounded-full bg-white text-white" />
        <span className="flex-1 text-sm font-semibold">Refactoring the API</span>
        <span className="rounded-lg bg-white/20 px-2 py-1 text-[11px]">#deep-work</span>
        <span className="font-mono text-lg font-semibold">2:14:09</span>
      </div>
      <div className="grid grid-cols-7 gap-1.5 rounded-2xl border border-line bg-surface p-3">
        {Array.from({ length: 7 }, (_, d) => (
          <div key={d} className="relative h-36 rounded-lg bg-surface-2">
            {[0, 1].map((k) => {
              const top = ((d * 17 + k * 41) % 50) + 5
              const h = ((d * 13 + k * 29) % 25) + 15
              const colors = ['var(--brand)', 'var(--text)', '#737373', '#A3A3A3']
              return (
                <motion.div
                  key={k}
                  initial={{ scaleY: 0 }}
                  whileInView={{ scaleY: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.05 * (d * 2 + k), duration: 0.5 }}
                  className="absolute inset-x-1 origin-top rounded-md border-l-2"
                  style={{ top: `${top}%`, height: `${h}%`, borderColor: colors[(d + k) % 4], background: `${colors[(d + k) % 4]}33` }}
                />
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function BoardArt() {
  return (
    <div className="grid grid-cols-3 gap-2 rounded-3xl border border-line bg-surface-2 p-3">
      {['To do', 'Doing', 'Done'].map((c, ci) => (
        <div key={c}>
          <p className="mb-2 px-1 text-[10px] font-bold tracking-wider text-muted uppercase">{c}</p>
          {Array.from({ length: 3 }, (_, i) => (
            <motion.div key={i} whileHover={{ y: -4, rotate: ci === 1 ? 1.5 : 0 }} className="mb-2 overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
              {i === 0 && ci !== 2 && <div className="h-10" style={{ background: ci === 0 ? 'var(--brand)' : '#525252' }} />}
              <div className="p-2">
                <span className="mb-1.5 inline-block rounded-full px-1.5 text-[9px] font-semibold text-white" style={{ background: ['var(--brand)', '#0A0A0A', '#737373'][(ci + i) % 3] }}>
                  {['design', 'bug', 'client'][(ci + i) % 3]}
                </span>
                <div className="h-1.5 w-4/5 rounded bg-fg/15" />
                <div className="mt-2 flex items-center gap-2 text-[9px] text-muted">
                  <Paperclip className="size-2.5" /> {i + 1}
                  <ListChecks className="size-2.5" /> {i}/3
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      ))}
    </div>
  )
}

function ReportArt() {
  return (
    <div className="relative">
      <div className="overflow-hidden rounded-3xl border border-line bg-white shadow-2xl">
        <div className="brand-fill p-5 text-white">
          <p className="text-[10px] font-bold opacity-80">TIMETRACKER</p>
          <p className="mt-2 font-display text-2xl font-bold">Time Report</p>
          <p className="text-xs opacity-80">1 – 31 October</p>
        </div>
        <div className="grid grid-cols-3 gap-2 p-4">
          {[
            ['Total', '162h'],
            ['Billable', '128h'],
            ['Amount', '$11,920'],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md bg-[#F4F4F4] p-2.5">
              <p className="text-[9px] text-[#666666] uppercase">{k}</p>
              <p className="font-display text-base font-bold text-[#0A0A0A]">{v}</p>
            </div>
          ))}
        </div>
        <div className="flex h-24 items-end gap-1.5 px-4 pb-4">
          {[0.4, 0.7, 0.55, 0.9, 0.65, 0.3, 0.8, 0.6, 1, 0.5].map((h, i) => (
            <motion.div key={i} className="flex-1 rounded-t-md" style={{ background: 'var(--brand)' }} initial={{ height: 0 }} whileInView={{ height: `${h * 100}%` }} viewport={{ once: true }} transition={{ delay: i * 0.05 }} />
          ))}
        </div>
      </div>
      <motion.div initial={{ opacity: 0, x: 20 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: 0.6 }} className="absolute -right-3 -bottom-5 flex items-center gap-2 rounded-2xl bg-ink px-3 py-2 text-xs text-white shadow-2xl">
        <FileText className="size-4 text-brand" /> report.pdf downloaded
      </motion.div>
    </div>
  )
}

function TeamArt() {
  const people = [
    ['Alex', 'var(--brand)', 'Owner'],
    ['Sam', '#0A0A0A', 'Admin'],
    ['Priya', '#525252', 'Member'],
    ['Jordan', '#8A8A8A', 'Guest'],
  ]
  return (
    <div className="space-y-2 rounded-3xl border border-line bg-surface p-4">
      {people.map(([n, c, r], i) => (
        <motion.div key={n} initial={{ opacity: 0, x: -14 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.1 }} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
          <span className="flex size-9 items-center justify-center rounded-full font-semibold text-white" style={{ background: c }}>
            {n[0]}
          </span>
          <span className="flex-1 text-sm font-medium">{n}</span>
          <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-semibold', r === 'Owner' ? 'brand-fill text-white' : 'bg-surface text-muted')}>{r}</span>
        </motion.div>
      ))}
      <div className="flex items-center gap-2 rounded-2xl border border-dashed border-success/40 bg-success/5 p-3 text-xs text-success">
        <ShieldCheck className="size-4" /> Week of Oct 12 approved by Sam
      </div>
    </div>
  )
}

const BLOCKS: Block[] = [
  {
    id: 'tracking',
    eyebrow: 'Time tracking',
    title: 'A timer that stays out of your way',
    body: 'Start from anywhere: the top bar, a card, the calendar or the keyboard. Edit a running entry on the fly, and let TimeTracker catch the time you forgot.',
    items: [
      [Play, 'One-tap timers', 'Start from any task, resume recent work in one click.'],
      [CalendarDays, 'Drag-and-drop calendar', 'Create, move and resize entries by dragging.'],
      [Coffee, 'Idle detection', 'Keep, discard or split time while you were away.'],
      [Target, 'Pomodoro focus', 'Focus blocks are logged as entries automatically.'],
      [Tag, 'Tags & billable', 'Tag entries and mark them billable as you go.'],
      [Bell, 'Desktop notifications', 'Nudges when a focus block or break ends.'],
    ],
    art: <TrackingArt />,
  },
  {
    id: 'boards',
    eyebrow: 'Boards & tasks',
    title: 'Kanban that knows the time',
    body: 'Projects, boards and cards with everything you need to plan work, and live tracked time on every card so estimates finally mean something.',
    items: [
      [FolderKanban, 'Drag-and-drop boards', 'Multiple boards per project, custom columns.'],
      [Paperclip, 'Files & images', 'Drop, paste or browse. Images become card covers.'],
      [ListChecks, 'Checklists', 'Break work down and watch progress fill.'],
      [MessageSquare, 'Comments & activity', 'Every change recorded on the task timeline.'],
      [Image, 'Covers & labels', 'Color-coded labels and photo or color covers.'],
      [Copy, 'Duplicate & share', 'Clone a task or copy a direct link in one click.'],
    ],
    art: <BoardArt />,
  },
  {
    id: 'reports',
    eyebrow: 'Reports & invoices',
    title: 'Reports you are proud to send',
    body: 'Slice time by project, client, member and tag. Turn hours into money with rates, and export a clean PDF your clients will actually read.',
    items: [
      [BarChart3, 'Live analytics', 'Hours per day, project, client, member and tag.'],
      [FileText, 'PDF report studio', 'Colors, sections, layout and live preview.'],
      [DollarSign, 'Invoice summaries', 'Billable totals grouped by client and project.'],
      [History, 'Saved reports', 'Keep your favorite filters one click away.'],
    ],
    art: <ReportArt />,
  },
  {
    id: 'teams',
    eyebrow: 'Teams & security',
    title: 'Grown-up controls when you need them',
    body: 'Invite your team, decide who can do what, and keep a clean trail of every important change. Permissions are enforced on the server, not just hidden in the UI.',
    items: [
      [Users, 'Roles & guests', 'Owner, admin, member and read-only guest roles.'],
      [Check, 'Timesheet approvals', 'Members submit weeks, admins approve.'],
      [Lock, 'Private by default', 'Members only see and export their own time.'],
      [ShieldCheck, 'Audit log', 'Who changed what, when, and from where.'],
    ],
    art: <TeamArt />,
  },
]

export function Features() {
  return (
    <SiteLayout>
      <PageHero eyebrow="Features" title={<>Everything you need. <span className="text-brand">Nothing you don't.</span></>} body="A tour of the boards, timers, calendars and reports that make TimeTracker the only work app you need to open in the morning.">
        <Link to="/register">
          <Button variant="pulse" size="lg">
            Start free <ArrowRight className="size-4" />
          </Button>
        </Link>
      </PageHero>
      <nav className="sticky top-16 z-30 border-b border-line bg-bg/80 backdrop-blur">
        <div className="scroll-thin mx-auto flex max-w-7xl gap-1 overflow-x-auto px-5 py-2">
          {BLOCKS.map((b) => (
            <a key={b.id} href={`#${b.id}`} className="rounded-full px-4 py-1.5 text-sm font-medium whitespace-nowrap text-muted transition hover:bg-surface-2 hover:text-fg">
              {b.eyebrow}
            </a>
          ))}
        </div>
      </nav>
      {BLOCKS.map((b, i) => (
        <section key={b.id} id={b.id} className={cx('scroll-mt-28 py-24', i % 2 === 1 && 'bg-surface-2/50')}>
          <div className={cx('mx-auto grid max-w-7xl items-center gap-14 px-5 lg:grid-cols-2')}>
            <Reveal className={cx(i % 2 === 1 && 'lg:order-2')}>
              <span className={'inline-flex rounded-full border border-line px-3 py-1 text-xs font-semibold tracking-wider text-muted uppercase'}>{b.eyebrow}</span>
              <h2 className="mt-5 font-display text-4xl leading-tight font-bold sm:text-5xl">{b.title}</h2>
              <p className="mt-4 text-lg text-muted">{b.body}</p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {b.items.map(([Icon, t, d]) => (
                  <div key={t} className="flex gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                      <Icon className="size-4" />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold">{t}</span>
                      <span className="block text-sm text-muted">{d}</span>
                    </span>
                  </div>
                ))}
              </div>
            </Reveal>
            <Reveal delay={0.1} className={cx(i % 2 === 1 && 'lg:order-1')}>
              {b.art}
            </Reveal>
          </div>
        </section>
      ))}
      <section className="mx-auto max-w-5xl px-5 py-20">
        <Reveal>
          <div className="flex flex-col items-center gap-6 rounded-xl border border-line bg-surface p-10 text-center sm:flex-row sm:text-left">
            <span className="brand-fill flex size-16 shrink-0 items-center justify-center rounded-2xl text-white">
              <Keyboard className="size-8" />
            </span>
            <div className="flex-1">
              <h3 className="font-display text-2xl font-bold">Built for the keyboard</h3>
              <p className="mt-1 text-muted">Power through your day without touching the mouse.</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 text-sm">
              <span className="flex items-center gap-1.5">
                <Kbd>S</Kbd> start/stop
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>Ctrl K</Kbd> search
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>G</Kbd>
                <Kbd>T</Kbd> today
              </span>
            </div>
          </div>
        </Reveal>
      </section>
      <FinalCta />
    </SiteLayout>
  )
}
