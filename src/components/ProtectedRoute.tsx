import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

interface ProtectedRouteProps {
  children: ReactNode
  requireAdmin?: boolean
  requireAuditOwner?: boolean
}

export function ProtectedRoute({
  children,
  requireAdmin = false,
  requireAuditOwner = false,
}: ProtectedRouteProps) {
  const location = useLocation()
  const { refreshSession } = useAuth()
  const [status, setStatus] = useState<'checking' | 'allowed' | 'denied'>('checking')
  const [message, setMessage] = useState('Checking your session...')

  useEffect(() => {
    let active = true
    setStatus('checking')
    setMessage('Checking your session...')

    const checkAccess = async () => {
      try {
        const session = await refreshSession()
        if (!session?.user) {
          if (active) {
            setStatus('denied')
            setMessage('Please sign in to open this page.')
          }
          return
        }

        if (requireAdmin) {
          const { data, error } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', session.user.id)
            .maybeSingle()
          if (error) throw error
          if (active) {
            setStatus(data?.role === 'admin' ? 'allowed' : 'denied')
            if (data?.role !== 'admin') {
              setMessage('This page is available to administrators only.')
            }
          }
          return
        }

        if (requireAuditOwner) {
          const auditId = location.pathname.split('/')[2]
          const { data, error } = await supabase
            .from('batches')
            .select('user_id')
            .eq('id', auditId)
            .maybeSingle()
          if (error) throw error
          if (active) {
            const allowed = data?.user_id === session.user.id
            setStatus(allowed ? 'allowed' : 'denied')
            if (!allowed) {
              setMessage('That audit does not belong to your account.')
            }
          }
          return
        }

        if (active) setStatus('allowed')
      } catch {
        if (active) {
          setStatus('denied')
          setMessage('We could not verify your session. Check your connection and try again.')
        }
      }
    }

    void checkAccess()
    return () => {
      active = false
    }
  }, [location.pathname, refreshSession, requireAdmin, requireAuditOwner])

  if (status === 'checking') {
    return <p role="status">{message}</p>
  }
  if (status === 'denied') {
    if (message.includes('session')) {
      return <p role="alert">{message}</p>
    }
    return <Navigate to="/start" replace state={{ accessMessage: message }} />
  }
  return children
}
