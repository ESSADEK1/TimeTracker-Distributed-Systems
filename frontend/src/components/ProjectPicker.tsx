import { useState } from 'react'
import { Check, ChevronDown, FolderKanban, Hash, Plus, Search, SquareCheck } from 'lucide-react'
import { ink, labelColor } from '../lib/format'
import { useOpenTasks, useProjects, useTags } from '../lib/hooks'
import { Menu, cx } from './ui'

export interface Target {
  projectId: number | null
  taskId: number | null
}

/**
 * One searchable dropdown to choose what time belongs to: a project, or a specific
 * task (which implies its project).
 */
export function TargetPicker({
  value,
  onChange,
  compact,
  dark,
  withTasks = true,
}: {
  value: Target
  onChange: (t: Target) => void
  compact?: boolean
  dark?: boolean
  withTasks?: boolean
}) {
  const { data: projects = [] } = useProjects()
  const { data: tasks = [] } = useOpenTasks()
  const [q, setQ] = useState('')
  const project = projects.find((p) => p.id === value.projectId)
  const task = tasks.find((t) => t.id === value.taskId)
  const needle = q.toLowerCase()
  const plist = projects.filter((p) => p.name.toLowerCase().includes(needle) || p.clientName?.toLowerCase().includes(needle))
  const tlist = withTasks ? tasks.filter((t) => t.title.toLowerCase().includes(needle) || (needle && t.projectName.toLowerCase().includes(needle))).slice(0, 30) : []
  const label = task ? task.title : project ? project.name : withTasks ? 'Project or task' : 'Project'

  return (
    <Menu
      align="right"
      width={320}
      trigger={
        <button
          type="button"
          title={label}
          className={cx(
            'inline-flex h-10 max-w-56 items-center gap-2 rounded-xl px-3 text-sm transition',
            dark ? 'bg-white/15 text-white hover:bg-white/25' : 'border border-line bg-surface hover:border-brand/40 hover:bg-surface-2',
          )}
        >
          {project ? <span className="size-2.5 shrink-0 rounded-full ring-2 ring-white/40" style={{ background: ink(project.color) }} /> : <FolderKanban className="size-4 shrink-0 opacity-70" />}
          {!compact && <span className="truncate">{label}</span>}
          <ChevronDown className="size-3.5 shrink-0 opacity-60" />
        </button>
      }
    >
      <div className="relative mb-1" onClick={(e) => e.stopPropagation()}>
        <Search className="absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects & tasks…" className="h-9 w-full rounded-xl bg-surface-2 pr-3 pl-8 text-sm outline-none" />
      </div>
      <div className="scroll-thin max-h-80 overflow-y-auto">
        <Row active={!value.projectId && !value.taskId} onClick={() => onChange({ projectId: null, taskId: null })}>
          <span className="size-2.5 rounded-full border border-line" /> No project
        </Row>
        {plist.length > 0 && <p className="px-2.5 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-muted uppercase">Projects</p>}
        {plist.map((p) => (
          <Row key={p.id} active={p.id === value.projectId && !value.taskId} onClick={() => onChange({ projectId: p.id, taskId: null })}>
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: ink(p.color) }} />
            <span className="truncate">{p.name}</span>
            {p.clientName && <span className="ml-auto truncate text-xs text-muted">{p.clientName}</span>}
          </Row>
        ))}
        {tlist.length > 0 && <p className="px-2.5 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-muted uppercase">Tasks</p>}
        {tlist.map((t) => (
          <Row key={t.id} active={t.id === value.taskId} onClick={() => onChange({ projectId: t.projectId, taskId: t.id })}>
            <SquareCheck className="size-3.5 shrink-0" style={{ color: ink(t.projectColor) }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{t.title}</span>
              <span className="block truncate text-[11px] text-muted">{t.projectName}</span>
            </span>
          </Row>
        ))}
      </div>
    </Menu>
  )
}

function Row({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cx('flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition hover:bg-surface-2', active && 'bg-brand/8')}>
      {children}
      {active && <Check className="ml-auto size-3.5 shrink-0 text-brand" />}
    </button>
  )
}

/** Back-compat wrapper: pick just a project. */
export function ProjectPicker({ value, onChange, compact, dark }: { value: number | null; onChange: (id: number | null) => void; compact?: boolean; dark?: boolean }) {
  return <TargetPicker value={{ projectId: value, taskId: null }} onChange={(t) => onChange(t.projectId)} compact={compact} dark={dark} withTasks={false} />
}

/** Multi-select tag dropdown with search and create-new. */
export function TagPicker({ value, onChange, dark }: { value: string[]; onChange: (tags: string[]) => void; dark?: boolean }) {
  const { data: all = [] } = useTags()
  const [q, setQ] = useState('')
  const options = Array.from(new Set([...value, ...all]))
  const needle = q.trim().toLowerCase()
  const list = options.filter((t) => t.toLowerCase().includes(needle))
  const canCreate = needle.length > 0 && needle.length <= 30 && !options.some((t) => t.toLowerCase() === needle)
  const toggle = (t: string) => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t].slice(0, 10))
  return (
    <Menu
      align="right"
      width={260}
      trigger={
        <button
          type="button"
          title={value.length ? value.map((t) => '#' + t).join(' ') : 'Tags'}
          className={cx(
            'inline-flex h-10 max-w-40 items-center gap-1.5 rounded-xl px-3 text-sm transition',
            dark ? 'bg-white/15 text-white hover:bg-white/25' : 'border border-line bg-surface hover:border-brand/40 hover:bg-surface-2',
            value.length > 0 && !dark && 'border-brand/40 text-brand',
          )}
        >
          <Hash className="size-4 shrink-0 opacity-70" />
          <span className="truncate">{value.length ? value.join(', ') : 'Tags'}</span>
        </button>
      }
    >
      <div onClick={(e) => e.stopPropagation()}>
        <div className="relative mb-1">
          <Search className="absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canCreate) {
                toggle(q.trim())
                setQ('')
              }
            }}
            placeholder="Find or create a tag…"
            className="h-9 w-full rounded-xl bg-surface-2 pr-3 pl-8 text-sm outline-none"
          />
        </div>
        <div className="scroll-thin max-h-64 overflow-y-auto">
          {canCreate && (
            <button type="button" onClick={() => (toggle(q.trim()), setQ(''))} className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm text-brand hover:bg-surface-2">
              <Plus className="size-3.5" /> Create “{q.trim()}”
            </button>
          )}
          {list.map((t) => (
            <button key={t} type="button" onClick={() => toggle(t)} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-surface-2">
              <span className={cx('flex size-4 items-center justify-center rounded border', value.includes(t) ? 'brand-fill border-transparent text-white' : 'border-line')}>{value.includes(t) && <Check className="size-3" />}</span>
              <span className="size-2 rounded-full" style={{ background: labelColor(t) }} />
              {t}
            </button>
          ))}
          {list.length === 0 && !canCreate && <p className="px-2.5 py-3 text-sm text-muted">No tags yet. Type to create one.</p>}
        </div>
      </div>
    </Menu>
  )
}
