import type { AuditStatus } from '../components'
import type {
  InvoiceLine,
  InvoiceRecord,
  ReasonCode,
} from '../mockData'
import { fetchWithRetry } from './fetchWithRetry'
import { supabase } from './supabase'

export type BatchStatus =
  | 'uploading'
  | 'reading'
  | 'checking'
  | 'complete'
  | 'failed'

export type ReviewerDecision =
  | 'none'
  | 'confirmed'
  | 'approved'
  | 'resolved'

export interface AuditBatch {
  id: string
  status: BatchStatus
  customInstructions: string
  totals: {
    billed: number
    expected: number
    overbilled: number
  }
  flaggedCount: number
  needsReviewCount: number
  errorMessage: string | null
  createdAt: string
}

export interface AuditLine extends InvoiceLine {
  auditResultId: string
  lineItemId: string
  reviewerDecision: ReviewerDecision
  documentStoragePath: string
  documentFileName: string
  invoiceDate: string
}

export interface AuditData {
  batch: AuditBatch
  invoices: InvoiceRecord[]
  lines: AuditLine[]
  contractName: string
}

interface RawDocument {
  id: string
  doc_type: 'contract' | 'invoice'
  file_name: string
  storage_path: string
  vendor_name: string | null
  invoice_number: string | null
  invoice_date: string | null
}

interface RawLineItem {
  id: string
  line_number: number
  document_id: string
  charge_type: string | null
  description: string | null
  reference_number: string | null
  quantity: number | null
  unit: string | null
  unit_price: number | null
  line_total: number | null
  documents: RawDocument[]
}

interface RawAuditResult {
  id: string
  batch_id: string
  line_item_id: string
  status: 'match' | 'within_tolerance' | 'flagged' | 'needs_review'
  reason_code: string | null
  expected_amount: number | null
  billed_amount: number | null
  difference: number | null
  explanation: string | null
  reviewer_decision: ReviewerDecision
  line_items: RawLineItem[]
}

interface RawBatch {
  id: string
  status: BatchStatus
  custom_instructions: string | null
  totals: {
    billed?: number | string
    expected?: number | string
    overbilled?: number | string
  } | null
  flagged_count: number
  needs_review_count: number
  error_message: string | null
  created_at: string
}

