import { setFormatPrefs } from './format'

export type Accent = 'aurora' | 'ocean' | 'sunset' | 'lime' | 'candy' | 'ember'

export interface Preferences {
  timeFormat: '12h' | '24h'
  weekStart: 'mon' | 'sun'
  dateFormat: 'auto' | 'dmy' | 'mdy' | 'ymd'
  defaultProjectId?: number | null
  defaultBillable: boolean
  idleMinutes: number
  pomodoroFocus: number
  pomodoroBreak: number
  accent: Accent
  density: 'comfortable' | 'compact'
  reduceMotion: boolean
  notifications: boolean
  shortcuts: boolean
  timerInTitle: boolean
  confirmDiscard: boolean
  confetti: boolean
}

export const DEFAULT_PREFS: Preferences = {
  timeFormat: '24h',
  weekStart: 'mon',
  dateFormat: 'auto',
  defaultProjectId: null,
  defaultBillable: false,
  idleMinutes: 10,
  pomodoroFocus: 25,
  pomodoroBreak: 5,
  accent: 'candy',
  density: 'comfortable',
  reduceMotion: false,
  notifications: false,
  shortcuts: true,
  timerInTitle: true,
  confirmDiscard: true,
  confetti: false,
}

// Fuchsia is the brand color; the rest are optional accents users can pick in Settings.
export const ACCENTS: { id: Accent; name: string; colors: [string, string, string] }[] = [
  { id: 'candy', name: 'Fuchsia', colors: ['#C029C2', '#9F22A0', '#DF6CE0'] },
  { id: 'aurora', name: 'Magenta', colors: ['#9D1BA7', '#85178C', '#DD65E6'] },
  { id: 'ember', name: 'Violet', colors: ['#7324DB', '#5F1DB4', '#AE80EA'] },
  { id: 'ocean', name: 'Cobalt', colors: ['#173DE8', '#1332BE', '#788FF2'] },
  { id: 'sunset', name: 'Signal', colors: ['#C7430A', '#AA3909', '#F57138'] },
]

// v2: earlier versions cached the old default accent for everyone.
const CACHE_KEY = 'tt.prefs.v2'

export function mergePrefs(raw: Partial<Preferences> | null | undefined): Preferences {
  return { ...DEFAULT_PREFS, ...(raw ?? {}) }
}

/** Apply visual prefs to <html> and formatting prefs to the format helpers. */
export function applyPrefs(p: Preferences) {
  const el = document.documentElement
  el.dataset.accent = p.accent
  el.dataset.density = p.density
  el.dataset.motion = p.reduceMotion ? 'reduce' : 'full'
  setFormatPrefs({ hour12: p.timeFormat === '12h', weekStartsSunday: p.weekStart === 'sun', dateFormat: p.dateFormat })
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(p))
  } catch {
    /* storage unavailable */
  }
}

/** Apply the last-known prefs before the first render to avoid a flash of the default accent. */
export function applyCachedPrefs() {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (raw) applyPrefs(mergePrefs(JSON.parse(raw)))
  } catch {
    /* ignore */
  }
}
