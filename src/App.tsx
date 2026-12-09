import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components'
import { AuditDraftProvider } from './context/AuditDraftContext'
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
      <AuditDraftProvider>
        <AppShell>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/demo" element={<DemoPage />} />
            <Route path="/start" element={<StartPage />} />
            <Route path="/audit/:id" element={<AuditPage />} />
            <Route
              path="/audit/:id/lines/:lineId"
              element={<AuditLinePage />}
            />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </AppShell>
      </AuditDraftProvider>
    </BrowserRouter>
  )
}

export default App
