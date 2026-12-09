import { Button, Card, StatusBadge } from '../components'
import './PageStyles.css'

/**
 * Workspace administration placeholder page.
 */
export function AdminPage() {
  return (
    <div className="cs-page">
      <header className="cs-page__header">
        <span className="cs-page__eyebrow">Workspace settings</span>
        <h1 className="cs-page__title">Admin</h1>
        <p className="cs-page__lead">
          Manage your company rate tolerances, team members, and reporting
          preferences.
        </p>
      </header>

      <div className="cs-two-col">
        <Card
          title="Rounding & tolerance rules"
          subtitle="Decide when small differences count as acceptable."
          headerAction={<StatusBadge status="within_tolerance" />}
        >
          <p className="cs-muted-copy">
            Tolerance thresholds for minor rounding or fuel adjustments will be
            configurable here.
          </p>
        </Card>

        <Card
          title="Team access"
          subtitle="Choose who can upload invoices and approve reports."
          headerAction={<StatusBadge status="match" />}
        >
          <p className="cs-muted-copy">
            Team invitations and review permissions will appear here when user
            accounts are connected.
          </p>
        </Card>
      </div>

      <div>
        <Button to="/" variant="secondary">
          Return home
        </Button>
      </div>
    </div>
  )
}
