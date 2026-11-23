import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
  FolderKanban,
  History,
  Info,
  Mail,
  Menu as MenuIcon,
  Rocket,
  ShieldCheck,
  LayoutGrid,
  Timer,
  User,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button, Logo, cx } from '../ui'

interface Link_ {
  to: string
  label: string
  desc: string
  icon: typeof Timer
}

export const NAV: { label: string; to?: string; items?: Link_[] }[] = [
  {
    label: 'Product',
    items: [
      { to: '/features', label: 'All features', desc: 'The whole product, page by page', icon: LayoutGrid },
      { to: '/features#tracking', label: 'Time tracking', desc: 'Timers, calendar, idle detection', icon: Timer },
      { to: '/features#boards', label: 'Boards & tasks', desc: 'Kanban with files and timers', icon: FolderKanban },
      { to: '/features#reports', label: 'Reports & invoices', desc: 'PDF, CSV and billable totals', icon: BarChart3 },
    ],
  },
  {
    label: 'Solutions',
    items: [
      { to: '/solutions/freelancers', label: 'Freelancers', desc: 'Rates, invoices and focus time', icon: User },
      { to: '/solutions/startups', label: 'Startups', desc: 'Sprints and team time together', icon: Rocket },
      { to: '/solutions/enterprise', label: 'Enterprise', desc: 'Control, approvals and audit', icon: Building2 },
    ],
  },
  { label: 'Pricing', to: '/pricing' },
  {
    label: 'Resources',
    items: [
      { to: '/help', label: 'Help center', desc: 'Guides and answers', icon: BookOpen },
      { to: '/changelog', label: 'Changelog', desc: "What's new", icon: History },
      { to: '/security', label: 'Security', desc: 'How we protect your data', icon: ShieldCheck },
      { to: '/about', label: 'About us', desc: 'Our story and values', icon: Info },
    ],
  },
  { label: 'Contact', to: '/contact' },
]

