/** Reads a JSON response body with an explicit shape instead of `any`. */
export async function readJson<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T
}

export interface Envelope<T = unknown> {
  status: number
  message: string
  code: string
  timestamp: string
  path: string
  data?: T
  details?: Array<{ field: string; code: string; message: string }>
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function jsonBody(value: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  }
}
