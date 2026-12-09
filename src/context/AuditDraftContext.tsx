import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import type { AuditStatus } from '../components'
import { demoInvoiceLines } from '../mockData'
import type { InvoiceLine } from '../mockData'

export interface CompanyProfile {
  companyName: string
  industry: string
  monthlyInvoices: string
  agreedToProcessing: boolean
}

interface AuditDraftContextValue {
  contractFiles: File[]
  setContractFiles: (files: File[]) => void
  invoiceFiles: File[]
  setInvoiceFiles: (files: File[]) => void
  specialNotes: string
  setSpecialNotes: (notes: string | ((prev: string) => string)) => void
  signedInEmail: string | null
  setSignedInEmail: (email: string | null) => void
  companyProfile: CompanyProfile | null
  setCompanyProfile: (profile: CompanyProfile | null) => void
  hasCompletedOnboarding: boolean
  setHasCompletedOnboarding: (done: boolean) => void
  auditLines: InvoiceLine[]
  updateAuditLineStatus: (lineId: string, status: AuditStatus) => void
  getAuditLineById: (lineId: string) => InvoiceLine | undefined
}

const AuditDraftContext = createContext<AuditDraftContextValue | undefined>(
  undefined,
)

/**
 * Holds uploaded files, notes, simulated sign-in state, and editable audit lines in memory.
 */
export function AuditDraftProvider({ children }: { children: ReactNode }) {
  const [contractFiles, setContractFiles] = useState<File[]>([])
  const [invoiceFiles, setInvoiceFiles] = useState<File[]>([])
  const [specialNotes, setSpecialNotes] = useState('')
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null)
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(
    null,
  )
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false)
  const [auditLines, setAuditLines] = useState<InvoiceLine[]>(
    () => demoInvoiceLines,
  )

  const updateAuditLineStatus = (lineId: string, status: AuditStatus) => {
    setAuditLines((prev) =>
      prev.map((line) => (line.id === lineId ? { ...line, status } : line)),
    )
  }

  const getAuditLineById = (lineId: string): InvoiceLine | undefined =>
    auditLines.find((line) => line.id === lineId)

  return (
    <AuditDraftContext.Provider
      value={{
        contractFiles,
        setContractFiles,
        invoiceFiles,
        setInvoiceFiles,
        specialNotes,
        setSpecialNotes,
        signedInEmail,
        setSignedInEmail,
        companyProfile,
        setCompanyProfile,
        hasCompletedOnboarding,
        setHasCompletedOnboarding,
        auditLines,
        updateAuditLineStatus,
        getAuditLineById,
      }}
    >
      {children}
    </AuditDraftContext.Provider>
  )
}

export function useAuditDraft(): AuditDraftContextValue {
  const context = useContext(AuditDraftContext)
  if (!context) {
    throw new Error('useAuditDraft must be used inside AuditDraftProvider')
  }
  return context
}
