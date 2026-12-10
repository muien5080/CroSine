import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button, Card, KpiCard, StatusBadge } from '../components'
import type { AuditStatus } from '../components'
import {
  fetchReportForBatch,
  loadAuditData,
  runRulesForBatch,
  updateAuditResultDecision,
} from '../lib/auditData'
import type {
  AuditData,
  AuditLine,
  ReportDownload,
} from '../lib/auditData'
import {
  REASON_LABELS,
  formatCurrency,
} from '../mockData'
import './AuditPage.css'

type StatusFilter = 'all' | AuditStatus
type SortDirection = 'desc' | 'asc'

const RUNNING_STEPS = [
  'Uploading',
  'Reading documents',
  'Checking against your rates',
  'Report ready',
] as const

function formatSignedCurrency(amount: number): string {
  return amount > 0 ? `+${formatCurrency(amount)}` : formatCurrency(amount)
}

function formatDate(value: string): string {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
}

function downloadSignedReport(
  download: ReportDownload,
  filename: string,
): void {
  const anchor = document.createElement('a')
  anchor.href = download.signed_url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

export function AuditPage() {
  const { id = '' } = useParams()
  const [data, setData] = useState<AuditData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [retryError, setRetryError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [actionLineId, setActionLineId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [invoiceSearch, setInvoiceSearch] = useState('')
  const [copiedDispute, setCopiedDispute] = useState(false)
  const [barFeedback, setBarFeedback] = useState<string | null>(null)

  const refresh = useCallback(
    async (showLoading = false): Promise<boolean> => {
      if (showLoading) setLoading(true)
      setLoadError(null)
      try {
        const next = await loadAuditData(id)
        if (!next) throw new Error('This audit was not found.')
        setData(next)
        return true
      } catch (error) {
        setLoadError(
          error instanceof Error
            ? error.message
            : 'The audit could not be loaded.',
        )
        return false
      } finally {
        if (showLoading) setLoading(false)
      }
    },
    [id],
  )

  useEffect(() => {
    void refresh(true)
  }, [refresh])

  useEffect(() => {
    if (
      data?.batch.status !== 'reading' &&
      data?.batch.status !== 'checking'
    ) {
      return
    }
    const interval = window.setInterval(() => {
      void refresh(false)
    }, 3000)
    return () => window.clearInterval(interval)
  }, [data?.batch.status, refresh])

  const lines = data?.lines ?? []
  const totals = useMemo(() => {
    const totalBilled = data?.batch.totals.billed ?? 0
    const totalContract = data?.batch.totals.expected ?? 0
    const overchargesFound = data?.batch.totals.overbilled ?? 0
    const lineCount = lines.length
    const linesFlagged = lines.filter((line) => line.status === 'flagged').length
    const linesNeedingHumanCheck = lines.filter(
      (line) => line.status === 'needs_human_check',
    ).length
    const linesWithinTolerance = lines.filter(
      (line) => line.status === 'within_tolerance',
    ).length
    const linesMatched = lines.filter(
      (line) => line.status === 'match',
    ).length
    const linesAccepted = lines.filter(
      (line) => line.status === 'accepted',
    ).length
    return {
      invoiceCount: data?.invoices.length ?? 0,
      lineCount,
      totalBilled,
      totalContract,
      overchargesFound,
      linesFlagged,
      linesNeedingHumanCheck,
      linesWithinTolerance,
      linesMatched,
      linesAccepted,
      shareOverbilledPct:
        totalBilled > 0
          ? Number(((overchargesFound / totalBilled) * 100).toFixed(1))
          : 0,
    }
  }, [data, lines])

  const flaggedLines = useMemo(
    () => lines.filter((line) => line.status === 'flagged'),
    [lines],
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
      {
        value: 'accepted',
        label: 'Accepted difference',
        count: totals.linesAccepted,
      },
    ],
    [totals],
  )

  const visibleLines = useMemo(() => {
    const query = invoiceSearch.trim().toLowerCase()
    const filtered = lines.filter((line) => {
      if (statusFilter !== 'all' && line.status !== statusFilter) return false
      return !query || line.invoiceNumber.toLowerCase().includes(query)
    })
    return [...filtered].sort((a, b) =>
      sortDirection === 'desc'
        ? b.difference - a.difference
        : a.difference - b.difference,
    )
  }, [lines, statusFilter, invoiceSearch, sortDirection])

  const handleAction = async (
    line: AuditLine,
    decision: 'confirmed' | 'approved' | 'resolved',
  ) => {
    setActionLineId(line.id)
    setActionError(null)
    try {
      await updateAuditResultDecision(id, line.auditResultId, decision)
      const refreshed = await refresh(false)
      if (!refreshed) {
        throw new Error('The action saved, but the audit could not refresh.')
      }
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'The line action could not be saved.',
      )
    } finally {
      setActionLineId(null)
    }
  }

  const handleRetry = async () => {
    setRetrying(true)
    setRetryError(null)
    try {
      await runRulesForBatch(id)
      const refreshed = await refresh(false)
      if (!refreshed) {
        throw new Error('The audit retried, but the updated status could not be loaded.')
      }
    } catch (error) {
      setRetryError(
        error instanceof Error
          ? error.message
          : 'The audit could not be retried.',
      )
    } finally {
      setRetrying(false)
    }
  }

  const handleExportCsv = async () => {
    if (flaggedLines.length === 0) {
      setBarFeedback('There are no flagged lines to export right now.')
      return
    }
    try {
      const result = await fetchReportForBatch(id, 'csv')
      if (typeof result === 'string') {
        throw new Error('The CSV report response was invalid.')
      }
      downloadSignedReport(
        result,
        `crosine-audit-${id}-flagged-lines.csv`,
      )
      setBarFeedback(`Exported ${flaggedLines.length} flagged lines to CSV.`)
    } catch (error) {
      setBarFeedback(
        error instanceof Error
          ? error.message
          : 'The CSV report could not be generated.',
      )
    }
  }

  const handleDownloadPdf = async () => {
    if (!data) return
    try {
      const result = await fetchReportForBatch(id, 'pdf')
      if (typeof result === 'string') {
        throw new Error('The PDF report response was invalid.')
      }
      downloadSignedReport(
        result,
        `crosine-audit-${id}-report.pdf`,
      )
      setBarFeedback('Your PDF report has been downloaded.')
    } catch (error) {
      setBarFeedback(
        error instanceof Error
          ? error.message
          : 'The PDF could not be generated. Please try again.',
      )
    }
  }

  const handleCopyDispute = async () => {
    if (!data || flaggedLines.length === 0) {
      setBarFeedback('There are no flagged lines to include in a dispute message.')
      return
    }
    let message: string
    try {
      const result = await fetchReportForBatch(id, 'dispute')
      if (typeof result !== 'string') {
        throw new Error('The dispute message response was invalid.')
      }
      message = result
    } catch (error) {
      setBarFeedback(
        error instanceof Error
          ? error.message
          : 'The dispute message could not be generated.',
      )
      return
    }

    try {
      await navigator.clipboard.writeText(message)
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = message
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      const copied = document.execCommand('copy')
      document.body.removeChild(textarea)
      if (!copied) {
        setBarFeedback(
          'Clipboard access is unavailable. Select the dispute text manually.',
        )
        return
      }
    }
    setCopiedDispute(true)
    setBarFeedback(`Copied dispute email covering ${flaggedLines.length} flagged lines.`)
    window.setTimeout(() => setCopiedDispute(false), 3000)
  }

  if (loading && !data) {
    return (
      <div className="cs-audit">
        <p className="cs-audit__empty" role="status">Loading audit…</p>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="cs-audit">
        <div className="cs-audit__processing-error" role="alert">
          {loadError || 'The audit could not be loaded.'}
        </div>
        <Button variant="secondary" onClick={() => void refresh(true)}>
          Retry
        </Button>
      </div>
    )
  }

  const status = data.batch.status
  if (status === 'failed') {
    return (
      <div className="cs-audit">
        <header className="cs-audit__header">
          <span className="cs-audit__eyebrow">Audit #{id} · Failed</span>
          <h1 className="cs-audit__title">This audit could not be completed</h1>
        </header>
        <div className="cs-audit__processing-error" role="alert">
          {data.batch.errorMessage || 'The audit failed while processing.'}
        </div>
        {retryError && <p role="alert">{retryError}</p>}
        <Button onClick={() => void handleRetry()} disabled={retrying}>
          {retrying ? 'Retrying…' : 'Retry'}
        </Button>
      </div>
    )
  }

  if (status === 'uploading' || status === 'reading' || status === 'checking') {
    const currentStep =
      status === 'uploading' ? 0 : status === 'reading' ? 1 : 2
    return (
      <div className="cs-audit">
        <header className="cs-audit__header">
          <span className="cs-audit__eyebrow">Audit #{id} · In progress</span>
          <h1 className="cs-audit__title">Freight &amp; Carrier Audit</h1>
          <p className="cs-audit__meta">
            Created {formatDate(data.batch.createdAt)}
          </p>
        </header>
        <Card padding="lg" className="cs-audit__running-card">
          <ol className="cs-audit__progress" aria-label="Audit progress">
            {RUNNING_STEPS.map((label, index) => {
              const isDone = index < currentStep
              const isCurrent = index === currentStep
              return (
                <li
                  key={label}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={[
                    'cs-audit__progress-step',
                    isDone ? 'cs-audit__progress-step--done' : '',
                    isCurrent ? 'cs-audit__progress-step--current' : '',
                  ].filter(Boolean).join(' ')}
                >
                  <span className="cs-audit__progress-dot" aria-hidden="true">
                    {isDone ? '✓' : index + 1}
                  </span>
                  <span className="cs-audit__progress-label">{label}</span>
                </li>
              )
            })}
          </ol>
          <p className="cs-audit__running-note">
            This page refreshes every 3 seconds.
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="cs-audit">
      {loadError && (
        <div className="cs-audit__processing-error" role="alert">
          {loadError}
        </div>
      )}
      {actionError && (
        <div className="cs-audit__processing-error" role="alert">
          {actionError}
        </div>
      )}
      <header className="cs-audit__header">
        <span className="cs-audit__eyebrow">Audit #{id} · Complete</span>
        <h1 className="cs-audit__title">Freight &amp; Carrier Audit</h1>
        <p className="cs-audit__meta">
          Agreement: {data.contractName} · {totals.invoiceCount} invoices (
          {totals.lineCount} lines)
        </p>
      </header>

      <div className="cs-audit__kpi-grid" aria-label="Audit totals">
        <KpiCard label="Total billed" value={formatCurrency(totals.totalBilled)} />
        <KpiCard
          label="Expected under your contract"
          value={formatCurrency(totals.totalContract)}
        />
        <KpiCard
          label="Overcharges found"
          value={formatCurrency(totals.overchargesFound)}
          helperText={`${totals.shareOverbilledPct}% of total billed`}
          tone="problem"
        />
        <KpiCard
          label="Lines flagged"
          value={totals.linesFlagged}
          helperText={`Out of ${totals.lineCount} lines`}
          tone="problem"
        />
        <KpiCard
          label="Lines needing a human check"
          value={totals.linesNeedingHumanCheck}
        />
      </div>

      <Card title="Rules used">
        <div className="cs-audit__rules-grid">
          <ul className="cs-audit__rules-list">
            <li>Contract rates matched against extracted invoice lines</li>
            <li>Duplicate invoices and line math were checked</li>
            <li>Fuel, detention, and other extra charges were evaluated</li>
          </ul>
          <div className="cs-audit__custom-notes">
            <span className="cs-audit__custom-notes-title">
              Custom instructions
            </span>
            <p className="cs-audit__custom-notes-text">
              {data.batch.customInstructions ||
                'No special instructions were added for this audit.'}
            </p>
          </div>
        </div>
      </Card>

      <Card title="Audit lines" subtitle="Select an invoice number to inspect the full line check.">
        <div className="cs-audit__controls">
          <div className="cs-audit__controls-top">
            <div className="cs-audit__search-wrap">
              <input
                type="search"
                value={invoiceSearch}
                onChange={(event) => setInvoiceSearch(event.target.value)}
                placeholder="Search by invoice #"
                aria-label="Search by invoice number"
                className="cs-audit__search"
              />
              {invoiceSearch && (
                <Button variant="ghost" size="sm" onClick={() => setInvoiceSearch('')}>
                  Clear
                </Button>
              )}
            </div>
            <button
              type="button"
              className="cs-audit__sort-btn"
              onClick={() =>
                setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))
              }
            >
              Sort by difference:{' '}
              {sortDirection === 'desc' ? 'Largest first ↓' : 'Smallest first ↑'}
            </button>
          </div>
          <div className="cs-audit__filters" role="group" aria-label="Filter lines by status">
            {filterOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={statusFilter === option.value}
                className={[
                  'cs-audit__filter-btn',
                  statusFilter === option.value ? 'cs-audit__filter-btn--active' : '',
                ].filter(Boolean).join(' ')}
                onClick={() => setStatusFilter(option.value)}
              >
                <span>{option.label}</span>
                <span className="tabular-nums">({option.count})</span>
              </button>
            ))}
          </div>
        </div>

        {lines.length === 0 ? (
          <div className="cs-audit__empty">
            <p>No audit lines were found for this batch.</p>
          </div>
        ) : visibleLines.length === 0 ? (
          <div className="cs-audit__empty">
            <p>No invoice lines match your current search or status filter.</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setStatusFilter('all')
                setInvoiceSearch('')
              }}
            >
              Reset filters
            </Button>
          </div>
        ) : (
          <div className="cs-audit__table-wrap">
            <table className="cs-audit__table">
              <thead>
                <tr>
                  <th scope="col">Invoice #</th>
                  <th scope="col">Carrier</th>
                  <th scope="col">Charge</th>
                  <th scope="col" className="cs-audit__num">Qty</th>
                  <th scope="col" className="cs-audit__num">Agreed price</th>
                  <th scope="col" className="cs-audit__num">Billed price</th>
                  <th scope="col" className="cs-audit__num">Difference</th>
                  <th scope="col">Status</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleLines.map((line) => (
                  <tr key={line.id} className="cs-audit__row">
                    <td data-label="Invoice #">
                      <Link to={`/audit/${id}/lines/${line.id}`} className="cs-audit__invoice-link">
                        {line.invoiceNumber}
                      </Link>
                    </td>
                    <td data-label="Carrier">{line.carrier}</td>
                    <td data-label="Charge">{line.chargeType}</td>
                    <td data-label="Qty" className="cs-audit__num">{line.quantity}</td>
                    <td data-label="Agreed price" className="cs-audit__num">
                      {formatCurrency(line.contractPrice)}
                    </td>
                    <td data-label="Billed price" className="cs-audit__num">
                      {formatCurrency(line.billedPrice)}
                    </td>
                    <td data-label="Difference" className="cs-audit__num">
                      {formatSignedCurrency(line.difference)}
                    </td>
                    <td data-label="Status"><StatusBadge status={line.status} /></td>
                    <td data-label="Reason">
                      <span className="cs-audit__reason">
                        {REASON_LABELS[line.reasonCode]}
                      </span>
                    </td>
                    <td data-label="Actions" className="cs-audit__actions-cell">
                      <div className="cs-audit__row-actions">
                        <button
                          type="button"
                          className="cs-audit__row-btn"
                          disabled={
                            actionLineId === line.id ||
                            line.reviewerDecision !== 'none' ||
                            line.status === 'flagged'
                          }
                          onClick={() => void handleAction(line, 'confirmed')}
                        >
                          Confirm overcharge
                        </button>
                        <button
                          type="button"
                          className="cs-audit__row-btn"
                          disabled={
                            actionLineId === line.id ||
                            line.reviewerDecision !== 'none' ||
                            line.status === 'within_tolerance'
                          }
                          onClick={() => void handleAction(line, 'approved')}
                        >
                          Approve this difference
                        </button>
                        <button
                          type="button"
                          className="cs-audit__row-btn"
                          disabled={
                            actionLineId === line.id ||
                            line.reviewerDecision !== 'none' ||
                            line.status === 'match'
                          }
                          onClick={() => void handleAction(line, 'resolved')}
                        >
                          Mark resolved
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="cs-audit__sticky-bar" role="region" aria-label="Report export actions">
        <div className="cs-audit__sticky-actions">
          <Button variant="primary" onClick={() => void handleDownloadPdf()}>
            Download PDF report
          </Button>
          <Button variant="secondary" onClick={handleExportCsv}>
            Export flagged lines (CSV)
          </Button>
          <Button variant="secondary" onClick={() => void handleCopyDispute()}>
            {copiedDispute ? 'Copied' : 'Copy dispute message'}
          </Button>
        </div>
        {barFeedback && (
          <span className="cs-audit__sticky-status" role="status">
            {barFeedback}
          </span>
        )}
      </div>
    </div>
  )
}
