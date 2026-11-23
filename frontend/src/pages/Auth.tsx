import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import type { User, WorkspaceSummary } from '../lib/types'
import { ProductMock } from '../components/site/ProductMock'
import { Button, Field, Input, Logo, cx } from '../components/ui'

type Me = { user: User; workspaces: WorkspaceSummary[] }

const HIGHLIGHTS = [
  ['Boards that know the time', 'Every card shows tracked time against its estimate.'],
  ['One-tap timers', 'Start from any task, edit while it runs, never double-count.'],
  ['Reports that bill', 'PDF reports and invoice summaries in one click.'],
]

function Shell({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % HIGHLIGHTS.length), 3500)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="dark relative hidden overflow-hidden bg-rail p-12 text-white lg:flex lg:flex-col">
        <Link to="/" className="relative">
          <Logo light />
        </Link>
        <div className="relative my-auto py-10">
          <div className="mx-auto max-w-xl scale-[0.92]">
            <ProductMock />
          </div>
          <div className="mx-auto mt-14 h-24 max-w-md text-center">
            <AnimatePresence mode="wait">
              <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.35 }}>
                <p className="font-display text-2xl font-bold">{HIGHLIGHTS[i][0]}</p>
                <p className="mt-2 text-white/65">{HIGHLIGHTS[i][1]}</p>
              </motion.div>
            </AnimatePresence>
            <div className="mt-4 flex justify-center gap-1.5">
              {HIGHLIGHTS.map((_, k) => (
                <span key={k} className={cx('h-1.5 rounded-full transition-all', k === i ? 'brand-fill w-6' : 'w-1.5 bg-white/30')} />
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="relative flex items-center justify-center overflow-hidden p-6 sm:p-10">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="relative w-full max-w-sm">
          <Link to="/" className="mb-10 inline-block lg:hidden">
            <Logo />
          </Link>
          <h1 className="font-display text-4xl font-bold">{title}</h1>
          <p className="mt-2 text-sm text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <p className="mt-10 text-center text-xs text-muted">
            By continuing you agree to our <Link to="/legal/terms" className="underline hover:text-fg">Terms</Link> and{' '}
            <Link to="/legal/privacy" className="underline hover:text-fg">Privacy policy</Link>.
          </p>
        </motion.div>
      </div>
    </div>
  )
}

export function Login() {
  const { user, setSession } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const from = (loc.state as { from?: string } | null)?.from ?? '/app'

  if (user) return <Navigate to={from} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      setSession(await api<Me>('/auth/login', { method: 'POST', body: { email, password } }))
      nav(from, { replace: true })
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not sign in')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell
      title="Welcome back"
      subtitle={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-brand hover:underline">
            Create a free account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {err && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy}>
          Sign in
        </Button>
        <button
          type="button"
          onClick={() => (setEmail('demo@timetracker.dev'), setPassword('demo12345'))}
          className="w-full rounded-xl border border-dashed border-line px-3 py-2.5 text-xs text-muted hover:border-brand/50 hover:text-fg"
        >
          Use the demo account (after running <code className="font-mono">seed</code>)
        </button>
      </form>
    </Shell>
  )
}

export function Register() {
  const { user, setSession } = useAuth()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [f, setF] = useState({ name: '', email: params.get('email') ?? '', password: '', company: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const next = params.get('next') ?? '/app'

  if (user) return <Navigate to={next} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      setSession(await api<Me>('/auth/register', { method: 'POST', body: f }))
      nav(next, { replace: true })
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not create account')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell
      title="Start free, forever"
      subtitle={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Your name">
          <Input required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} />
        </Field>
        <Field label="Work email">
          <Input type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Password" hint="At least 8 characters">
          <Input type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <Field label="Company or team (optional)">
          <Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} placeholder="Freelance, Acme Inc…" maxLength={120} />
        </Field>
        {err && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
        <Button type="submit" variant="pulse" size="lg" className="w-full" loading={busy}>
          Create my workspace
        </Button>
        <p className="text-center text-xs text-muted">No credit card. The Free plan never expires.</p>
      </form>
    </Shell>
  )
}
