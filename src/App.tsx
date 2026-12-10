import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components'
import { ProtectedRoute } from './components/ProtectedRoute'
import { AuditDraftProvider } from './context/AuditDraftContext'
import { AuthProvider } from './context/AuthContext'
import {
  AdminPage,
  AuditLinePage,
  AuditPage,
  DemoPage,
  HomePage,
  NotFoundPage,
  StartPage,
} from './pages'

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuditDraftProvider>
          <AppShell>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/demo" element={<DemoPage />} />
              <Route path="/start" element={<StartPage />} />
              <Route
                path="/audit/:id"
                element={
                  <ProtectedRoute requireAuditOwner>
                    <AuditPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/audit/:id/lines/:lineId"
                element={
                  <ProtectedRoute requireAuditOwner>
                    <AuditLinePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute requireAdmin>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </AppShell>
        </AuditDraftProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
