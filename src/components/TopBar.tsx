import { Link, NavLink } from 'react-router-dom'
import './TopBar.css'

/**
 * Global top navigation bar with brand on the left and key links on the right.
 */
export function TopBar() {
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
            to="/admin"
            className={({ isActive }) =>
              ['cs-topbar__link', isActive ? 'cs-topbar__link--active' : '']
                .filter(Boolean)
                .join(' ')
            }
          >
            Admin
          </NavLink>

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
        </nav>
      </div>
    </header>
  )
}
