import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Card, StatusBadge } from '../components'
import type { AuditStatus } from '../components'
import { useAuditDraft } from '../context/useAuditDraft'
import {
  REASON_LABELS,
  demoInvoiceLines,
  formatCurrency,
} from '../mockData'
import type { InvoiceLine } from '../mockData'
import './AdminPage.css'
import './PageStyles.css'

type PipelineStatus = 'complete' | 'needs_review' | 'processing' | 'failed'
type StatusFilter = 'all' | PipelineStatus

interface AuditSummary {
  id: string
  company: string
  audit: string
  submitted: string
  status: PipelineStatus
  duration: string
  warnings: string[]
}

const AUDITS: AuditSummary[] = [
  {
    id: 'demo',
    company: 'Northwind Shippers',
    audit: 'October freight audit',
    submitted: 'Today, 10:42 AM',
    status: 'needs_review',
    duration: '4m 12s',
    warnings: ['Invoice lines do not add up to the invoice total', '3 lines need a human check'],
  },
  {
    id: 'AUD-2084',
    company: 'Redwood Foods',
    audit: 'November carrier invoices',
    submitted: 'Today, 9:18 AM',
    status: 'complete',
    duration: '2m 48s',
    warnings: [],
  },
  {
    id: 'AUD-2083',
    company: 'Atlas Industrial',
    audit: 'Q4 regional freight',
    submitted: 'Yesterday, 4:06 PM',
    status: 'needs_review',
    duration: '5m 31s',
    warnings: ['2 spot rates need approval'],
  },
  {
    id: 'AUD-2082',
    company: 'Lakeshore Supply',
    audit: 'October parcel review',
    submitted: 'Yesterday, 1:32 PM',
    status: 'processing',
    duration: '1m 07s',
    warnings: ['Reading 2 of 6 invoices'],
  },
  {
    id: 'AUD-2081',
    company: 'Westfield Labs',
    audit: 'October logistics audit',
    submitted: 'Dec 7, 2026',
    status: 'failed',
    duration: '—',
    warnings: ['Could not read 2 invoice pages'],
  },
]

const PIPELINE_LABELS: Record<PipelineStatus, string> = {
  complete: 'Complete',
  needs_review: 'Needs review',
  processing: 'Processing',
  failed: 'Failed',
}

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'complete', label: 'Complete' },
  { value: 'needs_review', label: 'Needs review' },
  { value: 'processing', label: 'Processing' },
  { value: 'failed', label: 'Failed' },
]

function getRecheckedStatus(line: InvoiceLine, quantity: number, billed: number): AuditStatus {
  if (
    line.reasonCode === 'NEEDS_RECEIPT_CHECK' ||
    line.reasonCode === 'SPOT_QUOTE_CHECK' ||
    line.reasonCode === 'ACCESSORIAL_REVIEW'
  ) {
    return 'needs_human_check'
  }

  const expected = quantity * line.contractUnitPrice
  const difference = billed - expected
  if (Math.abs(difference) <= 0.01) return 'match'
  if (difference > 15) return 'flagged'
  if (difference > 0) return 'within_tolerance'
  return 'match'
}

interface ReviewItemProps {
  line: InvoiceLine
  rawLine: InvoiceLine
  onSave: (line: InvoiceLine, quantity: number, billed: number) => void
  onMarkOk: (line: InvoiceLine) => void
}

