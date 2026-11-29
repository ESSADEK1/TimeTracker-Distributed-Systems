import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, LayoutGrid, ShieldCheck, Zap } from 'lucide-react'
import { api } from '../lib/api'
import type { Plan } from '../lib/types'
import { PlanCards, PlanComparison } from '../components/PlanCards'
import { PageLoader } from '../components/ui'
import { PageHero, Reveal, SectionTitle, SiteLayout } from '../components/site/SiteLayout'
import { FaqList, FinalCta } from './site/Home'

const faqs = [
  ['Is the Free plan really free forever?', 'Yes. Up to 5 members and 10 projects with unlimited boards, tasks and timers, 90 days of reports and CSV/PDF export. No card needed and no expiry.'],
  ['What happens if I downgrade?', 'Nothing is deleted. You keep all your data. New items above the Free limits are paused until you upgrade again.'],
  ['How is billing calculated?', 'Pro and Business are billed per member per month. You choose your seats at checkout, and seats can never be fewer than your current members.'],
  ['Do you offer discounts for non-profits or education?', 'Yes. Our team can apply a complimentary or discounted plan to your workspace. Reach out from the Contact page.'],
  ['Can I change plans later?', 'Any time, from Plans & billing in the app. Upgrades apply instantly.'],
]

export function Pricing() {
  const nav = useNavigate()
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<{ plans: Plan[] }>('/plans').then((r) => r.plans) })
  return (
    <SiteLayout>
      <PageHero eyebrow="Pricing" title={<>Pricing that <span className="text-brand">respects your time</span></>} body="A generous Free plan for solo work and small crews, and powerful tiers for teams that bill, scale and need control." />
      <section className="relative mx-auto -mt-14 max-w-7xl px-5">
        {plans.isLoading ? (
          <PageLoader />
        ) : (
          plans.data && (
            <Reveal>
              <PlanCards plans={plans.data} cta={(p) => ({ label: p.id === 'enterprise' ? 'Contact sales' : p.id === 'free' ? 'Start free' : `Choose ${p.name}`, onClick: () => nav(p.id === 'enterprise' ? '/contact?topic=sales' : '/register') })} />
            </Reveal>
          )
        )}
        <div className="mt-10 grid gap-4 sm:grid-cols-3">
          {[
            [Zap, 'Instant upgrades', 'New limits apply the moment you upgrade.'],
            [ShieldCheck, 'No lock-in', 'Cancel any time and keep all your data.'],
            [LayoutGrid, 'Every feature on Free', 'Boards, timers, calendar and PDF reports included.'],
          ].map(([Icon, t, d], i) => {
            const I = Icon as typeof Zap
            return (
              <Reveal key={t as string} delay={i * 0.08}>
                <div className="flex gap-3 rounded-2xl border border-line bg-surface p-5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line text-fg">
                    <I className="size-5" />
                  </span>
                  <span>
                    <span className="block font-semibold">{t as string}</span>
                    <span className="block text-sm text-muted">{d as string}</span>
                  </span>
                </div>
              </Reveal>
            )
          })}
        </div>
      </section>
      {plans.data && (
        <section className="mx-auto max-w-7xl px-5 py-24">
          <SectionTitle eyebrow="Compare" title="Every feature, side by side" />
          <Reveal>
            <PlanComparison plans={plans.data} />
          </Reveal>
          <p className="mt-6 flex items-center justify-center gap-2 text-sm text-muted">
            <Check className="size-4 text-success" /> Prices in USD per member per month. Taxes may apply.
          </p>
        </section>
      )}
      <section className="mx-auto max-w-3xl px-5 pb-10">
        <SectionTitle eyebrow="FAQ" title="Billing questions" />
        <FaqList items={faqs} />
      </section>
      <FinalCta />
    </SiteLayout>
  )
}
