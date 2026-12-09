import { useState } from 'react'
import type { ReactNode } from 'react'
import type { AuditStatus } from '../components'
import { demoInvoiceLines } from '../mockData'
import type { InvoiceLine } from '../mockData'
import { AuditDraftContext } from './AuditDraftContextValue'
import type { CompanyProfile } from './AuditDraftContextValue'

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

  const updateAuditLineValues = (
    lineId: string,
    quantity: number,
    billedPrice: number,
  ) => {
    setAuditLines((prev) =>
      prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              quantity,
              contractPrice: Number((quantity * line.contractUnitPrice).toFixed(2)),
              billedPrice: Number(billedPrice.toFixed(2)),
              difference: Number(
                (billedPrice - quantity * line.contractUnitPrice).toFixed(2),
              ),
            }
          : line,
      ),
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
        updateAuditLineValues,
        getAuditLineById,
      }}
    >
      {children}
    </AuditDraftContext.Provider>
  )
}
