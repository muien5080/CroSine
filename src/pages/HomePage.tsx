import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Card, FileDropzone } from '../components'
import { useAuditDraft } from '../context/useAuditDraft'
import './HomePage.css'

const SUGGESTION_CHIPS = [
  'Ignore differences under $15',
  'Check fuel surcharge',
  'Flag duplicate invoices',
  'Check extra charges like detention',
] as const

const AUDIT_STEPS = [
  'We read your documents',
  'Fixed rules check every line',
  'You get a report with proof',
] as const

/**
 * Home page for uploading a rate sheet and supplier or carrier invoices.
 */
export function HomePage() {
  const notesInputId = useId()
  const {
    contractFiles,
    setContractFiles,
    invoiceFiles,
    setInvoiceFiles,
    specialNotes,
    setSpecialNotes,
  } = useAuditDraft()
  const [showComingSoon, setShowComingSoon] = useState(false)

  const canRunAudit = contractFiles.length > 0 && invoiceFiles.length > 0

  const handleContractChange = (nextFiles: File[]) => {
    setContractFiles(nextFiles)
    setShowComingSoon(false)
  }

  const handleInvoicesChange = (nextFiles: File[]) => {
    setInvoiceFiles(nextFiles)
    setShowComingSoon(false)
  }

  const isChipAdded = (chipText: string): boolean =>
    specialNotes.toLowerCase().includes(chipText.toLowerCase())

  const handleChipClick = (chipText: string) => {
    setSpecialNotes((prev) => {
      const trimmed = prev.trim()
      if (!trimmed) {
        return chipText
      }
      if (trimmed.toLowerCase().includes(chipText.toLowerCase())) {
        const chipIndex = trimmed.toLowerCase().indexOf(chipText.toLowerCase())
        const before = trimmed
          .slice(0, chipIndex)
          .trim()
          .replace(/[,;.]\s*$/, '')
        const after = trimmed
          .slice(chipIndex + chipText.length)
          .trim()
          .replace(/^[,;.]\s*/, '')
        return [before, after].filter(Boolean).join(', ')
      }
      const separator =
        trimmed.endsWith(',') || trimmed.endsWith('.') ? ' ' : ', '
      return `${trimmed}${separator}${chipText}`
    })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canRunAudit) {
      return
    }
    setShowComingSoon(true)
  }

  return (
    <div className="cs-home">
      <header className="cs-home__hero">
        <h1 className="cs-home__headline">
          We find invoice overcharges before you pay.
        </h1>
        <p className="cs-home__subhead">
          Upload your agreed rates and your invoices to spot billing mistakes
          and prepare a clear report with proof.
        </p>
      </header>

      <Card padding="lg" className="cs-home__card">
        <form className="cs-home__form" onSubmit={handleSubmit} noValidate>
          <div className="cs-home__upload-grid">
            <FileDropzone
              label="Your contract, purchase order or rate sheet"
              files={contractFiles}
              onFilesChange={handleContractChange}
              multiple={false}
            />

            <FileDropzone
              label="Your supplier or carrier invoices"
              files={invoiceFiles}
              onFilesChange={handleInvoicesChange}
              multiple
            />
          </div>

          <div className="cs-home__notes">
            <label htmlFor={notesInputId} className="cs-home__notes-label">
              Anything special we should check?
            </label>
            <input
              id={notesInputId}
              type="text"
              className="cs-home__notes-input"
              value={specialNotes}
              onChange={(event) => setSpecialNotes(event.target.value)}
              placeholder="Optional notes, or click a common check below"
            />
            <div
              className="cs-home__chips"
              role="group"
              aria-label="Suggested checks"
            >
              {SUGGESTION_CHIPS.map((chip) => {
                const added = isChipAdded(chip)
                return (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={added}
                    className={[
                      'cs-home__chip',
                      added ? 'cs-home__chip--added' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => handleChipClick(chip)}
                  >
                    + {chip}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="cs-home__submit-row">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={!canRunAudit}
              className="cs-home__submit-btn"
            >
              Run overcharge audit
            </Button>

            {showComingSoon && (
              <div className="cs-home__coming-soon" role="status">
                Coming soon — automated invoice audits are on the way. Your
                selected files are ready for when checks go live.
              </div>
            )}
          </div>
        </form>
      </Card>

      <section className="cs-home__steps" aria-label="How CroSine works">
        {AUDIT_STEPS.map((step, index) => (
          <div key={step} className="cs-home__step">
            <span className="cs-home__step-num" aria-hidden="true">
              {index + 1}
            </span>
            <span className="cs-home__step-text">{step}</span>
          </div>
        ))}
      </section>

      <p className="cs-home__privacy">
        Your files are used only for your audit and deleted whenever you ask.
      </p>
    </div>
  )
}