function asNumber(value: number | string | null | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function mapStatus(
  status: RawAuditResult['status'],
  decision: ReviewerDecision,
): AuditStatus {
  if (decision === 'approved') return 'accepted'
  if (decision === 'resolved') return 'match'
  if (decision === 'confirmed') return 'flagged'
  if (status === 'needs_review') return 'needs_human_check'
  return status
}

function mapReasonCode(value: string | null): ReasonCode {
  switch (value) {
    case 'MATCH':
      return 'EXACT_MATCH'
    case 'WITHIN_TOLERANCE':
      return 'WITHIN_TOLERANCE'
    case 'PRICE_ABOVE_CONTRACT':
    case 'RATE_OVERCHARGE':
      return 'RATE_OVERCHARGE'
    case 'DUPLICATE_INVOICE':
      return 'DUPLICATE_INVOICE'
    case 'UNAPPROVED_EXTRA_CHARGE':
    case 'UNAPPROVED_CHARGE':
      return 'UNAPPROVED_CHARGE'
    case 'FUEL_SURCHARGE_MISMATCH':
    case 'FUEL_SURCHARGE_ERROR':
      return 'FUEL_SURCHARGE_ERROR'
    case 'MATH_MISMATCH':
      return 'MATH_MISMATCH'
    case 'LOW_CONFIDENCE_MATCH':
    case 'NEEDS_RECEIPT_CHECK':
      return 'NEEDS_RECEIPT_CHECK'
    case 'SPOT_QUOTE_CHECK':
      return 'SPOT_QUOTE_CHECK'
    default:
      return 'ACCESSORIAL_REVIEW'
  }
}

function mapAuditLine(result: RawAuditResult): AuditLine {
  const item = result.line_items[0]
  const document = item?.documents[0]
  if (!item || !document) {
    throw new Error('An audit result is missing its invoice line or document.')
  }

  const quantity = asNumber(item.quantity)
  const expected = asNumber(result.expected_amount)
  const billed = asNumber(result.billed_amount ?? item.line_total)
  const difference =
    result.difference === null
      ? Number((billed - expected).toFixed(2))
      : asNumber(result.difference)
  const contractUnitPrice =
    quantity > 0 ? Number((expected / quantity).toFixed(4)) : 0

  return {
    id: result.line_item_id,
    auditId: result.batch_id,
    auditResultId: result.id,
    lineItemId: item.id,
    invoiceId: document.id,
    invoiceNumber: document.invoice_number || document.file_name,
    carrier: document.vendor_name || 'Unknown carrier',
    loadNumber: item.reference_number || `Line ${item.line_number}`,
    chargeType: item.charge_type || item.description || 'Charge',
    quantity,
    contractUnitPrice,
    contractPrice: expected,
    billedPrice: billed,
    difference,
    status: mapStatus(result.status, result.reviewer_decision),
    reasonCode: mapReasonCode(result.reason_code),
    explanation: result.explanation || 'No explanation was provided.',
    reviewerDecision: result.reviewer_decision,
    documentStoragePath: document.storage_path,
    documentFileName: document.file_name,
    invoiceDate: document.invoice_date || '',
  }
}

export async function loadAuditData(batchId: string): Promise<AuditData | null> {
  const { data: batchData, error: batchError } = await supabase
    .from('batches')
    .select(
      'id,status,custom_instructions,totals,flagged_count,needs_review_count,error_message,created_at',
    )
    .eq('id', batchId)
    .maybeSingle()

  if (batchError) throw batchError
  if (!batchData) return null

  const [documentsResponse, resultsResponse] = await Promise.all([
    supabase
      .from('documents')
      .select(
        'id,doc_type,file_name,storage_path,vendor_name,invoice_number,invoice_date',
      )
      .eq('batch_id', batchId),
    supabase
      .from('audit_results')
      .select(
        'id,batch_id,line_item_id,status,reason_code,expected_amount,billed_amount,difference,explanation,reviewer_decision,line_items(id,line_number,document_id,charge_type,description,reference_number,quantity,unit,unit_price,line_total,documents(id,doc_type,file_name,storage_path,vendor_name,invoice_number,invoice_date))',
      )
      .eq('batch_id', batchId)
      .order('created_at', { ascending: true }),
  ])

  if (documentsResponse.error) throw documentsResponse.error
  if (resultsResponse.error) throw resultsResponse.error

  const batch = batchData as RawBatch
  const documents = (documentsResponse.data ?? []) as RawDocument[]
  const results = resultsResponse.data ?? []
  const invoiceDocuments = documents.filter(
    (document) => document.doc_type === 'invoice',
  )
  const contractDocuments = documents.filter(
    (document) => document.doc_type === 'contract',
  )

  const invoices: InvoiceRecord[] = invoiceDocuments.map((document) => ({
    id: document.id,
    auditId: batchId,
    invoiceNumber: document.invoice_number || document.file_name,
    carrier: document.vendor_name || 'Unknown carrier',
    invoiceDate: document.invoice_date || '',
  }))

  return {
    batch: {
      id: batch.id,
      status: batch.status,
      customInstructions: batch.custom_instructions || '',
      totals: {
        billed: asNumber(batch.totals?.billed),
        expected: asNumber(batch.totals?.expected),
        overbilled: asNumber(batch.totals?.overbilled),
      },
      flaggedCount: batch.flagged_count,
      needsReviewCount: batch.needs_review_count,
      errorMessage: batch.error_message,
      createdAt: batch.created_at,
    },
    invoices,
    lines: results.map(mapAuditLine),
    contractName:
      contractDocuments.map((document) => document.file_name).join(', ') ||
      'Contract agreement',
  }
}

export async function updateAuditResultDecision(
  batchId: string,
  auditResultId: string,
  decision: Exclude<ReviewerDecision, 'none'>,
): Promise<void> {
  const { data, error } = await supabase
    .from('audit_results')
    .update({
      reviewer_decision: decision,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', auditResultId)
    .eq('batch_id', batchId)
    .select('id')
    .maybeSingle()

  if (error) throw error
  if (!data) throw new Error('The audit result could not be updated.')
}

export async function updateLineItemReading(
  batchId: string,
  lineItemId: string,
  quantity: number,
  unitPrice: number,
  lineTotal: number,
): Promise<void> {
  const { data, error } = await supabase
    .from('line_items')
    .update({
      quantity,
      unit_price: unitPrice,
      line_total: lineTotal,
    })
    .eq('id', lineItemId)
    .eq('batch_id', batchId)
    .select('id')
    .maybeSingle()

  if (error) throw error
  if (!data) throw new Error('The invoice reading could not be updated.')
}

export async function runRulesForBatch(batchId: string): Promise<void> {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession()
  if (sessionError) throw sessionError
  const accessToken = sessionData.session?.access_token
  if (!accessToken) throw new Error('Please sign in again to rerun the audit.')

  const response = await fetchWithRetry('/api/run-rules', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ batch_id: batchId }),
  }, { timeoutMs: 120_000 })

  let payload: { error?: string } | null = null
  try {
    payload = (await response.json()) as { error?: string }
  } catch {
    payload = null
  }

  if (!response.ok) {
    throw new Error(
      payload?.error || `The rules could not be run (${response.status}).`,
    )
  }
}

export type ReportMode = 'pdf' | 'csv' | 'dispute'

export interface ReportDownload {
  signed_url: string
  path: string
}

export async function fetchReportForBatch(
  batchId: string,
  mode: ReportMode,
): Promise<ReportDownload | string> {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession()
  if (sessionError) throw sessionError
  const accessToken = sessionData.session?.access_token
  if (!accessToken) throw new Error('Please sign in again to generate a report.')

  const response = await fetchWithRetry('/api/generate-report', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ batch_id: batchId, mode }),
  }, { timeoutMs: 120_000 })

  if (mode === 'dispute') {
    const text = await response.text()
    if (!response.ok) {
      throw new Error(text || `The dispute message could not be generated (${response.status}).`)
    }
    return text
  }

  let payload: (ReportDownload & { ok?: boolean; error?: string }) | null = null
  try {
    payload = (await response.json()) as ReportDownload & {
      ok?: boolean
      error?: string
    }
  } catch {
    payload = null
  }

  if (!response.ok || !payload?.signed_url) {
    throw new Error(
      payload?.error || `The report could not be generated (${response.status}).`,
    )
  }
  return payload
}
