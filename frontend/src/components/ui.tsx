import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion'
import clsx from 'clsx'
import { Loader2, X } from 'lucide-react'
import { ink, initials, readableOn } from '../lib/format'
import type { PlanId } from '../lib/types'

export { clsx as cx }

type Variant = 'primary' | 'pulse' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }>(
  function Button({ variant = 'secondary', size = 'md', loading, className, children, disabled, ...rest }, ref) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={clsx(
          'inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-all duration-200 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
          size === 'sm' && 'h-8 px-3 text-xs',
          size === 'md' && 'h-10 px-4 text-sm',
          size === 'lg' && 'h-12 px-6 text-base',
          variant === 'primary' && 'bg-ink text-white shadow-sm hover:bg-ink/90 dark:bg-white dark:text-ink dark:hover:bg-white/90',
          variant === 'pulse' && 'brand-fill shadow-sm hover:bg-[var(--brand-deep)]',
          variant === 'secondary' && 'border border-line bg-surface text-fg hover:border-brand/40 hover:bg-surface-2',
          variant === 'ghost' && 'text-muted hover:bg-surface-2 hover:text-fg',
          variant === 'danger' && 'bg-danger/10 text-danger hover:bg-danger/20',
          className,
        )}
        {...rest}
      >
        {loading && <Loader2 className="size-4 animate-spin" />}
        {children}
      </button>
    )
  },
)

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx('inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-fg active:scale-90', className)}
      {...rest}
    >
      {children}
    </button>
  )
}

const fieldBase =
  'rounded-xl border border-line bg-surface px-3 text-sm text-fg placeholder:text-muted/70 outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:opacity-60'

const has = (cls: string | undefined, prefix: string) => new RegExp(`(^|\\s)${prefix}-`).test(cls ?? '')

/** Full width and h-10 unless the caller sets its own (w-* / h-*), so the utilities never conflict. */
const fieldCls = (className?: string, height = 'h-10') => clsx(fieldBase, !has(className, 'w') && 'w-full', height && !has(className, 'h') && height, className)

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={fieldCls(className)} {...rest} />
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={clsx(fieldCls(className, ''), 'py-2.5')} {...rest} />
})

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={clsx(fieldCls(className), 'pr-8')} {...rest}>
      {children}
    </select>
  )
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  return (
    <label className={clsx('flex cursor-pointer items-center justify-between gap-4', disabled && 'cursor-not-allowed opacity-50')}>
      {(label || description) && (
        <span className="min-w-0">
          {label && <span className="block text-sm font-medium">{label}</span>}
          {description && <span className="block text-xs text-muted">{description}</span>}
        </span>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx('relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300', checked ? 'brand-fill' : 'bg-surface-2 ring-1 ring-line')}
      >
        <motion.span
          layout
          transition={{ type: 'spring', stiffness: 600, damping: 32 }}
          className={clsx('absolute top-0.5 size-5 rounded-full bg-white shadow-md', checked ? 'right-0.5' : 'left-0.5')}
        />
      </button>
    </label>
  )
}

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx('rounded-[var(--radius-card)] border border-line bg-surface shadow-card', className)} {...rest}>
      {children}
    </div>
  )
}

