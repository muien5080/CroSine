import type { Session } from '@supabase/supabase-js'
import { fetchWithRetry } from './fetchWithRetry'
import { supabase } from './supabase'

export type DocumentType = 'contract' | 'invoice'

export interface AuditFile {
  file: File
  docType: DocumentType
  id: string
}

export interface UploadedDocument {
  id: string
  fileName: string
}

interface BatchRow {
  id: string
}

interface DocumentRow {
  id: string
}

function storagePath(
  userId: string,
  batchId: string,
  fileName: string,
): string {
  return `${userId}/${batchId}/${fileName}`
}

function encodeStoragePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

function uploadError(xhr: XMLHttpRequest): Error {
  const response = xhr.responseText
  if (response) {
    try {
      const parsed = JSON.parse(response) as { message?: string; error?: string }
      return new Error(parsed.message ?? parsed.error ?? 'Upload failed.')
    } catch {
      return new Error(response)
    }
  }
  return new Error(`Upload failed with status ${xhr.status}.`)
}

export function uploadFileDirect(
  file: File,
  path: string,
  session: Session,
  onProgress: (percent: number) => void,
): Promise<void> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string
  const url = `${supabaseUrl}/storage/v1/object/documents/${encodeStoragePath(path)}`

  const attempt = (): Promise<void> => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.timeout = 120_000
    xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`)
    xhr.setRequestHeader('apikey', supabaseAnonKey)
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.setRequestHeader('x-upsert', 'true')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100)
        resolve()
      } else {
        reject(uploadError(xhr))
      }
    }
    xhr.onerror = () => reject(new Error('Network connection dropped.'))
    xhr.ontimeout = () => reject(new Error('Upload timed out.'))
    xhr.onabort = () => reject(new Error('Upload was cancelled.'))
    xhr.send(file)
  })

  return attempt().catch(async (error) => {
    const retryable =
      error instanceof Error &&
      (error.message === 'Network connection dropped.' ||
        error.message === 'Upload timed out.')
    if (!retryable) throw error
    onProgress(0)
    return attempt()
  })
}

export async function createBatch(
  userId: string,
  customInstructions: string,
): Promise<string> {
  const { data, error } = await supabase
    .from('batches')
    .insert({
      user_id: userId,
      status: 'uploading',
      custom_instructions: customInstructions.trim() || null,
    })
    .select('id')
    .single<BatchRow>()

  if (error) throw error
  return data.id
}

export async function uploadAndCreateDocument(
  auditFile: AuditFile,
  userId: string,
  batchId: string,
  session: Session,
  onProgress: (percent: number) => void,
): Promise<UploadedDocument> {
  const path = storagePath(userId, batchId, auditFile.file.name)
  await uploadFileDirect(auditFile.file, path, session, onProgress)

  const { data, error } = await supabase
    .from('documents')
    .upsert(
      {
        batch_id: batchId,
        user_id: userId,
        doc_type: auditFile.docType,
        file_name: auditFile.file.name,
        storage_path: path,
        status: 'uploaded',
      },
      { onConflict: 'batch_id,storage_path' },
    )
    .select('id')
    .single<DocumentRow>()

  if (error) throw error
  return { id: data.id, fileName: auditFile.file.name }
}

export async function setBatchReading(batchId: string): Promise<void> {
  const { error } = await supabase
    .from('batches')
    .update({ status: 'reading' })
    .eq('id', batchId)

  if (error) throw error
}

export async function processDocument(
  documentId: string,
  accessToken: string,
): Promise<void> {
  const response = await fetchWithRetry('/api/process-document', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ document_id: documentId }),
  }, { timeoutMs: 300_000 })

  if (!response.ok) {
    let message = `Processing failed with status ${response.status}.`
    try {
      const body = (await response.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      // Keep the HTTP status message when the response is not JSON.
    }
    throw new Error(message)
  }
}

export async function processDocumentsWithLimit(
  documentIds: string[],
  accessToken: string,
  limit = 2,
): Promise<Error[]> {
  const errors: Error[] = []
  let nextIndex = 0

  const worker = async (): Promise<void> => {
    while (nextIndex < documentIds.length) {
      const index = nextIndex
      nextIndex += 1
      try {
        await processDocument(documentIds[index], accessToken)
      } catch (error) {
        errors.push(
          error instanceof Error ? error : new Error('Document processing failed.'),
        )
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, documentIds.length) }, worker),
  )
  return errors
}
