import { useTick } from '../lib/hooks'
import { dur, ink } from '../lib/format'
import type { Entry } from '../lib/types'

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }
}

function arc(cx: number, cy: number, r: number, from: number, to: number) {
  const s = polar(cx, cy, r, from)
  const e = polar(cx, cy, r, to)
  const large = to - from > 180 ? 1 : 0
  return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`
}

/**
 * The Day Ring: a 24-hour clock face where every tracked entry is an arc in its
 * project's color. Midnight sits at the top; the dot marks "now".
 */
export function DayRing({ entries, size = 240, label = 'tracked today' }: { entries: Entry[]; size?: number; label?: string }) {
  const running = entries.some((e) => !e.endAt)
  const now = useTick(true, running ? 1000 : 30000)
  const dayStart = new Date(now)
  dayStart.setHours(0, 0, 0, 0)
  const dayMs = 86400000
  const c = size / 2
  const r = size / 2 - 18
  const stroke = Math.max(10, size * 0.07)

  let total = 0
  const arcs = entries.map((e) => {
    const s = Math.max(new Date(e.startAt).getTime(), dayStart.getTime())
    const en = Math.min(e.endAt ? new Date(e.endAt).getTime() : now, dayStart.getTime() + dayMs)
    total += Math.max(0, en - s) / 1000
    const from = ((s - dayStart.getTime()) / dayMs) * 360
    const to = Math.max(from + 0.8, ((en - dayStart.getTime()) / dayMs) * 360)
    return { id: e.id, from, to, color: ink(e.projectColor) ?? '#737373', live: !e.endAt, title: `${e.projectName ?? 'No project'} · ${e.description || 'Untitled'}` }
  })
  const nowDeg = ((now - dayStart.getTime()) / dayMs) * 360
  const nowPt = polar(c, c, r, nowDeg)

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${dur(total)} ${label}`} className="max-w-full">
      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={stroke} />
      {Array.from({ length: 24 }, (_, h) => {
        const p1 = polar(c, c, r - stroke / 2 - 4, h * 15)
        const p2 = polar(c, c, r - stroke / 2 - (h % 6 === 0 ? 11 : 7), h * 15)
        return <line key={h} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="var(--text-muted)" strokeOpacity={h % 6 === 0 ? 0.6 : 0.25} strokeWidth={h % 6 === 0 ? 2 : 1} />
      })}
      {[0, 6, 12, 18].map((h) => {
        const p = polar(c, c, r - stroke / 2 - 22, h * 15)
        return (
          <text key={h} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" className="fill-muted font-mono" fontSize={10}>
            {String(h).padStart(2, '0')}
          </text>
        )
      })}
      {arcs.map((a) => (
        <path key={a.id} d={arc(c, c, r, a.from, a.to)} fill="none" stroke={a.live ? 'var(--brand)' : a.color} strokeWidth={stroke} strokeLinecap="butt">
          <title>{a.title}</title>
        </path>
      ))}
      <circle cx={nowPt.x} cy={nowPt.y} r={stroke / 2 + 2} fill="var(--surface)" stroke={running ? 'var(--brand)' : 'var(--text)'} strokeWidth={2.5} />
      <text x={c} y={c - 6} textAnchor="middle" className="fill-fg font-display" fontSize={size * 0.13} fontWeight={700}>
        {dur(total)}
      </text>
      <text x={c} y={c + size * 0.08} textAnchor="middle" className="fill-muted" fontSize={11}>
        {label}
      </text>
    </svg>
  )
}
