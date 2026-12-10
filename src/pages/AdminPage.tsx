import { useEffect, useId, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Card } from '../components'
import { useAuth } from '../context/AuthContext'
import { fetchWithRetry } from '../lib/fetchWithRetry'
import './AdminPage.css'
import './PageStyles.css'

type PipelineStatus = 'complete' | 'needs_review' | 'processing' | 'failed'
type StatusFilter = 'all' | PipelineStatus

interface AdminDocument {
  id: string
  file_name: string | null
  doc_type: string | null
  status: string | null
  error_message: string | null
  math_check_passed: boolean | null
}

interface AuditSummary {
  id: string
  customer_id: string
  company: string
  email: string | null
  submitted: string
  status: PipelineStatus
  duration_seconds: number | null
  errors: string[]
  math_failures: Array<{ document_id: string; file_name: string | null }>
  needs_review_count: number
  documents: AdminDocument[]
}

interface ReviewItemData {
  audit_result_id: string
  line_item_id: string
  batch_id: string
  customer_id: string
  company: string
  invoice_number: string | null
  file_name: string | null
  raw_text: string
  line_number: number
  charge_type: string | null
  description: string | null
  reference_number: string | null
  quantity: number | null
  unit: string | null
  unit_price: number | null
  line_total: number | null
  rule: {
    reason_code: string | null
    expected_amount: number | null
    billed_amount: number | null
    difference: number | null
    explanation: string | null
  }
}

interface AdminResponse {
  audits: AuditSummary[]
  review: ReviewItemData[]
}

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

function formatDuration(seconds: number | null): string {
  if (seconds === null) return '—'
  const minutes = Math.floor(seconds / 60)
  const remaining = Math.round(seconds % 60)
  return minutes > 0 ? `${minutes}m ${remaining}s` : `${remaining}s`
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

function ReviewItem({
  item,
  busy,
  onSave,
}: {
  item: ReviewItemData
  busy: boolean
  onSave: (
    lineItemId: string,
    quantity: number,
    unitPrice: number,
    lineTotal: number,
  ) => Promise<void>
}) {
  const quantityId = useId()
  const unitPriceId = useId()
  const lineTotalId = useId()
  const [quantity, setQuantity] = useState(String(item.quantity ?? ''))
  const [unitPrice, setUnitPrice] = useState(String(item.unit_price ?? ''))
  const [lineTotal, setLineTotal] = useState(String(item.line_total ?? ''))
  const parsedQuantity = Number(quantity)
  const parsedUnitPrice = Number(unitPrice)
  const parsedLineTotal = Number(lineTotal)
  const valid =
    Number.isFinite(parsedQuantity) &&
    parsedQuantity > 0 &&
    Number.isFinite(parsedUnitPrice) &&
    parsedUnitPrice >= 0 &&
    Number.isFinite(parsedLineTotal) &&
    parsedLineTotal >= 0

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (valid) {
      void onSave(item.line_item_id, parsedQuantity, parsedUnitPrice, parsedLineTotal)
    }
  }

  return (
    <article className="cs-admin-review-item">
      <div className="cs-admin-review-item__heading">
        <div>
          <span className="cs-admin-review-item__company">
            {item.company} · Invoice {item.invoice_number ?? '—'}
          </span>
          <h3>{item.charge_type ?? 'Unspecified charge'} · Line {item.line_number}</h3>
        </div>
        <span className="cs-admin-status cs-admin-status--needs_review">Needs review</span>
      </div>

      <div className="cs-admin-comparison">
        <section aria-label="Raw parsed text">
          <span className="cs-admin-label">RAW PARSED TEXT</span>
          <pre className="cs-admin-raw-text">{item.raw_text || 'No parsed text available.'}</pre>
        </section>
        <section aria-label="Extracted values">
          <span className="cs-admin-label">EXTRACTED VALUES</span>
          <dl className="cs-admin-extracted">
            <div><dt>Quantity</dt><dd>{item.quantity ?? '—'} {item.unit ?? ''}</dd></div>
            <div><dt>Unit price</dt><dd>{item.unit_price ?? '—'}</dd></div>
            <div><dt>Line total</dt><dd>{item.line_total ?? '—'}</dd></div>
            <div><dt>Reference</dt><dd>{item.reference_number ?? '—'}</dd></div>
          </dl>
        </section>
        <section aria-label="Rule result">
          <span className="cs-admin-label">RULE RESULT</span>
          <p>{item.rule.reason_code ?? 'No reason code'}</p>
          <small>{item.rule.explanation ?? 'No explanation'}</small>
          <span className="cs-admin-contract">
            Expected {item.rule.expected_amount ?? '—'} · Billed {item.rule.billed_amount ?? '—'}
          </span>
        </section>
      </div>

      <form className="cs-admin-inline-form" onSubmit={submit}>
        <div className="cs-admin-inline-form__fields">
          <label htmlFor={quantityId}>Correct quantity
            <input id={quantityId} type="number" min="0.01" step="any" value={quantity}
              onChange={(event) => setQuantity(event.target.value)} required />
          </label>
          <label htmlFor={unitPriceId}>Correct unit price
            <input id={unitPriceId} type="number" min="0" step="0.01" value={unitPrice}
              onChange={(event) => setUnitPrice(event.target.value)} required />
          </label>
          <label htmlFor={lineTotalId}>Correct line total
            <input id={lineTotalId} type="number" min="0" step="0.01" value={lineTotal}
              onChange={(event) => setLineTotal(event.target.value)} required />
          </label>
        </div>
        <Button type="submit" size="sm" disabled={!valid || busy}>
          {busy ? 'Saving...' : 'Save and recheck'}
        </Button>
      </form>
    </article>
  )
}

