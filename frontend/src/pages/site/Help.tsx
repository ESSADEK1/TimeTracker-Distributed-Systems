import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, BarChart3, ChevronDown, CreditCard, FolderKanban, LifeBuoy, Search, ShieldCheck, Timer, Users } from 'lucide-react'
import { PageHero, Reveal, SiteLayout } from '../../components/site/SiteLayout'
import { Button, cx } from '../../components/ui'

const CATEGORIES = [
  {
    id: 'tracking',
    icon: Timer,
    title: 'Tracking time',
    articles: [
      ['How do I start a timer?', 'Type what you are working on in the top bar and press play, or press S anywhere. You can also press the play button on any board card or pick something from "Resume recent work".'],
      ['How do I edit a running timer?', 'While a timer runs, click its description to rename it, use the project picker to switch project or task, and the clock button to move the start time earlier.'],
      ['I forgot to stop my timer. What now?', 'Idle detection asks what to do when you return: keep the time, discard the idle part, or discard it and keep going. You can also drag the entry on the Calendar to fix it.'],
      ['How do I add time I forgot to track?', 'Open Calendar and drag on an empty space to paint the time, or use "Add time" on Today or the Timesheet.'],
      ['What is Pomodoro focus mode?', 'On the Timesheet page, start a focus block. The timer runs for your focus length, logs the time automatically, then starts a break.'],
    ],
  },
  {
    id: 'boards',
    icon: FolderKanban,
    title: 'Projects & boards',
    articles: [
      ['How do I create a project?', 'Go to Projects and press "New project", or use the + next to Projects in the sidebar. Each project starts with a ready-to-use board.'],
      ['How do I attach files to a task?', 'Open a task and drop files on the Attachments area, click it to browse, or paste a screenshot. Image files can become the card cover.'],
      ['Can I move cards between columns?', 'Yes, drag them. Moving a card into a "done" column marks it complete (with a little celebration).'],
      ['What do estimates do?', 'Add an estimate to a task or project and TimeTracker shows tracked time against it on cards and the dashboard.'],
    ],
  },
  {
    id: 'reports',
    icon: BarChart3,
    title: 'Reports & exports',
    articles: [
      ['How do I export a PDF?', 'Open Reports, choose a date range and filters, then press "Export PDF". Customize colors, layout and sections, preview it, and download.'],
      ['Why can I only see my own time?', 'Members and guests see and export only their own time. Workspace admins and owners can report on the whole team.'],
      ['Can I export CSV?', 'Yes, on every plan. Press CSV on the Reports page to download every entry for the selected range.'],
      ['How do invoice summaries work?', 'On Pro and above, the Invoice tab groups billable hours by client and project with your hourly rates applied.'],
    ],
  },
  {
    id: 'team',
    icon: Users,
    title: 'Teams & roles',
    articles: [
      ['How do I invite teammates?', 'Go to Team, enter their email and choose a role. Share the invite link: it works only for that email address and expires after 7 days.'],
      ['What can each role do?', 'Owners manage billing and everything else. Admins manage people, projects and team reports. Members track time and work on tasks. Guests can only view.'],
      ['How do timesheet approvals work?', 'On Business plans, members submit their week from the Timesheet page and admins approve or reject it on the Team page.'],
    ],
  },
  {
    id: 'billing',
    icon: CreditCard,
    title: 'Plans & billing',
    articles: [
      ['What is included for free?', 'Up to 5 members and 10 projects, unlimited boards, tasks and timers, 90 days of reports, and CSV and PDF exports.'],
      ['How do I upgrade?', 'Workspace owners can upgrade from Plans & billing in the app. New limits apply instantly.'],
      ['What happens if I downgrade?', 'Your data stays. Items above the Free limits pause until you upgrade again.'],
    ],
  },
  {
    id: 'account',
    icon: ShieldCheck,
    title: 'Account & security',
    articles: [
      ['How do I change my password?', 'Settings → Security. Changing it signs you out of other devices automatically.'],
      ['How do I sign out other devices?', 'Settings → Security lists every signed-in device. Sign out one, or all others at once.'],
      ['Can I export or delete my data?', 'Settings → Data & privacy lets you download everything as JSON or delete your account permanently.'],
    ],
  },
]

