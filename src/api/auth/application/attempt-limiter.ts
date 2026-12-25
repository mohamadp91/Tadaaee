const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 5
const MAX_KEYS = 10_000

export function createAttemptLimiter() {
  const entries = new Map<string, { count: number; resetAt: number }>()

  return {
    take(key: string): boolean {
      const now = Date.now()
      let entry = entries.get(key)
      if (!entry || entry.resetAt <= now) {
        entries.delete(key)
        const oldest = entries.keys().next().value
        if (entries.size >= MAX_KEYS && oldest !== undefined) entries.delete(oldest)
        entry = { count: 0, resetAt: now + WINDOW_MS }
        entries.set(key, entry)
      }
      entry.count += 1
      return entry.count <= MAX_ATTEMPTS
    },
    reset(key: string): void {
      entries.delete(key)
    },
  }
}
