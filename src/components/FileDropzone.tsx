import { useId, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, KeyboardEvent } from 'react'
import './FileDropzone.css'

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024

const ALLOWED_EXTENSIONS = new Set(['pdf', 'csv', 'xlsx', 'png', 'jpg', 'jpeg'])

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/csv',
  'application/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/png',
  'image/jpeg',
])

const ACCEPT_ATTR =
  '.pdf,.csv,.xlsx,.png,.jpg,.jpeg,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/png,image/jpeg'

export interface FileDropzoneProps {
  label: string
  files: File[]
  onFilesChange: (nextFiles: File[]) => void
  multiple?: boolean
}

function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.')
  return parts.length > 1 ? parts[parts.length - 1] : ''
}

function isSupportedFile(file: File): boolean {
  const ext = getFileExtension(file.name)
  if (ext) {
    return ALLOWED_EXTENSIONS.has(ext)
  }
  return ALLOWED_MIME_TYPES.has(file.type)
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function fileKey(file: File): string {
  return `${file.name}-${file.size}-${file.lastModified}`
}

/**
 * Reusable drag-and-drop and click-to-browse file uploader with type and size checks.
 */
export function FileDropzone({
  label,
  files,
  onFilesChange,
  multiple = false,
}: FileDropzoneProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleIncomingFiles = (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) {
      return
    }

    const candidates = Array.from(incoming)
    const validFiles: File[] = []
    const errors: string[] = []

    for (const file of candidates) {
      if (!isSupportedFile(file)) {
        errors.push(
          `“${file.name}” isn’t a supported file type. Please choose a PDF, CSV, XLSX, PNG, or JPG file.`,
        )
        continue
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        errors.push(
          `“${file.name}” is larger than 20 MB. Please choose a smaller file.`,
        )
        continue
      }

      validFiles.push(file)
    }

    if (multiple) {
      if (validFiles.length > 0) {
        const existingKeys = new Set(files.map(fileKey))
        const uniqueAdditions = validFiles.filter(
          (file) => !existingKeys.has(fileKey(file)),
        )
        onFilesChange([...files, ...uniqueAdditions])
      }
    } else if (validFiles.length > 0) {
      if (candidates.length > 1 && errors.length === 0) {
        errors.push(
          'Only one file is needed here, so we kept the first file you selected.',
        )
      }
      onFilesChange([validFiles[0]])
    }

    setErrorMessage(errors.length > 0 ? errors[0] : null)
  }

  const openFilePicker = () => {
    inputRef.current?.click()
  }

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleIncomingFiles(event.target.files)
    event.target.value = ''
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (!isDragging) {
      setIsDragging(true)
    }
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setIsDragging(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    setIsDragging(false)
    handleIncomingFiles(event.dataTransfer.files)
  }

  const handleAreaKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openFilePicker()
    }
  }

  const handleRemoveFile = (targetKey: string) => {
    onFilesChange(files.filter((file) => fileKey(file) !== targetKey))
    setErrorMessage(null)
    if (inputRef.current) {
      inputRef.current.value = ''
    }
  }

  return (
    <div className="cs-dropzone">
      <label htmlFor={inputId} className="cs-dropzone__label">
        {label}
      </label>

      <div
        role="button"
        tabIndex={0}
        aria-label={`${label}. Drag and drop or press Enter to browse files.`}
        className={[
          'cs-dropzone__area',
          isDragging ? 'cs-dropzone__area--dragging' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={openFilePicker}
        onKeyDown={handleAreaKeyDown}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={ACCEPT_ATTR}
          multiple={multiple}
          className="cs-dropzone__input"
          onClick={(event) => event.stopPropagation()}
          onChange={handleInputChange}
          tabIndex={-1}
        />

        <span className="cs-dropzone__icon" aria-hidden="true">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
        </span>

        <p className="cs-dropzone__prompt">
          Drop {multiple ? 'files' : 'a file'} here, or{' '}
          <span className="cs-dropzone__browse">browse</span>
        </p>

        <p className="cs-dropzone__hint">
          PDF, CSV, XLSX, PNG, or JPG · Up to 20 MB
          {multiple ? ' · Multiple files allowed' : ''}
        </p>
      </div>

      {errorMessage && (
        <div className="cs-dropzone__error" role="alert">
          {errorMessage}
        </div>
      )}

      {files.length > 0 && (
        <ul className="cs-dropzone__files" aria-label={`${label} selected files`}>
          {files.map((file) => {
            const key = fileKey(file)
            return (
              <li key={key} className="cs-dropzone__file">
                <div className="cs-dropzone__file-info">
                  <span className="cs-dropzone__file-name" title={file.name}>
                    {file.name}
                  </span>
                  <span className="cs-dropzone__file-size">
                    {formatFileSize(file.size)}
                  </span>
                </div>
                <button
                  type="button"
                  className="cs-dropzone__remove"
                  onClick={() => handleRemoveFile(key)}
                  aria-label={`Remove ${file.name}`}
                >
                  Remove
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
