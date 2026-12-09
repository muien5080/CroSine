import { useContext } from 'react'
import { AuditDraftContext } from './AuditDraftContextValue'
import type { AuditDraftContextValue } from './AuditDraftContextValue'

export function useAuditDraft(): AuditDraftContextValue {
  const context = useContext(AuditDraftContext)
  if (!context) {
    throw new Error('useAuditDraft must be used inside AuditDraftProvider')
  }
  return context
}