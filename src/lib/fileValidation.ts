export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024
export const MAX_FILES = 20

export const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'csv',
  'xlsx',
  'png',
  'jpg',
  'jpeg',
])

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/csv',
  'application/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/png',
  'image/jpeg',
])

export function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.')
  return parts.length > 1 ? parts[parts.length - 1] : ''
}

export function isSupportedFile(file: File): boolean {
  const extension = getFileExtension(file.name)
  if (extension) {
    return ALLOWED_EXTENSIONS.has(extension)
  }
  return ALLOWED_MIME_TYPES.has(file.type)
}

export function validateFile(file: File): string | null {
  if (!isSupportedFile(file)) {
    return `“${file.name}” isn’t a supported file type. Please choose a PDF, CSV, XLSX, PNG, or JPG file.`
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `“${file.name}” is larger than 20 MB. Please choose a smaller file.`
  }
  return null
}

export function fileKey(file: File): string {
  return `${file.name}-${file.size}-${file.lastModified}`
}