export function CardHeader({ title, action, subtitle, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5">
      <div className="flex min-w-0 items-start gap-3">
        {icon && <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">{icon}</span>}
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-semibold">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function Avatar({ name, color, src, size = 28, className }: { name: string; color?: string | null; src?: string | null; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  const bg = ink(color) ?? 'var(--brand)'
  const style = { width: size, height: size, background: bg, color: color ? readableOn(bg) : '#ffffff', fontSize: Math.max(10, size * 0.38) }
  if (src && !broken)
    return <img src={src} alt={name} title={name} onError={() => setBroken(true)} className={clsx('shrink-0 rounded-full object-cover ring-2 ring-surface', className)} style={style} />
  return (
    <span title={name} className={clsx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-surface', className)} style={style}>
      {initials(name)}
    </span>
  )
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'danger' | 'success' | 'warning' | 'info'; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        tone === 'neutral' && 'bg-surface-2 text-muted',
        tone === 'brand' && 'bg-brand/12 text-brand',
        tone === 'danger' && 'bg-danger/12 text-danger',
        tone === 'success' && 'bg-success/12 text-success',
        tone === 'warning' && 'bg-warning/15 text-warning',
        tone === 'info' && 'bg-info/12 text-info',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function PlanBadge({ plan, className }: { plan: PlanId; className?: string }) {
  const names = { free: 'Free', pro: 'Pro', business: 'Business', enterprise: 'Enterprise' }
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase',
        plan === 'free' ? 'bg-surface-2 text-muted' : 'ink-fill',
        className,
      )}
    >
      {names[plan]}
    </span>
  )
}

/** Skeleton placeholder grid shown while pages load. */
export function PageLoader({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="skeleton h-9 w-56" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skeleton h-36" />
        ))}
      </div>
      <div className="skeleton h-64" />
    </div>
  )
}

