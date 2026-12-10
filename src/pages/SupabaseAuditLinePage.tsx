import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Card, StatusBadge } from '../components'
import {
  loadAuditData,
  runRulesForBatch,
  updateAuditResultDecision,
  updateLineItemReading,
} from '../lib/auditData'
import type { AuditData } from '../lib/auditData'
import { formatCurrency, REASON_LABELS } from '../mockData'
import './AuditLinePage.css'

const unitForCharge = (chargeType: string) => {
  const value = chargeType.toLowerCase()
  if (value.includes('stop')) return 'stop'
  if (value.includes('mile')) return 'mile'
  if (value.includes('fuel')) return 'load'
  return 'load'
}

const getContractRule = (reasonCode: string) => {
  if (reasonCode === 'FUEL_SURCHARGE_ERROR') {
    return 'Fuel surcharge: verify the billed amount against the contract fuel rule.'
  }
  if (reasonCode === 'MATH_MISMATCH') {
    return 'Extended amount must equal the approved quantity multiplied by the contract rate.'
  }
  return 'The invoice line must use the contracted rate for the matching lane and service.'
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

export function AuditLinePage() {
  const quantityId = useId()
  const unitPriceId = useId()
  const { id = '', lineId = '' } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState<AuditData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const [isEditing, setIsEditing] = useState(false)
  const [quantityInput, setQuantityInput] = useState('')
  const [unitPriceInput, setUnitPriceInput] = useState('')
  const [feedback, setFeedback] = useState('')
  const [actionError, setActionError] = useState('')
  const [saving, setSaving] = useState(false)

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

  const auditLines = data?.lines ?? []
  const matchedLine = auditLines.find(
    (line) => line.id === lineId && line.auditId === id,
  )

  useEffect(() => {
    if (!matchedLine) return
    setQuantityInput(String(matchedLine.quantity))
    setUnitPriceInput(
      (matchedLine.billedPrice / Math.max(matchedLine.quantity, 1)).toFixed(2),
    )
    setPage(1)
    setIsEditing(false)
    setFeedback('')
    setActionError('')
  }, [matchedLine?.id])

  const flaggedLines = useMemo(
    () =>
      auditLines.filter(
        (item) => item.auditId === id && item.status === 'flagged',
      ),
    [auditLines, id],
  )
  const invoiceLines = useMemo(
    () =>
      auditLines.filter(
        (item) => item.invoiceId === matchedLine?.invoiceId,
      ),
    [auditLines, matchedLine?.invoiceId],
  )
  const currentIndex = matchedLine
    ? auditLines.findIndex((item) => item.id === matchedLine.id)
    : -1
  const previousLine = [...flaggedLines]
    .reverse()
    .find(
      (item) =>
        auditLines.findIndex((candidate) => candidate.id === item.id) <
        currentIndex,
    )
  const nextLine = flaggedLines.find(
    (item) =>
      auditLines.findIndex((candidate) => candidate.id === item.id) >
      currentIndex,
  )

  const handleDecision = async (
    decision: 'confirmed' | 'approved',
  ) => {
    if (!matchedLine) return
    setActionError('')
    try {
      await updateAuditResultDecision(
        id,
        matchedLine.auditResultId,
        decision,
      )
      const refreshed = await refresh(false)
      if (!refreshed) {
        throw new Error('The action saved, but the audit could not refresh.')
      }
      setFeedback(
        decision === 'confirmed'
          ? 'This line is confirmed as a flag.'
          : 'Difference accepted and removed from the flagged queue.',
      )
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'The line action could not be saved.',
      )
    }
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!matchedLine || !canSave) return
    setSaving(true)
    setActionError('')
    try {
      await updateLineItemReading(
        id,
        matchedLine.lineItemId,
        enteredQuantity,
        enteredUnitPrice,
        Number(editedTotal.toFixed(2)),
      )
      await runRulesForBatch(id)
      const refreshed = await refresh(false)
      if (!refreshed) {
        throw new Error('The reading saved, but the audit could not refresh.')
      }
      setIsEditing(false)
      setFeedback(
        'Extracted values saved. Rules reran and the audit totals were refreshed.',
      )
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'The reading could not be saved.',
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="cs-page">
        <p role="status">Loading invoice line…</p>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="cs-page">
        <div className="cs-line-not-found" role="alert">
          <p>{loadError || 'The audit could not be loaded.'}</p>
          <Button variant="secondary" onClick={() => void refresh(true)}>
            Retry
          </Button>
        </div>
      </div>
    )
  }

  if (!matchedLine) {
    return (
      <div className="cs-page">
        <div className="cs-line-not-found">
          <span className="cs-line-not-found__icon" aria-hidden="true">?</span>
          <p className="cs-page__eyebrow">Invoice review</p>
          <h1 className="cs-page__title">We couldn’t find that line</h1>
          <p className="cs-page__lead">
            This line may not belong to this audit. Return to the audit to choose another line.
          </p>
          <Button to={`/audit/${id}`} variant="secondary">Back to audit</Button>
        </div>
      </div>
    )
  }

  const unit = unitForCharge(matchedLine.chargeType)
  const invoiceUnitPrice =
    matchedLine.billedPrice / Math.max(matchedLine.quantity, 1)
  const contractUnitPrice = matchedLine.contractUnitPrice
  const invoiceRecord = data.invoices.find(
    (invoice) => invoice.id === matchedLine.invoiceId,
  )
  const invoiceTotal = invoiceLines.reduce(
    (total, item) => total + item.billedPrice,
    0,
  )
  const pageCount = Math.max(1, Math.ceil(invoiceLines.length / 3))
  const pageInvoiceLines = invoiceLines.slice((page - 1) * 3, page * 3)
  const isPositiveDifference = matchedLine.difference > 0
  const enteredQuantity = Number(quantityInput)
  const enteredUnitPrice = Number(unitPriceInput)
  const quantityInvalid =
    !Number.isFinite(enteredQuantity) || enteredQuantity <= 0
  const unitPriceInvalid =
    !Number.isFinite(enteredUnitPrice) || enteredUnitPrice < 0
  const editedTotal = enteredQuantity * enteredUnitPrice
  const canSave = !quantityInvalid && !unitPriceInvalid

  return (
    <div className="cs-page cs-line-page">
      <nav className="cs-line-breadcrumb" aria-label="Breadcrumb">
        <Link to={`/audit/${id}`}>Audit summary</Link>
        <span aria-hidden="true">/</span>
        <span>{matchedLine.invoiceNumber}</span>
        <span aria-hidden="true">/</span>
        <span>{matchedLine.chargeType}</span>
      </nav>

      <header className="cs-line-heading">
        <div>
          <p className="cs-page__eyebrow">
            {matchedLine.carrier} <span>·</span> Load {matchedLine.loadNumber}
          </p>
          <h1 className="cs-page__title">
            Review {matchedLine.chargeType.toLowerCase()}
          </h1>
          <p className="cs-page__lead">
            Invoice {matchedLine.invoiceNumber} ·{' '}
            {formatDate(invoiceRecord?.invoiceDate || matchedLine.invoiceDate)}
          </p>
        </div>
        <StatusBadge status={matchedLine.status} />
      </header>

      <div className="cs-line-layout">
        <div className="cs-line-documents">
          <Card className="cs-document-card" padding="sm">
            <div className="cs-document-toolbar">
              <div className="cs-document-title">
                <span className="cs-document-icon" aria-hidden="true">▤</span>
                <div>
                  <strong>Invoice {matchedLine.invoiceNumber}</strong>
                  <span>Carrier invoice · extracted values</span>
                </div>
              </div>
              <div className="cs-document-controls" role="group" aria-label="Document controls">
                <button type="button" className="cs-icon-button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>‹</button>
                <span className="cs-page-count">{page} <span>/</span> {pageCount}</span>
                <button type="button" className="cs-icon-button" aria-label="Next page" disabled={page === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>›</button>
                <span className="cs-control-divider" />
                <button type="button" className="cs-icon-button" aria-label="Zoom out" disabled={zoom <= 80} onClick={() => setZoom((value) => Math.max(80, value - 10))}>−</button>
                <span className="cs-zoom-value">{zoom}%</span>
                <button type="button" className="cs-icon-button" aria-label="Zoom in" disabled={zoom >= 120} onClick={() => setZoom((value) => Math.min(120, value + 10))}>+</button>
              </div>
            </div>
            <div className="cs-invoice-stage">
              <article className="cs-invoice-paper" style={{ transform: `scale(${zoom / 100})` }} aria-label="Extracted invoice values">
                <div className="cs-invoice-paper__topline">
                  <span>{matchedLine.carrier.toUpperCase()}</span>
                  <span>INVOICE</span>
                </div>
                <div className="cs-invoice-paper__details">
                  <div><small>BILL TO</small><strong>Customer account</strong></div>
                  <div><small>INVOICE NO.</small><strong>{matchedLine.invoiceNumber}</strong><span>Load {matchedLine.loadNumber}</span></div>
                </div>
                <div className="cs-invoice-paper__meta">
                  <span>Invoice date <b>{formatDate(invoiceRecord?.invoiceDate || matchedLine.invoiceDate)}</b></span>
                  <span>{invoiceLines.length} line items</span>
                </div>
                <div className="cs-invoice-table">
                  <div className="cs-invoice-row cs-invoice-row--head"><span>DESCRIPTION</span><span>QTY</span><span>RATE</span><span>AMOUNT</span></div>
                  {pageInvoiceLines.map((item) => (
                    <div key={item.id} className={`cs-invoice-row${item.id === matchedLine.id ? ' cs-invoice-row--highlight' : ''}`}>
                      <span>{item.chargeType}<small>{item.loadNumber}</small></span>
                      <span>{item.quantity}</span>
                      <span>{formatCurrency(item.billedPrice / Math.max(item.quantity, 1))}</span>
                      <span>{formatCurrency(item.billedPrice)}</span>
                    </div>
                  ))}
                </div>
                {page === pageCount && (
                  <div className="cs-invoice-total"><span>Invoice total</span><strong>{formatCurrency(invoiceTotal)}</strong></div>
                )}
              </article>
            </div>
            <div className="cs-document-footer">
              <span><i /> Highlighted line is under review</span>
              <span>Page {page} of {pageCount}</span>
            </div>
          </Card>

          <Card className="cs-contract-card" padding="sm">
            <div className="cs-contract-heading">
              <div><span className="cs-contract-icon" aria-hidden="true">§</span><div><h2>Contract excerpt</h2><p>{data.contractName}</p></div></div>
              <span className="cs-contract-page">CONTRACT RATE</span>
            </div>
            <div className="cs-contract-excerpt">
              <span>{matchedLine.chargeType.toUpperCase()}</span>
              <p>For <b>{matchedLine.chargeType.toLowerCase()}</b>, the agreed rate is <mark>{formatCurrency(contractUnitPrice)} / {unit}</mark>.</p>
            </div>
          </Card>
        </div>

        <div className="cs-line-review-column">
          <Card className="cs-comparison-card" title="Invoice says / Contract says" subtitle="A line-by-line comparison of extracted values." padding="md">
            <div className="cs-comparison-header"><span>FIELD</span><span>INVOICE SAYS</span><span>CONTRACT SAYS</span></div>
            <div className="cs-comparison-row"><strong>Quantity</strong><span>{matchedLine.quantity}</span><span>{matchedLine.quantity}</span></div>
            <div className="cs-comparison-row"><strong>Unit</strong><span>per {unit}</span><span>per {unit}</span></div>
            <div className="cs-comparison-row"><strong>Price</strong><span className={isPositiveDifference ? 'cs-value--problem' : ''}>{formatCurrency(invoiceUnitPrice)} / {unit}</span><span>{formatCurrency(contractUnitPrice)} / {unit}</span></div>
            <div className="cs-comparison-row cs-comparison-row--total"><strong>Total</strong><strong className={isPositiveDifference ? 'cs-value--problem' : ''}>{formatCurrency(matchedLine.billedPrice)}</strong><strong>{formatCurrency(matchedLine.contractPrice)}</strong></div>
          </Card>

          <section className={`cs-verdict ${isPositiveDifference ? 'cs-verdict--flagged' : ''}`} aria-live="polite">
            <span className="cs-verdict__eyebrow">PLAIN-ENGLISH VERDICT</span>
            <p>Billed at {formatCurrency(invoiceUnitPrice)} per {unit}. Contract rate is {formatCurrency(contractUnitPrice)}. Difference on this line: <strong>{formatCurrency(matchedLine.difference)}.</strong></p>
          </section>

          <Card className="cs-rule-card" padding="sm">
            <div className="cs-rule-card__heading"><span className="cs-rule-icon" aria-hidden="true">↗</span><div><span className="cs-rule-card__label">REASON CODE</span><h2>{REASON_LABELS[matchedLine.reasonCode]}</h2></div></div>
            <div className="cs-rule-card__rule"><span>RULE USED</span><p>{getContractRule(matchedLine.reasonCode)}</p></div>
          </Card>

          {isEditing ? (
            <form className="cs-edit-form" onSubmit={(event) => void handleSave(event)}>
              <div className="cs-edit-form__heading"><div><h2>Correct extracted values</h2><p>Update what was read from the invoice. Contract values stay unchanged.</p></div><button type="button" className="cs-edit-close" aria-label="Close edit form" onClick={() => setIsEditing(false)}>×</button></div>
              <div className="cs-edit-fields">
                <label htmlFor={quantityId}>Quantity<input id={quantityId} type="number" min="0.01" step="any" value={quantityInput} aria-invalid={quantityInvalid} onChange={(event) => setQuantityInput(event.target.value)} required />{quantityInvalid && <span className="cs-edit-error" role="status">Enter a quantity greater than zero.</span>}</label>
                <label htmlFor={unitPriceId}>Invoice price / {unit}<span className="cs-input-prefix"><span>$</span><input id={unitPriceId} type="number" min="0" step="0.01" value={unitPriceInput} aria-invalid={unitPriceInvalid} onChange={(event) => setUnitPriceInput(event.target.value)} required /></span>{unitPriceInvalid && <span className="cs-edit-error" role="status">Enter a non-negative invoice price.</span>}</label>
              </div>
              <div className="cs-edit-total"><span>Recalculated invoice total</span><strong>{formatCurrency(Number.isFinite(editedTotal) ? editedTotal : 0)}</strong></div>
              <div className="cs-edit-actions"><Button type="button" variant="secondary" size="sm" onClick={() => setIsEditing(false)}>Cancel</Button><Button type="submit" size="sm" disabled={!canSave || saving}>{saving ? 'Saving…' : 'Save correction'}</Button></div>
            </form>
          ) : (
            <div className="cs-line-actions">
              <Button fullWidth disabled={matchedLine.reviewerDecision !== 'none' || matchedLine.status === 'flagged'} onClick={() => void handleDecision('confirmed')}>Confirm flag</Button>
              <Button fullWidth variant="secondary" disabled={matchedLine.reviewerDecision !== 'none' || matchedLine.status === 'accepted'} onClick={() => void handleDecision('approved')}>Accept this difference</Button>
              <Button fullWidth variant="ghost" onClick={() => { setIsEditing(true); setFeedback(''); setActionError('') }}>✎ <span>Fix a wrong reading</span></Button>
            </div>
          )}

          {feedback && <p className="cs-line-feedback" role="status">{feedback}</p>}
          {actionError && <p className="cs-line-feedback" role="alert">{actionError}</p>}
        </div>
      </div>

      <footer className="cs-line-navigation">
        <Button variant="secondary" size="sm" disabled={!previousLine} onClick={() => previousLine && navigate(`/audit/${id}/lines/${previousLine.id}`)}>← Previous flagged line</Button>
        <span>{flaggedLines.length ? `${flaggedLines.length} flagged ${flaggedLines.length === 1 ? 'line' : 'lines'} in this audit` : 'No flagged lines remain in this audit'}</span>
        <Button variant="secondary" size="sm" disabled={!nextLine} onClick={() => nextLine && navigate(`/audit/${id}/lines/${nextLine.id}`)}>Next flagged line →</Button>
      </footer>
    </div>
  )
}
