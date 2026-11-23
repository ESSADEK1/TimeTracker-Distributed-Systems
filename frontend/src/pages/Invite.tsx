import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { MailOpen } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { Button, Card, Logo, PageLoader } from '../components/ui'

export function Invite() {
  const { token = '' } = useParams()
  const { user, refreshMe, setWsId } = useAuth()
  const nav = useNavigate()
  const info = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api<{ workspaceName: string; email: string; role: string }>(`/invites/${encodeURIComponent(token)}`),
    retry: false,
  })
  const accept = useMutation({
    mutationFn: () => api<{ workspaceId: number }>(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' }),
    onSuccess: async (r) => {
      await refreshMe()
      setWsId(r.workspaceId)
      nav('/app')
    },
  })
  const next = `/invite/${token}`

  return (
    <div className="grid-dots flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md p-8 text-center">
        <Logo className="mb-8 justify-center" />
        {info.isLoading ? (
          <PageLoader />
        ) : info.isError ? (
          <>
            <p className="font-display text-xl font-semibold">This invite isn't valid</p>
            <p className="mt-2 text-sm text-muted">It may have expired or already been used. Ask your teammate for a new link.</p>
          </>
        ) : (
          <>
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-brand/10 text-brand">
              <MailOpen className="size-6" />
            </div>
            <p className="font-display text-xl font-semibold">Join {info.data!.workspaceName}</p>
            <p className="mt-2 text-sm text-muted">
              You've been invited as <b className="text-fg">{info.data!.role}</b> ({info.data!.email}).
            </p>
            {accept.error && <p className="mt-4 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{(accept.error as Error).message}</p>}
            <div className="mt-6 flex flex-col gap-2">
              {user ? (
                <Button variant="pulse" size="lg" onClick={() => accept.mutate()} loading={accept.isPending}>
                  Accept invite
                </Button>
              ) : (
                <>
                  <Link to={`/register?email=${encodeURIComponent(info.data!.email)}&next=${encodeURIComponent(next)}`}>
                    <Button variant="pulse" size="lg" className="w-full">
                      Create account & join
                    </Button>
                  </Link>
                  <Link to="/login" state={{ from: next }}>
                    <Button variant="ghost" className="w-full">
                      I already have an account
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  )
}
