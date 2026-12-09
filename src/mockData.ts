import type { AuditStatus } from './components'

export type ReasonCode =
  | 'EXACT_MATCH'
  | 'WITHIN_TOLERANCE'
  | 'RATE_OVERCHARGE'
  | 'DUPLICATE_INVOICE'
  | 'UNAPPROVED_CHARGE'
  | 'FUEL_SURCHARGE_ERROR'
  | 'MATH_MISMATCH'
  | 'NEEDS_RECEIPT_CHECK'
  | 'SPOT_QUOTE_CHECK'
  | 'ACCESSORIAL_REVIEW'

export interface AuditRecord {
  id: string
  title: string
  contractName: string
  periodLabel: string
  toleranceRule: string
}

export interface InvoiceRecord {
  id: string
  auditId: string
  invoiceNumber: string
  carrier: string
  invoiceDate: string
  isDuplicate?: boolean
}

export interface InvoiceLine {
  id: string
  auditId: string
  invoiceId: string
  invoiceNumber: string
  carrier: string
  loadNumber: string
  chargeType: string
  quantity: number
  contractUnitPrice: number
  contractPrice: number
  billedPrice: number
  difference: number
  status: AuditStatus
  reasonCode: ReasonCode
  explanation: string
}

export interface AuditTotals {
  invoiceCount: number
  lineCount: number
  totalBilled: number
  totalContract: number
  overchargesFound: number
  linesFlagged: number
  linesNeedingHumanCheck: number
  linesWithinTolerance: number
  linesMatched: number
  linesAccepted: number
  shareOverbilledPct: number
}

export const REASON_LABELS: Record<ReasonCode, string> = {
  EXACT_MATCH: 'Exact rate match',
  WITHIN_TOLERANCE: 'Within $15 tolerance',
  RATE_OVERCHARGE: 'Billed above contract rate',
  DUPLICATE_INVOICE: 'Duplicate invoice number',
  UNAPPROVED_CHARGE: 'Unapproved charge',
  FUEL_SURCHARGE_ERROR: 'Wrong fuel surcharge',
  MATH_MISMATCH: 'Line math does not add up',
  NEEDS_RECEIPT_CHECK: 'Missing clear receipt',
  SPOT_QUOTE_CHECK: 'Spot quote needs verification',
  ACCESSORIAL_REVIEW: 'Extra service needs approval',
}

export const demoAudit: AuditRecord = {
  id: 'demo',
  title: 'October Freight & Carrier Rate Audit',
  contractName: 'Northwind Shippers 2026 Freight Rate Agreement',
  periodLabel: 'October 2026',
  toleranceRule: 'Small differences of $15.00 or less are marked within tolerance',
}

export const demoInvoices: InvoiceRecord[] = [
  {
    id: 'inv-1',
    auditId: 'demo',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    invoiceDate: 'Oct 04, 2026',
  },
  {
    id: 'inv-2',
    auditId: 'demo',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    invoiceDate: 'Oct 07, 2026',
  },
  {
    id: 'inv-3',
    auditId: 'demo',
    invoiceNumber: 'PGC-71530',
    carrier: 'Prairie Gate Carriers',
    invoiceDate: 'Oct 10, 2026',
  },
  {
    id: 'inv-4',
    auditId: 'demo',
    invoiceNumber: 'SPL-30418',
    carrier: 'Silverpine Logistics',
    invoiceDate: 'Oct 14, 2026',
  },
  {
    id: 'inv-5',
    auditId: 'demo',
    invoiceNumber: 'BSH-55821',
    carrier: 'Bluestone Haulage',
    invoiceDate: 'Oct 18, 2026',
  },
  {
    id: 'inv-6',
    auditId: 'demo',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    invoiceDate: 'Oct 19, 2026',
    isDuplicate: true,
  },
  {
    id: 'inv-7',
    auditId: 'demo',
    invoiceNumber: 'MVT-66209',
    carrier: 'Mesa Valley Trucking',
    invoiceDate: 'Oct 22, 2026',
  },
  {
    id: 'inv-8',
    auditId: 'demo',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    invoiceDate: 'Oct 25, 2026',
    isDuplicate: true,
  },
]

interface RawLineSeed {
  id: string
  invoiceId: string
  invoiceNumber: string
  carrier: string
  loadNumber: string
  chargeType: string
  quantity: number
  contractPrice: number
  billedPrice: number
  status: AuditStatus
  reasonCode: ReasonCode
  explanation: string
}

