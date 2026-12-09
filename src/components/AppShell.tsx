import type { ReactNode } from 'react'
import { TopBar } from './TopBar'
import './AppShell.css'

export interface AppShellProps {
  children: ReactNode
}

/**
 * Shared page wrapper providing the top bar and spacious content container.
 */
export function AppShell({ children }: AppShellProps) {
  return (
    <div className="cs-shell">
      <TopBar />
      <main className="cs-shell__main">{children}</main>
    </div>
  )
}