function ReviewItem({ line, rawLine, onSave, onMarkOk }: ReviewItemProps) {
  const quantityId = useId()
  const billedId = useId()
  const [quantity, setQuantity] = useState(String(line.quantity))
  const [billed, setBilled] = useState(line.billedPrice.toFixed(2))
  const parsedQuantity = Number(quantity)
  const parsedBilled = Number(billed)
  const quantityInvalid = !Number.isFinite(parsedQuantity) || parsedQuantity <= 0
  const billedInvalid = !Number.isFinite(parsedBilled) || parsedBilled < 0
  const canSave =
    !quantityInvalid && !billedInvalid

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (canSave) onSave(line, parsedQuantity, parsedBilled)
  }

  return (
    <article className="cs-admin-review-item">
      <div className="cs-admin-review-item__heading">
        <div>
          <span className="cs-admin-review-item__company">{line.carrier} <span aria-hidden="true">·</span> Invoice {line.invoiceNumber}</span>
          <h3>{line.chargeType} <span>— Load {line.loadNumber}</span></h3>
        </div>
        <StatusBadge status={line.status} />
      </div>

      <div className="cs-admin-comparison">
        <section className="cs-admin-comparison__raw" aria-label="Values read by AI">
          <span className="cs-admin-label">AI READ · RAW VALUES</span>
          <div className="cs-admin-raw-values">
            <span>Quantity <strong>{rawLine.quantity}</strong></span>
            <span>Invoice line total <strong>{formatCurrency(rawLine.billedPrice)}</strong></span>
          </div>
        </section>
        <section className="cs-admin-comparison__rule" aria-label="Rule conclusion">
          <span className="cs-admin-label">RULES CONCLUDED</span>
          <p>{REASON_LABELS[line.reasonCode]}</p>
          <small>{line.explanation}</small>
          <span className="cs-admin-contract">Contract reference: {formatCurrency(line.contractPrice)}</span>
        </section>
      </div>

      <form className="cs-admin-inline-form" onSubmit={handleSubmit}>
        <div className="cs-admin-inline-form__fields">
          <label htmlFor={quantityId}>
            Correct quantity
            <input
              id={quantityId}
              type="number"
              min="0.01"
              step="any"
              value={quantity}
              aria-invalid={quantityInvalid}
              aria-describedby={quantityInvalid ? `${quantityId}-error` : undefined}
              onChange={(event) => setQuantity(event.target.value)}
              required
            />
            {quantityInvalid && <span id={`${quantityId}-error`} className="cs-admin-field-error" role="status">Enter a quantity greater than zero.</span>}
          </label>
          <label htmlFor={billedId}>
            Correct invoice line total
            <span className="cs-admin-input-prefix">
              <span aria-hidden="true">$</span>
              <input
                id={billedId}
                type="number"
                min="0"
                step="0.01"
                value={billed}
                aria-invalid={billedInvalid}
                aria-describedby={billedInvalid ? `${billedId}-error` : undefined}
                onChange={(event) => setBilled(event.target.value)}
                required
              />
            </span>
            {billedInvalid && <span id={`${billedId}-error`} className="cs-admin-field-error" role="status">Enter a non-negative invoice line total.</span>}
          </label>
        </div>
        <div className="cs-admin-inline-form__actions">
          <Button type="submit" size="sm" disabled={!canSave}>Save and recheck</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => onMarkOk(line)}>Mark OK</Button>
        </div>
      </form>
    </article>
  )
}

