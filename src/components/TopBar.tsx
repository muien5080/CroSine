import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import './TopBar.css'

/**
 * Global top navigation bar with brand on the left and key links on the right.
 */
export function TopBar() {
  const { session, signOut, authError } = useAuth()
  const navigate = useNavigate()
  const [signOutError, setSignOutError] = useState<string | null>(null)

  const handleSignOut = async () => {
    try {
      await signOut()
      setSignOutError(null)
      navigate('/start')
    } catch (error) {
      setSignOutError(
        error instanceof Error
          ? error.message
          : 'Sign-out failed. Please try again.',
      )
    }
  }

  return (
    <header className="cs-topbar">
      <div className="cs-topbar__inner">
        <Link to="/" className="cs-topbar__brand" aria-label="CroSine home">
          <span className="cs-topbar__mark" aria-hidden="true">
            C
          </span>
          <span>CroSine</span>
        </Link>

        <nav className="cs-topbar__nav" aria-label="Main navigation">
          <NavLink
            to="/demo"
            aria-label="See sample report"
            className={({ isActive }) =>
              ['cs-topbar__link', isActive ? 'cs-topbar__link--active' : '']
                .filter(Boolean)
                .join(' ')
            }
          >
            <span className="cs-topbar__demo-full">See sample report</span>
            <span className="cs-topbar__demo-short" aria-hidden="true">Demo</span>
          </NavLink>

          {session ? (
            <button
              type="button"
              className="cs-topbar__link cs-topbar__link--signin"
              onClick={() => void handleSignOut()}
            >
              Sign out
            </button>
          ) : (
            <NavLink
              to="/start"
              className={({ isActive }) =>
                [
                  'cs-topbar__link',
                  'cs-topbar__link--signin',
                  isActive ? 'cs-topbar__link--active' : '',
                ]
                  .filter(Boolean)
                  .join(' ')
              }
            >
              Sign in
            </NavLink>
          )}
        </nav>
      </div>
      {(signOutError || authError) && (
        <p className="cs-topbar__error" role="alert">
          {signOutError || authError}
        </p>
      )}
    </header>
  )
}
