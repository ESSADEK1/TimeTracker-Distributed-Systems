import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CreditCard, Gift, Lock as LockIcon, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useErrorToast } from '../lib/hooks'
import { limitLabel, money, shortDate } from '../lib/format'
import type { Plan, Usage } from '../lib/types'
import { PlanCards, PlanComparison } from '../components/PlanCards'
import { Button, Card, Field, Input, Modal, PageHeader, PageLoader, Progress, Textarea } from '../components/ui'

interface BillingData {
  plan: Plan
  planSource: 'free' | 'subscription' | 'admin_grant'
  usage: Usage
  plans: Plan[]
  canManage: boolean
  grant?: { plan: string; expiresAt: string | null; since: string }
  subscription?: { plan: string; status: string; seats: number; periodEnd: string; cardLast4: string | null }
}

export function Billing() {
  const { w, wsId, refreshMe } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const onError = useErrorToast()
  const q = useQuery({ queryKey: ['ws', wsId, 'billing'], queryFn: () => api<BillingData>(w('/billing')), enabled: wsId > 0 })
  const [checkout, setCheckout] = useState<Plan | null>(null)
  const [sales, setSales] = useState(false)

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['ws', wsId] })
    refreshMe()
  }
  const cancel = useMutation({
    mutationFn: () => api(w('/billing/cancel'), { method: 'POST' }),
    onSuccess: () => (refresh(), toast('Subscription canceled. You are back on Free.')),
    onError,
  })

  if (q.isLoading || !q.data) return <PageLoader />
  const b = q.data
  const sub = b.subscription
  const activeSub = sub && sub.status === 'active'

  return (
    <div>
      <PageHeader title="Plans & billing" subtitle="Pick the plan that fits. Upgrade, downgrade or cancel any time." />

      <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="relative overflow-hidden p-6 lg:col-span-1">
          <p className="text-xs tracking-wider text-muted uppercase">Current plan</p>
          <p className="mt-1 font-display text-3xl font-bold">{b.plan.name}</p>
          {b.planSource === 'admin_grant' && b.grant ? (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-brand/10 p-3 text-sm text-brand">
              <Gift className="mt-0.5 size-4 shrink-0" />
              <span>
                Complimentary access granted by the TimeTracker team{b.grant.expiresAt ? ` until ${shortDate(b.grant.expiresAt)}` : ', no expiry'}.
              </span>
            </p>
          ) : activeSub ? (
            <p className="mt-3 text-sm text-muted">
              {sub.seats} seats · {money(b.plan.priceCents * sub.seats)}/month · renews {shortDate(sub.periodEnd)}
              {sub.cardLast4 && (
                <span className="mt-1 flex items-center gap-1.5">
                  <CreditCard className="size-3.5" /> •••• {sub.cardLast4}
                </span>
              )}
            </p>
          ) : (
            <p className="mt-3 text-sm text-muted">Free forever. No card on file.</p>
          )}
          {activeSub && b.canManage && b.planSource !== 'admin_grant' && (
            <Button variant="ghost" size="sm" className="mt-4 -ml-3" onClick={() => window.confirm('Cancel your subscription and return to Free? Your data is kept.') && cancel.mutate()}>
              Cancel subscription
            </Button>
          )}
        </Card>
        <Card className="p-6 lg:col-span-2">
          <p className="mb-4 text-xs tracking-wider text-muted uppercase">Usage</p>
          <div className="grid gap-5 sm:grid-cols-2">
            <Meter label="Members (incl. invites)" used={b.usage.members} max={b.plan.maxMembers} />
            <Meter label="Active projects" used={b.usage.projects} max={b.plan.maxProjects} />
            <Meter label="Clients" used={b.usage.clients} max={b.plan.maxClients} />
            <Meter label="Owned workspaces" used={b.usage.workspaces} max={b.plan.maxWorkspaces} />
          </div>
          <p className="mt-5 text-xs text-muted">Report history: {b.plan.historyDays < 0 ? 'unlimited' : `${b.plan.historyDays} days`}</p>
        </Card>
      </div>

      {!b.canManage && <p className="mb-4 rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">Only the workspace owner can change the plan.</p>}

      <PlanCards
        plans={b.plans}
        current={b.plan.id}
        cta={(p) => {
          if (p.id === b.plan.id) return { label: 'Current plan', disabled: true }
          if (p.id === 'enterprise') return { label: 'Contact sales', onClick: () => setSales(true) }
          if (p.id === 'free') return { label: activeSub ? 'Downgrade to Free' : 'Included', disabled: !activeSub || !b.canManage || b.planSource === 'admin_grant', onClick: () => window.confirm('Downgrade to Free? Your data is kept.') && cancel.mutate() }
          return { label: p.rank > b.plan.rank ? `Upgrade to ${p.name}` : `Switch to ${p.name}`, disabled: !b.canManage, onClick: () => setCheckout(p) }
        }}
      />
      <div className="mt-10">
        <PlanComparison plans={b.plans} />
      </div>

      <CheckoutModal plan={checkout} minSeats={b.usage.members} onClose={() => setCheckout(null)} onDone={refresh} />
      <SalesModal open={sales} onClose={() => setSales(false)} />
    </div>
  )
}

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-sm">
        <span>{label}</span>
        <span className="font-mono text-muted">
          {used} / {limitLabel(max)}
        </span>
      </div>
      <Progress value={max < 0 ? 0.05 : used / max} />
    </div>
  )
}