/** Internal operations view backed by in-memory demo audits and review data. */
export function AdminPage() {
  const { auditLines, updateAuditLineValues, updateAuditLineStatus } = useAuditDraft()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [companyFilter, setCompanyFilter] = useState('all')
  const [rerunTarget, setRerunTarget] = useState<AuditSummary | null>(null)
  const rerunTriggerRef = useRef<HTMLButtonElement | null>(null)
  const rerunModalRef = useRef<HTMLElement | null>(null)
  const [rerunMessage, setRerunMessage] = useState('')
  const [reviewMessage, setReviewMessage] = useState('')

  useEffect(() => {
    if (rerunTarget) {
      rerunModalRef.current
        ?.querySelector<HTMLButtonElement>('button:not([disabled])')
        ?.focus()
      return
    }
    rerunTriggerRef.current?.focus()
  }, [rerunTarget])

  const companies = useMemo(
    () => [...new Set(AUDITS.map((audit) => audit.company))],
    [],
  )
  const filteredAudits = useMemo(
    () => AUDITS.filter((audit) =>
      (statusFilter === 'all' || audit.status === statusFilter) &&
      (companyFilter === 'all' || audit.company === companyFilter),
    ),
    [companyFilter, statusFilter],
  )
  const reviewLines = useMemo(
    () => auditLines.filter((line) => line.status === 'needs_human_check'),
    [auditLines],
  )

  const clearFilters = () => {
    setStatusFilter('all')
    setCompanyFilter('all')
  }

  const handleSaveAndRecheck = (line: InvoiceLine, quantity: number, billed: number) => {
    updateAuditLineValues(line.id, quantity, billed)
    updateAuditLineStatus(line.id, getRecheckedStatus(line, quantity, billed))
    setReviewMessage(`Invoice ${line.invoiceNumber} was saved and rechecked.`)
  }

  const handleMarkOk = (line: InvoiceLine) => {
    updateAuditLineStatus(line.id, 'accepted')
    setReviewMessage(`Invoice ${line.invoiceNumber} was marked OK and removed from the queue.`)
  }

  const confirmRerun = () => {
    if (!rerunTarget) return
    if (rerunTarget.id === 'demo') {
      auditLines
        .filter((line) => line.auditId === rerunTarget.id && line.status !== 'accepted')
        .forEach((line) => {
          updateAuditLineStatus(
            line.id,
            getRecheckedStatus(line, line.quantity, line.billedPrice),
          )
        })
    }
    setRerunMessage(`Rules re-run for ${rerunTarget.company} · ${rerunTarget.audit}.`)
    setRerunTarget(null)
  }

  const handleRerunDialogKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      setRerunTarget(null)
      return
    }
    if (event.key !== 'Tab') return

    const buttons = rerunModalRef.current?.querySelectorAll<HTMLButtonElement>(
      'button:not([disabled])',
    )
    if (!buttons?.length) return

    const firstButton = buttons[0]
    const lastButton = buttons[buttons.length - 1]
    if (event.shiftKey && document.activeElement === firstButton) {
      event.preventDefault()
      lastButton.focus()
    } else if (!event.shiftKey && document.activeElement === lastButton) {
      event.preventDefault()
      firstButton.focus()
    }
  }

  return (
    <div className="cs-page cs-admin-page">
      <header className="cs-admin-header">
        <div>
          <span className="cs-page__eyebrow">Internal operations</span>
          <h1 className="cs-page__title">Audit admin</h1>
          <p className="cs-page__lead">Monitor recent audit runs and resolve items that need a human review.</p>
        </div>
        <span className="cs-admin-internal-tag"><span aria-hidden="true" /> Internal view</span>
      </header>

      {rerunMessage && <p className="cs-admin-feedback" role="status">{rerunMessage}<button type="button" onClick={() => setRerunMessage('')} aria-label="Dismiss message">×</button></p>}

      <Card
        className="cs-admin-pipeline-card"
        title="Pipeline overview"
        subtitle="Recent invoice audits across all workspaces."
      >
        <div className="cs-admin-filters" aria-label="Filter audits">
          <label>
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              {STATUS_FILTERS.map((filter) => <option key={filter.value} value={filter.value}>{filter.label}</option>)}
            </select>
          </label>
          <label>
            <span>Company</span>
            <select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}>
              <option value="all">All companies</option>
              {companies.map((company) => <option key={company} value={company}>{company}</option>)}
            </select>
          </label>
          {(statusFilter !== 'all' || companyFilter !== 'all') && (
            <button type="button" className="cs-admin-clear-filters" onClick={clearFilters}>Clear filters</button>
          )}
        </div>

        {filteredAudits.length > 0 ? (
          <div className="cs-admin-table-wrap">
            <table className="cs-admin-table">
              <thead>
                <tr><th scope="col">Company / audit</th><th scope="col">Status</th><th scope="col">Duration</th><th scope="col">Warnings</th><th scope="col"><span className="cs-admin-sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {filteredAudits.map((audit) => (
                  <tr key={audit.id}>
                    <td data-label="Company / audit">
                      <strong>{audit.company}</strong>
                      <span className="cs-admin-subline">{audit.audit} <span aria-hidden="true">·</span> {audit.submitted}</span>
                    </td>
                    <td data-label="Status"><span className={`cs-admin-status cs-admin-status--${audit.status}`}>{PIPELINE_LABELS[audit.status]}</span></td>
                    <td data-label="Duration" className="cs-admin-duration">{audit.duration}</td>
                    <td data-label="Warnings">
                      {audit.warnings.length ? (
                        <ul className="cs-admin-warning-list">{audit.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
                      ) : <span className="cs-admin-no-warning">No warnings</span>}
                    </td>
                    <td data-label="Actions"><Button size="sm" variant="secondary" onClick={(event) => { rerunTriggerRef.current = event.currentTarget; setRerunMessage(''); setRerunTarget(audit) }}>Re-run rules</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="cs-admin-empty">
            <span className="cs-admin-empty__icon" aria-hidden="true">⌕</span>
            <h3>No audits match those filters</h3>
            <p>Try a different status or company to see recent runs.</p>
            <Button size="sm" variant="secondary" onClick={clearFilters}>Clear filters</Button>
          </div>
        )}
      </Card>

      <Card
        className="cs-admin-review-card"
        title="Review queue"
        subtitle="AI-extracted invoice lines where a rule needs a person to confirm the evidence."
        headerAction={<span className="cs-admin-queue-count">{reviewLines.length} open</span>}
      >
        {reviewMessage && <p className="cs-admin-feedback" role="status">{reviewMessage}<button type="button" onClick={() => setReviewMessage('')} aria-label="Dismiss message">×</button></p>}
        {reviewLines.length > 0 ? (
          <div className="cs-admin-review-list">
            {reviewLines.map((line) => (
              <ReviewItem
                key={line.id}
                line={line}
                rawLine={demoInvoiceLines.find((rawLine) => rawLine.id === line.id) ?? line}
                onSave={handleSaveAndRecheck}
                onMarkOk={handleMarkOk}
              />
            ))}
          </div>
        ) : (
          <div className="cs-admin-empty cs-admin-empty--queue">
            <span className="cs-admin-empty__icon cs-admin-empty__icon--success" aria-hidden="true">✓</span>
            <h3>You’re all caught up</h3>
            <p>There are no invoice lines waiting for a human check.</p>
          </div>
        )}
      </Card>

      {rerunTarget && (
        <div className="cs-admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setRerunTarget(null) }}>
          <section ref={rerunModalRef} className="cs-admin-modal" role="dialog" aria-modal="true" aria-labelledby="cs-admin-modal-title" aria-describedby="cs-admin-modal-description" onKeyDown={handleRerunDialogKeyDown}>
            <span className="cs-admin-modal__icon" aria-hidden="true">↻</span>
            <h2 id="cs-admin-modal-title">Re-run audit rules?</h2>
            <p id="cs-admin-modal-description">This will re-evaluate the invoice lines for <strong>{rerunTarget.company}</strong> · {rerunTarget.audit}. Existing human review decisions will be kept.</p>
            <div className="cs-admin-modal__actions">
              <Button variant="secondary" onClick={() => setRerunTarget(null)}>Cancel</Button>
              <Button onClick={confirmRerun}>Re-run rules</Button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
