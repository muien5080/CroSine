import { createContext } from 'react'
import type { AuditStatus } from '../components'
import type { InvoiceLine } from '../mockData'

export interface CompanyProfile {
  companyName: string
  industry: string
  monthlyInvoices: string
  agreedToProcessing: boolean
}

export interface AuditDraftContextValue {
  contractFiles: File[]
  setContractFiles: (files: File[]) => void
  invoiceFiles: File[]
  setInvoiceFiles: (files: File[]) => void
  specialNotes: string
  setSpecialNotes: (notes: string | ((prev: string) => string)) => void
  draftError: string | null
  signedInEmail: string | null
  setSignedInEmail: (email: string | null) => void
  companyProfile: CompanyProfile | null
  setCompanyProfile: (profile: CompanyProfile | null) => void
  hasCompletedOnboarding: boolean
  setHasCompletedOnboarding: (done: boolean) => void
  auditLines: InvoiceLine[]
  updateAuditLineStatus: (lineId: string, status: AuditStatus) => void
  updateAuditLineValues: (
    lineId: string,
    quantity: number,
    billedPrice: number,
  ) => void
  getAuditLineById: (lineId: string) => InvoiceLine | undefined
}

export const AuditDraftContext =
  createContext<AuditDraftContextValue | undefined>(undefined)