function buildLine(seed: RawLineSeed): InvoiceLine {
  const difference = Number((seed.billedPrice - seed.contractPrice).toFixed(2))
  return {
    ...seed,
    auditId: 'demo',
    contractUnitPrice: Number((seed.contractPrice / Math.max(seed.quantity, 1)).toFixed(2)),
    difference,
  }
}

export const demoInvoiceLines: InvoiceLine[] = [
  // Invoice 1: CRF-40812 (Cedar Ridge Freight)
  buildLine({
    id: 'line-01',
    invoiceId: 'inv-1',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88104',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1650.0,
    billedPrice: 1650.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,650.00.',
  }),
  buildLine({
    id: 'line-02',
    invoiceId: 'inv-1',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88104',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 231.0,
    billedPrice: 231.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($231.00).',
  }),
  buildLine({
    id: 'line-03',
    invoiceId: 'inv-1',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88109',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1420.0,
    billedPrice: 1730.0,
    status: 'flagged',
    reasonCode: 'RATE_OVERCHARGE',
    explanation:
      'Carrier billed $1,730.00 for this lane instead of the contracted $1,420.00 rate ($310.00 overcharge).',
  }),
  buildLine({
    id: 'line-04',
    invoiceId: 'inv-1',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88109',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 198.8,
    billedPrice: 206.3,
    status: 'within_tolerance',
    reasonCode: 'WITHIN_TOLERANCE',
    explanation:
      'Billed $7.50 above the calculated fuel rate, which falls within your $15.00 tolerance limit.',
  }),
  buildLine({
    id: 'line-05',
    invoiceId: 'inv-1',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88115',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1290.0,
    billedPrice: 1290.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,290.00.',
  }),
  buildLine({
    id: 'line-06',
    invoiceId: 'inv-1',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88115',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 180.6,
    billedPrice: 180.6,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($180.60).',
  }),

  // Invoice 2: HLT-22904 (Harborline Transport)
  buildLine({
    id: 'line-07',
    invoiceId: 'inv-2',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51201',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1500.0,
    billedPrice: 1500.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,500.00.',
  }),
  buildLine({
    id: 'line-08',
    invoiceId: 'inv-2',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51201',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 210.0,
    billedPrice: 330.0,
    status: 'flagged',
    reasonCode: 'FUEL_SURCHARGE_ERROR',
    explanation:
      'Fuel surcharge was billed at 22% ($330.00) instead of the contracted 14% ($210.00) on a $1,500.00 linehaul.',
  }),
  buildLine({
    id: 'line-09',
    invoiceId: 'inv-2',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51208',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1880.0,
    billedPrice: 1880.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,880.00.',
  }),
  buildLine({
    id: 'line-10',
    invoiceId: 'inv-2',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51208',
    chargeType: 'Stop-off charge',
    quantity: 3,
    contractPrice: 765.0,
    billedPrice: 940.0,
    status: 'flagged',
    reasonCode: 'MATH_MISMATCH',
    explanation:
      'Invoice lists 3 stop-offs at the agreed $255.00 rate, which equals $765.00, but the billed line total is $940.00 ($175.00 math error).',
  }),
  buildLine({
    id: 'line-11',
    invoiceId: 'inv-2',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51214',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1120.0,
    billedPrice: 1120.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,120.00.',
  }),
  buildLine({
    id: 'line-12',
    invoiceId: 'inv-2',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51214',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 156.8,
    billedPrice: 168.0,
    status: 'within_tolerance',
    reasonCode: 'WITHIN_TOLERANCE',
    explanation:
      'Billed $11.20 above the calculated fuel surcharge, which is within your $15.00 tolerance rule.',
  }),

  // Invoice 3: PGC-71530 (Prairie Gate Carriers)
  buildLine({
    id: 'line-13',
    invoiceId: 'inv-3',
    invoiceNumber: 'PGC-71530',
    carrier: 'Prairie Gate Carriers',
    loadNumber: 'LD-64011',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 2100.0,
    billedPrice: 2520.0,
    status: 'flagged',
    reasonCode: 'RATE_OVERCHARGE',
    explanation:
      'Carrier billed $2,520.00 instead of the contracted $2,100.00 lane rate ($420.00 overcharge).',
  }),
  buildLine({
    id: 'line-14',
    invoiceId: 'inv-3',
    invoiceNumber: 'PGC-71530',
    carrier: 'Prairie Gate Carriers',
    loadNumber: 'LD-64011',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 294.0,
    billedPrice: 294.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($294.00).',
  }),
  buildLine({
    id: 'line-15',
    invoiceId: 'inv-3',
    invoiceNumber: 'PGC-71530',
    carrier: 'Prairie Gate Carriers',
    loadNumber: 'LD-64019',
    chargeType: 'Detention',
    quantity: 3,
    contractPrice: 0.0,
    billedPrice: 240.0,
    status: 'flagged',
    reasonCode: 'UNAPPROVED_CHARGE',
    explanation:
      'Billed $240.00 for 3 hours of detention, but no signed arrival/departure timestamps or pre-approval are on file.',
  }),
  buildLine({
    id: 'line-16',
    invoiceId: 'inv-3',
    invoiceNumber: 'PGC-71530',
    carrier: 'Prairie Gate Carriers',
    loadNumber: 'LD-64019',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1340.0,
    billedPrice: 1340.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,340.00.',
  }),
  buildLine({
    id: 'line-17',
    invoiceId: 'inv-3',
    invoiceNumber: 'PGC-71530',
    carrier: 'Prairie Gate Carriers',
    loadNumber: 'LD-64025',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 980.0,
    billedPrice: 980.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $980.00.',
  }),
  buildLine({
    id: 'line-18',
    invoiceId: 'inv-3',
    invoiceNumber: 'PGC-71530',
    carrier: 'Prairie Gate Carriers',
    loadNumber: 'LD-64025',
    chargeType: 'Lumper fee',
    quantity: 1,
    contractPrice: 0.0,
    billedPrice: 135.0,
    status: 'needs_human_check',
    reasonCode: 'NEEDS_RECEIPT_CHECK',
    explanation:
      'Warehouse unloading receipt image is hard to read. Confirm the $135.00 receipt with receiving before paying.',
  }),

  // Invoice 4: SPL-30418 (Silverpine Logistics)
  buildLine({
    id: 'line-19',
    invoiceId: 'inv-4',
    invoiceNumber: 'SPL-30418',
    carrier: 'Silverpine Logistics',
    loadNumber: 'LD-33902',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1750.0,
    billedPrice: 1820.0,
    status: 'needs_human_check',
    reasonCode: 'SPOT_QUOTE_CHECK',
    explanation:
      'This lane is not in your master rate sheet. Check whether dispatch approved an updated $1,820.00 spot quote.',
  }),
  buildLine({
    id: 'line-20',
    invoiceId: 'inv-4',
    invoiceNumber: 'SPL-30418',
    carrier: 'Silverpine Logistics',
    loadNumber: 'LD-33902',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 245.0,
    billedPrice: 245.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($245.00).',
  }),
  buildLine({
    id: 'line-21',
    invoiceId: 'inv-4',
    invoiceNumber: 'SPL-30418',
    carrier: 'Silverpine Logistics',
    loadNumber: 'LD-33910',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1560.0,
    billedPrice: 1745.0,
    status: 'flagged',
    reasonCode: 'RATE_OVERCHARGE',
    explanation:
      'Carrier billed $1,745.00 instead of the contracted $1,560.00 lane rate ($185.00 overcharge).',
  }),
  buildLine({
    id: 'line-22',
    invoiceId: 'inv-4',
    invoiceNumber: 'SPL-30418',
    carrier: 'Silverpine Logistics',
    loadNumber: 'LD-33910',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 218.4,
    billedPrice: 218.4,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($218.40).',
  }),
  buildLine({
    id: 'line-23',
    invoiceId: 'inv-4',
    invoiceNumber: 'SPL-30418',
    carrier: 'Silverpine Logistics',
    loadNumber: 'LD-33917',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1190.0,
    billedPrice: 1190.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,190.00.',
  }),
  buildLine({
    id: 'line-24',
    invoiceId: 'inv-4',
    invoiceNumber: 'SPL-30418',
    carrier: 'Silverpine Logistics',
    loadNumber: 'LD-33917',
    chargeType: 'Liftgate service',
    quantity: 1,
    contractPrice: 95.0,
    billedPrice: 104.0,
    status: 'within_tolerance',
    reasonCode: 'WITHIN_TOLERANCE',
    explanation:
      'Billed $9.00 above the $95.00 liftgate rate, which is within your $15.00 tolerance limit.',
  }),

  // Invoice 5: BSH-55821 (Bluestone Haulage)
  buildLine({
    id: 'line-25',
    invoiceId: 'inv-5',
    invoiceNumber: 'BSH-55821',
    carrier: 'Bluestone Haulage',
    loadNumber: 'LD-90401',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 2250.0,
    billedPrice: 2250.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $2,250.00.',
  }),
  buildLine({
    id: 'line-26',
    invoiceId: 'inv-5',
    invoiceNumber: 'BSH-55821',
    carrier: 'Bluestone Haulage',
    loadNumber: 'LD-90401',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 315.0,
    billedPrice: 315.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($315.00).',
  }),
  buildLine({
    id: 'line-27',
    invoiceId: 'inv-5',
    invoiceNumber: 'BSH-55821',
    carrier: 'Bluestone Haulage',
    loadNumber: 'LD-90408',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1380.0,
    billedPrice: 1525.0,
    status: 'flagged',
    reasonCode: 'RATE_OVERCHARGE',
    explanation:
      'Carrier billed $1,525.00 instead of the contracted $1,380.00 lane rate ($145.00 overcharge).',
  }),
  buildLine({
    id: 'line-28',
    invoiceId: 'inv-5',
    invoiceNumber: 'BSH-55821',
    carrier: 'Bluestone Haulage',
    loadNumber: 'LD-90408',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 193.2,
    billedPrice: 193.2,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($193.20).',
  }),
  buildLine({
    id: 'line-29',
    invoiceId: 'inv-5',
    invoiceNumber: 'BSH-55821',
    carrier: 'Bluestone Haulage',
    loadNumber: 'LD-90412',
    chargeType: 'Weekend delivery',
    quantity: 1,
    contractPrice: 0.0,
    billedPrice: 150.0,
    status: 'needs_human_check',
    reasonCode: 'ACCESSORIAL_REVIEW',
    explanation:
      'Weekend delivery fee ($150.00) is not in the standard contract. Check if the customer requested Saturday delivery.',
  }),
  buildLine({
    id: 'line-30',
    invoiceId: 'inv-5',
    invoiceNumber: 'BSH-55821',
    carrier: 'Bluestone Haulage',
    loadNumber: 'LD-90412',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1460.0,
    billedPrice: 1460.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,460.00.',
  }),

  // Invoice 6: Duplicate of CRF-40812 (Cedar Ridge Freight)
  buildLine({
    id: 'line-31',
    invoiceId: 'inv-6',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88104',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 0.0,
    billedPrice: 1650.0,
    status: 'flagged',
    reasonCode: 'DUPLICATE_INVOICE',
    explanation:
      'Duplicate invoice number CRF-40812. This exact linehaul charge for load LD-88104 was already billed on Oct 04.',
  }),
  buildLine({
    id: 'line-32',
    invoiceId: 'inv-6',
    invoiceNumber: 'CRF-40812',
    carrier: 'Cedar Ridge Freight',
    loadNumber: 'LD-88104',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 0.0,
    billedPrice: 231.0,
    status: 'flagged',
    reasonCode: 'DUPLICATE_INVOICE',
    explanation:
      'Duplicate invoice number CRF-40812. This fuel surcharge for load LD-88104 was already billed on Oct 04.',
  }),

  // Invoice 7: MVT-66209 (Mesa Valley Trucking)
  buildLine({
    id: 'line-33',
    invoiceId: 'inv-7',
    invoiceNumber: 'MVT-66209',
    carrier: 'Mesa Valley Trucking',
    loadNumber: 'LD-77310',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1610.0,
    billedPrice: 1610.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,610.00.',
  }),
  buildLine({
    id: 'line-34',
    invoiceId: 'inv-7',
    invoiceNumber: 'MVT-66209',
    carrier: 'Mesa Valley Trucking',
    loadNumber: 'LD-77310',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 225.4,
    billedPrice: 232.4,
    status: 'within_tolerance',
    reasonCode: 'WITHIN_TOLERANCE',
    explanation:
      'Billed $7.00 above the calculated fuel rate, which is within your $15.00 tolerance limit.',
  }),
  buildLine({
    id: 'line-35',
    invoiceId: 'inv-7',
    invoiceNumber: 'MVT-66209',
    carrier: 'Mesa Valley Trucking',
    loadNumber: 'LD-77318',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1240.0,
    billedPrice: 1240.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,240.00.',
  }),
  buildLine({
    id: 'line-36',
    invoiceId: 'inv-7',
    invoiceNumber: 'MVT-66209',
    carrier: 'Mesa Valley Trucking',
    loadNumber: 'LD-77318',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 173.6,
    billedPrice: 173.6,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Fuel surcharge matches the 14% contract rate ($173.60).',
  }),
  buildLine({
    id: 'line-37',
    invoiceId: 'inv-7',
    invoiceNumber: 'MVT-66209',
    carrier: 'Mesa Valley Trucking',
    loadNumber: 'LD-77324',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 1920.0,
    billedPrice: 1920.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: 'Billed amount matches the agreed lane rate of $1,920.00.',
  }),
  buildLine({
    id: 'line-38',
    invoiceId: 'inv-7',
    invoiceNumber: 'MVT-66209',
    carrier: 'Mesa Valley Trucking',
    loadNumber: 'LD-77324',
    chargeType: 'Pallet exchange',
    quantity: 4,
    contractPrice: 80.0,
    billedPrice: 80.0,
    status: 'match',
    reasonCode: 'EXACT_MATCH',
    explanation: '4 pallets billed at the agreed $20.00 per pallet ($80.00 total).',
  }),

  // Invoice 8: Duplicate of HLT-22904 (Harborline Transport)
  buildLine({
    id: 'line-39',
    invoiceId: 'inv-8',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51201',
    chargeType: 'Linehaul',
    quantity: 1,
    contractPrice: 0.0,
    billedPrice: 1500.0,
    status: 'flagged',
    reasonCode: 'DUPLICATE_INVOICE',
    explanation:
      'Duplicate invoice number HLT-22904. This exact linehaul charge for load LD-51201 was already billed on Oct 07.',
  }),
  buildLine({
    id: 'line-40',
    invoiceId: 'inv-8',
    invoiceNumber: 'HLT-22904',
    carrier: 'Harborline Transport',
    loadNumber: 'LD-51201',
    chargeType: 'Fuel surcharge',
    quantity: 1,
    contractPrice: 0.0,
    billedPrice: 210.0,
    status: 'flagged',
    reasonCode: 'DUPLICATE_INVOICE',
    explanation:
      'Duplicate invoice number HLT-22904. This fuel surcharge for load LD-51201 was already billed on Oct 07.',
  }),
]

