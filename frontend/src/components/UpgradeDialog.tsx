import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUpCircle } from 'lucide-react'
import { Button, Modal } from './ui'

/** Listens for plan-limit (HTTP 402) errors anywhere in the app and offers an upgrade. */
export function UpgradeDialog() {
  const [msg, setMsg] = useState<string | null>(null)
  const nav = useNavigate()
  useEffect(() => {
    const on = (e: Event) => setMsg((e as CustomEvent).detail?.message ?? 'This needs a higher plan.')
    window.addEventListener('tt:upgrade', on)
    return () => window.removeEventListener('tt:upgrade', on)
  }, [])
  return (
    <Modal
      open={!!msg}
      onClose={() => setMsg(null)}
      title={
        <span className="flex items-center gap-2">
          <ArrowUpCircle className="size-5 text-brand" /> This needs a bigger plan
        </span>
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => setMsg(null)}>
            Not now
          </Button>
          <Button
            variant="pulse"
            onClick={() => {
              setMsg(null)
              nav('/app/billing')
            }}
          >
            See plans
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">{msg}</p>
    </Modal>
  )
}
