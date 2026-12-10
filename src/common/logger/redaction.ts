const SENSITIVE_KEYS = [
  'password',
  'newPassword',
  'currentPassword',
  'token',
  'accessToken',
  'refreshToken',
  'csrfToken',
  'otp',
  'secret',
  'apiKey',
  'authorization',
  'cookie',
] as const

const WILDCARD_PREFIXES = ['', '*.', '*.*.', '*.*.*.'] as const

const HEADER_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
] as const

export const REDACTED = '[REDACTED]'

export const REDACT_PATHS: readonly string[] = [
  ...HEADER_PATHS,
  ...SENSITIVE_KEYS.flatMap((key) => WILDCARD_PREFIXES.map((prefix) => `${prefix}${key}`)),
]