/**
 * Computes all summary totals directly from the invoice lines and invoices array.
 */
export function calculateAuditTotals(
  invoices: InvoiceRecord[],
  lines: InvoiceLine[],
): AuditTotals {
  let totalBilled = 0
  let totalContract = 0
  let overchargesFound = 0
  let linesFlagged = 0
  let linesNeedingHumanCheck = 0
  let linesWithinTolerance = 0
  let linesMatched = 0
  let linesAccepted = 0

  for (const line of lines) {
    totalBilled += line.billedPrice
    totalContract += line.contractPrice

    switch (line.status) {
      case 'flagged':
        linesFlagged += 1
        overchargesFound += line.difference
        break
      case 'needs_human_check':
        linesNeedingHumanCheck += 1
        break
      case 'within_tolerance':
        linesWithinTolerance += 1
        break
      case 'match':
        linesMatched += 1
        break
      case 'accepted':
        linesAccepted += 1
        break
    }
  }

  const roundedBilled = Number(totalBilled.toFixed(2))
  const roundedContract = Number(totalContract.toFixed(2))
  const roundedOvercharges = Number(overchargesFound.toFixed(2))
  const shareOverbilledPct =
    roundedBilled > 0
      ? Number(((roundedOvercharges / roundedBilled) * 100).toFixed(1))
      : 0

  return {
    invoiceCount: invoices.length,
    lineCount: lines.length,
    totalBilled: roundedBilled,
    totalContract: roundedContract,
    overchargesFound: roundedOvercharges,
    linesFlagged,
    linesNeedingHumanCheck,
    linesWithinTolerance,
    linesMatched,
    linesAccepted,
    shareOverbilledPct,
  }
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

export function getDemoLineById(lineId: string): InvoiceLine | undefined {
  return demoInvoiceLines.find((line) => line.id === lineId)
}
