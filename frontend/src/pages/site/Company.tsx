import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  Bug,
  CheckCircle2,
  Clock3,
  Database,
  Eye,
  Fingerprint,
  Heart,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Rocket,
  Server,
  ShieldCheck,
  Palette,
  Users,
  Wrench,
  Zap,
} from 'lucide-react'
import { api, ApiError } from '../../lib/api'
import { FinalCta } from './Home'
import { PageHero, Reveal, SectionTitle, SiteLayout } from '../../components/site/SiteLayout'
import { Button, Field, Input, Select, Textarea, cx } from '../../components/ui'

// ------------------------------------------------------------------- About

const VALUES = [
  [Heart, 'Respect people’s time', 'Every screen should save more time than it costs. If a feature slows you down, it does not ship.'],
  [Eye, 'Transparency by default', 'Clear pricing, a generous Free plan, and reports that show exactly where time went.'],
  [ShieldCheck, 'Privacy is a feature', 'Members own their time data. Permissions are enforced on the server, never just hidden.'],
  [Palette, 'Care in the details', 'Work software should be calm to look at. Quiet colours, readable numbers, nothing blinking at you.'],
] as const

export function About() {
  return (
    <SiteLayout>
      <PageHero eyebrow="About us" title={<>We build tools for people <span className="text-brand">who make things</span></>} body="TimeTracker started with a simple frustration: planning work in one app and tracking time in another meant hours fell through the cracks. So we put them together." />
      <section className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-24 lg:grid-cols-2">
        <Reveal>
          <h2 className="font-display text-4xl font-bold">Our story</h2>
          <div className="mt-5 space-y-4 text-lg text-muted">
            <p>Freelancers, startups and large teams all share the same question at the end of the week: where did the time go? Most tools answer half of it. Task boards know what you planned. Timers know how long you worked. Neither knows both.</p>
            <p>TimeTracker joins the two. Every task knows how long it really took, every hour knows what it was for, and reports turn that into invoices and insight without a single spreadsheet.</p>
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="grid grid-cols-2 gap-4">
            {[
              ['2 tools', 'merged into one'],
              ['0', 'spreadsheets required'],
              ['4', 'plans, one is free forever'],
              ['100%', 'server-enforced permissions'],
            ].map(([k, v], i) => (
              <motion.div key={v} whileHover={{ y: -6 }} className={cx('rounded-3xl p-6', i === 0 ? 'brand-fill text-white' : 'border border-line bg-surface')}>
                <p className="font-display text-4xl font-bold">{k}</p>
                <p className={cx('mt-1 text-sm', i === 0 ? 'text-white/85' : 'text-muted')}>{v}</p>
              </motion.div>
            ))}
          </div>
        </Reveal>
      </section>
      <section className="bg-surface-2/50 py-24">
        <div className="mx-auto max-w-7xl px-5">
          <SectionTitle eyebrow="What we believe" title={<>Our <span className="text-brand">values</span></>} />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {VALUES.map(([Icon, t, d], i) => (
              <Reveal key={t} delay={i * 0.08}>
                <div className="lift h-full rounded-xl border border-line bg-surface p-7">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-line text-fg">
                    <Icon className="size-5" />
                  </span>
                  <h3 className="mt-5 font-display text-lg font-bold">{t}</h3>
                  <p className="mt-2 text-sm text-muted">{d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      <FinalCta />
    </SiteLayout>
  )
}

// ----------------------------------------------------------------- Contact

const TOPICS = [
  ['general', 'General question'],
  ['sales', 'Sales & Enterprise'],
  ['support', 'Product support'],
  ['partnership', 'Partnerships'],
  ['press', 'Press'],
]

export function Contact() {
  const [params] = useSearchParams()
  const [f, setF] = useState({ name: '', email: '', company: '', topic: params.get('topic') ?? 'general', teamSize: '', message: '', website: '' })
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr('')
    setState('sending')
    try {
      await api('/contact', { method: 'POST', body: f })
      setState('sent')
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not send your message')
      setState('idle')
    }
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <SiteLayout>
      <PageHero eyebrow="Contact" title={<>Let’s <span className="text-brand">talk</span></>} body="Questions, demos, partnerships or feedback. A real person reads every message, usually within one business day." />
      <section className="relative mx-auto -mt-14 grid max-w-6xl gap-8 px-5 pb-24 lg:grid-cols-[1fr_340px]">
        <Reveal>
          <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-10">
            {state === 'sent' ? (
              <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="py-16 text-center">
                <span className="ink-fill mx-auto flex size-16 items-center justify-center rounded-full text-white">
                  <CheckCircle2 className="size-8" />
                </span>
                <h2 className="mt-6 font-display text-3xl font-bold">Message sent!</h2>
                <p className="mx-auto mt-2 max-w-sm text-muted">Thanks, {f.name.split(' ')[0]}. We'll reply to {f.email} soon.</p>
                <Link to="/" className="mt-8 inline-flex">
                  <Button>Back to home</Button>
                </Link>
              </motion.div>
            ) : (
              <form onSubmit={submit} className="space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Your name">
                    <Input required value={f.name} onChange={set('name')} maxLength={120} autoComplete="name" />
                  </Field>
                  <Field label="Work email">
                    <Input required type="email" value={f.email} onChange={set('email')} autoComplete="email" />
                  </Field>
                  <Field label="Company (optional)">
                    <Input value={f.company} onChange={set('company')} maxLength={120} autoComplete="organization" />
                  </Field>
                  <Field label="Team size">
                    <Select value={f.teamSize} onChange={set('teamSize')}>
                      <option value="">Choose…</option>
                      {['Just me', '2-10', '11-50', '51-200', '200+'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="What can we help with?">
                  <div className="flex flex-wrap gap-2">
                    {TOPICS.map(([id, label]) => (
                      <button key={id} type="button" onClick={() => setF({ ...f, topic: id })} className={cx('rounded-full border px-3.5 py-1.5 text-sm transition', f.topic === id ? 'brand-fill border-transparent text-white' : 'border-line text-muted hover:text-fg')}>
                        {label}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Message">
                  <Textarea required rows={6} minLength={10} maxLength={5000} value={f.message} onChange={set('message')} placeholder="Tell us a little about your team and what you need…" />
                </Field>
                {/* Honeypot: hidden from people, tempting for bots. */}
                <input tabIndex={-1} autoComplete="off" aria-hidden value={f.website} onChange={set('website')} className="absolute -left-[9999px] size-px opacity-0" name="website" />
                {err && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
                <Button type="submit" variant="pulse" size="lg" loading={state === 'sending'} className="w-full sm:w-auto">
                  Send message <ArrowRight className="size-4" />
                </Button>
              </form>
            )}
          </div>
        </Reveal>
        <Reveal delay={0.1} className="space-y-4">
          {[
            [Mail, 'Email us', 'hello@timetracker.app'],
            [Rocket, 'Sales', 'Enterprise plans and demos for larger teams.'],
            [Wrench, 'Support', 'Signed in? Check the Help center first, it is fast.'],
            [Clock3, 'Response time', 'Usually within one business day.'],
          ].map(([Icon, t, d]) => {
            const I = Icon as typeof Mail
            return (
              <div key={t as string} className="flex gap-3 rounded-2xl border border-line bg-surface p-5">
                <span className="ink-fill flex size-10 shrink-0 items-center justify-center rounded-xl text-white">
                  <I className="size-5" />
                </span>
                <span>
                  <span className="block font-semibold">{t as string}</span>
                  <span className="block text-sm text-muted">{d as string}</span>
                </span>
              </div>
            )
          })}
          <Link to="/help" className="dark flex items-center justify-between rounded-2xl bg-rail p-5 text-white transition hover:brightness-110">
            <span className="flex items-center gap-2 font-semibold">
              <MessageSquare className="size-5" /> Visit the Help center
            </span>
            <ArrowRight className="size-4" />
          </Link>
        </Reveal>
      </section>
    </SiteLayout>
  )
}

// ---------------------------------------------------------------- Security

const PRACTICES = [
  [KeyRound, 'Strong authentication', 'Passwords hashed with bcrypt (cost 12). Short-lived access tokens with rotating refresh tokens and reuse detection.'],
  [Lock, 'Secure sessions', 'httpOnly, SameSite=Strict cookies plus double-submit CSRF tokens on every change. Sign out other devices any time.'],
  [Users, 'Server-enforced permissions', 'Every request is checked against the member’s role. Members can only see and export their own time.'],
  [Fingerprint, 'Admin safeguards', 'Platform admin rights can only be granted from the server console. Sensitive admin actions require re-entering a password.'],
  [Database, 'Safe file handling', 'Uploads are type-sniffed, size-limited and stored under random names. Only safe images are ever shown inline.'],
  [Eye, 'Audit trail', 'Sign-ins, role changes, billing and admin actions are recorded with actor, time and IP address.'],
  [Server, 'Defense in depth', 'Parameterized SQL everywhere, strict input validation, rate limiting and security headers on every response.'],
  [Zap, 'Your data, your call', 'Export everything as JSON in one click, or delete your account permanently from Settings.'],
] as const

export function Security() {
  return (
    <SiteLayout>
      <PageHero eyebrow="Security" title={<>Your time data, <span className="text-brand">locked down</span></>} body="Security isn't a feature we bolted on. It shapes how every request, file and permission in TimeTracker is handled." />
      <section className="mx-auto max-w-7xl px-5 py-24">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PRACTICES.map(([Icon, t, d], i) => (
            <Reveal key={t} delay={(i % 4) * 0.07}>
              <div className="lift h-full rounded-xl border border-line bg-surface p-6">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-line text-fg">
                  <Icon className="size-5" />
                </span>
                <h3 className="mt-5 font-display text-lg font-bold">{t}</h3>
                <p className="mt-2 text-sm text-muted">{d}</p>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal>
          <div className="dark mt-14 flex flex-col items-center gap-5 rounded-xl bg-rail p-10 text-center text-white sm:flex-row sm:text-left">
            <span className="ink-fill flex size-14 shrink-0 items-center justify-center rounded-2xl">
              <Bug className="size-7" />
            </span>
            <div className="flex-1">
              <h3 className="font-display text-2xl font-bold">Found a vulnerability?</h3>
              <p className="mt-1 text-white/65">Please report it responsibly. We investigate every report and credit researchers who help keep users safe.</p>
            </div>
            <Link to="/contact?topic=support">
              <Button variant="pulse">Report an issue</Button>
            </Link>
          </div>
        </Reveal>
      </section>
    </SiteLayout>
  )
}

// --------------------------------------------------------------- Changelog

const RELEASES = [
  {
    version: '1.3',
    date: 'October 2026',
    tag: 'Big update',
    title: 'Calendar drag & drop, PDF studio, new sidebar',
    items: ['Toggl-style calendar with drag to create, move and resize entries', 'Calendar, list and timesheet grid views with 1, 5 or 7 days', 'PDF report studio with themes, layouts and live preview', 'Members can only see and export their own reports', 'Sectioned sidebar with live timer chip and collapse', 'Tags in the timer bar'],
  },
  {
    version: '1.2',
    date: 'October 2026',
    tag: 'Feature',
    title: 'Attachments, smarter timer, advanced settings',
    items: ['Files and images on tasks with drag, drop and paste', 'Card covers, start dates, activity history and duplicate', 'Edit a running timer: project, task, start time, billable', 'Idle detection, keyboard shortcuts and live tab title', 'Six accent themes, density and reduced-motion options', 'Active sessions, data export and account deletion'],
  },
  {
    version: '1.1',
    date: 'October 2026',
    tag: 'Improvement',
    title: 'Design refresh and mobile polish',
    items: ['New animated design system with gradient themes', 'Mobile navigation drawer and bottom bar', 'Profile menu with theme switcher'],
  },
  {
    version: '1.0',
    date: 'October 2026',
    tag: 'Launch',
    title: 'TimeTracker is live',
    items: ['Kanban boards with tracked time on every card', 'Day Ring, Time River and Pomodoro focus mode', 'Reports, invoices, approvals and audit logs', 'Free, Pro, Business and Enterprise plans'],
  },
]

export function Changelog() {
  return (
    <SiteLayout>
      <PageHero eyebrow="Changelog" title={<>What's <span className="text-brand">new</span></>} body="Every improvement we ship, big and small." />
      <section className="mx-auto max-w-4xl px-5 py-24">
        <ol className="relative space-y-12 border-l-2 border-line pl-8 sm:pl-12">
          {RELEASES.map((r, i) => (
            <Reveal key={r.version} delay={0.05}>
              <li className="relative">
                <span className={cx('absolute top-1 -left-[45px] flex size-7 items-center justify-center rounded-full ring-8 ring-bg sm:-left-[61px]', i === 0 ? 'brand-fill' : 'bg-surface-2')}>
                  <span className="size-2 rounded-full bg-white" />
                </span>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono font-semibold">v{r.version}</span>
                  <span className="text-muted">· {r.date}</span>
                  <span className={cx('rounded-full px-2.5 py-0.5 text-[11px] font-bold', i === 0 ? 'brand-fill text-white' : 'bg-brand/10 text-brand')}>{r.tag}</span>
                </div>
                <h2 className="mt-2 font-display text-2xl font-bold sm:text-3xl">{r.title}</h2>
                <ul className="mt-4 space-y-2">
                  {r.items.map((it) => (
                    <li key={it} className="flex items-start gap-2.5 text-muted">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> {it}
                    </li>
                  ))}
                </ul>
              </li>
            </Reveal>
          ))}
        </ol>
      </section>
      <FinalCta />
    </SiteLayout>
  )
}
