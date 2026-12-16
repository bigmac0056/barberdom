import type { Session } from '@supabase/supabase-js'
import { useQuery } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { adminDb } from './client'

export type Role = 'owner' | 'admin' | 'barber'

export type Staff = {
  user_id: string
  shop_id: string
  role: Role
  employee_id: string | null
  employee_name: string | null
}

type AuthValue = {
  session: Session | null
  loading: boolean
  staff: Staff | null
  staffLoading: boolean
  isManager: boolean
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    adminDb.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = adminDb.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id ?? null
  const staffQuery = useQuery({
    queryKey: ['staff', userId],
    enabled: userId !== null,
    queryFn: async (): Promise<Staff | null> => {
      const { data, error } = await adminDb
        .from('staff_users')
        .select('user_id, shop_id, role, employee_id, employee:employees(name)')
        .eq('user_id', userId!)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const { employee, ...rest } = data as typeof data & { employee: { name: string } | null }
      return { ...rest, employee_name: employee?.name ?? null } as Staff
    },
  })

  const staff = staffQuery.data ?? null

  const value: AuthValue = {
    session,
    loading,
    staff,
    staffLoading: staffQuery.isLoading,
    isManager: staff?.role === 'owner' || staff?.role === 'admin',
    signIn: async (email, password) => {
      const { error } = await adminDb.auth.signInWithPassword({ email: email.trim(), password })
      return error ? error.message : null
    },
    signOut: async () => {
      await adminDb.auth.signOut()
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
