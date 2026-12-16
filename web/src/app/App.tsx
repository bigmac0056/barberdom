import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { BookingPage } from '../features/booking/BookingPage'
import { ManagePage } from '../features/manage/ManagePage'
import { I18nProvider } from '../shared/i18n/i18n'
import { supabase } from '../shared/lib/supabase'
import { Layout, Notice } from '../shared/ui/Layout'
import { NotFoundPage } from './pages'

// Админка — отдельный чанк: клиенты на телефоне её код не скачивают
const AdminApp = lazy(() => import('../features/admin/AdminApp'))

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
})

function PublicSite() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<BookingPage />} />
        <Route path="/b/:token" element={<ManagePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BrowserRouter>
          <Routes>
            <Route
              path="/admin/*"
              element={
                supabase === null ? (
                  <div className="p-6">
                    <Notice>База данных не подключена.</Notice>
                  </div>
                ) : (
                  <Suspense fallback={null}>
                    <AdminApp />
                  </Suspense>
                )
              }
            />
            <Route path="*" element={<PublicSite />} />
          </Routes>
        </BrowserRouter>
      </I18nProvider>
    </QueryClientProvider>
  )
}
