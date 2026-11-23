import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import { applyPrefs, mergePrefs, type Preferences } from '../lib/prefs'
import type { User, WorkspaceSummary } from '../lib/types'

interface MeResponse {
  user: User
  workspaces: WorkspaceSummary[]
}

interface AuthState {
  user: User | null
  workspaces: WorkspaceSummary[]
  loading: boolean
  ws: WorkspaceSummary | null
  wsId: number
  prefs: Preferences
  setWsId: (id: number) => void
  setSession: (me: MeResponse) => void
  refreshMe: () => Promise<unknown>
  updatePrefs: (p: Partial<Preferences>) => Promise<void>
  logout: () => Promise<void>
  /** Prefix a workspace-scoped API path, e.g. w('/projects') -> /w/3/projects */
  w: (path: string) => string
  can: (min: 'viewer' | 'member' | 'admin' | 'owner') => boolean
}

const Ctx = createContext<AuthState | null>(null)
const WS_KEY = 'tt.workspace'
const rank = { viewer: 0, member: 1, admin: 2, owner: 3 }
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tt-auth') : null

function storedWs() {
  try {
    return Number(localStorage.getItem(WS_KEY)) || 0
  } catch {
    return 0
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [wsPref, setWsPref] = useState<number>(storedWs)
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<MeResponse>('/me')
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    staleTime: 60_000,
    retry: false,
  })

  const user = me.data?.user ?? null
  const workspaces = useMemo(() => me.data?.workspaces ?? [], [me.data])
  const ws = workspaces.find((w) => w.id === wsPref) ?? workspaces[0] ?? null
  const wsId = ws?.id ?? 0
  const prefs = useMemo(() => mergePrefs(user?.preferences), [user?.preferences])

  useEffect(() => {
    if (user) applyPrefs(prefs)
  }, [user, prefs])

  const setWsId = useCallback(
    (id: number) => {
      setWsPref(id)
      try {
        localStorage.setItem(WS_KEY, String(id))
      } catch {
        /* storage unavailable */
      }
      qc.removeQueries({ predicate: (q) => q.queryKey[0] === 'ws' })
    },
    [qc],
  )

  // Theme: light / dark / follow the OS.
  useEffect(() => {
    const pref = user?.theme ?? 'system'
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', pref === 'dark' || (pref === 'system' && mq.matches))
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [user?.theme])

  const clearSession = useCallback(() => {
    qc.clear()
    qc.setQueryData(['me'], null)
    document.title = 'TimeTracker'
  }, [qc])

  useEffect(() => {
    const onUnauthorized = () => qc.setQueryData(['me'], null)
    const onMessage = (e: MessageEvent) => {
      if (e.data === 'logout') {
        clearSession()
        navigate('/login', { replace: true })
      }
    }
    window.addEventListener('tt:unauthorized', onUnauthorized)
    channel?.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('tt:unauthorized', onUnauthorized)
      channel?.removeEventListener('message', onMessage)
    }
  }, [qc, clearSession, navigate])

  const value: AuthState = {
    user,
    workspaces,
    loading: me.isLoading,
    ws,
    wsId,
    prefs,
    setWsId,
    setSession: (data) => qc.setQueryData(['me'], data),
    refreshMe: () => qc.invalidateQueries({ queryKey: ['me'] }),
    updatePrefs: async (p) => {
      // Optimistic: apply immediately, then persist.
      const prev = qc.getQueryData<MeResponse>(['me'])
      if (prev) qc.setQueryData(['me'], { ...prev, user: { ...prev.user, preferences: { ...prev.user.preferences, ...p } } })
      try {
        qc.setQueryData(['me'], await api<MeResponse>('/me/preferences', { method: 'PATCH', body: p }))
      } catch (e) {
        if (prev) qc.setQueryData(['me'], prev)
        throw e
      }
    },
    logout: async () => {
      await api('/auth/logout', { method: 'POST' }).catch(() => {})
      clearSession()
      channel?.postMessage('logout')
      navigate('/login', { replace: true })
    },
    w: (path) => `/w/${wsId}${path}`,
    can: (min) => !!ws && rank[ws.role] >= rank[min],
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside provider')
  return v
}
