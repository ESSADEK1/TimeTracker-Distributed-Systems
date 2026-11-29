import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Clock3, DollarSign, History, Menu as MenuIcon, MoreHorizontal, Play, Search, Square, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useProjects, useRecentEntries, useTick, useTimer } from '../lib/hooks'
import { clock, dur, ink, time } from '../lib/format'
import { TagPicker, TargetPicker, type Target } from "./ProjectPicker"
import { Kbd, Menu, MenuDivider, MenuItem, cx } from './ui'

/**
 * The Pulse bar: always on top. Idle, it's a quick-start input; while a timer runs it
 * becomes a flowing gradient strip where everything about the running entry is editable.
 */
export function PulseBar({ onOpenPalette, onOpenNav }: { onOpenPalette: () => void; onOpenNav: () => void }) {
  const { running } = useTimer()
  return (
    <div className="sticky top-0 z-30">
      <AnimatePresence mode="wait" initial={false}>
        {running ? (
          <motion.div key="run" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
            <RunningBar onOpenNav={onOpenNav} />
          </motion.div>
        ) : (
          <motion.div key="idle" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
            <IdleBar onOpenPalette={onOpenPalette} onOpenNav={onOpenNav} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function NavButton({ onClick, light }: { onClick: () => void; light?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label="Open navigation" className={cx('flex size-10 shrink-0 items-center justify-center rounded-xl lg:hidden', light ? 'text-white hover:bg-white/15' : 'text-muted hover:bg-surface-2')}>
      <MenuIcon className="size-5" />
    </button>
  )
}

function IdleBar({ onOpenPalette, onOpenNav }: { onOpenPalette: () => void; onOpenNav: () => void }) {
  const { start } = useTimer()
  const { can, prefs } = useAuth()
  const { data: projects = [] } = useProjects()
  const recent = useRecentEntries()
  const [desc, setDesc] = useState('')
  const [target, setTarget] = useState<Target>({ projectId: null, taskId: null })
  const [billable, setBillable] = useState<boolean | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const focus = () => inputRef.current?.focus()
    window.addEventListener('tt:focus-timer', focus)
    return () => window.removeEventListener('tt:focus-timer', focus)
  }, [])

  const projectBillable = projects.find((p) => p.id === target.projectId)?.billable
  const isBillable = billable ?? projectBillable ?? prefs.defaultBillable

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    start.mutate(
      { description: desc, projectId: target.projectId ?? undefined, taskId: target.taskId, billable: isBillable, tags },
      { onSuccess: () => (setDesc(""), setTarget({ projectId: null, taskId: null }), setBillable(null), setTags([])) },
    )
  }

  return (
    <form onSubmit={submit} className="glass flex h-16 items-center gap-1.5 border-b border-line px-3 sm:gap-2.5 sm:px-6">
      <NavButton onClick={onOpenNav} />
      <input
        ref={inputRef}
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder="What are you working on?"
        maxLength={255}
        disabled={!can('member')}
        className="h-10 min-w-0 flex-1 rounded-xl bg-transparent px-1 text-[15px] outline-none placeholder:text-muted"
      />
      <div className="hidden sm:block">
        <TargetPicker value={target} onChange={setTarget} />
      </div>
      <div className="hidden md:block">
        <TagPicker value={tags} onChange={setTags} />
      </div>
      <button
        type="button"
        onClick={() => setBillable(!isBillable)}
        title={isBillable ? 'Billable' : 'Not billable'}
        className={cx('hidden size-10 items-center justify-center rounded-xl transition sm:flex', isBillable ? 'ink-fill' : 'text-muted hover:bg-surface-2')}
      >
        <DollarSign className="size-4" />
      </button>
      <Menu
        align="right"
        width={300}
        trigger={
          <button type="button" title="Resume recent work" className="flex size-10 items-center justify-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-fg">
            <History className="size-4" />
          </button>
        }
      >
        <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold tracking-wider text-muted uppercase">Resume recent work</p>
        {(recent.data ?? []).length === 0 && <p className="px-2.5 py-3 text-sm text-muted">Nothing tracked in the last 2 weeks.</p>}
        {(recent.data ?? []).map((e) => (
          <MenuItem key={e.id} onClick={() => start.mutate({ description: e.description, projectId: e.projectId, taskId: e.taskId, billable: e.billable, tags: e.tags })}>
            <span className="h-7 w-1 shrink-0 rounded-full" style={{ background: ink(e.projectColor) ?? 'var(--border)' }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{e.description || e.taskTitle || 'Untitled'}</span>
              <span className="block truncate text-[11px] text-muted">{e.projectName ?? 'No project'}</span>
            </span>
            <Play className="size-3.5 shrink-0 text-brand" />
          </MenuItem>
        ))}
      </Menu>
      <button
        type="button"
        onClick={onOpenPalette}
        className="hidden h-10 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs text-muted transition hover:border-brand/40 hover:text-fg lg:inline-flex"
      >
        <Search className="size-3.5" /> Search <Kbd>Ctrl K</Kbd>
      </button>
      <motion.button
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.92 }}
        type="submit"
        disabled={start.isPending || !can('member')}
        aria-label="Start timer"
        title="Start timer (S)"
        className="brand-fill flex size-11 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-50"
      >
        <Play className="ml-0.5 size-4 fill-current" />
      </motion.button>
    </form>
  )
}

