import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import { AppLayout } from './layouts/AppLayout'
import { Home } from './pages/site/Home'
import { Features } from './pages/site/Features'
import { Solutions } from './pages/site/Solutions'
import { About, Changelog, Contact, Security } from './pages/site/Company'
import { Help } from './pages/site/Help'
import { NotFound, Privacy, Terms } from './pages/site/Legal'
import { Pricing } from './pages/Pricing'
import { Login, Register } from './pages/Auth'
import { Invite } from './pages/Invite'
import { Today } from './pages/Today'
import { Projects } from './pages/Projects'
import { BoardPage } from './pages/Board'
import { Timesheet } from './pages/Timesheet'
import { CalendarPage } from './pages/Calendar'
import { Reports } from './pages/Reports'
import { Team } from './pages/Team'
import { Billing } from './pages/Billing'
import { SettingsPage } from './pages/Settings'
import { Admin } from './pages/Admin'
import { ApiError } from './lib/api'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <AuthProvider>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/features" element={<Features />} />
              <Route path="/solutions/:segment" element={<Solutions />} />
              <Route path="/solutions" element={<Navigate to="/solutions/freelancers" replace />} />
              <Route path="/about" element={<About />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/security" element={<Security />} />
              <Route path="/changelog" element={<Changelog />} />
              <Route path="/help" element={<Help />} />
              <Route path="/legal/terms" element={<Terms />} />
              <Route path="/legal/privacy" element={<Privacy />} />
              <Route path="/pricing" element={<Pricing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/invite/:token" element={<Invite />} />
              <Route path="/app" element={<AppLayout />}>
                <Route index element={<Today />} />
                <Route path="projects" element={<Projects />} />
                <Route path="boards/:boardId" element={<BoardPage />} />
                <Route path="track" element={<Timesheet />} />
                <Route path="calendar" element={<CalendarPage />} />
                <Route path="reports" element={<Reports />} />
                <Route path="team" element={<Team />} />
                <Route path="billing" element={<Billing />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="admin" element={<Admin />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
