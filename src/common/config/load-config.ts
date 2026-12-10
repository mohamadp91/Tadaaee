import { ConfigError, type ConfigIssue } from './config.error'
import { CONFIG_ENV_NAMES, envSchema } from './config.schema'
import type { AppConfig } from './config.types'

export type EnvSource = Readonly<Record<string, string | undefined>>


export interface SecretProvider {
  get(name: string): string | undefined
}

export interface LoadConfigOptions {
  readonly env?: EnvSource
  readonly secretProvider?: SecretProvider
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}


export function loadConfig(options: LoadConfigOptions = {}): AppConfig {
  const source = options.env ?? process.env
  const input: Record<string, string | undefined> = {}

  for (const name of CONFIG_ENV_NAMES) {
    const value = options.secretProvider?.get(name) ?? source[name]
    input[name] = value === '' ? undefined : value
  }

  const result = envSchema.safeParse(input)
  if (!result.success) {
    const issues: ConfigIssue[] = result.error.issues.map((issue) => ({
      variable: String(issue.path[0] ?? 'configuration'),
      message: issue.message,
    }))
    throw new ConfigError(issues)
  }

  return deepFreeze(result.data)
}
