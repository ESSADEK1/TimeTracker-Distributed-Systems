import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Download, File, FileArchive, FileCode, FileSpreadsheet, FileText, ImageIcon, Paperclip, Star, Trash2, UploadCloud, X } from 'lucide-react'
import { uploadFile } from '../lib/api'
import { fileSize, relTime } from '../lib/format'
import type { Attachment } from '../lib/types'
import { cx } from './ui'

interface Pending {
  id: string
  name: string
  pct: number
  error?: string
}

function iconFor(a: { filename: string; mime: string }) {
  const ext = a.filename.split('.').pop()?.toLowerCase() ?? ''
  if (['zip', 'rar', '7z', 'gz', 'tar'].includes(ext)) return FileArchive
  if (['xls', 'xlsx', 'csv', 'numbers'].includes(ext)) return FileSpreadsheet
  if (['js', 'ts', 'tsx', 'go', 'py', 'json', 'html', 'css', 'sql'].includes(ext)) return FileCode
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'rtf'].includes(ext) || a.mime.startsWith('text/')) return FileText
  return File
}

/**
 * Attachment manager: multi-file upload via click, drag & drop or paste, live progress,
 * image gallery with lightbox, set-as-cover, download and delete.
 */
export function Attachments({
  uploadPath,
  items,
  coverId,
  canEdit,
  maxMb,
  onChanged,
  onSetCover,
  onDelete,
}: {
  uploadPath: string
  items: Attachment[]
  coverId: number | null
  canEdit: boolean
  maxMb: number
  onChanged: () => void
  onSetCover: (id: number | null) => void
  onDelete: (id: number) => void
}) {
  const [pending, setPending] = useState<Pending[]>([])
  const [dragging, setDragging] = useState(false)
  const [lightbox, setLightbox] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const images = items.filter((a) => a.isImage)
  const files = items.filter((a) => !a.isImage)

  const upload = async (list: FileList | File[]) => {
    const arr = Array.from(list)
    for (const f of arr) {
      const id = `${f.name}-${Math.random()}`
      if (f.size > maxMb * 1024 * 1024) {
        setPending((p) => [...p, { id, name: f.name, pct: 0, error: `Larger than ${maxMb} MB plan limit` }])
        window.dispatchEvent(new CustomEvent('tt:upgrade', { detail: { message: `"${f.name}" is ${fileSize(f.size)}. Your plan allows files up to ${maxMb} MB.` } }))
        continue
      }
      setPending((p) => [...p, { id, name: f.name, pct: 0 }])
      try {
        await uploadFile(uploadPath, f, (pct) => setPending((p) => p.map((x) => (x.id === id ? { ...x, pct } : x))))
        setPending((p) => p.filter((x) => x.id !== id))
        onChanged()
      } catch (e) {
        setPending((p) => p.map((x) => (x.id === id ? { ...x, error: (e as Error).message } : x)))
      }
    }
  }

  // Paste images/files anywhere while the task is open.
  useEffect(() => {
    if (!canEdit) return
    const onPaste = (e: ClipboardEvent) => {
      const fs = Array.from(e.clipboardData?.files ?? [])
      if (fs.length) {
        e.preventDefault()
        upload(fs)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, uploadPath])

  return (
    <section
      onDragOver={(e) => {
        if (!canEdit) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (canEdit && e.dataTransfer.files.length) upload(e.dataTransfer.files)
      }}
      className="relative"
    >
      <div className="mb-3 flex items-center justify-between">
        <h4 className="flex items-center gap-2 text-sm font-semibold">
          <Paperclip className="size-4 text-muted" /> Attachments <span className="text-xs font-normal text-muted">{items.length}</span>
        </h4>
        {canEdit && (
          <button type="button" onClick={() => input.current?.click()} className="text-xs font-medium text-brand hover:underline">
            + Add files
          </button>
        )}
      </div>
      <input ref={input} type="file" multiple hidden onChange={(e) => (e.target.files && upload(e.target.files), (e.target.value = ''))} />

      {canEdit && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className={cx(
            'mb-3 flex w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 py-5 text-center text-sm transition',
            dragging ? 'scale-[1.01] border-brand bg-brand/10 text-brand' : 'border-line text-muted hover:border-brand/50 hover:bg-surface-2',
          )}
        >
          <UploadCloud className={cx('size-6 transition', dragging && 'animate-bounce')} />
          <span>
            <b className="text-fg">Drop files</b>, click to browse, or paste a screenshot
          </span>
          <span className="text-[11px]">Images, PDFs, docs, archives · up to {maxMb} MB each</span>
        </button>
      )}

      <AnimatePresence>
        {pending.map((p) => (
          <motion.div key={p.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-2 overflow-hidden">
            <div className={cx('rounded-xl border p-2.5 text-xs', p.error ? 'border-danger/40 bg-danger/5' : 'border-line')}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{p.name}</span>
                {p.error ? (
                  <button onClick={() => setPending((x) => x.filter((y) => y.id !== p.id))} className="text-danger" aria-label="Dismiss">
                    <X className="size-3.5" />
                  </button>
                ) : (
                  <span className="font-mono text-muted">{p.pct}%</span>
                )}
              </div>
              {p.error ? <p className="mt-1 text-danger">{p.error}</p> : <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-2"><div className="brand-fill h-full rounded-full transition-all" style={{ width: `${p.pct}%` }} /></div>}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {images.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {images.map((a, i) => (
            <motion.div key={a.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-line bg-surface-2">
              <button type="button" onClick={() => setLightbox(i)} className="block size-full">
                <img src={a.url} alt={a.filename} loading="lazy" className="size-full object-cover transition duration-500 group-hover:scale-110" />
              </button>
              {coverId === a.id && (
                <span className="brand-fill absolute top-1.5 left-1.5 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white">
                  <Star className="size-3 fill-current" /> Cover
                </span>
              )}
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/70 to-transparent p-1.5 opacity-0 transition group-hover:opacity-100">
                <span className="truncate text-[10px] text-white">{a.filename}</span>
                <span className="flex shrink-0 gap-0.5">
                  {canEdit && (
                    <button type="button" onClick={() => onSetCover(coverId === a.id ? null : a.id)} title={coverId === a.id ? 'Remove cover' : 'Make cover'} className="rounded-md p-1 text-white hover:bg-white/20">
                      <Star className={cx('size-3.5', coverId === a.id && 'fill-current')} />
                    </button>
                  )}
                  <a href={`${a.url}?download=1`} title="Download" className="rounded-md p-1 text-white hover:bg-white/20">
                    <Download className="size-3.5" />
                  </a>
                  {canEdit && (
                    <button type="button" onClick={() => onDelete(a.id)} title="Delete" className="rounded-md p-1 text-white hover:bg-danger/80">
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </span>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <div className="space-y-1.5">
          {files.map((a) => {
            const Icon = iconFor(a)
            return (
              <motion.div key={a.id} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="group flex items-center gap-3 rounded-xl border border-line p-2.5 transition hover:border-brand/40">
                <span className="ink-fill flex size-9 shrink-0 items-center justify-center rounded-lg text-white">
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <a href={`${a.url}?download=1`} className="block truncate text-sm font-medium hover:underline">
                    {a.filename}
                  </a>
                  <p className="text-[11px] text-muted">
                    {fileSize(a.size)} · {a.userName} · {relTime(a.createdAt)}
                  </p>
                </div>
                <a href={`${a.url}?download=1`} title="Download" className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-fg">
                  <Download className="size-4" />
                </a>
                {canEdit && (
                  <button type="button" onClick={() => onDelete(a.id)} title="Delete" className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </motion.div>
            )
          })}
        </div>
      )}

      {items.length === 0 && !canEdit && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <ImageIcon className="size-4" /> No files yet.
        </p>
      )}

      <Lightbox images={images} index={lightbox} onIndex={setLightbox} />
    </section>
  )
}

function Lightbox({ images, index, onIndex }: { images: Attachment[]; index: number | null; onIndex: (i: number | null) => void }) {
  useEffect(() => {
    if (index === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onIndex(null)
      }
      if (e.key === 'ArrowRight') onIndex((index + 1) % images.length)
      if (e.key === 'ArrowLeft') onIndex((index - 1 + images.length) % images.length)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [index, images.length, onIndex])
  const img = index !== null ? images[index] : null
  return createPortal(
    <AnimatePresence>
      {img && (
        <motion.div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => onIndex(null)}>
          <motion.img key={img.id} src={img.url} alt={img.filename} initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="max-h-[85vh] max-w-full rounded-xl object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
          <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 text-white" onClick={(e) => e.stopPropagation()}>
            <span className="truncate text-sm">
              {img.filename} · {index! + 1}/{images.length}
            </span>
            <span className="flex gap-2">
              <a href={`${img.url}?download=1`} className="rounded-full bg-white/10 p-2 hover:bg-white/20" aria-label="Download">
                <Download className="size-5" />
              </a>
              <button onClick={() => onIndex(null)} className="rounded-full bg-white/10 p-2 hover:bg-white/20" aria-label="Close">
                <X className="size-5" />
              </button>
            </span>
          </div>
          {images.length > 1 && (
            <>
              <button onClick={(e) => (e.stopPropagation(), onIndex((index! - 1 + images.length) % images.length))} className="absolute left-3 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Previous">
                <ChevronLeft className="size-6" />
              </button>
              <button onClick={(e) => (e.stopPropagation(), onIndex((index! + 1) % images.length))} className="absolute right-3 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Next">
                <ChevronRight className="size-6" />
              </button>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
