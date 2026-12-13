import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const SERVER_ENTRY = resolve(import.meta.dir, '../../src/server.ts')
const MIGRATE_ENTRY = resolve(import.meta.dir, '../../scripts/db-migrate.ts')
const WAIT_DEADLINE_MS = 10_000

export interface ProcessResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

export interface RunningServer {
  readonly port: number
  readonly baseUrl: string
  /** Lines the server has written to stdout so far. */
  lines(): string[]
  /** Sends a signal and resolves with the exit code. */
  stop(signal?: NodeJS.Signals): Promise<number>
}

/**
 * Runs the real server entry point in a child process. The working directory is an empty
 * temporary folder so a developer's local .env file can never leak into a test, and the
 * child gets exactly the environment passed here.
 */
function launch(env: Record<string, string>, entry = SERVER_ENTRY, args: string[] = []) {
  const cwd = mkdtempSync(join(tmpdir(), 'tadaee-server-'))
  const child = Bun.spawn([process.execPath, entry, ...args], {
    cwd,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const cleanup = () => rmSync(cwd, { recursive: true, force: true })
  return { child, cleanup }
}

async function collect(stream: ReadableStream<Uint8Array>, sink: (chunk: string) => void) {
  const decoder = new TextDecoder()
  for await (const chunk of stream) sink(decoder.decode(chunk, { stream: true }))
}

/** Starts the server and resolves once it reports that it is listening. */
export async function startServer(env: Record<string, string>): Promise<RunningServer> {
  const { child, cleanup } = launch(env)
  let stdout = ''
  const pending = [
    collect(child.stdout, (chunk) => {
      stdout += chunk
    }),
    collect(child.stderr, () => {}),
  ]
  const lines = () => stdout.split('\n').filter((line) => line.length > 0)

  const deadline = Date.now() + WAIT_DEADLINE_MS
  let port: number | undefined
  while (port === undefined) {
    const listening = lines()
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((record) => record.event === 'server.listening')
    if (listening !== undefined) {
      port = Number(listening.port)
    } else if (child.exitCode !== null || Date.now() > deadline) {
      child.kill()
      cleanup()
      throw new Error(`Server did not start. Output so far:\n${stdout}`)
    } else {
      await Bun.sleep(25)
    }
  }

  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    lines,
    async stop(signal = 'SIGTERM') {
      child.kill(signal)
      const code = await child.exited
      await Promise.all(pending)
      cleanup()
      return code
    },
  }
}

/** Runs the server expecting it to exit by itself, for example on invalid configuration. */
export function runServerToExit(env: Record<string, string>): Promise<ProcessResult> {
  return runToExit(SERVER_ENTRY, env, [])
}

/** Runs the migration command and waits for it to finish. */
export function runMigrateToExit(
  env: Record<string, string>,
  args: string[],
): Promise<ProcessResult> {
  return runToExit(MIGRATE_ENTRY, env, args)
}

async function runToExit(
  entry: string,
  env: Record<string, string>,
  args: string[],
): Promise<ProcessResult> {
  const { child, cleanup } = launch(env, entry, args)
  let stdout = ''
  let stderr = ''
  const pending = [
    collect(child.stdout, (chunk) => {
      stdout += chunk
    }),
    collect(child.stderr, (chunk) => {
      stderr += chunk
    }),
  ]

  const timer = setTimeout(() => child.kill(), WAIT_DEADLINE_MS)
  const exitCode = await child.exited
  clearTimeout(timer)
  await Promise.all(pending)
  cleanup()

  return { exitCode, stdout, stderr }
}