function RunningBar({ onOpenNav }: { onOpenNav: () => void }) {
  const { running, stop, update, discard } = useTimer()
  const { wsId, prefs } = useAuth()
  const now = useTick(true)
  const [desc, setDesc] = useState(running?.description ?? '')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [startInput, setStartInput] = useState('')

  useEffect(() => setDesc(running?.description ?? ''), [running?.id, running?.description])
  useEffect(() => {
    if (!confirmDiscard) return
    const t = setTimeout(() => setConfirmDiscard(false), 3500)
    return () => clearTimeout(t)
  }, [confirmDiscard])

  if (!running) return null
  const elapsed = (now - new Date(running.startAt).getTime()) / 1000
  const otherWs = running.workspaceId !== wsId
  const startDate = new Date(running.startAt)

  const saveDesc = () => desc !== running.description && update.mutate({ description: desc })
  const shiftStart = (minutes: number) => update.mutate({ startAt: new Date(startDate.getTime() - minutes * 60000).toISOString() })
  const setStartTo = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number)
    if (Number.isNaN(h) || Number.isNaN(m)) return
    const d = new Date(startDate)
    d.setHours(h, m, 0, 0)
    if (d.getTime() > Date.now()) d.setDate(d.getDate() - 1)
    update.mutate({ startAt: d.toISOString() })
  }
  const doDiscard = () => {
    if (prefs.confirmDiscard && !confirmDiscard) return setConfirmDiscard(true)
    discard.mutate()
    setConfirmDiscard(false)
  }

  const startMenu = (
    <div className="space-y-2 p-1.5" onClick={(e) => e.stopPropagation()}>
      <p className="text-[10px] font-semibold tracking-wider text-muted uppercase">Started at {time(startDate)}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {[5, 15, 30].map((m) => (
          <button key={m} type="button" onClick={() => shiftStart(m)} className="rounded-lg bg-surface-2 py-1.5 text-xs font-medium hover:bg-brand/10 hover:text-brand">
            −{m}m
          </button>
        ))}
      </div>
      <div className="flex gap-1.5">
        <input type="time" value={startInput} onChange={(e) => setStartInput(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-sm outline-none focus:border-brand" />
        <button type="button" onClick={() => startInput && setStartTo(startInput)} className="brand-fill rounded-lg px-3 text-xs font-semibold text-white">
          Set
        </button>
      </div>
    </div>
  )

  return (
    <div className="brand-fill relative flex h-16 items-center gap-1.5 px-3 text-white sm:gap-2.5 sm:px-6">
      <NavButton onClick={onOpenNav} light />
      <span className="live-dot hidden size-2.5 shrink-0 rounded-full bg-white text-white sm:block" />
      <div className="min-w-0 flex-1">
        <input
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          onBlur={saveDesc}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          placeholder={running.taskTitle ?? 'Add a description'}
          maxLength={255}
          className="w-full truncate rounded-lg bg-transparent px-1 text-sm font-semibold text-white outline-none placeholder:text-white/70 focus:bg-white/15"
        />
        <p className="truncate px-1 text-xs text-white/80">
          {running.projectName ?? 'No project'}
          {running.taskTitle && ` · ${running.taskTitle}`}
          {otherWs && ' · other workspace'}
        </p>
      </div>
      {!otherWs && (
        <div className="hidden lg:block">
          <TagPicker dark value={running.tags} onChange={(t) => update.mutate({ tags: t })} />
        </div>
      )}
      {!otherWs && (
        <div className="hidden md:block">
          <TargetPicker
            dark
            compact
            value={{ projectId: running.projectId, taskId: running.taskId }}
            onChange={(t) => update.mutate(t.taskId ? { taskId: t.taskId } : t.projectId ? { projectId: t.projectId, clearTask: true } : { clearProject: true, clearTask: true })}
          />
        </div>
      )}
      <div className="hidden md:block">
        <Menu
          align="right"
          width={240}
          trigger={
            <button type="button" title="Adjust start time" className="flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-medium hover:bg-white/25">
              <Clock3 className="size-3.5" /> {time(startDate)}
            </button>
          }
        >
          {startMenu}
        </Menu>
      </div>
      <button
        type="button"
        onClick={() => update.mutate({ billable: !running.billable })}
        title={running.billable ? 'Billable' : 'Not billable'}
        className={cx('hidden size-10 items-center justify-center rounded-xl transition sm:flex', running.billable ? 'bg-white text-ink' : 'bg-white/15 text-white/70 hover:bg-white/25')}
      >
        <DollarSign className="size-4" />
      </button>
      <span className="px-1 font-mono text-lg font-semibold tabular sm:text-2xl">{clock(elapsed)}</span>
      <AnimatePresence>
        {confirmDiscard && (
          <motion.span initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="hidden text-xs font-semibold lg:inline">
            Click again to discard {dur(elapsed)}
          </motion.span>
        )}
      </AnimatePresence>
      <button
        type="button"
        onClick={doDiscard}
        title="Discard this timer"
        className={cx('hidden size-10 items-center justify-center rounded-xl transition sm:flex', confirmDiscard ? 'bg-white text-danger' : 'bg-white/15 hover:bg-white/25')}
      >
        <Trash2 className="size-4" />
      </button>
      <div className="sm:hidden">
        <Menu
          align="right"
          width={260}
          trigger={
            <button type="button" aria-label="Timer options" className="flex size-9 items-center justify-center rounded-xl bg-white/15">
              <MoreHorizontal className="size-4" />
            </button>
          }
        >
          {startMenu}
          <MenuDivider />
          <MenuItem onClick={() => update.mutate({ billable: !running.billable })}>
            <DollarSign className="size-4" /> {running.billable ? 'Mark not billable' : 'Mark billable'}
          </MenuItem>
          <MenuItem danger onClick={() => discard.mutate()}>
            <Trash2 className="size-4" /> Discard timer
          </MenuItem>
        </Menu>
      </div>
      <motion.button
        whileHover={{ scale: 1.08 }}
        whileTap={{ scale: 0.9 }}
        onClick={() => stop.mutate(undefined)}
        disabled={stop.isPending}
        aria-label="Stop timer"
        title="Stop timer (S)"
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-ink shadow-lg"
      >
        <Square className="size-4 fill-current" />
      </motion.button>
    </div>
  )
}
