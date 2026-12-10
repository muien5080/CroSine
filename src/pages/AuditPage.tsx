import { useMemo, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Button, Card, KpiCard, StatusBadge } from '../components'
import type { AuditStatus } from '../components'
import { useAuditDraft } from '../context/useAuditDraft'
import {
  REASON_LABELS,
  calculateAuditTotals,
  demoAudit,
  demoInvoices,
  formatCurrency,
} from '../mockData'
import type { InvoiceLine } from '../mockData'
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
  if (amount > 0) {
    return `+${formatCurrency(amount)}`
  }
  return formatCurrency(amount)
}

function escapeCsvCell(value: string | number): string {
  const str = String(value)
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replaceAll('"', '""')}"`
  }
  return str
}

function buildDisputeMessage(lines: InvoiceLine[], totalOvercharge: number): string {
  const header = `Hello,\n\nDuring our freight invoice review (${demoAudit.title}), we found ${lines.length} billing discrepancies totaling ${formatCurrency(totalOvercharge)} above our agreed contract rates:\n`
  const items = lines
    .map(
      (line, index) =>
        `${index + 1}. Invoice ${line.invoiceNumber} (${line.carrier}, Load ${line.loadNumber}) — ${line.chargeType}: Billed ${formatCurrency(line.billedPrice)} vs. Agreed ${formatCurrency(line.contractPrice)} (${formatSignedCurrency(line.difference)}). ${REASON_LABELS[line.reasonCode]}: ${line.explanation}`,
    )
    .join('\n')
  const footer = `\n\nPlease review these lines and issue revised invoices or credit memos totaling ${formatCurrency(totalOvercharge)}.\n\nThank you.`
  return `${header}\n${items}${footer}`
}

async function downloadAuditPdf(
  id: string,
  totals: ReturnType<typeof calculateAuditTotals>,
  lines: InvoiceLine[],
  specialNotes: string,
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const document = new jsPDF({ orientation: 'landscape' })
  document.setFontSize(18)
  document.text(demoAudit.title, 14, 18)
  document.setFontSize(10)
  document.text(`Audit #${id} | ${demoAudit.contractName}`, 14, 26)
  document.text(
    `Total billed: ${formatCurrency(totals.totalBilled)}   Expected: ${formatCurrency(totals.totalContract)}   Overcharges: ${formatCurrency(totals.overchargesFound)}   Flagged: ${totals.linesFlagged}   Human check: ${totals.linesNeedingHumanCheck}`,
    14,
    34,
  )
  document.text(`Rules: ${demoAudit.toleranceRule}`, 14, 42)
  const notes = specialNotes.trim()
    ? `Custom instructions: ${specialNotes.trim()}`
    : 'Custom instructions: None'
  const noteLines = document.splitTextToSize(notes, 265)
  document.text(noteLines, 14, 49)

  autoTable(document, {
    startY: 55 + Math.max(0, noteLines.length - 1) * 5,
    head: [[
      'Invoice #',
      'Carrier',
      'Charge',
      'Qty',
      'Agreed price',
      'Billed price',
      'Difference',
      'Status',
      'Reason',
    ]],
    body: lines.map((line) => [
      line.invoiceNumber,
      line.carrier,
      line.chargeType,
      String(line.quantity),
      formatCurrency(line.contractPrice),
      formatCurrency(line.billedPrice),
      formatSignedCurrency(line.difference),
      line.status.replaceAll('_', ' '),
      REASON_LABELS[line.reasonCode],
    ]),
    styles: { fontSize: 7, cellPadding: 2.2 },
    headStyles: { fillColor: [30, 75, 96] },
    margin: { left: 14, right: 14 },
  })

  document.save(`crosine-audit-${id}-report.pdf`)
}

/**
 * Audit summary page supporting both the running progress state (?state=running)
 * and the interactive complete audit report.
 */
