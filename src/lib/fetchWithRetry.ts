const DEFAULT_TIMEOUT_MS = 30_000
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504])

class RequestTimeoutError extends Error {}

class NetworkRequestError extends Error {}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds))
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } catch (error) {
    if (controller.signal.aborted) {
      throw new RequestTimeoutError(
        `The request timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
      )
    }
    throw new NetworkRequestError(
      error instanceof Error
        ? `The network request failed: ${error.message}`
        : 'The network request failed. Check your connection and try again.',
    )
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: {
    timeoutMs?: number
    maxAttempts?: number
  } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxAttempts = Math.max(1, options.maxAttempts ?? 2)

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetchWithTimeout(input, init, timeoutMs)
      if (
        attempt < maxAttempts &&
        RETRYABLE_STATUSES.has(response.status)
      ) {
        await wait(500 * attempt)
        continue
      }
      return response
    } catch (error) {
      if (
        attempt < maxAttempts &&
        (error instanceof RequestTimeoutError ||
          error instanceof NetworkRequestError)
      ) {
        await wait(500 * attempt)
        continue
      }
      throw error
    }
  }

  throw new Error('The request failed after retrying.')
}
