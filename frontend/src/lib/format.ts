const fmt = { hour12: false, weekStartsSunday: false, dateFormat: "auto" as "auto" | "dmy" | "mdy" | "ymd" }

export function setFormatPrefs(p: Partial<typeof fmt>) {
  Object.assign(fmt, p)
}

export const weekStartsSunday = () => fmt.weekStartsSunday

export function clock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

/** "3h 25m", "45m", "0m" */
export function dur(totalSeconds: number) {
  const m = Math.round(Math.max(0, totalSeconds) / 60)
  const h = Math.floor(m / 60)
  const mm = m % 60
  if (h === 0) return `${mm}m`
  return mm === 0 ? `${h}h` : `${h}h ${mm}m`
}

export function hours(totalSeconds: number, digits = 1) {
  return (totalSeconds / 3600).toFixed(digits)
}

export function money(cents: number, currency = 'USD') {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100)
}

export function time(iso: string | Date) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: fmt.hour12 })
}

export function dayLabel(d: Date) {
  const today = startOfDay(new Date())
  const diff = Math.round((startOfDay(d).getTime() - today.getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === -1) return 'Yesterday'
  if (diff === 1) return 'Tomorrow'
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
}

export function shortDate(iso: string) {
  const d = iso.length === 10 ? parseLocalDate(iso) : new Date(iso)
  const dd = String(d.getDate()).padStart(2, "0")
  const mm = String(d.getMonth() + 1).padStart(2, "0")
  switch (fmt.dateFormat) {
    case "dmy":
      return `${dd}/${mm}`
    case "mdy":
      return `${mm}/${dd}`
    case "ymd":
      return `${d.getFullYear()}-${mm}-${dd}`
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" })
}

export function parseLocalDate(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function startOfDay(d: Date) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

export function startOfWeek(d: Date) {
  const x = startOfDay(d)
  const wd = fmt.weekStartsSunday ? x.getDay() : (x.getDay() + 6) % 7
  x.setDate(x.getDate() - wd)
  return x
}

export function addDays(d: Date, n: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export function isOverdue(due: string | null, done: boolean) {
  if (!due || done) return false
  return parseLocalDate(due) < startOfDay(new Date())
}

export function greeting() {
  const h = new Date().getHours()
  if (h < 5) return 'Working late'
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('')
}

/** datetime-local input value from ISO */
export function toLocalInput(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function limitLabel(n: number) {
  return n < 0 ? '∞' : String(n)
}

export const PROJECT_COLORS = ['#2563EB', '#16A34A', '#D97706', '#DC2626', '#7C3AED', '#0891B2', '#C029C2', '#65A30D', '#0A0A0A', '#525252']

const LABEL_COLORS = ['#0A0A0A', '#404040', '#737373', '#A3A3A3']

/**
 * Near-black project colors are drawn with the ink color instead, which is black in
 * light mode and near-white in dark mode, so they never vanish into the background.
 */
export function ink(color: string | null | undefined): string | undefined {
  if (!color) return undefined
  return /^#(0[0-9a-f]){3}$/i.test(color) ? 'var(--text)' : color
}

/** Black or white, whichever reads better on a #rrggbb background (or on the ink color). */
export function readableOn(hex: string) {
  if (hex === 'var(--text)') return 'var(--bg)'
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#ffffff'
  const n = parseInt(m[1], 16)
  const lin = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  const l = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return l > 0.36 ? '#0a0a0a' : '#ffffff'
}

/** Stable color per label text. */
export function labelColor(label: string) {
  let h = 0
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0
  return LABEL_COLORS[h % LABEL_COLORS.length]
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function relTime(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`
  return shortDate(iso)
}

/** ISO-8601 week number. */
export function isoWeek(d: Date) {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = x.getUTCDay() || 7
  x.setUTCDate(x.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(x.getUTCFullYear(), 0, 1))
  return Math.ceil(((x.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

/** Hour label for calendar gutters, following the 12h/24h preference. */
export function hourLabel(h: number) {
  const d = new Date(2000, 0, 1, h)
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: fmt.hour12 })
}
