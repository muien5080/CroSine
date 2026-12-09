import './StatusBadge.css'

export type AuditStatus =
  | 'match'
  | 'within_tolerance'
  | 'flagged'
  | 'needs_human_check'
  | 'accepted'

const STATUS_META: Record<AuditStatus, { label: string }> = {
  match: { label: 'Match' },
  within_tolerance: { label: 'Within tolerance' },
  flagged: { label: 'Flagged' },
  needs_human_check: { label: 'Needs a human check' },
  accepted: { label: 'Accepted difference' },
}

export interface StatusBadgeProps {
  status: AuditStatus
  className?: string
}

/**
 * Calm status pill for invoice line check outcomes.
 */
export function StatusBadge({ status, className = '' }: StatusBadgeProps) {
  const { label } = STATUS_META[status]

  return (
    <span
      className={['cs-badge', `cs-badge--${status}`, className]
        .filter(Boolean)
        .join(' ')}
    >
      <span className="cs-badge__dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}