export function AdminPage() {
  const { session } = useAuth()
  const [data, setData] = useState<AdminResponse>({ audits: [], review: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [companyFilter, setCompanyFilter] = useState('all')
  const [busy, setBusy] = useState<string | null>(null)

  const apiRequest = async (action?: string, body?: Record<string, unknown>) => {
    if (!session) throw new Error('Please sign in again.')
    const response = await fetchWithRetry('/api/admin', {
      method: action ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(action ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(action ? { body: JSON.stringify({ action, ...body }) } : {}),
    }, { timeoutMs: 120_000 })
    const payload = await response.json() as { ok?: boolean; error?: string } & Partial<AdminResponse>
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error || 'The admin request failed.')
    }
    return payload
  }

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const payload = await apiRequest()
      setData({ audits: payload.audits ?? [], review: payload.review ?? [] })
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load admin data.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (session) void load()
  }, [session])

  const companies = useMemo(
    () => [...new Set(data.audits.map((audit) => audit.company))],
    [data.audits],
  )
  const filteredAudits = useMemo(
    () => data.audits.filter((audit) =>
      (statusFilter === 'all' || audit.status === statusFilter) &&
      (companyFilter === 'all' || audit.company === companyFilter),
    ),
    [companyFilter, data.audits, statusFilter],
  )

  const runAction = async (key: string, action: string, body: Record<string, unknown>) => {
    setBusy(key)
    setError(null)
    setMessage(null)
    try {
      await apiRequest(action, body)
      setMessage('The operation completed.')
      await load()
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'The operation failed.')
    } finally {
      setBusy(null)
    }
  }

  const deleteCustomer = async (
    batchId: string,
    customerId: string,
    company: string,
  ) => {
    if (!window.confirm(
      `Delete all data for ${company}? This removes their files and audit rows and cannot be undone.`,
    )) return
    await runAction(
      `delete-${customerId}`,
      'delete_customer',
      { batch_id: batchId },
    )
  }

  const saveAndRecheck = async (
    lineItemId: string,
    quantity: number,
    unitPrice: number,
    lineTotal: number,
  ) => {
    await runAction(
      `save-${lineItemId}`,
      'save_and_recheck',
      { line_item_id: lineItemId, quantity, unit_price: unitPrice, line_total: lineTotal },
    )
  }

  return (
    <div className="cs-page cs-admin-page">
      <header className="cs-admin-header">
        <div>
          <span className="cs-page__eyebrow">Internal operations</span>
          <h1 className="cs-page__title">Audit admin</h1>
          <p className="cs-page__lead">Monitor every customer audit and resolve review items.</p>
        </div>
        <span className="cs-admin-internal-tag"><span aria-hidden="true" /> Internal view</span>
      </header>

      {error && <p className="cs-admin-feedback cs-admin-feedback--error" role="alert">{error}</p>}
      {message && <p className="cs-admin-feedback" role="status">{message}</p>}

      <Card className="cs-admin-pipeline-card" title="Pipeline overview" subtitle="All customer audits.">
        <div className="cs-admin-filters">
          <label>Status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              {STATUS_FILTERS.map((filter) => <option key={filter.value} value={filter.value}>{filter.label}</option>)}
            </select>
          </label>
          <label>Company
            <select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}>
              <option value="all">All companies</option>
              {companies.map((company) => <option key={company} value={company}>{company}</option>)}
            </select>
          </label>
        </div>

        {loading ? <p role="status">Loading audits...</p> : (
          <div className="cs-admin-table-wrap">
            <table className="cs-admin-table">
              <thead><tr>
                <th>Customer / audit</th><th>Status</th><th>Duration</th>
                <th>Errors / math checks</th><th>Documents</th><th>Actions</th>
              </tr></thead>
              <tbody>
                {filteredAudits.map((audit) => (
                  <tr key={audit.id}>
                    <td>
                      <strong>{audit.company}</strong>
                      <span className="cs-admin-subline">{audit.email ?? 'No email'} · {formatDate(audit.submitted)}</span>
                    </td>
                    <td><span className={`cs-admin-status cs-admin-status--${audit.status}`}>{PIPELINE_LABELS[audit.status]}</span></td>
                    <td className="cs-admin-duration">{formatDuration(audit.duration_seconds)}</td>
                    <td>
                      {audit.errors.length > 0 && <ul className="cs-admin-warning-list">{audit.errors.map((item) => <li key={item}>{item}</li>)}</ul>}
                      {audit.math_failures.map((failure) => (
                        <span className="cs-admin-math-failure" key={failure.document_id}>
                          Math check failed: {failure.file_name ?? failure.document_id}
                        </span>
                      ))}
                      {!audit.errors.length && !audit.math_failures.length && <span className="cs-admin-no-warning">No errors</span>}
                    </td>
                    <td>
                      {audit.documents.map((document) => (
                        <div className="cs-admin-document" key={document.id}>
                          <span>{document.file_name ?? document.id} · {document.status ?? 'unknown'}</span>
                          <Button size="sm" variant="secondary"
                            disabled={busy === `read-${document.id}`}
                            onClick={() => void runAction(
                              `read-${document.id}`,
                              're_read_document',
                              { document_id: document.id },
                            )}>
                            Re-read document
                          </Button>
                        </div>
                      ))}
                    </td>
                    <td>
                      <div className="cs-admin-row-actions">
                        <Button size="sm" variant="secondary"
                          disabled={busy === `rules-${audit.id}`}
                          onClick={() => void runAction(`rules-${audit.id}`, 'rerun_rules', { batch_id: audit.id })}>
                          Re-run rules
                        </Button>
                        <Button size="sm" variant="ghost"
                          disabled={busy === `delete-${audit.customer_id}`}
                          onClick={() => void deleteCustomer(
                            audit.id,
                            audit.customer_id,
                            audit.company,
                          )}>
                          Delete this customer&apos;s data
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="cs-admin-review-card" title="Review queue"
        subtitle="Raw parsed text, extracted values and rule results."
        headerAction={<span className="cs-admin-queue-count">{data.review.length} open</span>}>
        {data.review.length > 0 ? (
          <div className="cs-admin-review-list">
            {data.review.map((item) => (
              <ReviewItem key={item.audit_result_id} item={item}
                busy={busy === `save-${item.line_item_id}`} onSave={saveAndRecheck} />
            ))}
          </div>
        ) : <p>No lines need review.</p>}
      </Card>
    </div>
  )
}
