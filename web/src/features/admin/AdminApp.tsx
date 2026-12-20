import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { Skeleton } from '../../shared/ui/kit'
import { AuthProvider, useAuth } from './auth'
import { CalendarPage } from './CalendarPage'
import { ClientsPage } from './ClientsPage'
import { EmployeesPage } from './EmployeesPage'
import { HelpPage } from './HelpPage'
import { LoginPage } from './LoginPage'
import { ServicesPage } from './ServicesPage'
import { StatsPage } from './StatsPage'
import { TodayPage } from './TodayPage'

const ROLE_LABEL = {
  owner: 'Владелец',
  admin: 'Администратор',
  barber: 'Мастер',
} as const

function Shell() {
  const { session, loading, staff, staffLoading, staffError, isManager, signOut } = useAuth()

  if (loading || (session && staffLoading)) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Skeleton rows={4} />
      </div>
    )
  }
  if (!session) return <LoginPage />

  if (!staff) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-4 text-center">
        <p className="text-cream">
          {staffError
            ? 'Не удалось проверить доступ. Проверьте интернет и обновите страницу.'
            : 'У этого аккаунта нет доступа к админке BarberDom.'}
        </p>
        <button type="button" onClick={signOut} className="text-gold-light underline underline-offset-4">
          Выйти
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto min-h-dvh w-full max-w-6xl px-4">
      <header className="flex items-center justify-between gap-3 py-3">
        <div className="flex items-center gap-2">
          <img src="/logo-sm.webp" alt="" width={36} height={36} className="size-9 rounded-full" />
          <div className="leading-tight">
            <p className="font-display text-cream">BarberDom</p>
            <p className="text-xs text-muted">
              {staff.employee_name ?? session.user.email} · {ROLE_LABEL[staff.role]}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="rounded-full border border-line px-4 py-2 text-sm text-cream hover:border-gold/60"
        >
          Выйти
        </button>
      </header>
      <nav className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
        {(isManager
          ? [
              ['/admin', 'Календарь'],
              ['/admin/today', 'Сегодня / Завтра'],
              ['/admin/clients', 'Клиенты'],
              ['/admin/stats', 'Статистика'],
              ['/admin/masters', 'Мастера'],
              ['/admin/services', 'Услуги'],
              ['/admin/help', 'Помощь'],
            ]
          : [
              ['/admin', 'Календарь'],
              ['/admin/today', 'Сегодня / Завтра'],
              ['/admin/clients', 'Мои клиенты'],
              ['/admin/stats', 'Статистика'],
              ['/admin/help', 'Помощь'],
            ]
        ).map(([to, label]) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              `shrink-0 rounded-full px-4 py-2 text-sm font-medium ${
                isActive ? 'bg-smoke text-gold-light ring-1 ring-gold/50' : 'text-muted hover:text-cream'
              }`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<CalendarPage />} />
        <Route path="today" element={<TodayPage />} />
        <Route path="clients" element={<ClientsPage />} />
        <Route path="stats" element={<StatsPage />} />
        <Route path="help" element={<HelpPage />} />
        {isManager && <Route path="services" element={<ServicesPage />} />}
        {isManager && <Route path="masters" element={<EmployeesPage />} />}
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </div>
  )
}

export default function AdminApp() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  )
}
