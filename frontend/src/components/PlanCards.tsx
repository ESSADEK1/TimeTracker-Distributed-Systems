import { Check } from 'lucide-react'
import type { Plan, PlanId } from '../lib/types'
import { Button, cx } from './ui'

export function priceLabel(p: Plan) {
  if (p.priceCents < 0) return { big: 'Custom', small: 'talk to us' }
  if (p.priceCents === 0) return { big: '$0', small: 'forever' }
  return { big: `$${p.priceCents / 100}`, small: 'per user / month' }
}

export function PlanCards({
  plans,
  current,
  cta,
}: {
  plans: Plan[]
  current?: PlanId
  cta: (p: Plan) => { label: string; onClick?: () => void; disabled?: boolean; href?: string }
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {plans.map((p) => {
        const featured = p.id === 'pro'
        const price = priceLabel(p)
        const c = cta(p)
        return (
          <div
            key={p.id}
            className={cx(
              'relative flex flex-col rounded-3xl border p-6',
              featured ? 'dark border-transparent bg-rail text-white' : 'border-line bg-surface',
            )}
          >
                        <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">{p.name}</h3>
              {featured && <span className="brand-fill rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white">Most popular</span>}
              {current === p.id && <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-[11px] font-semibold text-success">Current</span>}
            </div>
            <p className={cx('mt-1 text-sm', featured ? 'text-white/65' : 'text-muted')}>{p.tagline}</p>
            <div className="mt-6 flex items-baseline gap-2">
              <span className="font-display text-4xl font-bold">{price.big}</span>
              <span className={cx('text-sm', featured ? 'text-white/60' : 'text-muted')}>{price.small}</span>
            </div>
            <ul className="mt-6 flex-1 space-y-2.5 text-sm">
              {p.highlights.map((h) => (
                <li key={h} className="flex gap-2.5">
                  <Check className={cx('mt-0.5 size-4 shrink-0', featured ? 'text-brand' : 'text-fg')} />
                  <span className={featured ? 'text-white/85' : ''}>{h}</span>
                </li>
              ))}
            </ul>
            {c.href ? (
              <a href={c.href} className="mt-8">
                <Button variant={featured ? 'pulse' : 'secondary'} className="w-full">
                  {c.label}
                </Button>
              </a>
            ) : (
              <Button variant={featured ? 'pulse' : 'secondary'} className="mt-8 w-full" onClick={c.onClick} disabled={c.disabled}>
                {c.label}
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}

const rows: { label: string; get: (p: Plan) => string | boolean }[] = [
  { label: 'Members', get: (p) => (p.maxMembers < 0 ? 'Unlimited' : `Up to ${p.maxMembers}`) },
  { label: 'Projects', get: (p) => (p.maxProjects < 0 ? 'Unlimited' : `Up to ${p.maxProjects}`) },
  { label: 'Clients', get: (p) => (p.maxClients < 0 ? 'Unlimited' : `Up to ${p.maxClients}`) },
  { label: 'Boards, tasks, timers', get: () => 'Unlimited' },
  { label: 'Pomodoro focus mode', get: () => true },
  { label: 'Calendar & timesheet', get: () => true },
  { label: 'Day Ring, Time River, ⌘K', get: () => true },
  { label: 'Report history', get: (p) => (p.historyDays < 0 ? 'Unlimited' : p.historyDays >= 365 ? `${p.historyDays / 365} years` : `${p.historyDays} days`) },
  { label: 'CSV & PDF export', get: () => true },
  { label: 'Hourly rates & estimates', get: () => true },
  { label: 'Invoice summaries', get: (p) => !!p.features?.includes('invoices') },
  { label: 'Saved report filters', get: (p) => !!p.features?.includes('saved_reports') },
  { label: 'Timesheet approvals', get: (p) => !!p.features?.includes('approvals') },
  { label: 'Admin & guest roles', get: (p) => !!p.features?.includes('custom_roles') },
  { label: 'Workspace audit log', get: (p) => !!p.features?.includes('audit_log') },
  { label: 'Owned workspaces', get: (p) => (p.maxWorkspaces < 0 ? 'Unlimited' : String(p.maxWorkspaces)) },
  { label: 'Priority support & SLA', get: (p) => !!p.features?.includes('priority_support') },
]

export function PlanComparison({ plans }: { plans: Plan[] }) {
  return (
    <div className="overflow-x-auto rounded-3xl border border-line bg-surface">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-line">
            <th className="p-4 text-left font-medium text-muted">Compare plans</th>
            {plans.map((p) => (
              <th key={p.id} className="p-4 text-left font-display font-semibold">
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-line last:border-0">
              <td className="p-4 text-muted">{r.label}</td>
              {plans.map((p) => {
                const v = r.get(p)
                return (
                  <td key={p.id} className="p-4">
                    {v === true ? <Check className="size-4 text-brand" /> : v === false ? <span className="text-muted/50">—</span> : v}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
