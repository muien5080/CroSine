import { useParams } from 'react-router-dom'
import { Button, Card, KpiCard, StatusBadge } from '../components'
import { useAuditDraft } from '../context/AuditDraftContext'
import { REASON_LABELS, formatCurrency, getDemoLineById } from '../mockData'
import './PageStyles.css'

function formatSignedCurrency(amount: number): string {
  if (amount > 0) {
    return `+${formatCurrency(amount)}`
  }
  return formatCurrency(amount)
}

/**
 * Single invoice line detail page, reading sample or live in-memory line data when available.
 */
export function AuditLinePage() {
  const { id = '101', lineId = '1' } = useParams()
  const { getAuditLineById } = useAuditDraft()
  const matchedLine =
    id === 'demo' ? getDemoLineById(lineId) : getAuditLineById(lineId)

  const billedDisplay = matchedLine
    ? formatCurrency(matchedLine.billedPrice)
    : '$1,240.00'
  const contractDisplay = matchedLine
    ? formatCurrency(matchedLine.contractPrice)
    : '$980.00'
  const diffValue = matchedLine ? matchedLine.difference : 260
  const diffDisplay = matchedLine
    ? formatSignedCurrency(matchedLine.difference)
    : '+$260.00'
  const status = matchedLine ? matchedLine.status : 'flagged'
  const backPath = id === 'demo' ? '/demo' : `/audit/${id}`
  const backLabel =
    id === 'demo' ? 'Back to sample report' : 'Back to audit summary'

  return (
    <div className="cs-page">
      <header className="cs-page__header">
        <span className="cs-page__eyebrow">
          {matchedLine
            ? `${matchedLine.invoiceNumber} · ${matchedLine.carrier} · Load ${matchedLine.loadNumber}`
            : `Audit #${id} · Line #${lineId}`}
        </span>
        <h1 className="cs-page__title">
          {matchedLine
            ? `${matchedLine.chargeType} Check`
            : 'Line Item Check'}
        </h1>
        <p className="cs-page__lead">
          {matchedLine
            ? `Side-by-side comparison of billed charges against your contract rate for quantity ${matchedLine.quantity}.`
            : `Side-by-side comparison of what the invoice charged and what your contract rate sheet allows for line #${lineId}.`}
        </p>
        <div className="cs-page__actions">
          <Button to={backPath} variant="secondary">
            {backLabel}
          </Button>
        </div>
      </header>

      <div className="cs-kpi-grid">
        <KpiCard label="Invoice billed" value={billedDisplay} />
        <KpiCard label="Contract rate" value={contractDisplay} />
        <KpiCard
          label="Difference"
          value={diffDisplay}
          tone={status === 'flagged' && diffValue > 0 ? 'problem' : 'default'}
        />
      </div>

      <Card
        title={
          matchedLine
            ? REASON_LABELS[matchedLine.reasonCode]
            : 'Rate comparison notes'
        }
        subtitle="Clear explanation of this line check."
        headerAction={<StatusBadge status={status} />}
      >
        <p className="cs-muted-copy">
          {matchedLine
            ? matchedLine.explanation
            : 'Contract rule excerpts, surcharge checks, and reviewer notes for this line item will be displayed here.'}
        </p>
      </Card>
    </div>
  )
}
