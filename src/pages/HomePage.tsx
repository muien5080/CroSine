import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import { Button, Card, FileDropzone } from '../components'
import { useAuditDraft } from '../context/useAuditDraft'
import {
  createBatch,
  processDocumentsWithLimit,
  setBatchReading,
  uploadAndCreateDocument,
} from '../lib/auditUpload'
import type { AuditFile, DocumentType } from '../lib/auditUpload'
import { fileKey, MAX_FILES } from '../lib/fileValidation'
import { supabase } from '../lib/supabase'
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
  const navigate = useNavigate()
  const notesInputId = useId()
  const {
    contractFiles,
    setContractFiles,
    invoiceFiles,
    setInvoiceFiles,
    specialNotes,
    setSpecialNotes,
    draftError,
  } = useAuditDraft()
  const [busy, setBusy] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [batchId, setBatchId] = useState<string | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [uploadStates, setUploadStates] = useState<
    Array<{
      auditFile: AuditFile
      status: 'pending' | 'uploading' | 'uploaded' | 'failed'
      progress: number
      documentId?: string
      error?: string
    }>
  >([])

  const canRunAudit =
    contractFiles.length > 0 &&
    invoiceFiles.length > 0 &&
    contractFiles.length + invoiceFiles.length <= MAX_FILES

  const handleContractChange = (nextFiles: File[]) => {
    setContractFiles(nextFiles)
    setRunError(null)
  }

  const handleInvoicesChange = (nextFiles: File[]) => {
    setInvoiceFiles(nextFiles)
    setRunError(null)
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

  const auditFiles: AuditFile[] = [
    ...contractFiles.map((file) => ({
      file,
      docType: 'contract' as DocumentType,
      id: `${fileKey(file)}-contract`,
    })),
    ...invoiceFiles.map((file) => ({
      file,
      docType: 'invoice' as DocumentType,
      id: `${fileKey(file)}-invoice`,
    })),
  ]

  const finishAudit = async (
    currentBatchId: string,
    currentSession: Session,
    documents: Array<{ id: string; fileName: string }>,
  ) => {
    await setBatchReading(currentBatchId)
    const processingErrors = await processDocumentsWithLimit(
      documents.map((document) => document.id),
      currentSession.access_token,
    )
    navigate(`/audit/${currentBatchId}`, {
      state: {
        processingErrors: processingErrors.map((error) => error.message),
      },
    })
  }

  const uploadOne = async (
    auditFile: AuditFile,
    currentBatchId: string,
    currentSession: Session,
  ): Promise<{ id: string; fileName: string }> => {
    setUploadStates((previous) =>
      previous.map((item) =>
        item.auditFile.id === auditFile.id
          ? {
              ...item,
              status: 'uploading',
              progress: 0,
              error: undefined,
            }
          : item,
      ),
    )

    try {
      const document = await uploadAndCreateDocument(
        auditFile,
        currentSession.user.id,
        currentBatchId,
        currentSession,
        (progress) =>
          setUploadStates((previous) =>
            previous.map((item) =>
              item.auditFile.id === auditFile.id
                ? { ...item, progress }
                : item,
            ),
          ),
      )
      setUploadStates((previous) =>
        previous.map((item) =>
          item.auditFile.id === auditFile.id
            ? {
                ...item,
                status: 'uploaded',
                progress: 100,
                documentId: document.id,
              }
            : item,
        ),
      )
      return document
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'The upload failed.'
      setUploadStates((previous) =>
        previous.map((item) =>
          item.auditFile.id === auditFile.id
            ? { ...item, status: 'failed', error: message }
            : item,
        ),
      )
      throw error
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canRunAudit) {
      return
    }
    setBusy(true)
    setRunError(null)

    try {
      const { data } = await supabase.auth.getSession()
      const currentSession = data.session
      if (!currentSession) {
        navigate('/start', {
          replace: true,
          state: { accessMessage: 'Please sign in to run an overcharge audit.' },
        })
        return
      }

      const currentBatchId = await createBatch(
        currentSession.user.id,
        specialNotes,
      )
      setBatchId(currentBatchId)
      setSession(currentSession)
      setUploadStates(
        auditFiles.map((auditFile) => ({
          auditFile,
          status: 'pending',
          progress: 0,
        })),
      )

      const results = await Promise.allSettled(
        auditFiles.map((auditFile) =>
          uploadOne(auditFile, currentBatchId, currentSession),
        ),
      )
      const documents = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      )
      const failed = results.filter(
        (result): result is PromiseRejectedResult =>
          result.status === 'rejected',
      )

      if (failed.length > 0) {
        const failedNames = auditFiles
          .filter((auditFile) =>
            results[auditFiles.indexOf(auditFile)].status === 'rejected',
          )
          .map((auditFile) => auditFile.file.name)
        setRunError(
          `Upload failed for ${failedNames.join(', ')}. Retry just the failed file${failedNames.length > 1 ? 's' : ''}.`,
        )
        return
      }

      await finishAudit(currentBatchId, currentSession, documents)
    } catch (error) {
      setRunError(
        error instanceof Error
          ? error.message
          : 'We could not start the audit. Check your connection and try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  const retryFile = async (auditFile: AuditFile) => {
    if (!batchId || !session) return
    setBusy(true)
    setRunError(null)
    try {
      const document = await uploadOne(auditFile, batchId, session)
      const remainingFailed = uploadStates.some(
        (item) =>
          item.auditFile.id !== auditFile.id && item.status !== 'uploaded',
      )
      if (!remainingFailed) {
        const documents = uploadStates
          .filter((item) => item.auditFile.id !== auditFile.id)
          .map((item) => ({
            id: item.documentId as string,
            fileName: item.auditFile.file.name,
          }))
        await finishAudit(batchId, session, [
          ...documents,
          { id: document.id, fileName: document.fileName },
        ])
      }
    } catch (error) {
      setRunError(
        error instanceof Error
          ? error.message
          : `We could not retry ${auditFile.file.name}.`,
      )
    } finally {
      setBusy(false)
    }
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
              maxFiles={19}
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
              disabled={!canRunAudit || busy}
              className="cs-home__submit-btn"
            >
              {busy ? 'Starting audit...' : 'Run overcharge audit'}
            </Button>

            {runError && (
              <div className="cs-home__upload-error" role="alert">
                {runError}
              </div>
            )}

            {draftError && (
              <div className="cs-home__upload-error" role="alert">
                {draftError}
              </div>
            )}

            {uploadStates.length > 0 && (
              <ul className="cs-home__upload-list" aria-label="Upload progress">
                {uploadStates.map((item) => (
                  <li key={item.auditFile.id} className="cs-home__upload-item">
                    <div className="cs-home__upload-heading">
                      <span>{item.auditFile.file.name}</span>
                      <span>
                        {item.status === 'uploaded'
                          ? 'Uploaded'
                          : item.status === 'failed'
                            ? 'Failed'
                            : `${item.progress}%`}
                      </span>
                    </div>
                    <progress
                      className="cs-home__progress"
                      max="100"
                      value={item.progress}
                    />
                    {item.status === 'failed' && (
                      <div className="cs-home__retry-row">
                        <span>{item.error}</span>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => void retryFile(item.auditFile)}
                          disabled={busy}
                        >
                          Retry {item.auditFile.file.name}
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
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
