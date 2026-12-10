import pino, { type DestinationStream } from 'pino'

import { REDACT_PATHS, REDACTED } from './redaction'
import { serializeError } from './serializers'

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent'

export type LogContext = Readonly<Record<string, unknown>>


export interface Logger {
  fatal(context: LogContext, message: string): void
  error(context: LogContext, message: string): void
  warn(context: LogContext, message: string): void
  info(context: LogContext, message: string): void
  debug(context: LogContext, message: string): void
  trace(context: LogContext, message: string): void
  child(bindings: LogContext): Logger
}

export interface CreateLoggerOptions {
  readonly level: LogLevel
  readonly destination?: DestinationStream
  readonly base?: LogContext
}

export function createLogger(options: CreateLoggerOptions): Logger {
  const settings = {
    level: options.level,
    base: { service: 'tadaee-api', ...options.base },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label: string) => ({ level: label }) },
    redact: { paths: [...REDACT_PATHS], censor: REDACTED },
    serializers: { err: (value: unknown) => serializeError(value) },
  }

  return options.destination === undefined ? pino(settings) : pino(settings, options.destination)
}
