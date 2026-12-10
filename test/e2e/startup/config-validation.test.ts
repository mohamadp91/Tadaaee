import { describe, expect, it } from 'bun:test'

import { runServerToExit } from '@test/helpers/spawn-server'

const valid = { NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '0', LOG_LEVEL: 'info' }

interface Case {
  readonly name: string
  readonly env: Record<string, string>
  /** Text that must appear on stderr. */
  readonly expects: readonly string[]
  /** Text that must never appear anywhere in the output (a value the operator supplied). */
  readonly neverEchoes?: string
}

const cases: readonly Case[] = [
  { name: 'NODE_ENV is missing', env: { ...valid, NODE_ENV: '' }, expects: ['NODE_ENV'] },
  {
    name: 'NODE_ENV is not a known environment',
    env: { ...valid, NODE_ENV: 'staging' },
    expects: ['NODE_ENV'],
    neverEchoes: 'staging',
  },
  {
    name: 'PORT is out of range',
    env: { ...valid, PORT: '70000' },
    expects: ['PORT', 'at most 65535'],
  },
  {
    name: 'PORT is not a number',
    env: { ...valid, PORT: 'super-secret-value-123' },
    expects: ['PORT', 'must be a whole number'],
    neverEchoes: 'super-secret-value-123',
  },
  {
    name: 'LOG_LEVEL is unknown',
    env: { ...valid, LOG_LEVEL: 'verbose' },
    expects: ['LOG_LEVEL'],
    neverEchoes: 'verbose',
  },
  {
    name: 'a CORS origin is a wildcard',
    env: { ...valid, CORS_ALLOWED_ORIGINS: '*' },
    expects: ['CORS_ALLOWED_ORIGINS', 'no wildcard'],
  },
  {
    name: 'a CORS origin has a trailing slash',
    env: { ...valid, CORS_ALLOWED_ORIGINS: 'https://app.example.com/' },
    expects: ['CORS_ALLOWED_ORIGINS'],
    neverEchoes: 'app.example.com',
  },
  {
    name: 'a CORS origin has a path',
    env: { ...valid, CORS_ALLOWED_ORIGINS: 'https://app.example.com/admin' },
    expects: ['CORS_ALLOWED_ORIGINS'],
  },
  {
    name: 'production allows only https CORS origins',
    env: { ...valid, NODE_ENV: 'production', CORS_ALLOWED_ORIGINS: 'http://app.example.com' },
    expects: ['CORS_ALLOWED_ORIGINS', 'only https origins in production'],
  },
  {
    name: 'BODY_LIMIT_BYTES is zero',
    env: { ...valid, BODY_LIMIT_BYTES: '0' },
    expects: ['BODY_LIMIT_BYTES', 'at least 1'],
  },
  {
    name: 'TRUST_INCOMING_REQUEST_ID is not a boolean',
    env: { ...valid, TRUST_INCOMING_REQUEST_ID: 'yes' },
    expects: ['TRUST_INCOMING_REQUEST_ID', '"true" or "false"'],
  },
  {
    name: 'the default locale is not among the supported locales',
    env: { ...valid, I18N_DEFAULT_LOCALE: 'de' },
    expects: ['I18N_DEFAULT_LOCALE', 'I18N_LOCALES'],
  },
  {
    name: 'a locale has an invalid format',
    env: { ...valid, I18N_LOCALES: 'fa,../etc' },
    expects: ['I18N_LOCALES'],
    neverEchoes: '../etc',
  },
  {
    name: 'a configured locale has no translation catalog',
    env: { ...valid, I18N_LOCALES: 'fa,xx' },
    expects: ['No translation catalog', '"xx"'],
  },
]

describe('startup with invalid configuration', () => {
  it.each(cases)('refuses to start when $name', async ({ env, expects, neverEchoes }) => {
    const result = await runServerToExit(env)

    expect(result.exitCode).toBe(1)
    for (const text of expects) expect(result.stderr).toContain(text)
    expect(result.stdout).not.toContain('server.listening')
    if (neverEchoes !== undefined) {
      expect(result.stderr).not.toContain(neverEchoes)
      expect(result.stdout).not.toContain(neverEchoes)
    }
  })

  it('reports every problem at once, not only the first', async () => {
    const result = await runServerToExit({
      ...valid,
      PORT: 'abc',
      LOG_LEVEL: 'loud',
    })

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('2 problem(s)')
    expect(result.stderr).toContain('PORT')
    expect(result.stderr).toContain('LOG_LEVEL')
  })

  it('does not print a stack trace for a configuration error', async () => {
    const result = await runServerToExit({ ...valid, PORT: 'abc' })

    expect(result.stderr).not.toContain('    at ')
  })
})