function CheckoutModal({ plan, minSeats, onClose, onDone }: { plan: Plan | null; minSeats: number; onClose: () => void; onDone: () => void }) {
  const { w } = useAuth()
  const toast = useToast()
  const [f, setF] = useState({ seats: 0, cardName: '', cardNumber: '', expiry: '', cvc: '' })
  const [err, setErr] = useState('')
  const seats = Math.max(f.seats || minSeats, minSeats)
  const pay = useMutation({
    mutationFn: () => api(w('/billing/checkout'), { method: 'POST', body: { plan: plan!.id, ...f, seats } }),
    onSuccess: () => {
      toast(`You're on ${plan!.name} now.`)
      onDone()
      onClose()
    },
    onError: (e) => setErr((e as Error).message),
  })
  return (
    <Modal
      open={!!plan}
      onClose={onClose}
      title={plan ? `Upgrade to ${plan.name}` : ''}
      footer={
        <Button variant="pulse" className="w-full" onClick={() => (setErr(''), pay.mutate())} loading={pay.isPending}>
          <LockIcon className="size-4" /> Pay {plan && money(plan.priceCents * seats)} / month
        </Button>
      }
    >
      {plan && (
        <div className="space-y-4">
          <div className="rounded-xl border border-dashed border-brand/40 bg-brand/5 p-3 text-xs text-muted">
            <b className="text-fg">Demo checkout.</b> No real payment is taken. Use card <span className="font-mono">4242 4242 4242 4242</span>, any future expiry and any CVC. Card numbers are validated, never stored (only the last 4 digits).
          </div>
          <Field label="Seats" hint={`At least ${minSeats} (your current members & invites)`}>
            <Input type="number" min={minSeats} value={seats} onChange={(e) => setF({ ...f, seats: Number(e.target.value) })} />
          </Field>
          <Field label="Name on card">
            <Input value={f.cardName} onChange={(e) => setF({ ...f, cardName: e.target.value })} autoComplete="cc-name" />
          </Field>
          <Field label="Card number">
            <Input value={f.cardNumber} onChange={(e) => setF({ ...f, cardNumber: e.target.value })} inputMode="numeric" autoComplete="cc-number" placeholder="4242 4242 4242 4242" className="font-mono" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Expiry">
              <Input value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} placeholder="MM/YY" autoComplete="cc-exp" />
            </Field>
            <Field label="CVC">
              <Input value={f.cvc} onChange={(e) => setF({ ...f, cvc: e.target.value })} inputMode="numeric" autoComplete="cc-csc" placeholder="123" />
            </Field>
          </div>
          {err && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <ShieldCheck className="size-3.5" /> {plan.name} · {money(plan.priceCents)} per seat per month · cancel any time
          </p>
        </div>
      )}
    </Modal>
  )
}

function SalesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { w } = useAuth()
  const toast = useToast()
  const onError = useErrorToast()
  const [msg, setMsg] = useState('')
  const [seats, setSeats] = useState(50)
  const send = useMutation({
    mutationFn: () => api(w('/billing/contact-sales'), { method: 'POST', body: { message: msg, seats } }),
    onSuccess: () => (toast("Thanks! Our team will reach out shortly."), setMsg(''), onClose()),
    onError,
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Talk to sales about Enterprise"
      footer={
        <Button variant="primary" onClick={() => send.mutate()} loading={send.isPending}>
          Send request
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Estimated seats">
          <Input type="number" min={1} value={seats} onChange={(e) => setSeats(Number(e.target.value))} />
        </Field>
        <Field label="What do you need?">
          <Textarea rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="SSO, custom contract, onboarding for 3 departments…" maxLength={2000} />
        </Field>
        <p className="text-xs text-muted">Enterprise plans are set up by the TimeTracker team and applied to your workspace once agreed.</p>
      </div>
    </Modal>
  )
}
