export function generateId(): string {
  return Bun.randomUUIDv7()
}
