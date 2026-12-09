import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Card, KpiCard, StatusBadge } from '../components'
import type { AuditStatus } from '../components'
import {
  REASON_LABELS,
  calculateAuditTotals,
  demoAudit,
  demoInvoiceLines,
  demoInvoices,
  formatCurrency,
} from '../mockData'
import './DemoPage.css'

type StatusFilter = 'all' | AuditStatus
type SortDirection = 'desc' | 'asc'

function formatSignedCurrency(amount: number): string {
  if (amount > 0) {
    return `+${formatCurrency(amount)}`
  }
  return formatCurrency(amount)
}

/**
 * Interactive sample freight audit report backed by shared mock data.
 */
export function DemoPage() {
  const navigate = useNavigate()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [showDownloadNotice, setShowDownloadNotice] = useState(false)

  const totals = useMemo(
    () => calculateAuditTotals(demoInvoices, demoInvoiceLines),
    [],
  )

  const duplicateCount = useMemo(
    () => demoInvoices.filter((invoice) => invoice.isDuplicate).length,
    [],
  )

  const filterOptions: Array<{
    value: StatusFilter
    label: string
    count: number
  }> = useMemo(
    () => [
      { value: 'all', label: 'All lines', count: totals.lineCount },
      { value: 'flagged', label: 'Flagged', count: totals.linesFlagged },
      {
        value: 'needs_human_check',
        label: 'Needs a human check',
        count: totals.linesNeedingHumanCheck,
      },
      {
        value: 'within_tolerance',
        label: 'Within tolerance',
        count: totals.linesWithinTolerance,
      },
      { value: 'match', label: 'Match', count: totals.linesMatched },
    ],
    [totals],
  )

  const visibleLines = useMemo(() => {
    const filtered =
      statusFilter === 'all'
        ? demoInvoiceLines
        : demoInvoiceLines.filter((line) => line.status === statusFilter)

    return [...filtered].sort((a, b) => {
      if (sortDirection === 'desc') {
        return b.difference - a.difference
      }
      return a.difference - b.difference
    })
  }, [statusFilter, sortDirection])

  const toggleSortDirection = () => {
    setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))
  }

  return (
    <div className="cs-demo">
      <div className="cs-demo__banner" role="region" aria-label="Sample data notice">
        <div className="cs-demo__banner-copy">
          <span className="cs-demo__banner-title">This is sample data</span>
          <span className="cs-demo__banner-sub">
            Fictional freight carriers and invoices showing how CroSine catches
            overcharges.
          </span>
        </div>
        <Button to="/" variant="primary" size="sm">
          Run this on your invoices
        </Button>
      </div>

      <header className="cs-demo__header">
        <span className="cs-demo__eyebrow">Sample Report</span>
        <h1 className="cs-demo__title">{demoAudit.title}</h1>
        <p className="cs-demo__meta">
          Agreement: {demoAudit.contractName} · {demoAudit.toleranceRule}
        </p>
      </header>

      <div className="cs-demo__kpi-grid" aria-label="Audit summary totals">
        <KpiCard
          label="Total billed"
          value={formatCurrency(totals.totalBilled)}
          helperText={`Across ${totals.invoiceCount} invoices`}
        />
        <KpiCard
          label="Overcharges found"
          value={formatCurrency(totals.overchargesFound)}
          helperText="Confirmed billing errors"
          tone="problem"
        />
        <KpiCard
          label="Lines flagged"
          value={totals.linesFlagged}
          helperText={`Out of ${totals.lineCount} invoice lines`}
          tone="problem"
        />
        <KpiCard
          label="Share of spend overbilled"
          value={`${totals.shareOverbilledPct}%`}
          helperText="Of total billed charges"
          tone="problem"
        />
      </div>

      <Card title="Summary">
        <p className="cs-demo__summary">
          We checked {totals.lineCount} lines across {totals.invoiceCount}{' '}
          invoices totaling {formatCurrency(totals.totalBilled)} and found{' '}
          <strong>{formatCurrency(totals.overchargesFound)}</strong> in
          overcharges across {totals.linesFlagged} flagged lines (
          {totals.shareOverbilledPct}% of billed spend). Issues include{' '}
          {duplicateCount} duplicate invoice numbers, loads billed above the
          contract rate, an unapproved detention charge, a wrong fuel surcharge,
          and a line where the math did not add up. Another{' '}
          {totals.linesNeedingHumanCheck} lines need a human check,{' '}
          {totals.linesWithinTolerance} small differences fell within your
          tolerance rule, and {totals.linesMatched} lines matched your agreement.
        </p>
      </Card>

      <Card
        title="Invoice lines"
        subtitle="Click any line to inspect the contract rate side by side."
      >
        <div className="cs-demo__controls">
          <div
            className="cs-demo__filter-group"
            role="group"
            aria-label="Filter lines by status"
          >
            {filterOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={statusFilter === option.value}
                className={[
                  'cs-demo__filter-btn',
                  statusFilter === option.value
                    ? 'cs-demo__filter-btn--active'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => setStatusFilter(option.value)}
              >
                <span>{option.label}</span>
                <span className="tabular-nums">({option.count})</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="cs-demo__sort-btn"
            onClick={toggleSortDirection}
          >
            Sort by difference:{' '}
            {sortDirection === 'desc' ? 'Largest first ↓' : 'Smallest first ↑'}
          </button>
        </div>

        <div className="cs-demo__table-wrap">
          <table className="cs-demo__table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Carrier</th>
                <th>Load</th>
                <th>Charge</th>
                <th className="cs-demo__num">Contract</th>
                <th className="cs-demo__num">Billed</th>
                <th
                  className="cs-demo__num"
                  aria-sort={
                    sortDirection === 'desc' ? 'descending' : 'ascending'
                  }
                >
                  <button
                    type="button"
                    className="cs-demo__th-sort"
                    onClick={toggleSortDirection}
                  >
                    Difference {sortDirection === 'desc' ? '↓' : '↑'}
                  </button>
                </th>
                <th>Status</th>
                <th>Reason &amp; notes</th>
              </tr>
            </thead>
            <tbody>
              {visibleLines.map((line) => (
                <tr
                  key={line.id}
                  className="cs-demo__row"
                  onClick={() => navigate(`/audit/demo/lines/${line.id}`)}
                >
                  <td data-label="Invoice">
                    <Link
                      to={`/audit/demo/lines/${line.id}`}
                      className="cs-demo__invoice-link"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {line.invoiceNumber}
                    </Link>
                  </td>
                  <td data-label="Carrier">{line.carrier}</td>
                  <td data-label="Load" className="tabular-nums">
                    {line.loadNumber}
                  </td>
                  <td data-label="Charge">
                    <div className="cs-demo__cell-stack">
                      <span>{line.chargeType}</span>
                      {line.quantity > 1 && (
                        <span className="cs-demo__subtext">
                          Qty {line.quantity}
                        </span>
                      )}
                    </div>
                  </td>
                  <td data-label="Contract" className="cs-demo__num">
                    {formatCurrency(line.contractPrice)}
                  </td>
                  <td data-label="Billed" className="cs-demo__num">
                    {formatCurrency(line.billedPrice)}
                  </td>
                  <td
                    data-label="Difference"
                    className={[
                      'cs-demo__num',
                      line.status === 'flagged' && line.difference > 0
                        ? 'cs-demo__diff--problem'
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {formatSignedCurrency(line.difference)}
                  </td>
                  <td data-label="Status">
                    <StatusBadge status={line.status} />
                  </td>
                  <td data-label="Reason" className="cs-demo__reason-cell">
                    <div className="cs-demo__cell-stack">
                      <span className="cs-demo__reason">
                        {REASON_LABELS[line.reasonCode]}
                      </span>
                      <span className="cs-demo__explanation">
                        {line.explanation}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        title="PDF report preview"
        subtitle="Shareable audit summary with line-by-line proof for your carrier or finance team."
        headerAction={
          <Button
            variant="primary"
            onClick={() => setShowDownloadNotice(true)}
          >
            Download sample
          </Button>
        }
      >
        <div className="cs-demo__pdf-preview">
          <div className="cs-demo__pdf-sheet">
            <div>
              <span className="cs-demo__pdf-stat-label">Invoices audited</span>
              <span className="cs-demo__pdf-stat-value">
                {totals.invoiceCount} ({totals.lineCount} lines)
              </span>
            </div>
            <div>
              <span className="cs-demo__pdf-stat-label">Agreed total</span>
              <span className="cs-demo__pdf-stat-value">
                {formatCurrency(totals.totalContract)}
              </span>
            </div>
            <div>
              <span className="cs-demo__pdf-stat-label">
                Disputable overcharges
              </span>
              <span className="cs-demo__pdf-stat-value cs-demo__pdf-stat-value--problem">
                {formatCurrency(totals.overchargesFound)}
              </span>
            </div>
          </div>

          {showDownloadNotice && (
            <div className="cs-demo__pdf-notice" role="status">
              Sample PDF download is coming soon. Every flagged line and
              contract reference above will be included in the exported file.
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}
