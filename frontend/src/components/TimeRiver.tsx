import { useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useErrorToast, useTick } from '../lib/hooks'
import { addDays, dayLabel, dur, ink, readableOn, startOfWeek, time } from '../lib/format'
import type { Entry } from '../lib/types'

const START_H = 6
const END_H = 22
const SPAN = (END_H - START_H) * 60

/**
 * The Time River: a week of entries flowing left to right across the working day.
 * Click a segment to edit; drag its right edge to resize (snaps to 5 minutes).
 */
export function TimeRiver({ entries, onSelect }: { entries: Entry[]; onSelect: (e: Entry) => void }) {
  const { w, wsId, user } = useAuth()
  const qc = useQueryClient()
  const onError = useErrorToast()
  const track = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ id: number; deltaMin: number } | null>(null)
  const now = useTick(entries.some((e) => !e.endAt), 30000)
  const week = startOfWeek(new Date())

  const resize = useMutation({
    mutationFn: ({ id, endAt }: { id: number; endAt: string }) => api(w(`/time-entries/${id}`), { method: 'PATCH', body: { endAt } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['ws', wsId] }),
    onError,
  })

  const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes()

  function startResize(e: RPointerEvent, entry: Entry) {
    e.stopPropagation()
    e.preventDefault()
    const width = track.current?.getBoundingClientRect().width ?? 1
    const x0 = e.clientX
    let delta = 0
    const move = (ev: PointerEvent) => {
      delta = Math.round((((ev.clientX - x0) / width) * SPAN) / 5) * 5
      const minDelta = -Math.floor(entry.durationSeconds / 60) + 5
      delta = Math.max(delta, minDelta)
      setDrag({ id: entry.id, deltaMin: delta })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      if (delta !== 0 && entry.endAt) {
        resize.mutate({ id: entry.id, endAt: new Date(new Date(entry.endAt).getTime() + delta * 60000).toISOString() })
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div className="overflow-x-auto scroll-thin">
      <div className="min-w-[640px]">
        <div className="ml-24 flex justify-between pb-2 font-mono text-[10px] text-muted">
          {Array.from({ length: (END_H - START_H) / 2 + 1 }, (_, i) => (
            <span key={i}>{String(START_H + i * 2).padStart(2, '0')}:00</span>
          ))}
        </div>
        <div className="space-y-1.5">
          {Array.from({ length: 7 }, (_, i) => {
            const day = addDays(week, i)
            const next = addDays(day, 1)
            const dayEntries = entries.filter((e) => {
              const s = new Date(e.startAt)
              return s >= day && s < next
            })
            const total = dayEntries.reduce((a, e) => a + e.durationSeconds, 0)
            const isToday = day.toDateString() === new Date().toDateString()
            return (
              <div key={i} className="flex items-center gap-3">
                <div className="w-21 shrink-0 text-right">
                  <div className={`text-xs font-medium ${isToday ? 'text-brand' : ''}`}>{dayLabel(day)}</div>
                  <div className="font-mono text-[10px] text-muted">{total ? dur(total) : '—'}</div>
                </div>
                <div ref={i === 0 ? track : undefined} className="relative h-9 flex-1 rounded-xl bg-surface-2">
                  {[...Array((END_H - START_H) / 2 - 1)].map((_, k) => (
                    <div key={k} className="absolute inset-y-1.5 w-px bg-line" style={{ left: `${(((k + 1) * 120) / SPAN) * 100}%` }} />
                  ))}
                  {isToday && (
                    <div
                      className="absolute inset-y-0 z-10 w-0.5 rounded bg-danger"
                      style={{ left: `${Math.min(100, Math.max(0, ((minutesOf(new Date(now)) - START_H * 60) / SPAN) * 100))}%` }}
                    />
                  )}
                  {dayEntries.map((e) => {
                    const s = new Date(e.startAt)
                    const endMs = e.endAt ? new Date(e.endAt).getTime() : now
                    const extra = drag?.id === e.id ? drag.deltaMin : 0
                    const startMin = minutesOf(s) - START_H * 60
                    const len = (endMs - s.getTime()) / 60000 + extra
                    const left = Math.max(0, startMin)
                    const width = Math.max(0.6, Math.min(SPAN - left, len - (left - startMin)))
                    if (left >= SPAN || startMin + len <= 0) return null
                    const editable = e.userId === user?.id && !!e.endAt
                    return (
                      <button
                        key={e.id}
                        onClick={() => onSelect(e)}
                        title={`${e.description || 'Untitled'} · ${e.projectName ?? 'No project'} · ${time(e.startAt)}–${e.endAt ? time(e.endAt) : 'now'}`}
                        className={`group absolute inset-y-1 overflow-hidden rounded-md text-left text-[10px] font-medium shadow-sm transition hover:brightness-110 ${!e.endAt ? 'brand-fill' : ''}`}
                        style={{ left: `${(left / SPAN) * 100}%`, width: `${(width / SPAN) * 100}%`, ...(e.endAt ? { background: ink(e.projectColor) ?? '#737373', color: readableOn(ink(e.projectColor) ?? '#737373') } : {}) }}
                      >
                        <span className="block truncate px-1.5 leading-7">{e.description || e.projectName || 'Untitled'}</span>
                        {editable && (
                          <span
                            onPointerDown={(ev) => startResize(ev, e)}
                            className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-white/0 group-hover:bg-white/30"
                            aria-label="Resize entry"
                          />
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