export function Help() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const results = useMemo(() => {
    const n = q.trim().toLowerCase()
    return CATEGORIES.map((c) => ({ ...c, articles: c.articles.filter(([t, a]) => !n || t.toLowerCase().includes(n) || a.toLowerCase().includes(n)) })).filter((c) => c.articles.length)
  }, [q])
  const count = results.reduce((a, c) => a + c.articles.length, 0)
  return (
    <SiteLayout>
      <PageHero eyebrow="Help center" title={<>How can we <span className="text-brand">help?</span></>} body="Guides and answers for everything in TimeTracker.">
        <div className="relative w-full max-w-xl">
          <Search className="absolute top-1/2 left-5 size-5 -translate-y-1/2 text-white/50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for answers, e.g. “PDF” or “idle”" className="h-14 w-full rounded-2xl border border-white/15 bg-white/10 pr-5 pl-13 text-white backdrop-blur outline-none placeholder:text-white/50 focus:border-white/40" aria-label="Search help articles" />
        </div>
      </PageHero>
      <section className="mx-auto max-w-7xl px-5 py-16">
        {!q && (
          <div className="mb-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CATEGORIES.map((c, i) => (
              <Reveal key={c.id} delay={i * 0.05}>
                <a href={`#${c.id}`} className="lift flex items-center gap-4 rounded-xl border border-line bg-surface p-5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-line text-fg">
                    <c.icon className="size-6" />
                  </span>
                  <span>
                    <span className="block font-display text-lg font-bold">{c.title}</span>
                    <span className="block text-sm text-muted">{c.articles.length} articles</span>
                  </span>
                </a>
              </Reveal>
            ))}
          </div>
        )}
        {q && <p className="mb-6 text-sm text-muted">{count ? `${count} result${count > 1 ? 's' : ''} for “${q}”` : `No results for “${q}”.`}</p>}
        <div className="mx-auto max-w-3xl space-y-12">
          {results.map((c) => (
            <div key={c.id} id={c.id} className="scroll-mt-24">
              <h2 className="mb-4 flex items-center gap-2 font-display text-2xl font-bold">
                <c.icon className="size-6 text-brand" /> {c.title}
              </h2>
              <div className="space-y-2.5">
                {c.articles.map(([t, a]) => {
                  const isOpen = open === t || !!q
                  return (
                    <div key={t} className={cx('overflow-hidden rounded-2xl border bg-surface transition', isOpen ? 'border-brand/40 shadow-card' : 'border-line')}>
                      <button onClick={() => setOpen(open === t ? null : t)} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold" aria-expanded={isOpen}>
                        {t}
                        <ChevronDown className={cx('size-5 shrink-0 text-muted transition', isOpen && 'rotate-180 text-brand')} />
                      </button>
                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                            <p className="px-5 pb-5 text-muted">{a}</p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        <Reveal>
          <div className="dark mx-auto mt-20 flex max-w-3xl flex-col items-center gap-5 rounded-xl bg-rail p-10 text-center text-white sm:flex-row sm:text-left">
            <span className="brand-fill flex size-14 shrink-0 items-center justify-center rounded-2xl">
              <LifeBuoy className="size-7" />
            </span>
            <div className="flex-1">
              <h3 className="font-display text-2xl font-bold">Still stuck?</h3>
              <p className="mt-1 text-white/65">Our team is happy to help.</p>
            </div>
            <Link to="/contact?topic=support">
              <Button variant="pulse">
                Contact support <ArrowRight className="size-4" />
              </Button>
            </Link>
          </div>
        </Reveal>
      </section>
    </SiteLayout>
  )
}
