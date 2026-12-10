import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export interface AuthProfile {
  id: string
  email: string | null
  company_name: string | null
  industry: string | null
  invoice_volume_range: string | null
  consent_given: boolean
  consent_at: string | null
  role: 'customer' | 'admin'
}

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: AuthProfile | null
  loading: boolean
  authError: string | null
  refreshSession: () => Promise<Session | null>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

async function loadProfile(userId: string): Promise<AuthProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id,email,company_name,industry,invoice_volume_range,consent_given,consent_at,role',
    )
    .eq('id', userId)
    .maybeSingle()

  if (error) throw error
  return data as AuthProfile | null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<AuthProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  const applySession = useCallback(async (nextSession: Session | null) => {
    setSession(nextSession)
    setAuthError(null)
    if (!nextSession?.user) {
      setProfile(null)
      return
    }
    try {
      setProfile(await loadProfile(nextSession.user.id))
    } catch (error) {
      setProfile(null)
      setAuthError(
        error instanceof Error
          ? `Your session could not be loaded: ${error.message}`
          : 'Your session could not be loaded.',
      )
      throw error
    }
  }, [])

  const refreshSession = useCallback(async (): Promise<Session | null> => {
    try {
      const { data, error } = await supabase.auth.getSession()
      if (error) throw error
      await applySession(data.session)
      return data.session
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? `Your session could not be refreshed: ${error.message}`
          : 'Your session could not be refreshed.',
      )
      throw error
    }
  }, [applySession])

  useEffect(() => {
    let active = true

    void refreshSession().catch(() => undefined).finally(() => {
      if (active) setLoading(false)
    })

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      void applySession(nextSession).catch(() => undefined).finally(() => {
        if (active) setLoading(false)
      })
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [refreshSession])

  const signOut = async () => {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    setSession(null)
    setProfile(null)
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        authError,
        refreshSession,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}
