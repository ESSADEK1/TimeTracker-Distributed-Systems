import { Link, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, Compass, Home } from 'lucide-react'
import { PageHero, SiteLayout } from '../../components/site/SiteLayout'
import { Button, cx } from '../../components/ui'

type Section = [string, string[]]

// Starter legal text for the product. Have it reviewed by counsel before launch.
const TERMS: Section[] = [
  ['1. Agreement', ['By creating an account or using TimeTracker you agree to these terms. If you use TimeTracker on behalf of an organization, you agree on its behalf.']],
  ['2. Your account', ['Keep your password secure and tell us about any unauthorized use. You are responsible for activity in your account and workspaces you own.']],
  ['3. Your content', ['You own the projects, tasks, files and time entries you put into TimeTracker. You give us permission to store and process them only to provide the service to you.']],
  ['4. Acceptable use', ['Do not misuse the service: no attempts to break security, access other people’s data, upload malware, or overload our systems.']],
  ['5. Plans and payments', ['Paid plans are billed per member per month. You can upgrade, downgrade or cancel at any time. Downgrading never deletes your data.']],
  ['6. Availability', ['We work hard to keep TimeTracker available, but the service is provided “as is” without warranties to the extent permitted by law.']],
  ['7. Termination', ['You can delete your account at any time from Settings. We may suspend accounts that violate these terms.']],
  ['8. Changes', ['We may update these terms. We will notify you of material changes before they take effect.']],
]

const PRIVACY: Section[] = [
  ['What we collect', ['Account details (name, email, hashed password), workspace content you create, and technical data needed to run the service such as IP address and browser for security and sign-in sessions.']],
  ['How we use it', ['To provide and secure the service, to show you reports, to prevent abuse, and to respond when you contact us. We do not sell your personal data.']],
  ['Who can see your time', ['Workspace owners and admins can see team time. Members can see and export only their own time. Platform staff access data only when needed to support you or keep the service secure.']],
  ['Files you upload', ['Attachments and avatars are stored privately and served only to members of the same workspace.']],
  ['Cookies', ['We use essential cookies to keep you signed in and protect against cross-site request forgery. We do not use advertising cookies.']],
  ['Your rights', ['You can export all of your data as JSON and permanently delete your account from Settings at any time.']],
  ['Contact', ['Questions about privacy? Reach us through the Contact page.']],
]

function LegalPage({ title, sections }: { title: string; sections: Section[] }) {
  const loc = useLocation()
  return (
    <SiteLayout>
      <PageHero eyebrow="Legal" title={title} body="Last updated October 2026" />
      <section className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-[220px_1fr]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <nav className="flex gap-2 lg:flex-col">
            {[
              ['/legal/terms', 'Terms of service'],
              ['/legal/privacy', 'Privacy policy'],
            ].map(([to, label]) => (
              <Link key={to} to={to} className={cx('rounded-xl px-4 py-2.5 text-sm font-medium transition', loc.pathname === to ? 'brand-fill text-white' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
                {label}
              </Link>
            ))}
          </nav>
        </aside>
        <article className="space-y-10">
          {sections.map(([h, ps]) => (
            <section key={h}>
              <h2 className="font-display text-2xl font-bold">{h}</h2>
              {ps.map((p) => (
                <p key={p} className="mt-3 leading-relaxed text-muted">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </article>
      </section>
    </SiteLayout>
  )
}

export const Terms = () => <LegalPage title="Terms of service" sections={TERMS} />
export const Privacy = () => <LegalPage title="Privacy policy" sections={PRIVACY} />

export function NotFound() {
  return (
    <SiteLayout>
      <section className="dark relative -mt-16 flex min-h-[calc(100vh-4rem)] items-center justify-center overflow-hidden bg-rail px-5 pt-16 text-center text-white">
        <div className="relative">
          <motion.p initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 120 }} className="text-brand font-display text-[120px] leading-none font-bold sm:text-[180px]">
            404
          </motion.p>
          <h1 className="mt-4 font-display text-3xl font-bold sm:text-4xl">This page clocked out.</h1>
          <p className="mx-auto mt-3 max-w-md text-white/65">The page you're looking for doesn't exist or has moved.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/">
              <Button variant="pulse" size="lg">
                <Home className="size-4" /> Back home
              </Button>
            </Link>
            <Link to="/help">
              <Button size="lg" className="border-white/20 bg-white/10 text-white hover:bg-white/20">
                <Compass className="size-4" /> Help center
              </Button>
            </Link>
            <button onClick={() => history.back()} className="flex items-center gap-1.5 px-3 text-sm text-white/60 hover:text-white">
              <ArrowLeft className="size-4" /> Go back
            </button>
          </div>
        </div>
      </section>
    </SiteLayout>
  )
}
