import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { AuditStatus } from '../components'
import { loadDraftFiles, saveDraftFiles } from '../lib/fileStore'
import { demoInvoiceLines } from '../mockData'
import type { InvoiceLine } from '../mockData'
import { AuditDraftContext } from './AuditDraftContextValue'
import type { CompanyProfile } from './AuditDraftContextValue'

/**
 * Holds uploaded files, notes, simulated sign-in state, and editable audit lines in memory.
 */
export function AuditDraftProvider({ children }: { children: ReactNode }) {
  const [initialSpecialNotes] = useState(() => {
    try {
      return {
        notes: localStorage.getItem('crosine-special-notes') ?? '',
        error: null as string | null,
      }
    } catch (error) {
      return {
        notes: '',
        error:
          error instanceof Error
            ? `Draft notes could not be restored: ${error.message}`
            : 'Draft notes could not be restored.',
      }
    }
  })
  const [contractFiles, setContractFilesState] = useState<File[]>([])
  const [invoiceFiles, setInvoiceFilesState] = useState<File[]>([])
  const [specialNotes, setSpecialNotesState] = useState(
    initialSpecialNotes.notes,
  )
  const [draftError, setDraftError] = useState<string | null>(
    initialSpecialNotes.error,
  )
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null)
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(
    null,
  )
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false)
  const [auditLines, setAuditLines] = useState<InvoiceLine[]>(
    () => demoInvoiceLines,
  )

  useEffect(() => {
    void Promise.all([loadDraftFiles('contracts'), loadDraftFiles('invoices')])
      .then(([contracts, invoices]) => {
        setContractFilesState(contracts)
        setInvoiceFilesState(invoices)
      })
      .catch((error) => {
        setDraftError(
          error instanceof Error
            ? `Draft files could not be restored: ${error.message}`
            : 'Draft files could not be restored.',
        )
      })
  }, [])

  const setContractFiles = (files: File[]) => {
    setContractFilesState(files)
    void saveDraftFiles('contracts', files)
      .then(() => setDraftError(null))
      .catch((error) => {
        setDraftError(
          error instanceof Error
            ? `Draft files could not be saved: ${error.message}`
            : 'Draft files could not be saved.',
        )
      })
  }

  const setInvoiceFiles = (files: File[]) => {
    setInvoiceFilesState(files)
    void saveDraftFiles('invoices', files)
      .then(() => setDraftError(null))
      .catch((error) => {
        setDraftError(
          error instanceof Error
            ? `Draft files could not be saved: ${error.message}`
            : 'Draft files could not be saved.',
        )
      })
  }

  const setSpecialNotes = (
    notes: string | ((previous: string) => string),
  ) => {
    setSpecialNotesState((previous) => {
      const next = typeof notes === 'function' ? notes(previous) : notes
      try {
        localStorage.setItem('crosine-special-notes', next)
        setDraftError(null)
      } catch (error) {
        setDraftError(
          error instanceof Error
            ? `Draft notes could not be saved: ${error.message}`
            : 'Draft notes could not be saved.',
        )
      }
      return next
    })
  }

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
        draftError,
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
