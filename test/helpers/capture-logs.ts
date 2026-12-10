import { createLogger, type Logger, type LogLevel } from '@/common/logger'

export type LogRecord = Record<string, unknown>

export interface CapturedLogs {
  readonly logger: Logger
  readonly records: LogRecord[]
  /** Records for one event name, for example `request.completed`. */
  find(event: string): LogRecord[]
  /** Everything logged so far as one string, for "must never appear" assertions. */
  text(): string
}

/** A real Pino logger whose output is captured in memory instead of written to stdout. */
export function captureLogs(level: LogLevel = 'debug'): CapturedLogs {
  const records: LogRecord[] = []

  const logger = createLogger({
    level,
    destination: {
      write(line: string) {
        records.push(JSON.parse(line) as LogRecord)
      },
    },
  })

  return {
    logger,
    records,
    find: (event) => records.filter((record) => record.event === event),
    text: () => JSON.stringify(records),
  }
}
