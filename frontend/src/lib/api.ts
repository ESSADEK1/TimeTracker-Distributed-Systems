// Thin fetch wrapper: cookies for auth, double-submit CSRF header, one silent
// refresh on 401, and a global event when a plan limit blocks an action.

export class ApiError extends Error {
  status: number
  code: string
  extra?: Record<string, unknown>
  constructor(status: number, code: string, message: string, extra?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

let csrfToken = ''
let refreshing: Promise<boolean> | null = null

async function ensureCsrf() {
  if (csrfToken) return
  const res = await fetch('/api/auth/csrf', { credentials: 'same-origin' })
  csrfToken = (await res.json()).csrfToken
}

async function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      await ensureCsrf()
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-CSRF-Token': csrfToken },
      })
      // 409: another tab rotated the session a moment ago and the shared cookies are already fresh.
      return res.ok || res.status === 409
    })().finally(() => {
      setTimeout(() => (refreshing = null), 0)
    })
  }
  return refreshing
}

type Options = { method?: string; body?: unknown; signal?: AbortSignal }

async function send(path: string, opts: Options): Promise<Response> {
  const method = opts.method ?? 'GET'
  const headers: Record<string, string> = {}
  if (method !== 'GET') {
    await ensureCsrf()
    headers['X-CSRF-Token'] = csrfToken
  }
  const isForm = opts.body instanceof FormData
  if (opts.body !== undefined && !isForm) headers["Content-Type"] = "application/json"
  return fetch("/api" + path, {
    method,
    headers,
    credentials: "same-origin",
    body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
    signal: opts.signal,
  })
}

export async function apiRaw(path: string, opts: Options = {}): Promise<Response> {
  let res = await send(path, opts)
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refreshSession()) res = await send(path, opts)
  }
  if (res.status === 403) {
    const clone = res.clone()
    const body = await clone.json().catch(() => null)
    if (body?.error?.code === 'csrf') {
      csrfToken = ''
      res = await send(path, opts)
    }
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const e = body?.error ?? { code: 'unknown', message: res.statusText || 'Request failed' }
    const err = new ApiError(res.status, e.code, e.message, e.extra)
    if (res.status === 402) {
      window.dispatchEvent(new CustomEvent('tt:upgrade', { detail: { message: e.message, feature: e.extra?.feature } }))
    }
    if (res.status === 401) window.dispatchEvent(new Event('tt:unauthorized'))
    throw err
  }
  return res
}

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const res = await apiRaw(path, opts)
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export const tz = Intl.DateTimeFormat().resolvedOptions().timeZone

/** Download a server-generated file (e.g. CSV) with the session cookies. */
export async function download(path: string, filename: string) {
  const res = await apiRaw(path)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function xhrUpload(path: string, file: File, onProgress?: (pct: number) => void): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api' + path)
    xhr.withCredentials = true
    xhr.setRequestHeader('X-CSRF-Token', csrfToken)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => {
      let body: any = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        /* non-JSON */
      }
      resolve({ status: xhr.status, body })
    }
    xhr.onerror = () => reject(new ApiError(0, 'network', 'Upload failed. Check your connection.'))
    const fd = new FormData()
    fd.append('file', file)
    xhr.send(fd)
  })
}

/** Upload a file as multipart "file" with progress callbacks. */
export async function uploadFile<T>(path: string, file: File, onProgress?: (pct: number) => void): Promise<T> {
  await ensureCsrf()
  let res = await xhrUpload(path, file, onProgress)
  if (res.status === 401 && (await refreshSession())) res = await xhrUpload(path, file, onProgress)
  if (res.status >= 400) {
    const e = res.body?.error ?? { code: 'unknown', message: 'Upload failed' }
    if (res.status === 402) window.dispatchEvent(new CustomEvent('tt:upgrade', { detail: { message: e.message } }))
    throw new ApiError(res.status, e.code, e.message, e.extra)
  }
  return res.body as T
}
