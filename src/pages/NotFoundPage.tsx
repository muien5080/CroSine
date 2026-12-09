import { Button, Card } from '../components'
import './PageStyles.css'

/**
 * Fallback page when a visitor opens an unrecognized address.
 */
export function NotFoundPage() {
  return (
    <div className="cs-page">
      <header className="cs-page__header">
        <span className="cs-page__eyebrow">Page not found</span>
        <h1 className="cs-page__title">We couldn’t find that page</h1>
        <p className="cs-page__lead">
          The address you opened doesn’t match a page in CroSine.
        </p>
      </header>

      <Card>
        <div className="cs-page__actions" style={{ marginTop: 0 }}>
          <Button to="/" variant="primary">
            Go to home page
          </Button>
          <Button to="/demo" variant="secondary">
            See sample report
          </Button>
        </div>
      </Card>
    </div>
  )
}
