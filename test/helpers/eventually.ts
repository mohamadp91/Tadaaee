/** Polls until the check passes or the deadline expires. Avoids fixed sleeps in tests. */
export async function eventually(check: () => boolean | Promise<boolean>, deadlineMs = 5_000) {
  const stop = Date.now() + deadlineMs
  while (Date.now() < stop) {
    if (await check()) return true
    await Bun.sleep(25)
  }
  return check()
}
