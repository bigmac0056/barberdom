import type { Session } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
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
  staffError: boolean
  isManager: boolean
  publicCache: QueryClient
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

const newAdminCache = () => new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
})

function useIsolatedCache() {
  const [cache] = useState(newAdminCache)
  const mounts = useRef(0)
  useEffect(() => {
    const mount = ++mounts.current
    const stillCurrent = () => mount === mounts.current
    return () => queueMicrotask(() => {
      // In development StrictMode remounts effects without discarding the cache.
      if (stillCurrent()) cache.clear()
    })
  }, [cache])
  return cache
}

function PrivateData({ children }: { children: ReactNode }) {
  const cache = useIsolatedCache()
  return <QueryClientProvider client={cache}>{children}</QueryClientProvider>
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const publicCache = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const { data } = adminDb.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return (
    <Account key={session?.user.id ?? 'signed-out'} session={session} loading={loading} publicCache={publicCache}>
      {children}
    </Account>
  )
}

function Account({
  session, loading, publicCache, children,
}: { session: Session | null; loading: boolean; publicCache: QueryClient; children: ReactNode }) {
  const staffCache = useIsolatedCache()
  const userId = session?.user.id ?? null
  const staffQuery = useQuery({
    queryKey: ['staff', userId],
    enabled: userId !== null,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }): Promise<Staff | null> => {
      const { data, error } = await adminDb
        .from('staff_users')
        .select('user_id, shop_id, role, employee_id, employee:employees(name)')
        .eq('user_id', userId!)
        .abortSignal(signal)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const { employee, ...rest } = data as typeof data & { employee: { name: string } | null }
      return { ...rest, employee_name: employee?.name ?? null } as Staff
    },
  }, staffCache)

  const staff = staffQuery.isError ? null : (staffQuery.data ?? null)

  const value: AuthValue = {
    session,
    loading,
    staff,
    staffLoading: staffQuery.isLoading,
    staffError: staffQuery.isError,
    isManager: staff?.role === 'owner' || staff?.role === 'admin',
    publicCache,
    signIn: async (email, password) => {
      const { error } = await adminDb.auth.signInWithPassword({ email: email.trim(), password })
      return error ? error.message : null
    },
    signOut: async () => {
      await adminDb.auth.signOut()
    },
  }

  const scope = staff ? JSON.stringify([staff.user_id, staff.shop_id, staff.role, staff.employee_id]) : 'no-staff'
  return (
    <AuthContext.Provider value={value}>
      <PrivateData key={scope}>{children}</PrivateData>
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
