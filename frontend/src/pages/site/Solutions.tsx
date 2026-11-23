import { Link, Navigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  DollarSign,
  FileText,
  FolderKanban,
  Gauge,
  Lock,
  Rocket,
  ShieldCheck,
  Target,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { FaqList, FinalCta } from './Home'
import { PageHero, Reveal, SectionTitle, SiteLayout } from '../../components/site/SiteLayout'
import { Button, cx } from '../../components/ui'

interface Solution {
  icon: LucideIcon
  name: string
  hero: React.ReactNode
  body: string
  plan: string
  pains: [string, string][]
  features: [LucideIcon, string, string][]
  workflow: string[]
  faq: string[][]
}

const DATA: Record<string, Solution> = {
  freelancers: {
    icon: User,
    name: 'Freelancers',
    hero: (
      <>
        Bill every minute. <span className="text-brand">Without the spreadsheet.</span>
      </>
    ),
    body: 'Track time per client in one tap, keep projects on a board, and send a polished PDF report with your invoice.',
    plan: 'Most freelancers stay on Free forever. Upgrade to Pro when you want invoice summaries.',
    pains: [
      ['Forgotten hours', 'Idle detection and one-tap resume make sure nothing slips through.'],
      ['Messy invoicing', 'Rates per project turn tracked time into totals automatically.'],
      ['Context switching', 'Tasks and timers live together, so you never juggle two apps.'],
    ],
    features: [
      [DollarSign, 'Hourly rates per project', 'Billable totals calculated as you track.'],
      [FileText, 'Client-ready PDF reports', 'Your colors, your title, delivered as a real PDF.'],
      [Target, 'Pomodoro focus mode', 'Deep-work blocks that log themselves.'],
      [CalendarDays, 'Drag-and-drop calendar', 'Fix a forgotten entry in two seconds.'],
    ],
    workflow: ['Create a project per client with an hourly rate', 'Plan deliverables as cards on the board', 'Press play on a card while you work', 'Export a branded PDF and send it with your invoice'],
    faq: [
      ['Can I use it alone?', 'Yes. The Free plan is perfect for solo work and never expires.'],
      ['Can I show my client only their project?', 'Filter the report by client or project before exporting the PDF.'],
    ],
  },
  startups: {
    icon: Rocket,
    name: 'Startups',
    hero: (
      <>
        Ship faster, <span className="text-brand">know where time went.</span>
      </>
    ),
    body: 'Sprint boards, live team presence and estimates vs. actuals on every card, so your small team can move fast without flying blind.',
    plan: 'Free for up to 5 people. Pro scales to 25 members with unlimited projects.',
    pains: [
      ['Estimates that lie', 'Tracked time on every card shows what features really cost.'],
      ['Who is on what?', 'Live presence shows what each teammate is tracking right now.'],
      ['Status meetings', 'Boards and reports answer "where are we?" without a call.'],
    ],
    features: [
      [FolderKanban, 'Sprint boards', 'Custom columns, labels, covers and checklists.'],
      [Gauge, 'Estimates vs. actuals', 'Project health at a glance on the dashboard.'],
      [Users, 'Team presence', 'See who is tracking what, live.'],
      [BarChart3, 'Team reports', 'Hours by member, project and tag.'],
    ],
    workflow: ['Create a project and a sprint board', 'Add estimates to cards during planning', 'Track time straight from the cards you work on', 'Review project health and reports at the retro'],
    faq: [
      ['Can we bring the whole team?', 'Invite teammates by link. Free covers 5 people, Pro up to 25.'],
      ['Do teammates see each other’s hours?', 'Admins see team reports; members only see their own time.'],
    ],
  },
  enterprise: {
    icon: Building2,
    name: 'Enterprise',
    hero: (
      <>
        Control, compliance <span className="text-brand">and clarity at scale.</span>
      </>
    ),
    body: 'Roles, approvals and a full audit trail, with permissions enforced on the server so every department sees exactly what it should.',
    plan: 'Business covers approvals, roles and audit logs. Enterprise adds priority support and custom terms.',
    pains: [
      ['Payroll surprises', 'Timesheet approvals mean only signed-off hours are paid.'],
      ['Data leaks', 'Members can only see and export their own time.'],
      ['Audit requests', 'Every sensitive change is logged with actor, time and IP.'],
    ],
    features: [
      [ShieldCheck, 'Workspace audit log', 'A tamper-evident record of important actions.'],
      [CheckCircle2, 'Timesheet approvals', 'Weekly submissions with approve and reject.'],
      [Lock, 'Granular roles', 'Owner, admin, member and read-only guests.'],
      [Clock3, 'Unlimited history', 'Report on any period, any time.'],
    ],
    workflow: ['Set up workspaces per department', 'Assign admins and invite guests read-only', 'Members submit weekly timesheets', 'Admins approve, then export reports for finance'],
    faq: [
      ['Can you help us roll out?', 'Yes. Enterprise includes dedicated onboarding. Reach out to our team.'],
      ['How is access controlled?', 'Every request is checked on the server against the member’s role.'],
    ],
  },
}

export function Solutions() {
  const { segment = '' } = useParams()
  const s = DATA[segment]
  if (!s) return <Navigate to="/solutions/freelancers" replace />
  const Icon = s.icon
  return (
    <SiteLayout>
      <PageHero eyebrow={`For ${s.name.toLowerCase()}`} title={s.hero} body={s.body}>
        <Link to="/register">
          <Button variant="pulse" size="lg">
            Start free <ArrowRight className="size-4" />
          </Button>
        </Link>
        <Link to={segment === 'enterprise' ? '/contact?topic=sales' : '/pricing'}>
          <Button size="lg" className="border-white/20 bg-white/10 text-white hover:bg-white/20">
            {segment === 'enterprise' ? 'Talk to sales' : 'See pricing'}
          </Button>
        </Link>
      </PageHero>

      <div className="mx-auto -mt-10 flex max-w-7xl justify-center gap-2 px-5">
        {Object.entries(DATA).map(([id, x]) => (
          <Link key={id} to={`/solutions/${id}`} className={cx('relative flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-semibold shadow-card transition', id === segment ? 'border-transparent text-white' : 'border-line bg-surface text-muted hover:text-fg')}>
            {id === segment && <motion.span layoutId="sol" className="brand-fill absolute inset-0 rounded-2xl" />}
            <x.icon className="relative size-4" />
            <span className="relative">{x.name}</span>
          </Link>
        ))}
      </div>

      <section className="mx-auto max-w-7xl px-5 py-24">
        <SectionTitle eyebrow="Sound familiar?" title={<>The problems we <span className="text-brand">make disappear</span></>} />
        <div className="grid gap-5 md:grid-cols-3">
          {s.pains.map(([t, d], i) => (
            <Reveal key={t} delay={i * 0.1}>
              <div className="lift h-full rounded-xl border border-line bg-surface p-7">
                <span className="font-display text-5xl font-bold text-brand/25">0{i + 1}</span>
                <h3 className="mt-2 font-display text-xl font-bold">{t}</h3>
                <p className="mt-2 text-muted">{d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="dark relative overflow-hidden bg-rail py-24 text-white">
        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 lg:grid-cols-2">
          <div>
            <SectionTitle light center={false} eyebrow="A day with TimeTracker" title="Your workflow, simplified" />
            <ol className="relative space-y-6 border-l-2 border-white/15 pl-7">
              {s.workflow.map((w, i) => (
                <Reveal key={w} delay={i * 0.12}>
                  <li className="relative">
                    <span className="brand-fill absolute top-0 -left-[41px] flex size-7 items-center justify-center rounded-full text-xs font-bold ring-4 ring-rail">{i + 1}</span>
                    <p className="text-lg">{w}</p>
                  </li>
                </Reveal>
              ))}
            </ol>
          </div>
          <Reveal delay={0.15}>
            <div className="grid grid-cols-2 gap-4">
              {s.features.map(([FIcon, t, d]) => (
                <motion.div key={t} whileHover={{ y: -6 }} className="rounded-3xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur">
                  <span className="flex size-10 items-center justify-center rounded-lg border border-line text-fg">
                    <FIcon className="size-5" />
                  </span>
                  <p className="mt-4 font-semibold">{t}</p>
                  <p className="mt-1 text-sm text-white/60">{d}</p>
                </motion.div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-24">
        <Reveal>
          <div className="brand-outline flex flex-col items-center gap-6 rounded-xl bg-surface p-10 text-center sm:flex-row sm:text-left">
            <span className="brand-fill flex size-16 shrink-0 items-center justify-center rounded-2xl text-white">
              <Icon className="size-8" />
            </span>
            <div className="flex-1">
              <h3 className="font-display text-2xl font-bold">The right plan for {s.name.toLowerCase()}</h3>
              <p className="mt-1 text-muted">{s.plan}</p>
            </div>
            <Link to="/pricing">
              <Button variant="primary">
                Compare plans <ArrowRight className="size-4" />
              </Button>
            </Link>
          </div>
        </Reveal>
      </section>

      <section className="mx-auto max-w-3xl px-5 pb-10">
        <SectionTitle eyebrow="FAQ" title={`${s.name}, answered`} />
        <FaqList items={s.faq} />
      </section>
      <FinalCta />
    </SiteLayout>
  )
}