export function AuditPage() {
  const { id = '101' } = useParams()
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const processingErrors =
    (location.state as { processingErrors?: string[] } | null)
      ?.processingErrors ?? []

  const isRunning = searchParams.get('state') === 'running'
  const rawStep = Number(searchParams.get('step') ?? '3')
  const currentStepIndex =
    Number.isFinite(rawStep) && rawStep >= 1 && rawStep <= 4
      ? Math.floor(rawStep) - 1
      : 2

  const { auditLines, updateAuditLineStatus, specialNotes } = useAuditDraft()

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [invoiceSearch, setInvoiceSearch] = useState('')
  const [copiedDispute, setCopiedDispute] = useState(false)
  const [barFeedback, setBarFeedback] = useState<string | null>(null)

  const totals = useMemo(
    () => calculateAuditTotals(demoInvoices, auditLines),
    [auditLines],
  )

  const flaggedLines = useMemo(
    () => auditLines.filter((line) => line.status === 'flagged'),
    [auditLines],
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
      { value: 'accepted', label: 'Accepted difference', count: totals.linesAccepted },
    ],
    [totals],
  )

  const visibleLines = useMemo(() => {
    const query = invoiceSearch.trim().toLowerCase()
    const filtered = auditLines.filter((line) => {
      if (statusFilter !== 'all' && line.status !== statusFilter) {
        return false
      }
      if (query && !line.invoiceNumber.toLowerCase().includes(query)) {
        return false
      }
      return true
    })

    return [...filtered].sort((a, b) =>
      sortDirection === 'desc'
        ? b.difference - a.difference
        : a.difference - b.difference,
    )
  }, [auditLines, statusFilter, invoiceSearch, sortDirection])

  const toggleSortDirection = () => {
    setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))
  }

  const handleExportCsv = () => {
    if (flaggedLines.length === 0) {
      setBarFeedback('There are no flagged lines to export right now.')
      return
    }

    const headers = [
      'Invoice #',
      'Carrier',
      'Charge',
      'Qty',
      'Agreed price',
      'Billed price',
      'Difference',
      'Status',
      'Reason',
    ]
    const rows = flaggedLines.map((line) => [
      line.invoiceNumber,
      line.carrier,
      line.chargeType,
      line.quantity,
      line.contractPrice.toFixed(2),
      line.billedPrice.toFixed(2),
      line.difference.toFixed(2),
      'Flagged',
      REASON_LABELS[line.reasonCode],
    ])

    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `crosine-audit-${id}-flagged-lines.csv`
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)

    setBarFeedback(
      `Exported ${flaggedLines.length} flagged ${flaggedLines.length === 1 ? 'line' : 'lines'} to CSV.`,
    )
  }

  const handleDownloadPdf = async () => {
    try {
      await downloadAuditPdf(id, totals, auditLines, specialNotes)
      setBarFeedback('Your PDF report has been downloaded.')
    } catch {
      setBarFeedback('The PDF could not be generated. Please try again.')
    }
  }

  const handleCopyDispute = async () => {
    if (flaggedLines.length === 0) {
      setBarFeedback('There are no flagged lines to include in a dispute message.')
      return
    }

    const message = buildDisputeMessage(flaggedLines, totals.overchargesFound)

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message)
      } else {
        throw new Error('Clipboard API unavailable')
      }
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = message
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      document.execCommand('copy')
      document.body.removeChild(textarea)
    }

    setCopiedDispute(true)
    setBarFeedback(
      `Copied dispute email covering ${flaggedLines.length} flagged ${flaggedLines.length === 1 ? 'line' : 'lines'}.`,
    )
    window.setTimeout(() => setCopiedDispute(false), 3000)
  }

  if (isRunning) {
    return (
      <div className="cs-audit">
        {processingErrors.length > 0 && (
          <div className="cs-audit__processing-error" role="alert">
            Some documents could not be processed. The audit opened with the
            available results. {processingErrors.join(' ')}
          </div>
        )}
        <header className="cs-audit__header">
          <span className="cs-audit__eyebrow">Audit #{id} · In progress</span>
          <h1 className="cs-audit__title">{demoAudit.title}</h1>
          <p className="cs-audit__meta">{demoAudit.contractName}</p>
        </header>

        <Card padding="lg" className="cs-audit__running-card">
          <ol className="cs-audit__progress" aria-label="Audit progress">
            {RUNNING_STEPS.map((label, index) => {
              const isDone = index < currentStepIndex
              const isCurrent = index === currentStepIndex
              return (
                <li
                  key={label}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={[
                    'cs-audit__progress-step',
                    isDone ? 'cs-audit__progress-step--done' : '',
                    isCurrent ? 'cs-audit__progress-step--current' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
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
            We'll email you when your report is ready.
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="cs-audit">
      {processingErrors.length > 0 && (
        <div className="cs-audit__processing-error" role="alert">
          Some documents could not be processed. The audit opened with the
          available results. {processingErrors.join(' ')}
        </div>
      )}
      <header className="cs-audit__header">
        <span className="cs-audit__eyebrow">Audit #{id} · Complete</span>
        <h1 className="cs-audit__title">{demoAudit.title}</h1>
        <p className="cs-audit__meta">
          Agreement: {demoAudit.contractName} · {totals.invoiceCount} invoices (
          {totals.lineCount} lines)
        </p>
      </header>

      <div className="cs-audit__kpi-grid" aria-label="Audit totals">
        <KpiCard
          label="Total billed"
          value={formatCurrency(totals.totalBilled)}
          className="cs-audit__kpi-std"
        />
        <KpiCard
          label="Expected under your contract"
          value={formatCurrency(totals.totalContract)}
          className="cs-audit__kpi-std"
        />
        <KpiCard
          label="Overcharges found"
          value={formatCurrency(totals.overchargesFound)}
          helperText={`${totals.shareOverbilledPct}% of total billed`}
          tone="problem"
          className="cs-audit__kpi-featured"
        />
        <KpiCard
          label="Lines flagged"
          value={totals.linesFlagged}
          helperText={`Out of ${totals.lineCount} lines`}
          tone="problem"
          className="cs-audit__kpi-half"
        />
        <KpiCard
          label="Lines needing a human check"
          value={totals.linesNeedingHumanCheck}
          helperText="Awaiting receipt or quote confirmation"
          className="cs-audit__kpi-half"
        />
      </div>

      <Card title="Rules used">
        <div className="cs-audit__rules-grid">
          <ul className="cs-audit__rules-list">
            <li>{demoAudit.toleranceRule}</li>
            <li>Repeated invoice numbers are flagged automatically</li>
            <li>Fuel surcharge verified against contracted 14% lane rate</li>
            <li>
              Unapproved detention, lumper, and weekend fees are flagged or held
              for review
            </li>
          </ul>
          <div className="cs-audit__custom-notes">
            <span className="cs-audit__custom-notes-title">
              Custom instructions
            </span>
            <p className="cs-audit__custom-notes-text">
              {specialNotes.trim()
                ? specialNotes
                : 'No special instructions were added for this audit.'}
            </p>
          </div>
        </div>
      </Card>

      <Card
        title="Audit lines"
        subtitle="Select an invoice number to inspect the full line check, or update a line status below."
      >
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
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setInvoiceSearch('')}
                >
                  Clear
                </Button>
              )}
            </div>

            <button
              type="button"
              className="cs-audit__sort-btn"
              onClick={toggleSortDirection}
            >
              Sort by difference:{' '}
              {sortDirection === 'desc' ? 'Largest first ↓' : 'Smallest first ↑'}
            </button>
          </div>

          <div
            className="cs-audit__filters"
            role="group"
            aria-label="Filter lines by status"
          >
            {filterOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={statusFilter === option.value}
                className={[
                  'cs-audit__filter-btn',
                  statusFilter === option.value
                    ? 'cs-audit__filter-btn--active'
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
        </div>

        {visibleLines.length === 0 ? (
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
                  <th
                    scope="col"
                    className="cs-audit__num"
                    aria-sort={
                      sortDirection === 'desc' ? 'descending' : 'ascending'
                    }
                  >
                    <button
                      type="button"
                      className="cs-audit__th-sort"
                      onClick={toggleSortDirection}
                    >
                      Difference {sortDirection === 'desc' ? '↓' : '↑'}
                    </button>
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleLines.map((line) => (
                  <tr key={line.id} className="cs-audit__row">
                    <td data-label="Invoice #">
                      <Link
                        to={`/audit/${id}/lines/${line.id}`}
                        className="cs-audit__invoice-link"
                      >
                        {line.invoiceNumber}
                      </Link>
                    </td>
                    <td data-label="Carrier">{line.carrier}</td>
                    <td data-label="Charge">{line.chargeType}</td>
                    <td data-label="Qty" className="cs-audit__num">
                      {line.quantity}
                    </td>
                    <td data-label="Agreed price" className="cs-audit__num">
                      {formatCurrency(line.contractPrice)}
                    </td>
                    <td data-label="Billed price" className="cs-audit__num">
                      {formatCurrency(line.billedPrice)}
                    </td>
                    <td
                      data-label="Difference"
                      className={[
                        'cs-audit__num',
                        line.status === 'flagged' && line.difference > 0
                          ? 'cs-audit__diff--problem'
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
                    <td data-label="Reason">
                      <span className="cs-audit__reason">
                        {REASON_LABELS[line.reasonCode]}
                      </span>
                    </td>
                    <td
                      data-label="Actions"
                      className="cs-audit__actions-cell"
                    >
                      <div className="cs-audit__row-actions">
                        <button
                          type="button"
                          className="cs-audit__row-btn"
                          disabled={line.status === 'flagged'}
                          onClick={() =>
                            updateAuditLineStatus(line.id, 'flagged')
                          }
                        >
                          Confirm overcharge
                        </button>
                        <button
                          type="button"
                          className="cs-audit__row-btn"
                          disabled={line.status === 'within_tolerance'}
                          onClick={() =>
                            updateAuditLineStatus(line.id, 'within_tolerance')
                          }
                        >
                          Approve this difference
                        </button>
                        <button
                          type="button"
                          className="cs-audit__row-btn"
                          disabled={line.status === 'match'}
                          onClick={() =>
                            updateAuditLineStatus(line.id, 'match')
                          }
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

      <div
        className="cs-audit__sticky-bar"
        role="region"
        aria-label="Report export actions"
      >
        <div className="cs-audit__sticky-actions">
          <Button
            variant="primary"
            onClick={handleDownloadPdf}
          >
            Download PDF report
          </Button>
          <Button variant="secondary" onClick={handleExportCsv}>
            Export flagged lines (CSV)
          </Button>
          <Button variant="secondary" onClick={handleCopyDispute}>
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