export function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted">{icon}</div>
      <p className="font-display text-lg font-semibold">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Progress({ value, color, className }: { value: number; color?: string; className?: string }) {
  const v = Math.max(0, Math.min(1, value))
  return (
    <div className={clsx('h-1.5 overflow-hidden rounded-full bg-surface-2', className)}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${v * 100}%` }}
        transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
        className={clsx('h-full rounded-full', !color && (value > 1 ? 'bg-danger' : 'brand-fill'))}
        style={{ background: color }}
      />
    </div>
  )
}

/** Animated number that counts up to `value`. */
export function CountUp({ value, format = (n: number) => String(Math.round(n)), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const mv = useMotionValue(0)
  const text = useTransform(mv, (v) => format(v))
  useEffect(() => {
    const c = animate(mv, value, { duration: 1.1, ease: [0.2, 0.8, 0.2, 1] })
    return () => c.stop()
  }, [mv, value])
  return <motion.span className={className}>{text}</motion.span>
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  header,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  header?: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-ink/50 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ y: 40, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className={clsx(
              'relative flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-xl border border-line bg-surface shadow-2xl sm:rounded-[28px]',
              wide ? 'sm:max-w-5xl' : 'sm:max-w-lg',
            )}
          >
            {header}
            <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
              <h2 className="min-w-0 truncate font-display text-lg font-semibold">{title}</h2>
              <IconButton label="Close" onClick={onClose}>
                <X className="size-4" />
              </IconButton>
            </div>
            <div className="scroll-thin overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
            {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Side drawer (mobile navigation). */
export function Drawer({ open, onClose, children, side = 'left' }: { open: boolean; onClose: () => void; children: ReactNode; side?: 'left' | 'right' }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-ink/50 backdrop-blur-sm" onClick={onClose} />
          <motion.aside
            initial={{ x: side === 'left' ? '-100%' : '100%' }}
            animate={{ x: 0 }}
            exit={{ x: side === 'left' ? '-100%' : '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            className={clsx('absolute inset-y-0 flex w-[min(86vw,320px)] flex-col bg-surface shadow-2xl', side === 'left' ? 'left-0' : 'right-0')}
          >
            {children}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

type Placement = 'auto' | 'right-up' | 'bottom-end' | 'bottom-start'

/**
 * Click-to-open dropdown rendered in a portal and positioned against the viewport,
 * so it is never clipped by scroll containers or the screen edge.
 */
export function Menu({ trigger, children, align = 'right', placement = 'auto', width = 224, full }: { trigger: ReactNode; children: ReactNode; align?: 'left' | 'right'; placement?: Placement; width?: number; full?: boolean }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; origin: string }>({ left: 0, origin: 'top' })
  const triggerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const place = () => {
      const r = triggerRef.current!.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const h = menuRef.current?.offsetHeight ?? 240
      const clampX = (x: number) => Math.max(8, Math.min(x, vw - width - 8))
      if (placement === 'right-up') {
        setPos({ bottom: Math.max(8, vh - r.bottom), left: clampX(r.right + 10), origin: 'bottom left' })
        return
      }
      const left = clampX(align === 'right' || placement === 'bottom-end' ? r.right - width : r.left)
      const below = vh - r.bottom
      if (below < h + 12 && r.top > below) setPos({ bottom: vh - r.top + 6, left, origin: 'bottom' })
      else setPos({ top: r.bottom + 6, left, origin: 'top' })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, align, placement, width])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      const t = e.target as Node
      if (!triggerRef.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <>
      <div ref={triggerRef} className={full ? 'flex w-full min-w-0' : 'inline-flex'} onClick={(e) => (e.stopPropagation(), setOpen((o) => !o))}>
        {trigger}
      </div>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={menuRef}
              role="menu"
              initial={{ opacity: 0, scale: 0.94, y: pos.top != null ? -6 : 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              onClick={() => setOpen(false)}
              style={{ position: 'fixed', top: pos.top, bottom: pos.bottom, left: pos.left, width, transformOrigin: pos.origin }}
              className="glass z-[70] rounded-2xl border border-line p-1.5 text-fg shadow-2xl"
            >
              {children}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

export function MenuItem({ children, onClick, danger, hint }: { children: ReactNode; onClick?: () => void; danger?: boolean; hint?: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={(e) => (e.stopPropagation(), onClick?.())}
      className={clsx('flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition hover:bg-surface-2', danger && 'text-danger hover:bg-danger/10')}
    >
      {children}
      {hint && <span className="ml-auto text-[11px] text-muted">{hint}</span>}
    </button>
  )
}

export function MenuDivider() {
  return <div className="my-1 h-px bg-line" />
}

export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={clsx('inline-flex items-center gap-2.5', className)}>
      <LogoMark light={light} size={34} />
      <span className={clsx('font-display text-[19px] font-bold tracking-tight', light && 'text-white')}>
        TimeTracker
      </span>
    </span>
  )
}

/**
 * Stacked calendar cards with a check; the check's long stroke is always the brand
 * fuchsia. `light` is for black backgrounds; otherwise the strokes follow the theme.
 */
export function LogoMark({ size = 30, light }: { size?: number; light?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="-1 -2 69 69" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={size < 24 ? 9 : 7} aria-hidden>
      <g stroke={light ? '#ffffff' : 'var(--text)'}>
        <path d="M3 21V46q0 5 5 7l19 6.4" />
        <path d="M64 16.6q-2-3.6-6-3.6H19q-5 0-5 5v22q0 4 4 5l28.6 7.4" />
        <path d="M25.6 4v8M47 4v8" />
        <path d="M32.6 29.6 43.1 39.6" />
      </g>
      <path stroke="#C029C2" d="M43.1 39.6 61 22.6" />
    </svg>
  )
}

/** Segmented control with a sliding pill. */
export function Segmented<T extends string>({ value, onChange, options, size = 'sm' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md' }) {
  const id = useId()
  return (
    <div className="scroll-thin inline-flex max-w-full overflow-x-auto rounded-xl border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={clsx('relative rounded-md font-medium whitespace-nowrap transition-colors', size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm', value === o.value ? 'text-fg' : 'text-muted hover:text-fg')}
        >
          {value === o.value && <motion.span layoutId={id} transition={{ type: 'spring', stiffness: 500, damping: 38 }} className="absolute inset-0 rounded-[10px] bg-surface shadow-sm" />}
          <span className="relative flex items-center gap-1.5">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-semibold tracking-widest text-brand uppercase">{eyebrow}</p>}
        <h1 className="font-display text-2xl font-bold sm:text-[32px]">{title}</h1>
        <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }} className="brand-fill mt-2 block h-1 w-14 origin-left rounded-full" />
        {subtitle && <p className="mt-2 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Lock({ title, body, cta }: { title: string; body: string; cta?: ReactNode }) {
  return (
    <div className="brand-outline relative overflow-hidden rounded-3xl bg-surface p-8 text-center">
      <p className="relative font-display text-lg font-semibold">{title}</p>
      <p className="relative mx-auto mt-1 max-w-md text-sm text-muted">{body}</p>
      {cta && <div className="relative mt-5">{cta}</div>}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">{children}</kbd>
}