function Dropdown({ label, items }: { label: string; items: Link_[] }) {
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  const active = items.some((i) => loc.pathname === i.to.split('#')[0])
  return (
    <div className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button onClick={() => setOpen((o) => !o)} className={cx('flex items-center gap-1 rounded-full px-3.5 py-2 text-sm font-medium transition', active ? 'text-fg' : 'text-muted hover:text-fg')} aria-expanded={open}>
        {label}
        <ChevronDown className={cx('size-3.5 transition', open && 'rotate-180')} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.16 }} className="absolute top-full left-1/2 z-50 w-[340px] -translate-x-1/2 pt-2">
            <div className="reset-vars rounded-xl border border-line bg-surface p-1.5 text-fg shadow-lg">
              {items.map(({ to, label, desc, icon: Icon }) => (
                <Link key={to} to={to} onClick={() => setOpen(false)} className="group flex items-start gap-3 rounded-lg p-2.5 transition hover:bg-surface-2">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg transition group-hover:text-brand">
                    <Icon className="size-5" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{label}</span>
                    <span className="block text-xs text-muted">{desc}</span>
                  </span>
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function SiteNav({ overDark }: { overDark?: boolean }) {
  const { user } = useAuth()
  const [scrolled, setScrolled] = useState(false)
  const [mobile, setMobile] = useState(false)
  const loc = useLocation()
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  useEffect(() => setMobile(false), [loc.pathname])

  return (
    <header className={cx('sticky top-0 z-40 text-fg transition-all duration-300', scrolled ? 'glass border-b border-line/70 shadow-sm' : cx('bg-transparent', overDark && 'on-dark'))}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5">
        <Link to="/" aria-label="TimeTracker home">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-0.5 lg:flex">
          {NAV.map((n) =>
            n.items ? (
              <Dropdown key={n.label} label={n.label} items={n.items} />
            ) : (
              <NavLink key={n.label} to={n.to!} className={({ isActive }) => cx('rounded-full px-3.5 py-2 text-sm font-medium transition', isActive ? 'text-fg' : 'text-muted hover:text-fg')}>
                {n.label}
              </NavLink>
            ),
          )}
        </nav>
        <div className="flex items-center gap-2">
          {user ? (
            <Link to="/app">
              <Button variant="pulse" size="sm">
                Open app <ArrowRight className="size-3.5" />
              </Button>
            </Link>
          ) : (
            <>
              <Link to="/login" className="hidden rounded-full px-3 py-2 text-sm font-medium text-muted hover:text-fg sm:block">
                Sign in
              </Link>
              <Link to="/register" className="hidden sm:block">
                <Button variant="pulse" size="sm">
                  Start free
                </Button>
              </Link>
            </>
          )}
          <button onClick={() => setMobile(true)} className="flex size-10 items-center justify-center rounded-xl text-muted hover:bg-surface-2 lg:hidden" aria-label="Open menu">
            <MenuIcon className="size-5" />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {mobile && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="reset-vars fixed inset-0 z-50 overflow-y-auto bg-bg text-fg lg:hidden">
            <div className="flex h-16 items-center justify-between px-5">
              <Logo />
              <button onClick={() => setMobile(false)} className="flex size-10 items-center justify-center rounded-xl hover:bg-surface-2" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <motion.div initial={{ y: 12 }} animate={{ y: 0 }} className="space-y-6 px-5 pt-4 pb-10">
              {NAV.map((n) =>
                n.items ? (
                  <div key={n.label}>
                    <p className="mb-2 text-[11px] font-bold tracking-[0.16em] text-muted uppercase">{n.label}</p>
                    <div className="grid gap-1">
                      {n.items.map(({ to, label, icon: Icon }) => (
                        <Link key={to} to={to} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-base font-medium hover:bg-surface-2">
                          <Icon className="size-5 text-brand" /> {label}
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : (
                  <Link key={n.label} to={n.to!} className="block rounded-2xl px-3 py-2.5 text-lg font-semibold hover:bg-surface-2">
                    {n.label}
                  </Link>
                ),
              )}
              <div className="grid gap-2 pt-4">
                {user ? (
                  <Link to="/app">
                    <Button variant="pulse" size="lg" className="w-full">
                      Open app
                    </Button>
                  </Link>
                ) : (
                  <>
                    <Link to="/register">
                      <Button variant="pulse" size="lg" className="w-full">
                        Start free
                      </Button>
                    </Link>
                    <Link to="/login">
                      <Button size="lg" className="w-full">
                        Sign in
                      </Button>
                    </Link>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}

const FOOTER: { title: string; links: [string, string][] }[] = [
  { title: 'Product', links: [['Features', '/features'], ['Pricing', '/pricing'], ['Changelog', '/changelog'], ['Security', '/security']] },
  { title: 'Solutions', links: [['Freelancers', '/solutions/freelancers'], ['Startups', '/solutions/startups'], ['Enterprise', '/solutions/enterprise']] },
  { title: 'Company', links: [['About', '/about'], ['Contact', '/contact'], ['Help center', '/help']] },
  { title: 'Legal', links: [['Terms of service', '/legal/terms'], ['Privacy policy', '/legal/privacy']] },
]

export function SiteFooter() {
  return (
    <footer className="dark relative overflow-hidden bg-rail text-white">
      <div className="relative mx-auto max-w-7xl px-5 pt-16 pb-10">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div>
            <Logo light />
            <p className="mt-4 max-w-xs text-sm text-white/60">Boards and timers in one app. Made by a small team that got tired of copying hours into spreadsheets.</p>
            <Link to="/register" className="mt-6 inline-flex">
              <Button variant="pulse" size="sm">
                Start free <ArrowRight className="size-3.5" />
              </Button>
            </Link>
          </div>
          {FOOTER.map((c) => (
            <div key={c.title}>
              <p className="text-[11px] font-bold tracking-[0.16em] text-white/40 uppercase">{c.title}</p>
              <ul className="mt-4 space-y-2.5">
                {c.links.map(([label, to]) => (
                  <li key={to}>
                    <Link to={to} className="text-sm text-white/70 transition hover:text-white">
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-white/50 sm:flex-row">
          <p>© {new Date().getFullYear()} TimeTracker. All rights reserved.</p>
          <p className="flex items-center gap-1.5">
            <Mail className="size-3.5" /> hello@timetracker.app
          </p>
        </div>
      </div>
    </footer>
  )
}

export function SiteLayout({ children, darkHero = true }: { children: ReactNode; darkHero?: boolean }) {
  const loc = useLocation()
  useEffect(() => {
    if (loc.hash) {
      const el = document.getElementById(loc.hash.slice(1))
      if (el) return void setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
    }
    window.scrollTo({ top: 0 })
  }, [loc.pathname, loc.hash])
  return (
    <div className="min-h-screen overflow-x-clip">
      <SiteNav overDark={darkHero} />
      <main>{children}</main>
      <SiteFooter />
    </div>
  )
}

/** Fade-and-rise as the element scrolls into view. */
export function Reveal({ children, delay = 0, className, y = 24 }: { children: ReactNode; delay?: number; className?: string; y?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: 0.6, delay, ease: [0.2, 0.8, 0.2, 1] }} className={className}>
      {children}
    </motion.div>
  )
}

export function Eyebrow({ children, light }: { children: ReactNode; light?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5 text-xs font-semibold tracking-[0.14em] uppercase', light ? 'text-white/70' : 'text-muted')}>
      <span className="h-px w-6 bg-current opacity-60" /> {children}
    </span>
  )
}

export function SectionTitle({ eyebrow, title, body, light, center = true }: { eyebrow?: string; title: ReactNode; body?: ReactNode; light?: boolean; center?: boolean }) {
  return (
    <Reveal className={cx('mb-12 max-w-3xl', center && 'mx-auto text-center')}>
      {eyebrow && <Eyebrow light={light}>{eyebrow}</Eyebrow>}
      <h2 className={cx('mt-4 font-display text-4xl leading-[1.08] font-semibold sm:text-5xl', light && 'text-white')}>{title}</h2>
      {body && <p className={cx('mt-4 text-lg', light ? 'text-white/65' : 'text-muted')}>{body}</p>}
    </Reveal>
  )
}

/** Dark hero band used across site pages. */
export function PageHero({ eyebrow, title, body, children }: { eyebrow: string; title: ReactNode; body: ReactNode; children?: ReactNode }) {
  return (
    <section className="dark relative -mt-16 overflow-hidden bg-rail pt-16 text-white">
      <div className="relative mx-auto max-w-5xl px-5 py-20 text-center sm:py-28">
        <Reveal>
          <Eyebrow light>{eyebrow}</Eyebrow>
          <h1 className="mt-6 font-display text-5xl leading-[1.04] font-semibold sm:text-6xl lg:text-7xl">{title}</h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-white/70">{body}</p>
          {children && <div className="mt-9 flex flex-wrap justify-center gap-3">{children}</div>}
        </Reveal>
      </div>
    </section>
  )
}
